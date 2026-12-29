import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import type { Db } from '@/db';
import { newId } from '@/db/visits';
import type { Drafter } from '@/fix/agent';
import { proveFix } from '@/fix/fix';
import type { GitHub } from '@/fix/github';
import { formatDay } from '@/shared/dates';
import type { VisitEvent } from '@/shared/schema';
import { visitWords } from '@/shared/words';
import { withLock } from './lock';
import { tidy, letVisitorsGo } from './queue';
import type { Machines } from './sprites';
import { createVisit, runVisit } from './visit';

type Step = 'look' | 'visit' | 'remember' | 'fix' | 'prove' | 'open';
type Repo = { id: string; slug: string; githubUrl: string; checkpointId: string | null; presentCommit: string | null };
type Found = { id: string; key: string; title: string; breaksOn: string | null; state: string };
export const tonight = () => new Date().toISOString().slice(0, 10);

/** One line in the agent's log, written as the thing happens. The Ledger shows these and nothing else. */
export function note(db: Db, nightOf: string, repoId: string | null, step: Step, message: string, more: { visitId?: string; url?: string; found?: number } = {}) {
  db.prepare('INSERT INTO agent_log (id, nightOf, repoId, step, message, createdAt, visitId, url, found) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)')
    .run(newId(), nightOf, repoId, step, message, new Date().toISOString(), more.visitId ?? null, more.url ?? null, more.found ?? 0);
}

/** The newest commit, through the GitHub connector where it may read the project, and otherwise from its public address. Runs none of its code. */
export async function newestCommit(githubUrl: string, github: GitHub | null): Promise<string> {
  const name = new URL(githubUrl).pathname.slice(1);
  const sha = await github?.call('GET', `/repos/${name}/commits/HEAD`).then((c) => c.sha as string, () => null)
    ?? (await promisify(execFile)('git', ['ls-remote', githubUrl, 'HEAD'], { timeout: 30_000, env: { ...process.env, GIT_TERMINAL_PROMPT: '0' } })).stdout.split(/\s/)[0]!;
  if (!/^[\da-f]{40}$/.test(sha)) throw new Error(`No commit found for ${name}`);
  return sha;
}

type Options = {
  db: Db; machines: Machines; github: GitHub | null; draft: Drafter; prepare: (slug: string) => Promise<{ presentCommit: string }>;
  tell: (line: string) => void; onEvent?: (e: VisitEvent) => void; secrets?: string[]; newest?: typeof newestCommit; patience?: number;
};

const named = (list: Found[]) => `“${list[0]!.title}”${list.length > 1 ? ` and ${list.length - 1} more` : ''}`;
const when = (f: Found) => (f.breaksOn ? `on ${formatDay(f.breaksOn)}` : 'by next Christmas');

