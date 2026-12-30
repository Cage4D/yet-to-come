import type { Db } from '@/db';
import { addEvent, insertVisit, newId } from '@/db/visits';
import { type Proof, readSetup, type RunnerMessage, RunnerMessage as Message, type VisitOrder } from '@/shared/runner';
import type { LogLine, VisitErrorCode, VisitEvent } from '@/shared/schema';
import { GHOST_PREFIX, type Machines } from './sprites';

export { addEvent };
const now = () => new Date().toISOString();
type Trigger = 'judge' | 'nightly' | 'fix_check';
type RepoRow = { id: string; slug: string; runner: VisitOrder['runner']; checkpointId: string | null; presentCommit: string | null; setup: string | null };

export function createVisit(db: Db, slug: string, trigger: Trigger): string {
  const repo = db.prepare('SELECT id, checkpointId, presentCommit FROM repo WHERE slug = ?').get(slug) as RepoRow | undefined;
  if (!repo) throw new Error(`There is no project called ${slug}`);
  if (!repo.checkpointId) throw new Error(`${slug} isn't ready. Run "pnpm ytc prepare ${slug}" first.`);
  return insertVisit(db, { id: repo.id, presentCommit: repo.presentCommit! }, trigger);
}

/** Ends a visit that hasn't ended. */
export function failVisit(db: Db, id: string, code: VisitErrorCode, why: string | null = null): VisitEvent | null {
  return db.transaction(() => {
    const { changes } = db.prepare(`UPDATE visit SET status = 'failed', errorCode = ?, why = ?, finishedAt = ? WHERE id = ? AND status NOT IN ('done', 'failed')`).run(code, why, now(), id);
    return changes ? addEvent(db, id, 'failed', { code }) : null;
  }).immediate();
}

/** Turns what the Ghost says into saved rows and events. Kept apart from the Sprite so it can be tested alone. */
export function recorder(db: Db, visitId: string, onEvent: (event: VisitEvent) => void = () => {}) {
  const visit = db.prepare('SELECT repoId, "trigger" FROM visit WHERE id = ?').get(visitId) as { repoId: string; trigger: Trigger };
  const isPasted = db.prepare('SELECT isPasted FROM repo WHERE id = ?').pluck().get(visit.repoId) === 1;
  const logs: Record<string, LogLine[]> = {};
  const found: string[] = [];
  let over = false;

  const event = (type: VisitEvent['type'], payload: unknown) => onEvent(addEvent(db, visitId, type, payload));
  const status = (value: string) => db.prepare('UPDATE visit SET status = ? WHERE id = ?').run(value, visitId);
  const fail = (code: VisitErrorCode, why?: string) => {
    if (over) return;
    over = true;
    const made = failVisit(db, visitId, code, why);
    if (made) onEvent(made);
  };

  const handle = (m: RunnerMessage) => {
    switch (m.type) {
      case 'ghost_started': status(m.ghost); event(m.type, { ghost: m.ghost, clockDate: m.clockDate }); break;
      case 'log': (logs[m.ghost] ??= []).push({ text: m.line, failed: m.failed }); event(m.type, { ghost: m.ghost, line: m.line, failed: m.failed }); break;
      case 'ghost_finished': {
        const id = newId();
        db.prepare('INSERT INTO ghost_run VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)')
          .run(id, visitId, m.ghost, m.clockDate, m.passed, m.failed, m.skipped, m.durationMs, JSON.stringify((logs[m.ghost] ?? []).slice(-200)));
        const put = db.prepare('INSERT INTO test_result VALUES (?, ?, ?, ?, ?, ?)');
        for (const t of m.tests) put.run(id, t.id, t.status, t.message, t.file, t.line);
        event(m.type, { ghost: m.ghost, passed: m.passed, failed: m.failed, skipped: m.skipped });
        break;
      }
      case 'difference': status('dating'); event(m.type, { testId: m.testId, message: m.message }); break;
      case 'dating': event(m.type, { triedDate: m.triedDate, passed: m.passed }); break;
      case 'finding': {
        if (visit.trigger === 'fix_check') break; // a fix's proof isn't news about the project
        const row = { ...m, id: newId(), repoId: visit.repoId, at: now() };
        found.push(db.prepare(`
          INSERT INTO finding (id, repoId, kind, "key", title, breaksOn, file, line, code, lineRule, message, state, firstSeenAt, lastSeenAt)
          VALUES (@id, @repoId, 'seen', @testId, @title, @breaksOn, @file, @line, @code, @lineRule, @message, 'new', @at, @at)
          ON CONFLICT (repoId, kind, "key") DO UPDATE SET title = excluded.title, breaksOn = excluded.breaksOn, file = excluded.file, line = excluded.line,
            code = excluded.code, lineRule = excluded.lineRule, message = excluded.message, state = 'open', lastSeenAt = excluded.lastSeenAt
          RETURNING id`).pluck().get(row) as string);
        db.prepare(`INSERT INTO visit_finding VALUES (@visitId, @findingId, @place, @title, @message, @breaksOn, @file, @line, @code, @lineRule)`)
          .run({ ...m, visitId, findingId: found.at(-1), place: found.length - 1 });
        break;
      }
      case 'verdict':
        over = true;
        if (visit.trigger !== 'fix_check' && m.verdict !== 'baseline_failing') {
          const still = new Set(found);
          for (const id of db.prepare(`SELECT id FROM finding WHERE repoId = ? AND kind = 'seen' AND state <> 'gone'`).pluck().all(visit.repoId) as string[])
            if (!still.has(id)) db.prepare(`UPDATE finding SET state = 'gone' WHERE id = ?`).run(id);
        }
        db.prepare(`UPDATE visit SET status = 'done', verdict = ?, finishedAt = ? WHERE id = ?`).run(m.verdict, now(), visitId);
        event(m.type, { verdict: m.verdict, findingId: found[0] ?? null }); // the runner sends the earliest first
        break;
      case 'failed': fail(m.code, isPasted ? m.reason : undefined); break;
    }
  };

  return {
    event, status, fail,
    get over() { return over; },
    /** A line that isn't one of ours is dropped, because repo code can print too. Returns the reason when the runner gave up. */
    line(raw: string): string | null {
      if (over) return null;
      let json: unknown;
      try { json = JSON.parse(raw); } catch { return null; }
      const m = Message.safeParse(json);
      if (!m.success) return null;
      db.transaction(() => handle(m.data)).immediate(); // the site writes too, so take the turn before reading
      return m.data.type === 'failed' ? m.data.reason : null;
    },
  };
}

