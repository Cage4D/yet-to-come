import { z } from 'zod';

/** The one place shared shapes are written. The API parses with these and the site imports the types. */

export const Ghost = z.enum(['past', 'present', 'future']);
export const Language = z.enum(['node', 'python']);
export const VisitStatus = z.enum(['queued', 'forking', 'past', 'present', 'future', 'dating', 'done', 'failed']);
export const Verdict = z.enum(['breaks', 'safe', 'baseline_failing']);
export const VisitErrorCode = z.enum([
  'fork_failed', 'timed_out', 'worker_restarted', 'unavailable', 'failed',
  'install_failed', 'too_big', 'no_tests', 'not_compared', 'made_way', // pasted projects only
]);
/** What installing a pasted project is doing now. */
export const InstallStep = z.enum(['copy', 'present', 'past', 'block']);
export const ApiErrorCode = z.enum([
  'repo_not_found', 'not_prepared', 'visit_limit', 'visit_not_found', 'bad_request', 'unavailable', 'internal',
  'link_refused', 'paste_off', 'paste_limit',
]);

const Day = z.iso.date(); // 2027-06-30
const Time = z.iso.datetime(); // UTC
const Count = z.int().nonnegative();
const HttpsUrl = z.url({ protocol: /^https$/ });

export const LastVisit = z.object({
  id: z.string(),
  finishedAt: Time,
  verdict: Verdict,
  breaksOn: Day.nullable(),
});

export const RepoCard = z.object({
  slug: z.string(),
  name: z.string(),
  language: Language,
  isSample: z.boolean(),
  isFeatured: z.boolean(),
  isReady: z.boolean(),
  lastVisit: LastVisit.nullable(),
});

export const LogLine = z.object({ text: z.string().max(500), failed: z.boolean() });

export const GhostRun = z.object({
  ghost: Ghost,
  clockDate: Day,
  passed: Count,
  failed: Count,
  skipped: Count,
  durationMs: Count,
  log: z.array(LogLine).max(200),
});

/** A test that passed today and failed with the later date. */
export const Difference = z.object({ testId: z.string(), testName: z.string(), message: z.string().nullable() });

const FindingBase = z.object({
  id: z.string(),
  title: z.string(),
  message: z.string().nullable(),
  state: z.enum(['new', 'open', 'gone']),
  firstSeenAt: Time,
  lastSeenAt: Time,
});
/** It failed when we ran it with the later date. `breaksOn` is null when the exact day didn't hold. */
export const SeenFinding = FindingBase.extend({
  kind: z.literal('seen'),
  breaksOn: Day.nullable(),
  file: z.string().nullable(),
  line: z.int().positive().nullable(),
  code: z.string().nullable(),
  lineRule: z.enum(['stack', 'written_date', 'test']).nullable(),
});
/** Somebody else published this end date. It always has a source. */
export const ScheduledFinding = FindingBase.extend({ kind: z.literal('scheduled'), breaksOn: Day, sourceUrl: HttpsUrl });
export const Finding = z.discriminatedUnion('kind', [SeenFinding, ScheduledFinding]);

export const FixProof = z.object({
  visitId: z.string(), testCount: Count, all: z.boolean(), futureDate: Day,
  days: z.object({ count: z.int().positive(), from: Day, to: Day }).nullable(), // the broken test also passed on each of these
});
export const Fix = z.object({
  id: z.string(),
  findingId: z.string(),
  status: z.enum(['drafting', 'proving', 'open', 'needs_human']),
  summary: z.string().nullable(),
  removed: z.array(z.string()),
  added: z.array(z.string()),
  proof: FixProof.nullable(),
  pullRequestUrl: HttpsUrl.nullable(),
  writtenBy: z.enum(['agent', 'hand']).nullable(),
  openedBy: z.enum(['agent', 'hand']).nullable(),
  createdAt: Time,
});

const event = <T extends string, P extends z.ZodRawShape>(type: T, payload: P) =>
  z.object({ seq: Count, type: z.literal(type), payload: z.object(payload) });
export const VisitEvent = z.discriminatedUnion('type', [
  event('queued', { position: Count, again: z.boolean().default(false) }), // again: it was stopped for a listed project
  event('forked', { ms: Count }),
  event('install_step', { step: InstallStep }),
  event('installed', { ms: Count }),
  event('ghost_started', { ghost: Ghost, clockDate: Day }),
  event('log', { ghost: Ghost, line: z.string().max(500), failed: z.boolean().default(false) }),
  event('ghost_finished', { ghost: Ghost, passed: Count, failed: Count, skipped: Count.default(0) }),
  event('difference', { testId: z.string(), message: z.string().nullable() }),
  event('dating', { triedDate: Day, passed: z.boolean() }),
  event('verdict', { verdict: Verdict, findingId: z.string().nullable() }),
  event('failed', { code: VisitErrorCode }),
]);

