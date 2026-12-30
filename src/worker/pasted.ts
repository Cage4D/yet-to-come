import { PASTE, pasteIsOn } from '@/db/paste';
import type { Db } from '@/db';
import { type InstallMessage, InstallMessage as Message, type VisitOrder } from '@/shared/runner';
import type { VisitErrorCode, VisitEvent } from '@/shared/schema';
import { bundle } from './prepare';
import { CLEAN, GHOST_PREFIX, type Machines } from './sprites';
import { addEvent, recorder } from './visit';

/**
 * Before any of the project arrives: a user with no rights to run it as, and no way to ask Fly for anything.
 * Without that last part its code could keep the machine awake, and so costing money, if Home went down.
 */
const LOCK_DOWN = `set -e
if sprite-env connectors find github | grep -q '"match":"connected"'; then echo 'This copy can reach the GitHub connector' >&2; exit 1; fi
sudo -n useradd -m -s /bin/bash guest
sudo -n chmod 600 /.sprite/api.sock
sudo -n chown guest:guest /work
g() { sudo -n -u guest env -i PATH=/usr/bin:/bin:/.sprite/bin SPRITE_ENV_SOCKET=/.sprite/api.sock "$@"; }
if g sudo -n true 2>/dev/null || g sprite-env keep-awake status >/dev/null 2>&1 || g touch /opt/ytc/x 2>/dev/null; then echo 'The guest has rights it should not have' >&2; exit 1; fi`;

/** Asked as the project's own user, right before its tests. Fly answers a blocked plain request itself, with this header. Any other answer means the network is open. */
const CHECK_BLOCKED = `for u in https://github.com https://registry.npmjs.org https://1.1.1.1 http://example.com http://1.1.1.1; do
( got=$(sudo -n -u guest env -i PATH=/usr/bin:/bin curl -s -m 4 -o /dev/null -D - "$u")
if [ -n "$got" ] && ! grep -qi '^x-sprite-egress-error:' <<< "$got"; then echo "The network is still open: $u" >&2; exit 1; fi ) & p="$p $!"
done; for i in $p; do wait $i || exit 1; done`;

class Stopped extends Error { constructor(readonly code: VisitErrorCode, readonly why?: string) { super(code); } }
type Row = { githubUrl: string; runner: VisitOrder['runner']; futureDate: string; madeWay: number; repoId: string };
type Limits = { visitMs: number; graceMs: number; onEvent?: (e: VisitEvent) => void };

/** Someone chose a listed project and is waiting for this one to end. */
const someoneWaits = (db: Db) => db.prepare(`SELECT 1 FROM visit v JOIN repo r ON r.id = v.repoId WHERE v.status = 'queued' AND v."trigger" = 'judge' AND r.isPasted = 0`).get() !== undefined;

/** Back in line, with nothing kept from the first try. Event numbers carry on, so a page that's watching sees it start over. */
function putBack(db: Db, visitId: string, repoId: string) {
  db.transaction(() => {
    db.prepare(`UPDATE visit SET status = 'queued', madeWay = 1 WHERE id = ?`).run(visitId);
    const { seq } = addEvent(db, visitId, 'queued', { position: 1, again: true });
    db.prepare('DELETE FROM visit_event WHERE visitId = ? AND seq < ?').run(visitId, seq);
    db.prepare('DELETE FROM ghost_run WHERE visitId = ?').run(visitId);
    db.prepare('DELETE FROM visit_finding WHERE visitId = ?').run(visitId);
    db.prepare('DELETE FROM finding WHERE repoId = ?').run(repoId);
  }).immediate();
}

