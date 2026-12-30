import { createHash, randomBytes } from 'node:crypto';
import { testName } from '@/core/results';
import {
  type ApiError, type Fix, type GhostRun, type LastVisit, RepoCard, type SeenFinding, type ScheduledFinding, VisitDetail, type VisitEvent, VisitEvent as Event,
} from '@/shared/schema';
import type { Db } from './index';

type Row = Record<string, any>;
export const newId = () => randomBytes(6).toString('hex');
const HOUR = 3_600_000, WAITING = 5, PER_HOUR = 5, PER_DAY = 60;
const UNFINISHED = `status NOT IN ('done', 'failed')`;

/** How many visits must end before this one starts. Listed projects go before pasted ones. 0 means it's next and nothing is running. */
export const ahead = (db: Db, visitId: string) =>
  db.prepare(`
    SELECT count(*) FROM visit v JOIN repo r ON r.id = v.repoId, (SELECT m.rowid AS place, p.isPasted FROM visit m JOIN repo p ON p.id = m.repoId WHERE m.id = @visitId) me
    WHERE v.status NOT IN ('done', 'failed') AND v.id <> @visitId
      AND (v.status <> 'queued' OR r.isPasted < me.isPasted OR (r.isPasted = me.isPasted AND v.rowid < me.place))`).pluck().get({ visitId }) as number;

export function addEvent(db: Db, visitId: string, type: VisitEvent['type'], payload: unknown): VisitEvent {
  const seq = ((db.prepare('SELECT max(seq) FROM visit_event WHERE visitId = ?').pluck().get(visitId) as number | null) ?? 0) + 1;
  const made = Event.parse({ seq, type, payload });
  db.prepare('INSERT INTO visit_event VALUES (?, ?, ?, ?)').run(visitId, seq, type, JSON.stringify(made.payload));
  return made;
}

export const eventsAfter = (db: Db, visitId: string, seq: number): VisitEvent[] =>
  (db.prepare('SELECT seq, type, payload FROM visit_event WHERE visitId = ? AND seq > ? ORDER BY seq').all(visitId, seq) as Row[])
    .map((r) => ({ seq: r.seq, type: r.type, payload: JSON.parse(r.payload) }) as VisitEvent);

function lastVisit(db: Db, repoId: string, except = ''): LastVisit | null {
  return (db.prepare(`
    SELECT v.id, v.finishedAt, v.verdict, (SELECT breaksOn FROM visit_finding WHERE visitId = v.id AND place = 0) AS breaksOn
    FROM visit v WHERE v.repoId = ? AND v.status = 'done' AND v."trigger" <> 'fix_check' AND v.id <> ? ORDER BY v.finishedAt DESC LIMIT 1`).get(repoId, except) as LastVisit | undefined) ?? null;
}

/** Whether a visitor may see this visit. Visits to held projects look as if they don't exist. */
export const isShown = (db: Db, visitId: string) => db.prepare('SELECT 1 FROM visit v JOIN repo r ON r.id = v.repoId WHERE v.id = ? AND r.isHeld = 0').get(visitId) !== undefined;

export const listRepos = (db: Db): RepoCard[] =>
  (db.prepare('SELECT * FROM repo WHERE isPublic = 1 AND isHeld = 0 ORDER BY isFeatured DESC, rowid').all() as Row[]).map((r) => RepoCard.parse({
    ...r, isSample: !!r.isSample, isFeatured: !!r.isFeatured, isReady: !!r.checkpointId, lastVisit: lastVisit(db, r.id),
  }));

/** The part of a change people read: the lines taken out and put in. */
export const changedLines = (diff: string | null, mark: '-' | '+') =>
  (diff ?? '').split('\n').filter((l) => l.startsWith(mark) && !l.startsWith(mark.repeat(3))).map((l) => l.slice(1));