export const VisitDetail = z.object({
  id: z.string(),
  isProof: z.boolean(), // it ran a fix, not the project as it is
  repo: z.object({ slug: z.string(), name: z.string(), language: Language, isSample: z.boolean(), githubUrl: HttpsUrl, isPasted: z.boolean() }),
  status: VisitStatus,
  verdict: Verdict.nullable(),
  errorCode: VisitErrorCode.nullable(),
  why: z.string().max(500).nullable(), // from the project itself, so it's shown as plain text
  madeWay: z.boolean(),
  install: z.object({ step: InstallStep, ms: Count.nullable() }).nullable(), // ms once it's installed
  position: Count.nullable(),
  futureDate: Day,
  commit: z.string(),
  createdAt: Time,
  startedAt: Time.nullable(),
  finishedAt: Time.nullable(),
  runs: z.array(GhostRun).max(3),
  differences: z.array(Difference),
  alreadyFailing: z.array(z.string()),
  finding: SeenFinding.nullable(), // the earliest. There is only ever one gravestone
  otherFindings: z.array(SeenFinding),
  endDates: z.array(ScheduledFinding),
  fix: Fix.nullable(),
  lastSavedVisit: LastVisit.nullable(),
  lastSeq: Count,
});

export const LedgerEntry = z.object({
  repoSlug: z.string().nullable(),
  repoName: z.string().nullable(),
  isSample: z.boolean(),
  message: z.string(),
  visitId: z.string().nullable(),
  pullRequestUrl: HttpsUrl.nullable(),
});
/** `tests` counts the ones that pass today, which are the ones we can compare. */
export const LedgerNight = z.object({
  nightOf: Day, checked: Count, tests: Count, found: Count, entries: z.array(LedgerEntry),
  status: z.enum(['finished', 'running', 'stopped', 'missed']),
  planned: Count.nullable(), // how many projects the run set out to check. Null for nights before we kept this
  lateStart: Time.nullable(), // when it really ran, if the scheduled run never started
  remembered: Count, // failures it saw again and already knew
  did: z.array(z.string()), // fixes written, proven or opened that night
});
export const LedgerRepo = z.object({
  slug: z.string(),
  name: z.string(),
  isSample: z.boolean(),
  githubUrl: HttpsUrl,
  leftOut: z.string().nullable(), // tests we chose not to run, and why
  visit: z.object({ id: z.string(), commit: z.string(), finishedAt: Time, verdict: Verdict, futureDate: Day, passedToday: Count, failedToday: Count, filesNotRun: Count, broken: Count }),
  findings: z.array(z.object({ finding: SeenFinding, fix: Fix.nullable() })),
});
/** Something only a person can do next. */
export const LedgerWaiting = z.object({ repoName: z.string(), isSample: z.boolean(), kind: z.enum(['merge', 'read', 'needs_human']), pullRequestUrl: HttpsUrl.nullable() });
export const Ledger = z.object({ waiting: z.array(LedgerWaiting), repos: z.array(LedgerRepo), openSource: z.array(LedgerRepo), held: Count, nights: z.array(LedgerNight), nextCursor: z.string().nullable() });

export const CreateVisitRequest = z.union([z.strictObject({ repoSlug: z.string().min(1).max(80) }), z.strictObject({ githubLink: z.string().min(1).max(300) })]);
export const PasteStatus = z.object({ on: z.boolean() });
export const CreateVisitResponse = z.object({ visitId: z.string(), position: Count });
export const Health = z.object({ ok: z.boolean(), worker: z.boolean(), lastVisitAt: Time.nullable() });
export const ApiError = z.object({
  error: z.object({ code: ApiErrorCode, message: z.string(), action: z.string(), latestVisitId: z.string().optional() }),
});

export type Ghost = z.infer<typeof Ghost>;
export type InstallStep = z.infer<typeof InstallStep>;
export type CreateVisitRequest = z.infer<typeof CreateVisitRequest>;
export type Language = z.infer<typeof Language>;
export type VisitStatus = z.infer<typeof VisitStatus>;
export type VisitErrorCode = z.infer<typeof VisitErrorCode>;
export type Verdict = z.infer<typeof Verdict>;
export type LastVisit = z.infer<typeof LastVisit>;
export type RepoCard = z.infer<typeof RepoCard>;
export type LogLine = z.infer<typeof LogLine>;
export type GhostRun = z.infer<typeof GhostRun>;
export type Difference = z.infer<typeof Difference>;
export type SeenFinding = z.infer<typeof SeenFinding>;
export type ScheduledFinding = z.infer<typeof ScheduledFinding>;
export type Finding = z.infer<typeof Finding>;
export type FixProof = z.infer<typeof FixProof>;
export type Fix = z.infer<typeof Fix>;
export type VisitEvent = z.infer<typeof VisitEvent>;
export type VisitDetail = z.infer<typeof VisitDetail>;
export type LedgerWaiting = z.infer<typeof LedgerWaiting>;
export type LedgerNight = z.infer<typeof LedgerNight>;
export type LedgerRepo = z.infer<typeof LedgerRepo>;
export type Ledger = z.infer<typeof Ledger>;
export type ApiError = z.infer<typeof ApiError>;
