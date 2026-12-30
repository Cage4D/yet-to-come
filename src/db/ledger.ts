import { Ledger, type LedgerNight, type LedgerRepo, type LedgerWaiting } from '@/shared/schema';
import { readSetup } from '@/shared/runner';
import type { Db } from './index';
import { findingsOf, openFix } from './visits';

type Row = Record<string, any>;
type Run = { nightOf: string; startedAt: string; seenAt: string; finishedAt: string | null; planned: number };
const NIGHTS = 7;
/** The schedule on Home: 02:00 UTC, first due on 29 December 2026. Fly starts a late run within the hour or not at all. */
const FIRST_DUE = '2026-12-29', DAY = 86_400_000, GRACE = 75 * 60_000, ALIVE = 60_000;
const dueAt = (nightOf: string) => Date.parse(`${nightOf}T02:00:00Z`);

/** Nights that were due, and left no trace at all. Never before the first night on record. */
function missedNights(logged: string[], now: number): string[] {
  const first = logged.at(-1);
  if (!first) return [];
  const had = new Set(logged), missed: string[] = [];
  for (let t = Date.parse(first > FIRST_DUE ? first : FIRST_DUE); t + 2 * 3_600_000 + GRACE < now; t += DAY) {
    const day = new Date(t).toISOString().slice(0, 10);
    if (!had.has(day)) missed.push(day);
  }
  return missed;
}

/** How the night went, from the runs themselves. Nights before we kept them count as finished, as their logs show. */
function outcome(db: Db, nightOf: string, logged: boolean, now: number): Pick<LedgerNight, 'status' | 'planned' | 'lateStart'> {
  const runs = db.prepare('SELECT * FROM night_run WHERE nightOf = ? ORDER BY id').all(nightOf) as Run[], last = runs.at(-1);
  if (!last) return { status: logged ? 'finished' : 'missed', planned: null, lateStart: null };
  const due = dueAt(nightOf), onTime = runs.some((r) => { const t = Date.parse(r.startedAt); return t >= due && t <= due + GRACE; });
  return {
    status: last.finishedAt ? 'finished' : now - Date.parse(last.seenAt) < ALIVE ? 'running' : 'stopped', planned: last.planned,
    lateStart: nightOf >= FIRST_DUE && !onTime && now > due + GRACE ? last.startedAt : null,
  };
}

/** Projects as their latest finished visit left them. One with no finished visit isn't listed. */
function projects(db: Db, openSource: boolean): LedgerRepo[] {
  const rows = db.prepare(`
    SELECT r.slug, r.name, r.isSample, r.githubUrl, r.setup, v.id, v."commit", v.finishedAt, v.verdict, v.futureDate, coalesce(g.passed, 0) AS passedToday, coalesce(g.failed, 0) AS failedToday,
      (SELECT count(*) FROM test_result t WHERE t.ghostRunId = g.id AND t.status = 'failed' AND t.testId = t.file) AS filesNotRun
    FROM repo r JOIN visit v ON v.id = (SELECT id FROM visit WHERE repoId = r.id AND status = 'done' AND "trigger" <> 'fix_check' ORDER BY finishedAt DESC LIMIT 1)
    LEFT JOIN ghost_run g ON g.visitId = v.id AND g.ghost = 'present'
    WHERE r.isOpenSource = ? AND r.isHeld = 0 AND r.isPasted = 0 ORDER BY r.isFeatured DESC, r.rowid`).all(openSource ? 1 : 0) as Row[];
  return rows.map((r) => {
    const findings = findingsOf(db, r.id);
    return {
      slug: r.slug, name: r.name, isSample: !!r.isSample, githubUrl: r.githubUrl, leftOut: readSetup(r.setup).leftOut ?? null,
      visit: { id: r.id, commit: r.commit, finishedAt: r.finishedAt, verdict: r.verdict, futureDate: r.futureDate, passedToday: r.passedToday, failedToday: r.failedToday, filesNotRun: r.filesNotRun, broken: findings.length },
      findings: findings.map((finding) => ({ finding, fix: openSource ? null : openFix(db, finding.id) })),
    };
  });
}

