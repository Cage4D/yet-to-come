import { siteDb } from '@/db/site';
import { getVisit } from '@/db/visits';
import { answer, data, visitNotFound } from '../../reply';

export const dynamic = 'force-dynamic';
export const GET = (_: Request, { params }: { params: Promise<{ id: string }> }) => answer(async () => {
  const visit = getVisit(siteDb(), (await params).id);
  return visit ? data(visit) : visitNotFound();
});
