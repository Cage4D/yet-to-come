import { siteDb } from '@/db/site';
import { listRepos, requestVisit } from '@/db/visits';
import { CreateVisitRequest } from '@/shared/schema';
import { answer, data, refuse } from '../reply';
import { workerAwake } from '../worker-awake';

export const dynamic = 'force-dynamic';

/** Fly sets the first. The last forwarded address is the one our own proxy saw; earlier ones can be made up. */
const addressOf = (h: Headers) => h.get('fly-client-ip') ?? h.get('x-forwarded-for')?.split(',').at(-1)?.trim() ?? 'unknown';

export const POST = (request: Request) => answer(async () => {
  const bad = () => refuse(400, { code: 'bad_request', message: "We couldn't read that request.", action: 'Choose a project and try again.' });
  // Asking for JSON also stops other websites from starting visits with a plain form.
  if (!request.headers.get('content-type')?.startsWith('application/json') || Number(request.headers.get('content-length') ?? 0) > 1000) return bad();
  const body = CreateVisitRequest.safeParse(await request.json().catch(() => null));
  if (!body.success) return bad();

  const db = siteDb();
  if (!(await workerAwake(db))) {
    const latestVisitId = listRepos(db).find((r) => r.slug === body.data.repoSlug)?.lastVisit?.id;
    return refuse(503, { code: 'unavailable', message: "Live visits aren't running right now.", action: 'See the last visit.', latestVisitId });
  }
  const made = requestVisit(db, body.data.repoSlug, addressOf(request.headers));
  if ('visitId' in made) return data(made, 202);
  const { status, ...error } = made;
  return refuse(status, error);
});