/** One visit to a project somebody pasted. Never on Template or Home: it's installed and run on a new copy of the clean machine, which is always deleted. */
export async function runPasted(db: Db, machines: Machines, visitId: string, { visitMs, graceMs, onEvent }: Limits = PASTE): Promise<string | null> {
  const row = db.prepare(`SELECT r.id AS repoId, r.githubUrl, r.runner, v.futureDate, v.madeWay FROM visit v JOIN repo r ON r.id = v.repoId WHERE v.id = ?`).get(visitId) as Row;
  const save = recorder(db, visitId, onEvent), ghost = GHOST_PREFIX + visitId, began = Date.now();
  let reason: string | null = null, copied = false, again = false, waitingSince = 0, end = Infinity;
  const stop = new AbortController(), { signal } = stop;
  const watch = setInterval(() => {
    if (save.over) return;
    waitingSince = someoneWaits(db) ? waitingSince || Date.now() : 0;
    if (Date.now() > end) stop.abort(new Stopped('timed_out'));
    else if (!pasteIsOn(db)) stop.abort(new Stopped('unavailable'));
    else if (waitingSince && Date.now() - waitingSince >= graceMs) stop.abort(new Stopped('made_way'));
  }, 250);
  const stopped = new Promise<never>((_, reject) => signal.addEventListener('abort', () => reject(signal.reason), { once: true }));
  stopped.catch(() => {});
  /** Every step ends when time is up, even one that has stopped answering. */
  const during = <T>(job: Promise<T>) => { job.catch(() => {}); return Promise.race([job, stopped]); };
  const run = (argv: string[], onLine?: (line: string) => void) => during(machines.run(ghost, argv, { ms: visitMs + 10_000, signal, most: 12_000_000, onLine }));
  const left = () => Math.max(1000, end - Date.now());

  db.prepare(`UPDATE visit SET status = 'forking', startedAt = ? WHERE id = ?`).run(new Date().toISOString(), visitId);
  try {
    if (!pasteIsOn(db)) throw new Stopped('unavailable');
    if ((await machines.ghosts()).length) throw new Error('Another Ghost exists. There is never more than one.');
    const [installer, runner] = await Promise.all([bundle('src/ghost/install-guest.ts'), bundle('src/ghost/run-visit.ts')]);
    await machines.fork(CLEAN, ghost);
    copied = true;
    const ready = Date.now();
    end = ready + visitMs;
    save.event('forked', { ms: ready - began });

    await run(['bash', '-lc', LOCK_DOWN]);
    await during(Promise.all([machines.put(ghost, '/opt/ytc/install-guest.mjs', installer), machines.put(ghost, '/opt/ytc/run-visit.mjs', runner)]));
    await during(machines.network(ghost, true));
    let done: Extract<InstallMessage, { type: 'ready' }> | null = null;
    let gaveUp: Stopped | null = null;
    await run(['node', '/opt/ytc/install-guest.mjs', JSON.stringify({ githubUrl: row.githubUrl, ms: left() - 5000 })], (line) => {
      if (signal.aborted) return; // it may still be printing while it's being stopped
      let json: unknown;
      try { json = JSON.parse(line); } catch { return; }
      const m = Message.safeParse(json);
      if (!m.success) return;
      if (m.data.type === 'step') save.event('install_step', { step: m.data.step });
      else if (m.data.type === 'ready') done = m.data;
      else gaveUp = new Stopped(m.data.code, m.data.reason);
    });
    if (gaveUp) throw gaveUp;
    if (!done) throw new Error('The install ended without an answer');
    const { presentCommit, past } = done as Extract<InstallMessage, { type: 'ready' }>;

    save.event('install_step', { step: 'block' });
    await during(machines.network(ghost, false));
    await run(['bash', '-lc', CHECK_BLOCKED]);
    db.prepare('UPDATE visit SET "commit" = ? WHERE id = ?').run(presentCommit, visitId);
    db.prepare('UPDATE repo SET presentCommit = ?, pastRef = ?, pastRule = ? WHERE id = ?').run(presentCommit, past?.ref ?? null, past?.rule ?? null, row.repoId);
    save.event('installed', { ms: Date.now() - ready });

    const order: VisitOrder = { runner: row.runner, futureDate: row.futureDate, past: past && '/work/past', present: '/work/present', ghostSeconds: 60, stranger: { ms: left() - 5000 } };
    await run(['node', '/opt/ytc/run-visit.mjs', JSON.stringify(order)], (l) => { if (!signal.aborted) reason = save.line(l) ?? reason; });
    if (!save.over) reason = 'The Ghost stopped without a verdict';
  } catch (error) {
    if (!save.over) {
      reason = (error as Error).message;
      if (error instanceof Stopped && error.code === 'made_way' && !row.madeWay) again = true;
      else if (error instanceof Stopped) save.fail(error.code, error.why);
      else save.fail(/\b402\b|credit|spend/i.test(reason) ? 'unavailable' : !copied ? 'fork_failed' : 'failed');
    }
  } finally {
    clearInterval(watch);
    if (!again) save.fail('failed'); // does nothing if the visit already ended
    try { await machines.remove(ghost); } finally {
      db.prepare('UPDATE visit SET ghostMs = coalesce(ghostMs, 0) + ? WHERE id = ?').run(Date.now() - began, visitId);
    }
    if (again) putBack(db, visitId, row.repoId);
  }
  return reason;
}
