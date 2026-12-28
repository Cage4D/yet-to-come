import { Ledger, type LedgerNight, type LedgerRepo } from '@/shared/schema';
import { readSetup } from '@/shared/runner';
import type { Db } from './index';
import { findingsOf, openFix } from './visits';

type Row = Record<string, any>;
const NIGHTS = 7;

/** Projects as their latest finished visit left them. One with no finished visit isn't listed. */
function projects(db: Db, openSource: boolean): LedgerRepo[] {
  const rows = db.prepare(`
    SELECT r.slug, r.name, r.isSample, r.githubUrl, r.setup, v.id, v."commit", v.finishedAt, v.verdict, v.futureDate, coalesce(g.passed, 0) AS passedToday, coalesce(g.failed, 0) AS failedToday,
      (SELECT count(*) FROM test_result t WHERE t.ghostRunId = g.id AND t.status = 'failed' AND t.testId = t.file) AS filesNotRun
    FROM repo r JOIN visit v ON v.id = (SELECT id FROM visit WHERE repoId = r.id AND status = 'done' AND "trigger" <> 'fix_check' ORDER BY finishedAt DESC LIMIT 1)
    LEFT JOIN ghost_run g ON g.visitId = v.id AND g.ghost = 'present'
    WHERE r.isOpenSource = ? AND r.isHeld = 0 ORDER BY r.isFeatured DESC, r.rowid`).all(openSource ? 1 : 0) as Row[];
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
function night(db: Db, nightOf: string): LedgerNight {
  const rows = db.prepare(`
    SELECT l.*, r.slug, r.name, r.isSample, (SELECT passed FROM ghost_run WHERE visitId = l.visitId AND ghost = 'present') AS passed
    FROM agent_log l LEFT JOIN repo r ON r.id = l.repoId WHERE l.nightOf = ? AND coalesce(r.isHeld, 0) = 0 ORDER BY l.rowid`).all(nightOf) as Row[];
  const groups = new Map<string | null, Row[]>();
  for (const row of rows) {
    const had = groups.get(row.repoId) ?? [];
    groups.set(row.repoId, row.step === 'look' ? [...had.filter((r) => r.step === 'open' && r.repoId && row.repoId && r.message.startsWith('Opened')), row] : [...had, row]);
  }
  let checked = 0, tests = 0, found = 0;
  const entries = [...groups.values()].map((lines) => {
    const visit = lines.find((l) => l.step === 'visit' && l.passed !== null);
    if (visit) { checked++; tests += visit.passed; }
    found += lines.reduce((n, l) => n + l.found, 0);
    return {
      repoSlug: lines[0]!.slug ?? null, repoName: lines[0]!.name ?? null, isSample: !!lines[0]!.isSample, message: lines.map((l) => l.message).join(' '),
      visitId: visit?.visitId ?? null, pullRequestUrl: lines.findLast((l) => l.url)?.url ?? null,
    };
  });
  return { nightOf, checked, tests, found, entries };
}

/** `cursor` is the oldest night the reader already has. */
export function getLedger(db: Db, cursor?: string): Ledger {
  const days = db.prepare('SELECT DISTINCT nightOf FROM agent_log WHERE nightOf < ? ORDER BY nightOf DESC LIMIT ?').pluck().all(cursor ?? '9999-12-31', NIGHTS + 1) as string[];
  const shown = days.slice(0, NIGHTS);
  return Ledger.parse({
    repos: projects(db, false), openSource: projects(db, true), held: heldBack(db), nights: shown.map((d) => night(db, d)), nextCursor: days.length > NIGHTS ? shown.at(-1) : null,
  });
}
