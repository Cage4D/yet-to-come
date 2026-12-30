import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { renderToStaticMarkup as html } from 'react-dom/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { GET } from '@/app/api/ledger/route';
import { GET as eventsRoute } from '@/app/api/visits/[id]/events/route';
import { GET as visitRoute } from '@/app/api/visits/[id]/route';
import LedgerPage from '@/app/ledger/page';
import { type Db, openDb } from '@/db';
import { getLedger } from '@/db/ledger';
import { migrate } from '@/db/migrations';
import { seedRepos } from '@/db/seed-repos';
import { getVisit, listRepos, requestVisit } from '@/db/visits';
import type { GitHub } from '@/fix/github';
import { nightWords, visitWords } from '@/shared/words';
import { newestCommit, nightly, note } from '@/worker/nightly';
import { withLock } from '@/worker/lock';
import { heartbeat, step } from '@/worker/queue';
import type { Machines } from '@/worker/sprites';
import { createVisit, runVisit } from '@/worker/visit';

const A = 'a'.repeat(40), B = 'b'.repeat(40), today = new Date().toISOString().slice(0, 10);
const kept = globalThis as { ytcDb?: Db };
let db: Db, folder: string, said: string[];
beforeEach(() => {
  folder = mkdtempSync(join(tmpdir(), 'ytc-nightly-')); said = [];
  db = kept.ytcDb = openDb(join(folder, 'a.db')); migrate(db); seedRepos(db);
  db.prepare('UPDATE repo SET nightly = (slug IN (\'humbug-coupons\', \'keel\')), githubUrl = CASE slug WHEN \'keel\' THEN \'https://github.com/Cage4D/Keel\' ELSE githubUrl END').run();
  db.prepare("UPDATE repo SET checkpointId = 'v1', presentCommit = ?").run(A);
});
afterEach(() => { vi.useRealTimers(); db.close(); kept.ytcDb = undefined; rmSync(folder, { recursive: true, force: true }); });

const run = (ghost: string, clockDate: string, passed: number, failed = 0) => [
  { type: 'ghost_started', ghost, clockDate }, { type: 'ghost_finished', ghost, clockDate, passed, failed, skipped: 0, durationMs: 5, tests: [] }];
const found = (title: string) => ({ type: 'finding', testId: `a > ${title}`, title, message: 'x', breaksOn: '2027-06-30', file: 'a.js', line: 3, code: 'x', lineRule: 'test' });
const safe = [...run('past', today, 3), ...run('present', today, 6), ...run('future', '2027-12-25', 6), { type: 'verdict', verdict: 'safe' }];
const breaks = (...titles: string[]) => [...run('past', today, 3), ...run('present', today, 6), ...run('future', '2027-12-25', 6 - titles.length, titles.length), ...titles.map(found), { type: 'verdict', verdict: 'breaks' }];
function machines(scripts: unknown[][]): Machines {
  const alive = new Set<string>();
  return { put: async () => {}, network: async () => {}, ghosts: async () => [...alive], remove: async (g) => { alive.delete(g); }, fork: async (_, g) => { alive.add(g); },
    run: async (_, __, { onLine }) => { for (const m of scripts.shift() ?? []) onLine?.(JSON.stringify(m)); return ''; } };
}
const go = (scripts: unknown[][], more: Partial<Parameters<typeof nightly>[0]> = {}) => nightly({
  db, machines: machines(scripts), github: {} as GitHub, newest: async () => A, prepare: async () => { throw new Error('no prepare'); },
  draft: async () => { throw new Error('asked the agent'); }, tell: (l) => said.push(l), ...more });
const words = (slug: string) => getLedger(db).nights[0]!.entries.find((e) => e.repoSlug === slug)!;
const fixRow = (status: string) => {
  const proof = createVisit(db, 'humbug-coupons', 'fix_check');
  db.prepare(`INSERT INTO fix (id, findingId, status, attempts, summary, diff, proofVisitId, pullRequestUrl, writtenBy, openedBy, createdAt) SELECT 'x' || id, id, ?, 1, 's', '-a', ?, 'https://github.com/Cage4D/humbug-coupons/pull/1', 'agent', 'agent', ? FROM finding`).run(status, proof, new Date().toISOString());
};

