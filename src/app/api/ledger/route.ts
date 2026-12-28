import { z } from 'zod';
import { getLedger } from '@/db/ledger';
import { siteDb } from '@/db/site';
import { answer, data, refuse } from '../reply';

export const dynamic = 'force-dynamic';
export const GET = (request: Request) => answer(() => {
  const cursor = z.iso.date().optional().safeParse(new URL(request.url).searchParams.get('cursor') ?? undefined);
  if (!cursor.success) return refuse(400, { code: 'bad_request', message: "We don't know that date.", action: 'Open the ledger again.' });
  return data(getLedger(siteDb(), cursor.data));
});