/** Open-source projects we checked but don't name yet. */
const heldBack = (db: Db) => db.prepare(`SELECT count(*) FROM repo r WHERE isHeld = 1 AND isOpenSource = 1 AND EXISTS (SELECT 1 FROM visit WHERE repoId = r.id AND status = 'done')`).pluck().get() as number;

/** Straight from the agent's log. If a night ran twice, each project shows its latest run, and every pull request stays. */
function night(db: Db, nightOf: string, now: number): LedgerNight {
  const rows = db.prepare(`
    SELECT l.*, r.slug, r.name, r.isSample, (SELECT passed FROM ghost_run WHERE visitId = l.visitId AND ghost = 'present') AS passed,
      (SELECT count(*) FROM visit_finding WHERE visitId = l.visitId) AS seen
    FROM agent_log l LEFT JOIN repo r ON r.id = l.repoId WHERE l.nightOf = ? AND coalesce(r.isHeld, 0) = 0 ORDER BY l.rowid`).all(nightOf) as Row[];
  const groups = new Map<string | null, Row[]>();
  for (const row of rows) {
    const had = groups.get(row.repoId) ?? [];
    groups.set(row.repoId, row.step === 'look' ? [...had.filter((r) => r.step === 'open' && r.repoId && row.repoId && r.message.startsWith('Opened')), row] : [...had, row]);
  }
  let checked = 0, tests = 0, found = 0, seen = 0;
  const did: string[] = [];
  const entries = [...groups.values()].map((lines) => {
    const visit = lines.find((l) => l.step === 'visit' && l.passed !== null);
    if (visit) { checked++; tests += visit.passed; seen += visit.seen; }
    did.push(...lines.filter((l) => ['fix', 'prove'].includes(l.step) || (l.step === 'open' && l.message.startsWith('Opened'))).map((l) => `${l.name}: ${l.message}`));
    found += lines.reduce((n, l) => n + l.found, 0);
    return {
      repoSlug: lines[0]!.slug ?? null, repoName: lines[0]!.name ?? null, isSample: !!lines[0]!.isSample, message: lines.map((l) => l.message).join(' '),
      visitId: visit?.visitId ?? null, pullRequestUrl: lines.findLast((l) => l.url)?.url ?? null,
    };
  });
  return { nightOf, checked, tests, found, entries, remembered: Math.max(0, seen - found), did, ...outcome(db, nightOf, rows.length > 0, now) };
}

/** Fixes for failures that are still there, one line for each change. */
const waiting = (db: Db) => (db.prepare(`
  SELECT DISTINCT r.name AS repoName, r.isSample, x.pullRequestUrl, CASE x.status WHEN 'open' THEN 'merge' WHEN 'proving' THEN 'read' ELSE 'needs_human' END AS kind
  FROM fix x JOIN finding f ON f.id = x.findingId JOIN repo r ON r.id = f.repoId
  WHERE x.status <> 'drafting' AND f.state <> 'gone' AND r.isHeld = 0 AND r.isOpenSource = 0 ORDER BY r.rowid`).all() as Row[]).map((w) => ({ ...w, isSample: !!w.isSample }) as LedgerWaiting);

/** `cursor` is the oldest night the reader already has. */
export function getLedger(db: Db, cursor?: string, now = Date.now()): Ledger {
  const logged = db.prepare('SELECT nightOf FROM agent_log UNION SELECT nightOf FROM night_run ORDER BY nightOf DESC').pluck().all() as string[];
  const days = [...logged, ...missedNights(logged, now)].filter((d) => d < (cursor ?? '9999-12-31')).sort().reverse();
  const shown = days.slice(0, NIGHTS);
  return Ledger.parse({
    waiting: waiting(db), repos: projects(db, false), openSource: projects(db, true), held: heldBack(db), nights: shown.map((d) => night(db, d, now)), nextCursor: days.length > NIGHTS ? shown.at(-1) : null,
  });
}