/** One visit on one Ghost, which is deleted whatever happens. A patch changes today's code on that Ghost only. Returns the reason if it failed. */
export async function runVisit(db: Db, sprites: Machines, visitId: string, onEvent?: (event: VisitEvent) => void, fix?: { patch: string } & Proof): Promise<string | null> {
  const { futureDate, ...repo } = db.prepare(`
    SELECT r.id, r.slug, r.runner, r.checkpointId, r.setup, v.futureDate FROM visit v JOIN repo r ON r.id = v.repoId WHERE v.id = ?`).get(visitId) as RepoRow & { futureDate: string };
  const save = recorder(db, visitId, onEvent);
  const ghost = GHOST_PREFIX + visitId;
  let reason: string | null = null, copied = false;
  db.prepare(`UPDATE visit SET status = 'forking', startedAt = ? WHERE id = ?`).run(now(), visitId);
  try {
    if ((await sprites.ghosts()).length) throw new Error('Another Ghost exists. There is never more than one.');
    const started = Date.now();
    await sprites.fork(repo.checkpointId!, ghost);
    copied = true;
    save.event('forked', { ms: Date.now() - started });
    if (fix) {
      await sprites.put(ghost, '/opt/ytc/fix.patch', fix.patch);
      await sprites.run(ghost, ['git', '-C', '/work/present', 'apply', '--whitespace=nowarn', '/opt/ytc/fix.patch'], { ms: 30_000 });
    }
    const { folders, files } = readSetup(repo.setup);
    const order: VisitOrder = { folders, files, runner: repo.runner, futureDate, past: '/work/past', present: '/work/present', proof: fix && { testId: fix.testId, days: fix.days } };
    await sprites.run(ghost, ['node', '/opt/ytc/run-visit.mjs', JSON.stringify(order)], { ms: 360_000, onLine: (l) => { reason = save.line(l) ?? reason; } });
    if (!save.over) reason = 'The Ghost stopped without a verdict';
  } catch (error) {
    reason = (error as Error).message;
    save.fail(/\b402\b|credit|spend/i.test(reason) ? 'unavailable' : !copied ? 'fork_failed' : /stopped after/.test(reason) ? 'timed_out' : 'failed');
  } finally {
    save.fail('failed'); // does nothing if the visit already ended
    await sprites.remove(ghost);
  }
  return reason;
}
