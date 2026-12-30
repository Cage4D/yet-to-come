import type { ApiError } from '@/shared/schema';
import type { Project } from '@/paste/link';
import type { Found } from '@/paste/look';
import type { Db } from './index';
import { addEvent, ahead, hashVisitor, insertVisit, newId } from './visits';

/** The rules for pasted projects. All of them are lower than for the listed ones. */
export const PASTE = { visitMs: 180_000, graceMs: 60_000, monthMs: 3_600_000, perVisitor: 2, perDay: 10, waiting: 2, looksPerVisitor: 10, looksPerHour: 25 };
type Refusal = ApiError['error'] & { status: number };

export const pasteIsOn = (db: Db) => db.prepare(`SELECT value FROM setting WHERE name = 'paste'`).pluck().get() === 'on';
export const setPaste = (db: Db, on: boolean) => db.prepare(`INSERT INTO setting VALUES ('paste', @v) ON CONFLICT (name) DO UPDATE SET value = @v`).run({ v: on ? 'on' : 'off' });

/** Time used this month. A visit that was cut off counts in full, because we can't know. */
export const usedMs = (db: Db, month = new Date().toISOString().slice(0, 7)) => db.prepare(`
  SELECT coalesce(sum(CASE WHEN v.startedAt IS NULL AND v.ghostMs IS NULL THEN 0 ELSE coalesce(v.ghostMs, ${PASTE.visitMs}) END), 0)
  FROM visit v JOIN repo r ON r.id = v.repoId WHERE r.isPasted = 1 AND v.createdAt >= ?`).pluck().get(`${month}-01`) as number;

const off = (): Refusal => ({ status: 503, code: 'paste_off', message: "Pasting a link isn't available right now.", action: 'Choose a project from the list.' });
const full = (message: string): Refusal => ({ status: 429, code: 'paste_limit', message, action: 'You can still choose a project from the list.' });
const ago = (ms: number) => new Date(Date.now() - ms).toISOString();

function limits(db: Db, who: string): Refusal | null {
  const count = (sql: string, ...args: unknown[]) => db.prepare(`SELECT count(*) FROM visit v JOIN repo r ON r.id = v.repoId WHERE r.isPasted = 1 AND ${sql}`).pluck().get(...args) as number;
  if (count('v.visitorHash = ?', who) >= PASTE.perVisitor) return full(`You can paste ${PASTE.perVisitor} projects a day, and you've used them.`);
  const unfinished = count(`v.status NOT IN ('done', 'failed')`);
  if (unfinished >= PASTE.waiting) return full('Other pasted projects are still waiting. Try again in a few minutes.');
  if (count('v.createdAt > ?', ago(86_400_000)) >= PASTE.perDay || usedMs(db) + PASTE.visitMs * (unfinished + 1) > PASTE.monthMs) return full("That's all the pasted projects for now.");
  return null;
}

/** Before we ask GitHub anything. Counts the look, so nobody can use up what GitHub lets us ask. */
export function mayLook(db: Db, address: string): Refusal | null {
  return db.transaction(() => {
    if (!pasteIsOn(db)) return off();
    const who = hashVisitor(db, address);
    db.prepare('DELETE FROM paste_try WHERE createdAt < ?').run(ago(3_600_000));
    const tries = (sql = '1 = 1', ...args: unknown[]) => db.prepare(`SELECT count(*) FROM paste_try WHERE ${sql}`).pluck().get(...args) as number;
    if (tries('visitorHash = ?', who) >= PASTE.looksPerVisitor || tries() >= PASTE.looksPerHour) return full("That's a lot of links for one hour. Try again later.");
    const no = limits(db, who);
    if (!no) db.prepare('INSERT INTO paste_try VALUES (?, ?)').run(who, new Date().toISOString());
    return no;
  }).immediate();
}

/** A link to a project that's already on our list. */
export const listed = (db: Db, { owner, name }: Project) =>
  db.prepare('SELECT slug FROM repo WHERE lower(githubUrl) = lower(?) AND isPublic = 1 AND isHeld = 0 AND checkpointId IS NOT NULL').pluck().get(`https://github.com/${owner}/${name}`) as string | undefined;

export function requestPaste(db: Db, { owner, name, runner }: Found, address: string): { visitId: string; position: number } | Refusal {
  return db.transaction((): { visitId: string; position: number } | Refusal => {
    if (!pasteIsOn(db)) return off();
    const who = hashVisitor(db, address), githubUrl = `https://github.com/${owner}/${name}`;
    const mine = db.prepare(`SELECT v.id FROM visit v JOIN repo r ON r.id = v.repoId WHERE r.isPasted = 1 AND r.githubUrl = ? AND v.visitorHash = ? AND v.status NOT IN ('done', 'failed')`).pluck().get(githubUrl, who) as string | undefined;
    if (mine) return { visitId: mine, position: ahead(db, mine) };
    const no = limits(db, who);
    if (no) return no;
    const id = `pasted-${newId()}`;
    db.prepare(`INSERT INTO repo (id, slug, name, githubUrl, language, runner, isPasted) VALUES (@id, @id, @name, @githubUrl, 'node', @runner, 1)`).run({ id, name: `${owner}/${name}`, githubUrl, runner });
    const visitId = insertVisit(db, { id, presentCommit: '' }, 'judge', who), position = ahead(db, visitId);
    addEvent(db, visitId, 'queued', { position });
    return { visitId, position };
  }).immediate();
}
