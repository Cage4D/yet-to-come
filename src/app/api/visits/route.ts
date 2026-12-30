import { siteDb } from '@/db/site';
import { listRepos, requestVisit } from '@/db/visits';
import { listed, mayLook, requestPaste } from '@/db/paste';
import { readLink } from '@/paste/link';
import { look } from '@/paste/look';
import { CreateVisitRequest } from '@/shared/schema';
import { answer, data, refuse } from '../reply';
import { workerAwake } from '../worker-awake';

export const dynamic = 'force-dynamic';

/** Fly sets the first. The last forwarded address is the one our own proxy saw; earlier ones can be made up. */
const addressOf = (h: Headers) => h.get('fly-client-ip') ?? h.get('x-forwarded-for')?.split(',').at(-1)?.trim() ?? 'unknown';

type Made = ReturnType<typeof requestVisit>;
/** A pasted link. One that's already on our list is simply that project, prepared and first in line. */
async function paste(link: string, address: string): Promise<Made> {
  const db = siteDb(), project = readLink(link);
  const no = (message: string, action = 'Paste a link like github.com/owner/project.') => ({ status: 422, code: 'link_refused' as const, message, action });
  if (!project) return no("That isn't a link to a GitHub project.");
  const slug = listed(db, project);
  if (slug) return requestVisit(db, slug, address);
  const refused = mayLook(db, address);
  if (refused) return refused;
  const found = await look(project);
  if ('refused' in found) return no(found.refused, found.busy ? 'Try again in a few minutes.' : 'Try another project, or choose one from the list.');
  const same = listed(db, found); // it moved, and we know its new name
  return same ? requestVisit(db, same, address) : requestPaste(db, found, address);
}

export const POST = (request: Request) => answer(async () => {
  const bad = () => refuse(400, { code: 'bad_request', message: "We couldn't read that request.", action: 'Choose a project and try again.' });
  // Asking for JSON also stops other websites from starting visits with a plain form.
  if (!request.headers.get('content-type')?.startsWith('application/json') || Number(request.headers.get('content-length') ?? 0) > 1000) return bad();
  const body = CreateVisitRequest.safeParse(await request.json().catch(() => null));
  if (!body.success) return bad();

  const db = siteDb();
  if (!(await workerAwake(db))) {
    const latestVisitId = listRepos(db).find((r) => 'repoSlug' in body.data && r.slug === body.data.repoSlug)?.lastVisit?.id;
    return refuse(503, { code: 'unavailable', message: "Live visits aren't running right now.", action: 'See the last visit.', latestVisitId });
  }
  const from = addressOf(request.headers), made = 'githubLink' in body.data ? await paste(body.data.githubLink, from) : requestVisit(db, body.data.repoSlug, from);
  if ('visitId' in made) return data(made, 202);
  const { status, ...error } = made;
  return refuse(status, error);
});
