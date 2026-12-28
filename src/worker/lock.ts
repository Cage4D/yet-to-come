import { randomUUID } from 'node:crypto';
import type { Db } from '@/db';

const HOLD_MS = 30_000;
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Runs one job while no other job can. Returns undefined, without running it, if the lock isn't free within `patience`. */
export async function withLock<T>(db: Db, job: () => Promise<T>, patience = 0): Promise<{ value: T } | undefined> {
  const me = randomUUID(), giveUp = Date.now() + patience;
  const take = db.prepare(`
    INSERT INTO job_lock VALUES (1, @me, @until) ON CONFLICT (id) DO UPDATE SET holder = @me, until = @until
    WHERE holder = @me OR until < @now`);
  const hold = () => take.run({ me, now: Date.now(), until: Date.now() + HOLD_MS }).changes === 1;
  while (!hold()) {
    if (Date.now() >= giveUp) return undefined;
    await wait(500);
  }
  const renew = setInterval(hold, HOLD_MS / 3);
  try {
    return { value: await job() };
  } finally {
    clearInterval(renew);
    db.prepare('DELETE FROM job_lock WHERE holder = ?').run(me);
  }
}
