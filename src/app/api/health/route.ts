import { siteDb } from '@/db/site';
import { lastVisitAt } from '@/db/visits';
import { answer, data } from '../reply';
import { workerAwake } from '../worker-awake';

export const dynamic = 'force-dynamic';
export const GET = () => answer(async () => {
  const db = siteDb(), worker = await workerAwake(db);
  return data({ ok: worker, worker, lastVisitAt: lastVisitAt(db) }, worker ? 200 : 503);
});
