import type { Db } from '@/db';
import { workerSeen } from '@/db/visits';

/** The Sprite may have just woken for this request, so give the worker a moment to say it's there. */
export async function workerAwake(db: Db): Promise<boolean> {
  for (let tries = 0; tries < 12; tries++) {
    if (workerSeen(db)) return true;
    await new Promise((r) => setTimeout(r, 500));
  }
  return false;
}
