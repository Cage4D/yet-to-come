import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { addDays } from '@/core/day';
import type { Db } from '@/db';
import { insertVisit, newId } from '@/db/visits';
import { formatDay } from '@/shared/dates';
import type { VisitEvent } from '@/shared/schema';
import type { Machines } from '@/worker/sprites';
import { runVisit } from '@/worker/visit';
import type { Broken, Drafter } from './agent';
import { type GitHub, openPullRequest } from './github';
import { checkPatch } from './patch';
import { applyPatch, clearOrders, diffOf, git, withSource } from './source';

const TRIES = 2;
/** The day it broke, then every 30 days for a year, so a fix can't just move the failure. */
export const proofDays = (from: string) => Array.from({ length: 13 }, (_, i) => addDays(from, i * 30));
type Repo = { id: string; slug: string; name: string; githubUrl: string; presentCommit: string; isSample: number; isOpenSource: number };
type Tell = (line: string) => void;
const repoOf = (db: Db, slug: string) => {
  const repo = db.prepare('SELECT id, slug, name, githubUrl, presentCommit, isSample, isOpenSource OR isPasted AS isOpenSource FROM repo WHERE slug = ?').get(slug) as Repo | undefined;
  if (!repo) throw new Error(`There is no project called ${slug}`);
  if (repo.isOpenSource) throw new Error(`${repo.name} isn't ours, so we report what we saw and never write a fix`);
  return repo;
};

/** What the latest visit saw, by test: did it pass today and with the later date? */
function results(db: Db, visitId: string) {
  const rows = db.prepare(`SELECT g.ghost, t.testId, t.status FROM test_result t JOIN ghost_run g ON g.id = t.ghostRunId WHERE g.visitId = ? AND g.ghost <> 'past'`).all(visitId) as { ghost: 'present' | 'future'; testId: string; status: string }[];
  const passed = { present: new Set<string>(), future: new Set<string>() };
  for (const r of rows) if (r.status === 'passed') passed[r.ghost].add(r.testId);
  return passed;
}

/** The fix holds if its test passes on both dates and nothing that used to pass has stopped. Returns what's wrong, or null. */
export function whatFailed(db: Db, before: string, after: string, key: string): string | null {
  const was = results(db, before), now = results(db, after);
  for (const [ghost, when] of [['present', 'today'], ['future', 'with the later date']] as const) {
    if (!now[ghost].has(key)) return `"${key}" does not pass ${when}`;
    const lost = [...was[ghost]].filter((id) => !now[ghost].has(id));
    if (lost.length) return `"${lost[0]}" used to pass ${when} and now does not`;
  }
  const tried = db.prepare(`SELECT payload FROM visit_event WHERE visitId = ? AND type = 'dating' ORDER BY seq`).pluck().all(after).map((p) => JSON.parse(p as string) as { triedDate: string; passed: boolean });
  if (!tried.length) throw new Error('The copy on Template is too old to prove a fix. Prepare the project again.');
  const bad = tried.filter((t) => !t.passed);
  if (bad.length) return `"${key}" still fails on ${bad.slice(0, 3).map((t) => formatDay(t.triedDate)).join(', ')}${bad.length > 3 ? ` and ${bad.length - 3} more of the days we tried` : ''}`;
  return null;
}

