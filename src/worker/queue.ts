import { execFile } from 'node:child_process';
import type { Db } from '@/db';
import { ahead, workerSeen } from '@/db/visits';
import { withLock } from './lock';
import { runPasted } from './pasted';
import type { Machines } from './sprites';
import { addEvent, failVisit, runVisit } from './visit';

/** Only while holding the lock: nothing else can be running, so anything that looks like it is was cut off. */
export async function tidy(db: Db, machines: Machines) {
  const cutOff = db.prepare(`SELECT id FROM visit WHERE status IN ('forking', 'past', 'present', 'future', 'dating')`).pluck().all() as string[];
  for (const id of cutOff) failVisit(db, id, 'worker_restarted');
  for (const ghost of await machines.ghosts()) await machines.remove(ghost);
}

/** Tells everyone still waiting where they are now. */
function movePlaces(db: Db) {
  for (const id of db.prepare(`SELECT id FROM visit WHERE status = 'queued' AND "trigger" = 'judge'`).pluck().all() as string[]) {
    const position = ahead(db, id);
    const last = db.prepare(`SELECT payload FROM visit_event WHERE visitId = ? AND type = 'queued' ORDER BY seq DESC LIMIT 1`).pluck().get(id) as string | undefined;
    const was = last ? JSON.parse(last) as { position: number; again?: boolean } : null;
    if (was?.position !== position) addEvent(db, id, 'queued', { position, again: was?.again ?? false });
  }
}

/** Listed projects first, then pasted ones. */
export const nextInLine = (db: Db) => db.prepare(`
  SELECT v.id FROM visit v JOIN repo r ON r.id = v.repoId WHERE v.status = 'queued' AND v."trigger" = 'judge' ORDER BY r.isPasted, v.rowid LIMIT 1`).pluck().get() as string | undefined;

export const visitorsLeft = (db: Db) => db.prepare(`SELECT count(*) FROM visit WHERE "trigger" = 'judge' AND status NOT IN ('done', 'failed')`).pluck().get() as number > 0;

/** Lets everyone in line go first, for up to `most` ms. Without this, a job that takes the lock again at once would keep them waiting. */
export async function letVisitorsGo(db: Db, most = 120_000) {
  for (const end = Date.now() + most; nextInLine(db) && workerSeen(db) && Date.now() < end;) await new Promise((r) => setTimeout(r, 250));
}

/** Runs the next waiting visit, if there is one and no other job is running. */
export async function step(db: Db, machines: Machines, tell: (line: string) => void = () => {}): Promise<boolean> {
  if (!nextInLine(db)) return false;
  const ran = await withLock(db, async () => {
    const id = nextInLine(db);
    if (!id) return;
    try {
      await tidy(db, machines);
      tell(`Visit ${id} started`);
      const isPasted = db.prepare('SELECT r.isPasted FROM visit v JOIN repo r ON r.id = v.repoId WHERE v.id = ?').pluck().get(id);
      const reason = await (isPasted ? runPasted : runVisit)(db, machines, id);
      tell(`Visit ${id} ${reason ? `failed: ${reason}` : 'finished'}`);
    } catch (error) {
      tell(`Visit ${id}: ${(error as Error).message}`);
      failVisit(db, id, 'fork_failed'); // does nothing if it already ended
    }
    movePlaces(db);
  });
  return ran !== undefined;
}

export const heartbeat = (db: Db) => db.prepare('INSERT INTO worker VALUES (1, @t) ON CONFLICT (id) DO UPDATE SET seenAt = @t').run({ t: Date.now() });

/** A running service doesn't keep a Sprite awake, so ask for it while there's work. Does nothing off Fly. */
export const keepAwake = (...args: string[]) => execFile('sprite-env', ['keep-awake', ...args], () => {});

export async function work(db: Db, machines: Machines, { live, tell, stopped }: { live: boolean; tell: (line: string) => void; stopped: () => boolean }) {
  heartbeat(db);
  const beat = setInterval(() => heartbeat(db), 5000);
  await withLock(db, () => tidy(db, machines), 40_000).catch((error: Error) => tell(`Couldn't tidy up: ${error.message}`));
  tell('Ready');
  while (!stopped()) {
    if (nextInLine(db)) {
      if (live) keepAwake('--for', '15m');
      const renew = setInterval(() => live && keepAwake('--for', '15m'), 600_000);
      try { await step(db, machines, tell); } finally { clearInterval(renew); }
      if (live && !nextInLine(db)) keepAwake('--for', '1m'); // time for the reader to press the last button
    }
    await new Promise((r) => setTimeout(r, 300));
  }
  clearInterval(beat);
}
