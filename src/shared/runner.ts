import { z } from 'zod';
import { Ghost, InstallStep, Verdict } from './schema';

/** What the runner on the Ghost prints, one JSON object a line. Home drops any line that doesn't match. */
const Day = z.iso.date(), Count = z.int().nonnegative(), Text = z.string().max(500);

export const RunnerTest = z.object({
  id: z.string().max(1000), status: z.enum(['passed', 'failed', 'skipped']), message: Text.nullable(),
  file: z.string().max(500), line: z.int().positive().nullable(),
});
export const RunnerMessage = z.discriminatedUnion('type', [
  z.object({ type: z.literal('ghost_started'), ghost: Ghost, clockDate: Day }),
  z.object({ type: z.literal('log'), ghost: Ghost, line: Text, failed: z.boolean() }),
  z.object({
    type: z.literal('ghost_finished'), ghost: Ghost, clockDate: Day, passed: Count, failed: Count, skipped: Count, durationMs: Count,
    tests: z.array(RunnerTest).max(20_000),
  }),
  z.object({ type: z.literal('difference'), testId: z.string().max(1000), message: Text.nullable() }),
  z.object({ type: z.literal('dating'), triedDate: Day, passed: z.boolean() }),
  z.object({
    type: z.literal('finding'), testId: z.string().max(1000), title: Text, message: Text.nullable(), breaksOn: Day.nullable(),
    file: z.string().max(500).nullable(), line: z.int().positive().nullable(), code: Text.nullable(),
    lineRule: z.enum(['stack', 'written_date', 'test']).nullable(),
  }),
  z.object({ type: z.literal('verdict'), verdict: Verdict }),
  z.object({ type: z.literal('failed'), code: z.enum(['timed_out', 'failed', 'too_big', 'no_tests', 'not_compared']), reason: Text }),
]);
/** What installing a pasted project prints. */
export const InstallMessage = z.discriminatedUnion('type', [
  z.object({ type: z.literal('step'), step: InstallStep }),
  z.object({ type: z.literal('ready'), presentCommit: z.string().regex(/^[\da-f]{40}$/), past: z.object({ ref: z.string().min(1).max(200), rule: z.enum(['tag', 'commit_30d', 'first_commit']) }).nullable() }),
  z.object({ type: z.literal('failed'), code: z.enum(['install_failed', 'too_big']), reason: Text }),
]);
export type InstallMessage = z.infer<typeof InstallMessage>;
export type RunnerMessage = z.infer<typeof RunnerMessage>;
const Inside = z.string().regex(/^(?!.*(^|\/)\.\.(\/|$))[\w@][\w@./-]*$/);
/** Only for a project the plain way doesn't fit. */
export const RepoSetup = z.strictObject({
  folders: z.array(Inside).min(1).optional(), // where the test runner is, when that isn't the top folder. Run one after another
  files: z.array(Inside).min(1).optional(), // run these test files and no others
  commit: z.string().regex(/^[\da-f]{40}$/).optional(), // check exactly this commit
  leftOut: z.string().max(200).optional(), // what isn't run and why, shown on the Ledger
  noScripts: z.boolean().optional(), // install without running the packages' own scripts
});
export type RepoSetup = z.infer<typeof RepoSetup>;
export const readSetup = (text: string | null): RepoSetup => RepoSetup.parse(text ? JSON.parse(text) : {});

/** Given to the runner as its one argument. */
export type VisitOrder = Pick<RepoSetup, 'folders' | 'files'> & { runner: 'vitest' | 'jest' | 'node-test' | 'pytest'; futureDate: string; past: string | null; present: string; ghostSeconds?: number; proof?: Proof;
  stranger?: { ms: number } }; // a pasted project: its code runs as a user with no rights, and everything ends within this time
/** Given when a fix is being proven: the test it mends must pass on every one of these days too. There's no search for a day. */
export type Proof = { testId: string; days: string[] };