/** The agent's own first two sentences, whole. Anything after them is talk for a colleague, not for the page. */
export function plain(text: string): string {
  const said = [...new Intl.Segmenter('en', { granularity: 'sentence' }).segment(text.replace(/[`*_#]/g, '').replace(/\s+/g, ' ').trim())].map((s) => s.segment.trim()).slice(0, 2);
  while (said.length > 1 && said.join(' ').length > 300) said.pop();
  return said.join(' ').slice(0, 300);
}

type Options = { db: Db; machines: Machines; slug: string; draft: Drafter; tell: Tell; onEvent?: (e: VisitEvent) => void; secrets?: string[] };
/**
 * Writes the smallest fix for the earliest failure we saw and proves it on a fresh Ghost. At most two tries, then a person is needed.
 * The fix isn't on GitHub yet: see openFix.
 */
export async function proveFix({ db, machines, slug, draft, tell, onEvent, secrets }: Options): Promise<string | null> {
  const repo = repoOf(db, slug);
  // Only one job runs at a time, so an unfinished try was cut off.
  db.prepare(`DELETE FROM fix WHERE (status = 'drafting' OR (status = 'proving' AND proofVisitId IS NULL)) AND findingId IN (SELECT id FROM finding WHERE repoId = ?)`).run(repo.id);
  const seen = db.prepare(`SELECT v.id, v."commit", v.futureDate FROM visit v WHERE v.repoId = ? AND v.verdict = 'breaks' AND v."trigger" <> 'fix_check' AND v."commit" = ? ORDER BY v.finishedAt DESC LIMIT 1`).get(repo.id, repo.presentCommit) as { id: string; commit: string; futureDate: string } | undefined;
  const finding = seen && db.prepare(`
    SELECT f.id, f."key", vf.title, vf.message, vf.breaksOn, vf.file, vf.line, vf.code FROM visit_finding vf JOIN finding f ON f.id = vf.findingId
    WHERE vf.visitId = ? AND f.state <> 'gone' AND NOT EXISTS (SELECT 1 FROM fix WHERE findingId = f.id) ORDER BY vf.place LIMIT 1`).get(seen.id) as (Omit<Broken, 'futureDate'> & { id: string }) | undefined;
  if (!seen || !finding) { tell('There is nothing new to fix'); return null; }

  const id = newId();
  db.prepare(`INSERT INTO fix (id, findingId, status, attempts, writtenBy, createdAt) VALUES (?, ?, 'drafting', 0, 'agent', ?)`).run(id, finding.id, new Date().toISOString());
  const set = (change: Record<string, unknown>) => db.prepare(`UPDATE fix SET ${Object.keys(change).map((k) => `${k} = @${k}`).join(', ')} WHERE id = @id`).run({ ...change, id });
  let wrong: string | null = null;
  try {
    for (let attempt = 1; attempt <= TRIES; attempt++) {
      set({ status: 'drafting', attempts: attempt });
      tell(`Writing a fix for "${finding.title}", try ${attempt}`);
      const { diff, summary } = await withSource(repo.githubUrl, seen.commit, async (root) => {
        await clearOrders(root);
        const said = await draft(root, { ...finding, futureDate: seen.futureDate }, wrong);
        return { diff: await diffOf(root), summary: plain(said) };
      });
      const checked = checkPatch(diff, secrets);
      if ('refused' in checked) { wrong = checked.refused; tell(`Refused: ${wrong}. Claude said: ${summary}`); continue; }

      set({ status: 'proving', diff, summary });
      tell(`Changed ${checked.files.join(', ')}. Proving it on a fresh copy`);
      const proof = insertVisit(db, { id: repo.id, presentCommit: seen.commit }, 'fix_check');
      const reason = await runVisit(db, machines, proof, onEvent, { patch: diff, testId: finding.key, days: proofDays(finding.breaksOn ?? seen.futureDate) });
      wrong = reason ?? whatFailed(db, seen.id, proof, finding.key);
      if (!wrong) { set({ proofVisitId: proof }); tell('It holds on both dates'); return id; }
      tell(`Not good enough: ${wrong}`);
    }
  } catch (error) {
    // The agent or the network, not the fix. Leave no half-made row, so the next run can try again.
    db.prepare('DELETE FROM fix WHERE id = ?').run(id);
    throw error;
  }
  set({ status: 'needs_human' });
  tell('Two tries were not enough. This one needs a person');
  return null;
}

export function pullRequestText(repo: { name: string; isSample: number }, f: { title: string; message: string | null; breaksOn: string | null; futureDate: string; summary: string; file: string | null; line: number | null }, tests: number, all: boolean) {
  const day = f.breaksOn ? `on ${formatDay(f.breaksOn)}` : `by ${formatDay(f.futureDate)}`;
  return {
    title: `Fix the test that breaks ${day}`,
    body: [
      f.summary,
      `**What we saw:** "${f.title}" passes today and fails when the clock is moved to ${formatDay(f.futureDate)}${f.message ? ` (\`${f.message.replaceAll('`', "'")}\`)` : ''}. ${f.breaksOn ? `The first day it fails is ${formatDay(f.breaksOn)}.` : ''}`.trim(),
      `**Proof:** with this change, ${all ? `all ${tests}` : tests} tests pass today and on ${formatDay(f.futureDate)}, on a fresh copy with no internet. The broken test also passes on ${formatDay(f.breaksOn ?? f.futureDate)} and every 30 days for a year after that.`,
      repo.isSample ? 'This is the sample project for Yet to Come, so this stays open until 7 January 2027 to keep the demo working.' : '',
    ].filter(Boolean).join('\n\n'),
  };
}

/** Opens the pull request for a fix that has been proven. Never merges it. */
export async function openFix({ db, github, slug, tell }: { db: Db; github: GitHub; slug: string; tell: Tell }): Promise<string | null> {
  const repo = repoOf(db, slug);
  const f = db.prepare(`
    SELECT x.id, x.diff, x.summary, x.proofVisitId, x.attempts, x.createdAt, f.title, f.message, f.breaksOn, f.file, f.line, v.futureDate, v."commit",
      g.passed, g.failed, (SELECT failed FROM ghost_run WHERE visitId = v.id AND ghost = 'present') AS failedToday
    FROM fix x JOIN finding f ON f.id = x.findingId JOIN visit v ON v.id = x.proofVisitId JOIN ghost_run g ON g.visitId = v.id AND g.ghost = 'future'
    WHERE f.repoId = ? AND x.status = 'proving' ORDER BY x.createdAt DESC LIMIT 1`).get(repo.id) as Record<string, any> | undefined;
  if (!f) { tell('No proven fix is waiting'); return null; }
  const checked = checkPatch(f.diff);
  if ('refused' in checked) throw new Error(checked.refused);

  const changes = await withSource(repo.githubUrl, f.commit, async (root) => {
    const was = await Promise.all(checked.files.map((path) => git(root, 'rev-parse', `HEAD:${path}`)));
    await applyPatch(root, f.diff);
    return Promise.all(checked.files.map(async (path, i) => ({ path, was: was[i]!.trim(), content: await readFile(join(root, path), 'utf8') })));
  });
  const name = new URL(repo.githubUrl).pathname.slice(1);
  const base = (await github.call('GET', `/repos/${name}`)).default_branch as string;
  const text = pullRequestText(repo, f as never, f.passed, !f.failed && !f.failedToday);
  const url = await openPullRequest(github, { repo: name, base, commit: f.commit, branch: `yet-to-come/${f.breaksOn ?? 'christmas'}-${f.id.slice(0, 6)}`, changes, ...text });

  db.transaction(() => {
    db.prepare(`UPDATE fix SET status = 'open', pullRequestUrl = ?, openedBy = 'agent' WHERE id = ?`).run(url, f.id);
    // The same change often mends other tests too. They share this pull request.
    const mended = results(db, f.proofVisitId);
    const others = db.prepare(`SELECT id, "key" FROM finding WHERE repoId = ? AND kind = 'seen' AND state <> 'gone' AND NOT EXISTS (SELECT 1 FROM fix WHERE findingId = finding.id)`).all(repo.id) as { id: string; key: string }[];
    for (const o of others) if (mended.present.has(o.key) && mended.future.has(o.key)) {
      db.prepare(`INSERT INTO fix (id, findingId, status, attempts, summary, diff, proofVisitId, pullRequestUrl, writtenBy, openedBy, createdAt) SELECT ?, ?, status, attempts, summary, diff, proofVisitId, pullRequestUrl, writtenBy, openedBy, createdAt FROM fix WHERE id = ?`).run(newId(), o.id, f.id);
    }
  }).immediate();
  tell(`Opened ${url}`);
  return url;
}