describe('a night', () => {
  it('says nothing new when nothing is, and counts what it checked', async () => {
    await go([safe, safe]);
    const [night] = getLedger(db).nights;
    expect(night).toMatchObject({ nightOf: today, checked: 2, tests: 12, found: 0 });
    expect(words('keel').message).toBe('No new commits. 6 tests pass today and on 25 December 2027. Nothing new.');
    expect(words('keel').visitId).toBeTruthy();
  });
  it('remembers what is new, what is still there and what is gone', async () => {
    await go([breaks('one'), safe]);
    expect(words('humbug-coupons').message).toContain('New: “one” fails from 30 June 2027.');
    expect(getLedger(db).nights[0]!.found).toBe(1);
    await go([breaks('one', 'two'), safe]);
    expect(words('humbug-coupons').message).toContain('New: “two” fails from 30 June 2027. Still there: “one”, on 30 June 2027.');
    expect(words('humbug-coupons').message.match(/No new commits/g)).toHaveLength(1); // a second run the same night replaces the first
    await go([safe, safe]);
    expect(words('humbug-coupons').message).toContain('Gone: “one” and 1 more.');
  });
  it('prepares a project that has new commits, and says so when it cannot', async () => {
    const asked: string[] = [];
    await go([safe], { newest: async () => B, prepare: async (slug) => { asked.push(slug); if (slug === 'keel') throw new Error('npm said no'); return { presentCommit: B }; } });
    expect(asked).toEqual(['humbug-coupons', 'keel']);
    expect(words('humbug-coupons').message).toMatch(/^New commits, now at bbbbbbb\./);
    expect(words('keel')).toMatchObject({ message: "It has new commits, but we couldn't install it, so its tests didn't run.", visitId: null });
    expect(getLedger(db).nights[0]!.checked).toBe(1);
  });
  it('never opens a pull request, and never writes a second fix while one waits', async () => {
    await go([breaks('one'), safe], { github: new Proxy({}, { get: () => { throw new Error('touched GitHub'); } }) as GitHub });
    expect(words('humbug-coupons').message).toContain("We couldn't write a fix tonight.");
    fixRow('proving');
    await go([breaks('one', 'two'), safe]);
    expect(words('humbug-coupons').message).toContain('A proven fix is waiting for Cage to read it.');
    expect(db.prepare('SELECT count(*) FROM fix').pluck().get()).toBe(1);
  });
  it('links the pull request that is already open', async () => {
    await go([breaks('one'), safe]); fixRow('open'); await go([breaks('one'), safe]);
    expect(words('humbug-coupons')).toMatchObject({ pullRequestUrl: 'https://github.com/Cage4D/humbug-coupons/pull/1', isSample: true });
  });
  it('keeps going when one visit stops, or a visitor is still being served', async () => {
    await go([[], safe]);
    expect(words('humbug-coupons').message).toContain("there's no result"); expect(words('keel').message).toContain('Nothing new.');
    await withLock(db, () => go([safe, safe], { patience: 0 }));
    expect(words('keel').message).toBe('Other visits were still running, so we left it for tomorrow.');
  });
  it('lets a waiting visitor go between two projects', async () => {
    const order: string[] = [], visitor = { id: '' }, m = machines([safe, safe, safe]);
    const ran = { ...m, fork: async (a: string, b: string) => { order.push(b); return m.fork(a, b); } };
    db.prepare("UPDATE repo SET isPublic = 1 WHERE slug = 'humbug-coupons'").run();
    heartbeat(db);
    let on = true;
    const worker = (async () => { while (on) { await step(db, ran); await new Promise((r) => setTimeout(r, 20)); } })();
    await go([], { machines: ran, newest: async () => { if (!visitor.id) visitor.id = (requestVisit(db, 'humbug-coupons', '1.2.3.4') as { visitId: string }).visitId; return A; } });
    on = false; await worker;
    expect(order).toHaveLength(3); expect(order[1]).toContain(visitor.id);
  });
  it('asks the connector first, for a real commit only', async () => {
    const github = { call: async (_: string, path: string) => ({ sha: path === '/repos/Cage4D/Keel/commits/HEAD' ? B : 'no' }) } as unknown as GitHub;
    expect(await newestCommit('https://github.com/Cage4D/Keel', github)).toBe(B);
  });
});