export function openFix(db: Db, findingId: string): Fix | null {
  const f = db.prepare(`
    SELECT f.*, v.futureDate, (SELECT passed FROM ghost_run WHERE visitId = f.proofVisitId AND ghost = 'future') AS testCount,
      (SELECT sum(failed) FROM ghost_run WHERE visitId = f.proofVisitId AND ghost <> 'past') AS stillFailing
    FROM fix f JOIN visit v ON v.id = f.proofVisitId WHERE f.findingId = ? AND f.status = 'open' ORDER BY f.createdAt DESC LIMIT 1`).get(findingId) as Row | undefined;
  if (!f || f.testCount === null) return null;
  const days = eventsAfter(db, f.proofVisitId, 0).flatMap((e) => (e.type === 'dating' && e.payload.passed ? [e.payload.triedDate] : [])).sort();
  return {
    id: f.id, findingId, status: f.status, summary: f.summary, removed: changedLines(f.diff, '-'), added: changedLines(f.diff, '+'),
    proof: { visitId: f.proofVisitId, testCount: f.testCount, all: !f.stillFailing, futureDate: f.futureDate, days: days.length ? { count: days.length, from: days[0]!, to: days.at(-1)! } : null },
    pullRequestUrl: f.pullRequestUrl, writtenBy: f.writtenBy, openedBy: f.openedBy, createdAt: f.createdAt,
  };
}

/** What one visit found, as it was then, the earliest first. */
export const findingsOf = (db: Db, visitId: string) => db.prepare(`
  SELECT vf.*, f.id, f.kind, f.state, f.firstSeenAt, f.lastSeenAt FROM visit_finding vf JOIN finding f ON f.id = vf.findingId WHERE vf.visitId = ? ORDER BY vf.place`).all(visitId) as SeenFinding[];

export function getVisit(db: Db, id: string): VisitDetail | null {
  const v = db.prepare(`SELECT v.*, r.slug, r.name, r.language, r.isSample, r.githubUrl, r.isPasted FROM visit v JOIN repo r ON r.id = v.repoId WHERE v.id = ? AND r.isHeld = 0`).get(id) as Row | undefined;
  if (!v) return null;
  const runs = db.prepare(`SELECT * FROM ghost_run WHERE visitId = ? ORDER BY CASE ghost WHEN 'past' THEN 0 WHEN 'present' THEN 1 ELSE 2 END`).all(id) as Row[];
  const findings = findingsOf(db, id);
  const present = runs.find((r) => r.ghost === 'present');
  const events = eventsAfter(db, id, 0), step = events.findLast((e) => e.type === 'install_step'), installed = events.findLast((e) => e.type === 'installed');
  return VisitDetail.parse({
    ...v,
    isProof: v.trigger === 'fix_check',
    repo: { slug: v.slug, name: v.name, language: v.language, isSample: !!v.isSample, githubUrl: v.githubUrl, isPasted: !!v.isPasted },
    madeWay: !!v.madeWay,
    install: step ? { step: step.payload.step, ms: installed?.payload.ms ?? null } : null,
    position: v.status === 'queued' ? ahead(db, id) : null,
    runs: runs.map((r) => ({ ...r, log: JSON.parse(r.logTail) }) as unknown as GhostRun),
    differences: events.flatMap((e) => (e.type === 'difference' ? [{ ...e.payload, testName: testName(e.payload.testId) }] : [])),
    alreadyFailing: present ? db.prepare(`SELECT testId FROM test_result WHERE ghostRunId = ? AND status = 'failed' ORDER BY rowid`).pluck().all(present.id) : [],
    finding: findings[0] ?? null,
    otherFindings: findings.slice(1),
    endDates: db.prepare(`SELECT * FROM finding WHERE repoId = ? AND kind = 'scheduled' AND state <> 'gone' AND breaksOn <= ? ORDER BY breaksOn`).all(v.repoId, v.futureDate) as ScheduledFinding[],
    fix: findings[0] ? openFix(db, findings[0].id) : null,
    lastSavedVisit: lastVisit(db, v.repoId, id),
    lastSeq: db.prepare('SELECT coalesce(max(seq), 0) FROM visit_event WHERE visitId = ?').pluck().get(id),
  });
}