async function one(repo: Repo, night: string, o: Options) {
  const { db, machines, tell } = o;
  const say = (step: Step, message: string, more?: Parameters<typeof note>[5]) => { note(db, night, repo.id, step, message, more); tell(`${repo.slug}: ${message}`); };
  const seen = () => db.prepare(`SELECT id, "key", title, breaksOn, state FROM finding WHERE repoId = ? AND kind = 'seen' AND state <> 'gone' ORDER BY coalesce(breaksOn, '9'), rowid`).all(repo.id) as Found[];

  // 1. Look
  let commit: string | null = null;
  try { commit = await (o.newest ?? newestCommit)(repo.githubUrl, o.github); } catch (error) { tell(`${repo.slug}: ${(error as Error).message}`); }
  if (!commit && !repo.checkpointId) return say('look', "We couldn't reach it on GitHub.");
  if (!commit) say('look', "We couldn't reach it on GitHub, so we used our last copy.");
  else if (commit === repo.presentCommit && repo.checkpointId) say('look', 'No new commits.');
  else {
    const first = !repo.checkpointId;
    try {
      const { presentCommit } = await o.prepare(repo.slug);
      say('look', `${first ? 'First visit' : 'New commits'}, now at ${presentCommit.slice(0, 7)}.`);
    } catch (error) {
      tell(`${repo.slug}: ${(error as Error).message}`);
      return say('look', `${first ? '' : 'It has new commits, but '}${first ? 'We' : 'we'} couldn't install it, so its tests didn't run.`);
    }
  }

  // 2. Visit
  const before = seen(), visitId = createVisit(db, repo.slug, 'nightly');
  const reason = await runVisit(db, machines, visitId, o.onEvent);
  if (reason) { tell(`${repo.slug}: ${reason}`); return say('visit', "The visit stopped before it finished, so there's no result.", { visitId }); }
  const v = db.prepare(`
    SELECT v.verdict, v.futureDate, coalesce(g.passed, 0) AS passedToday, coalesce(g.failed, 0) AS failedToday, (SELECT count(*) FROM test_result t WHERE t.ghostRunId = g.id AND t.status = 'failed' AND t.testId = t.file) AS filesNotRun,
      (SELECT count(*) FROM visit_finding WHERE visitId = v.id) AS broken
    FROM visit v LEFT JOIN ghost_run g ON g.visitId = v.id AND g.ghost = 'present' WHERE v.id = ?`).get(visitId) as Parameters<typeof visitWords>[0];
  say('visit', visitWords(v), { visitId });
  if (v.verdict === 'baseline_failing') return;

  // 3. Remember
  const after = seen(), had = new Set(before.map((f) => f.id)), has = new Set(after.map((f) => f.id));
  const fresh = after.filter((f) => !had.has(f.id)), still = after.filter((f) => had.has(f.id)), gone = before.filter((f) => !has.has(f.id));
  const parts = [
    fresh.length ? `New: ${named(fresh)} ${fresh.length > 1 ? 'fail' : 'fails'} from ${fresh[0]!.breaksOn ? formatDay(fresh[0]!.breaksOn) : 'some day before next Christmas'}.` : '',
    still.length ? `Still there: ${named(still)}, ${when(still[0]!)}.` : '',
    gone.length ? `Gone: ${named(gone)}.` : '',
  ].filter(Boolean);
  say('remember', parts.join(' ') || 'Nothing new.', { visitId, found: fresh.length });

  // 4 and 5. Fix and prove. At most one change a night, and never a second while one waits to be read.
  const fixes = db.prepare(`SELECT x.findingId, x.status, x.pullRequestUrl FROM fix x JOIN finding f ON f.id = x.findingId WHERE f.repoId = ? AND f.state <> 'gone'`).all(repo.id) as { findingId: string; status: string; pullRequestUrl: string | null }[];
  const open = fixes.find((f) => f.status === 'open');
  if (open) say('open', 'Its fix is already open as a pull request.', { url: open.pullRequestUrl! });
  if (fixes.some((f) => f.status === 'proving')) return say('prove', 'A proven fix is waiting for Cage to read it.');
  if (after.every((f) => fixes.some((x) => x.findingId === f.id))) return;
  try {
    const id = await proveFix({ db, machines, slug: repo.slug, draft: o.draft, tell, onEvent: o.onEvent, secrets: o.secrets });
    const made = id && db.prepare('SELECT summary, proofVisitId FROM fix WHERE id = ?').get(id) as { summary: string; proofVisitId: string };
    if (!made) return say('fix', "Two tries at a fix weren't good enough, so it needs a person.");
    say('fix', `Claude Code wrote a fix. ${made.summary}`);
    say('prove', 'The fix passed on a fresh copy. It goes to GitHub once Cage has read it.', { visitId: made.proofVisitId });
  } catch (error) {
    tell(`${repo.slug}: ${(error as Error).message}`);
    say('fix', "We couldn't write a fix tonight. We'll try again tomorrow.");
  }
}

/** Every one of Cage's own projects in turn. Visitors go first between projects, so they wait for one at most. */
export async function nightly(o: Options): Promise<void> {
  const { db, machines, tell } = o, night = tonight();
  if (!o.github) note(db, night, null, 'look', "GitHub isn't connected, so no pull request can be opened.");
  const repos = db.prepare('SELECT id, slug, githubUrl, checkpointId, presentCommit FROM repo WHERE nightly = 1 AND isOpenSource = 0 ORDER BY isFeatured DESC, rowid').all() as Repo[];
  const at = () => new Date().toISOString(), began = at();
  const run = db.prepare('INSERT INTO night_run (nightOf, startedAt, seenAt, planned) VALUES (?, ?, ?, ?)').run(night, began, began, repos.length).lastInsertRowid;
  const beat = setInterval(() => db.prepare('UPDATE night_run SET seenAt = ? WHERE id = ?').run(at(), run), 5000);
  try {
    for (const repo of repos) await turn(repo);
    db.prepare('UPDATE night_run SET seenAt = ?, finishedAt = ? WHERE id = ?').run(at(), at(), run);
  } finally { clearInterval(beat); }

  async function turn(repo: Repo) {
    await letVisitorsGo(db);
    const ran = await withLock(db, async () => {
      try {
        await tidy(db, machines);
        await one(repo, night, o);
      } catch (error) {
        tell(`${repo.slug}: ${(error as Error).message}`);
        note(db, night, repo.id, 'visit', "Something went wrong on our side, so there's no result.");
      }
    }, o.patience ?? 600_000);
    if (!ran) { note(db, night, repo.id, 'look', 'Other visits were still running, so we left it for tomorrow.'); tell(`${repo.slug}: still busy`); }
  }
}