describe('the ledger', () => {
  it('is empty before the first night, and never makes one up', () => {
    expect(getLedger(db)).toEqual({ waiting: [], repos: [], openSource: [], held: 0, nights: [], nextCursor: null });
    expect(html(<LedgerPage />)).toContain('The first night&#x27;s visit hasn&#x27;t happened yet.');
  });
  it("keeps other people's projects apart, with the commit and no fix, and says we chose them", async () => {
    await go([breaks('one'), safe]);
    await runVisit(db, machines([breaks('late cookie')]), createVisit(db, 'tough-cookie', 'nightly'));
    const { repos, openSource } = getLedger(db);
    expect(repos.map((r) => r.slug)).toEqual(['humbug-coupons', 'keel']);
    expect(openSource).toMatchObject([{ slug: 'tough-cookie', leftOut: null, visit: { commit: A, broken: 1 }, findings: [{ fix: null }] }]);
    const page = html(<LedgerPage />).replace(/<[^>]+>/g, '').replace(/&#x27;/g, "'");
    expect(page).toContain("We chose these ourselves. They aren't partners or users of Yet to Come. We checked 1, and 1 of the 1 shown here has tests");
    expect(page).toContain('Sample'); expect(page).not.toMatch(/broken/i);
  });
  it('leaves a held project out of everything a visitor can open, and says how many', async () => {
    db.prepare(`INSERT INTO repo (id, slug, name, githubUrl, language, runner, isSample, isFeatured, isPublic, nightly, isOpenSource, isHeld, checkpointId, presentCommit)
      VALUES ('held-project', 'held-project', 'held-project', 'https://example.com/held-project', 'node', 'vitest', 0, 0, 0, 0, 1, 1, 'v1', ?)`).run(A);
    const hidden = createVisit(db, 'held-project', 'nightly');
    await runVisit(db, machines([breaks('late cookie')]), hidden); await runVisit(db, machines([safe]), createVisit(db, 'tough-cookie', 'nightly'));
    note(db, '2026-11-01', 'held-project', 'look', 'No new commits.');
    const params = Promise.resolve({ id: hidden }), request = new Request('http://x');
    expect([(await visitRoute(request, { params })).status, (await eventsRoute(request, { params })).status, getVisit(db, hidden)]).toEqual([404, 404, null]);
    expect(JSON.stringify([getLedger(db), listRepos(db)])).not.toMatch(/held-project/i);
    const page = html(<LedgerPage />);
    expect(page).not.toMatch(/held-project/i); expect(page).toContain('We checked 2, and 0 of the 1 shown here'); expect(page).toContain('name the other one yet');
  });
  it('says plainly when a night was missed, ran late or stopped partway', () => {
    const at = (time: string) => Date.parse(time), log = (day: string) => note(db, day, 'keel', 'look', 'No new commits.');
    const run = (day: string, start: string, end: string | null, seen = end ?? start) =>
      db.prepare('INSERT INTO night_run (nightOf, startedAt, seenAt, finishedAt, planned) VALUES (?, ?, ?, ?, 5)').run(day, start, seen, end);
    const nights = (now: string) => getLedger(db, undefined, at(now)).nights;
    log('2026-12-28');
    expect(nights('2026-12-29T02:30:00Z').map((n) => n.nightOf)).toEqual(['2026-12-28']); // it may still start
    expect(nights('2026-12-29T09:00:00Z')[0]).toMatchObject({ nightOf: '2026-12-29', status: 'missed', entries: [], checked: 0 });
    expect(nightWords(nights('2026-12-29T09:00:00Z')[0]!)).toBe("The run due at 02:00 UTC didn't happen, so nothing was checked.");
    log('2026-12-29'); run('2026-12-29', '2026-12-29T10:05:00.000Z', '2026-12-29T10:07:00.000Z');
    expect(nightWords(nights('2026-12-29T11:00:00Z')[0]!)).toMatch(/^The run due at 02:00 UTC didn't happen\. This one started at 10:05 UTC instead\./);
    log('2026-12-30'); run('2026-12-30', '2026-12-30T02:00:03.000Z', null, '2026-12-30T02:01:00.000Z');
    expect(nights('2026-12-30T02:01:30Z')[0]).toMatchObject({ status: 'running', lateStart: null });
    expect(nightWords(nights('2026-12-30T03:00:00Z')[0]!)).toMatch(/^The run stopped partway, before it had finished all 5 projects\./);
    run('2026-12-31', '2026-12-31T02:00:03.000Z', '2026-12-31T02:02:00.000Z');
    expect(nights('2027-01-02T09:00:00Z').map((n) => [n.nightOf, n.status])).toEqual([
      ['2027-01-02', 'missed'], ['2027-01-01', 'missed'], ['2026-12-31', 'finished'], ['2026-12-30', 'stopped'], ['2026-12-29', 'finished'], ['2026-12-28', 'finished']]);
  });
  it('sums up the latest night in order, and says what waits for Cage', async () => {
    const text = () => html(<LedgerPage />).replace(/<!-- -->/g, '').replace(/<[^>]+>/g, '|').replace(/\|+/g, '|');
    await go([breaks('one'), safe]); fixRow('open'); await go([breaks('one', 'two'), safe]);
    expect(getLedger(db).waiting).toEqual([{ repoName: 'humbug-coupons', isSample: true, kind: 'merge', pullRequestUrl: 'https://github.com/Cage4D/humbug-coupons/pull/1' }]);
    expect(text()).toContain('|Remembered|1 known failure, still there.|Found|1 new failure.|Did|');
    expect(text()).toContain('|Waiting for Cage|Merge the |pull request for humbug-coupons|.|Sample|');
    await go([safe, safe]);
    expect(text()).toContain('|Remembered|No known failures.|Found|Nothing new.|Did|No fix written.|Waiting for Cage|Nothing.|');
  });
  it('marks a run finished only when it reaches the end', async () => {
    await go([safe, safe]);
    expect(db.prepare('SELECT planned, finishedAt IS NOT NULL AS done FROM night_run').all()).toEqual([{ planned: 2, done: 1 }]);
  });
  it('gives seven nights at a time', async () => {
    vi.useFakeTimers({ now: new Date('2026-11-10T00:00:00Z'), toFake: ['Date'] }); // before the schedule began, so no night counts as missed
    for (let d = 1; d <= 9; d++) note(db, `2026-11-0${d}`, 'keel', 'look', 'No new commits.');
    const page = async (q = '') => (await (await GET(new Request(`http://x/api/ledger${q}`))).json()).data;
    const first = await page();
    expect([first.nights.length, first.nights[0].nightOf, first.nextCursor]).toEqual([7, '2026-11-09', '2026-11-03']);
    expect(await page('?cursor=2026-11-03')).toMatchObject({ nights: [{ nightOf: '2026-11-02' }, { nightOf: '2026-11-01' }], nextCursor: null });
    expect((await GET(new Request('http://x/api/ledger?cursor=nope'))).status).toBe(400);
  });
  it('does not call a project safe when most tests could not run', () => {
    expect(visitWords({ verdict: 'safe', passedToday: 6, failedToday: 51, filesNotRun: 0, broken: 0, futureDate: '2027-12-25' })).toContain('says little about the project');
    expect(visitWords({ verdict: 'breaks', passedToday: 11, failedToday: 0, filesNotRun: 0, broken: 1, futureDate: '2027-12-25' })).toBe('11 tests pass today, and 1 of them fails on 25 December 2027.');
    expect(visitWords({ verdict: 'safe', passedToday: 70, failedToday: 4, filesNotRun: 3, broken: 0, futureDate: '2027-12-25' })).toBe("70 tests pass today and on 25 December 2027. We left out 1 test that already fails today and 3 test files that can't run on our copy.");
  });
});