/** Never the address itself. The salt changes every day and the old one is thrown away. */
export function hashVisitor(db: Db, address: string): string {
  const day = new Date().toISOString().slice(0, 10);
  db.prepare('DELETE FROM visitor_salt WHERE day <> ?').run(day);
  db.prepare('INSERT OR IGNORE INTO visitor_salt VALUES (?, ?)').run(day, randomBytes(16).toString('hex'));
  return createHash('sha256').update(db.prepare('SELECT salt FROM visitor_salt WHERE day = ?').pluck().get(day) + address).digest('hex').slice(0, 32);
}

export function insertVisit(db: Db, repo: { id: string; presentCommit: string }, trigger: 'judge' | 'nightly' | 'fix_check', visitorHash: string | null = null): string {
  const id = newId();
  db.prepare(`INSERT INTO visit (id, repoId, "trigger", status, futureDate, "commit", visitorHash, createdAt) VALUES (?, ?, ?, 'queued', ?, ?, ?, ?)`)
    .run(id, repo.id, trigger, process.env.FUTURE_DATE ?? '2027-12-25', repo.presentCommit, visitorHash, new Date().toISOString());
  return id;
}

type Refusal = ApiError['error'] & { status: number };
/** A visitor's visit: joins the line, or gives back the one they already have, or says why not. */
export function requestVisit(db: Db, repoSlug: string, address: string): { visitId: string; position: number } | Refusal {
  return db.transaction((): { visitId: string; position: number } | Refusal => {
    const repo = db.prepare('SELECT id, checkpointId, presentCommit FROM repo WHERE slug = ? AND isPublic = 1 AND isHeld = 0').get(repoSlug) as Row | undefined;
    if (!repo) return { status: 404, code: 'repo_not_found', message: "We don't have that project.", action: 'Choose one from the list.' };
    if (!repo.checkpointId) return { status: 409, code: 'not_prepared', message: "This project isn't ready yet.", action: 'Choose another project.' };

    const who = hashVisitor(db, address);
    const mine = db.prepare(`SELECT id FROM visit WHERE visitorHash = ? AND repoId = ? AND ${UNFINISHED} ORDER BY rowid DESC LIMIT 1`).pluck().get(who, repo.id) as string | undefined;
    if (mine) return { visitId: mine, position: ahead(db, mine) };

    const since = (ms: number) => new Date(Date.now() - ms).toISOString();
    const count = (sql: string, ...args: unknown[]) => db.prepare(`SELECT count(*) FROM visit WHERE "trigger" = 'judge' AND repoId NOT IN (SELECT id FROM repo WHERE isPasted = 1) AND ${sql}`).pluck().get(...args) as number;
    if (count(`status = 'queued'`) >= WAITING || count('visitorHash = ? AND createdAt > ?', who, since(HOUR)) >= PER_HOUR || count('createdAt > ?', since(24 * HOUR)) >= PER_DAY) {
      return { status: 429, code: 'visit_limit', message: "That's all the live visits for now.", action: 'See the last visit.', latestVisitId: lastVisit(db, repo.id)?.id };
    }
    const visitId = insertVisit(db, repo as { id: string; presentCommit: string }, 'judge', who), position = ahead(db, visitId);
    addEvent(db, visitId, 'queued', { position });
    return { visitId, position };
  }).immediate();
}

export function workerSeen(db: Db): boolean {
  const at = db.prepare('SELECT seenAt FROM worker').pluck().get() as number | undefined;
  return at !== undefined && Date.now() - at < 20_000;
}
export const lastVisitAt = (db: Db) => (db.prepare(`SELECT max(finishedAt) FROM visit WHERE status = 'done'`).pluck().get() as string | null) ?? null;
