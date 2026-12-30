import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { GET as events } from '@/app/api/visits/[id]/events/route';
import { GET as visit } from '@/app/api/visits/[id]/route';
import { POST } from '@/app/api/visits/route';
import { GET as repos } from '@/app/api/repos/route';
import { type Db, openDb } from '@/db';
import { migrate } from '@/db/migrations';
import { seedRepos } from '@/db/seed-repos';
import { changedLines, getVisit, hashVisitor, requestVisit } from '@/db/visits';
import { VisitDetail, type VisitEvent } from '@/shared/schema';
import { withLock } from '@/worker/lock';
import { heartbeat, step } from '@/worker/queue';
import { type Machines, Sprites } from '@/worker/sprites';
import { recorder } from '@/worker/visit';

let db: Db, folder: string;
const kept = globalThis as { ytcDb?: Db };
beforeEach(() => {
  folder = mkdtempSync(join(tmpdir(), 'ytc-queue-'));
  db = kept.ytcDb = openDb(join(folder, 'a.db'));
  migrate(db); seedRepos(db); heartbeat(db);
  db.prepare("UPDATE repo SET checkpointId = 'v1', presentCommit = 'abc' WHERE slug <> 'rowproof'").run();
});
afterEach(() => { db.close(); kept.ytcDb = undefined; rmSync(folder, { recursive: true, force: true }); });

const tests = (failed: boolean) => [
  { id: 'a.test.js > old', status: 'failed', message: 'x', file: 'a.test.js', line: 1 },
  { id: 'a.test.js > coupon', status: failed ? 'failed' : 'passed', message: null, file: 'a.test.js', line: 2 },
];
const finding = (testId: string, breaksOn: string) => ({ type: 'finding', testId, title: testId, message: '20 !== 15', breaksOn, file: 'src/offer.js', line: 3, code: 'x', lineRule: 'written_date' });
const run = (ghost: string, clockDate: string, failed = false) => [
  { type: 'ghost_started', ghost, clockDate }, { type: 'log', ghost, line: `${ghost} ran`, failed: false },
  { type: 'ghost_finished', ghost, clockDate, passed: failed ? 0 : 1, failed: failed ? 2 : 1, skipped: 0, durationMs: 5, tests: tests(failed) }];
const BREAKS = [...run('past', '2026-12-28'), ...run('present', '2026-12-28'), ...run('future', '2027-12-25', true),
  { type: 'difference', testId: 'a.test.js > coupon', message: '20 !== 15' }, { type: 'dating', triedDate: '2027-06-30', passed: false },
  finding('coupon', '2027-06-30'), finding('other', '2027-08-01'), { type: 'verdict', verdict: 'breaks' }];

/** Stands in for Fly. Counts Ghosts so a test can see there's never more than one. */
function machines(script: unknown[] = BREAKS, broken: Partial<Machines> = {}) {
  const alive = new Set<string>(); let most = 0;
  return { alive, get most() { return most; },
    put: async () => {}, network: async () => {}, ghosts: async () => [...alive], remove: async (g: string) => { alive.delete(g); },
    fork: async (_: string, g: string) => { alive.add(g); most = Math.max(most, alive.size); },
    run: async (_: string, __: string[], { onLine }: { onLine?: (l: string) => void }) => { for (const m of script) onLine?.(JSON.stringify(m)); return ''; }, ...broken };
}
const ask = (slug = 'humbug-coupons', address = '1.1.1.1') => requestVisit(db, slug, address);
const id = (r: ReturnType<typeof ask>) => { if (!('visitId' in r)) throw new Error(r.code); return r.visitId; };
const post = (body: unknown, headers: Record<string, string> = {}) => POST(new Request('http://x/api/visits', { method: 'POST', body: JSON.stringify(body), headers: { 'content-type': 'application/json', ...headers } }));
const at = (visitId: string) => ({ params: Promise.resolve({ id: visitId }) });
const queued = (visitId: string) => db.prepare("SELECT payload FROM visit_event WHERE visitId = ? AND type = 'queued' ORDER BY seq").pluck().all(visitId).map((p) => JSON.parse(p as string).position);

describe('two processes, one database', () => {
  it('never loses a line because the site wrote at the same moment', async () => {
    const save = recorder(db, id(ask())), other = spawn('node_modules/.bin/tsx', ['tests/hammer.ts', join(folder, 'a.db')]);
    const closed = new Promise((done) => other.on('close', done));
    await new Promise((ready) => other.stdout.once('data', ready));
    let lines = 0;
    for (const end = Date.now() + 1000; Date.now() < end; lines++) { save.line(JSON.stringify({ type: 'log', ghost: 'past', line: `${lines}`, failed: false })); if (lines % 50 === 0) await new Promise((r) => setTimeout(r, 1)); }
    await closed;
    expect(lines).toBeGreaterThan(50);
    expect(db.prepare("SELECT count(*) FROM visit_event WHERE type = 'log'").pluck().get()).toBe(lines);
  }, 20_000);
});

describe('the queue', () => {
  it('takes visits in order, one at a time, and tells the others where they are', async () => {
    const a = id(ask('humbug-coupons', 'a')), b = id(ask('humbug-coupons', 'b')), c = id(ask('countersign', 'c')), m = machines();
    expect([queued(a), queued(b), queued(c)]).toEqual([[0], [1], [2]]);
    await step(db, m);
    expect([getVisit(db, a)!.status, getVisit(db, b)!.position, getVisit(db, c)!.position]).toEqual(['done', 0, 1]);
    expect([queued(b), queued(c)]).toEqual([[1, 0], [2, 1]]);
    await step(db, m); await step(db, m);
    expect(getVisit(db, c)!.status).toBe('done');
    expect([m.most, m.alive.size, await step(db, m)]).toEqual([1, 0, false]);
  });
  it('gives the same visit to someone who presses twice', () => {
    expect(id(ask())).toBe(id(ask()));
    expect(id(ask('humbug-coupons', '2.2.2.2'))).not.toBe(id(ask()));
  });
  it('stops at 5 visits an hour from one address, and offers the last one', async () => {
    for (let i = 0; i < 5; i++) { ask(); await step(db, machines()); }
    expect(ask()).toMatchObject({ status: 429, code: 'visit_limit', latestVisitId: expect.any(String) });
    expect('visitId' in ask('humbug-coupons', '2.2.2.2')).toBe(true);
  });
  it('stops at 5 waiting, and at 60 in a day', () => {
    for (let i = 0; i < 5; i++) ask('humbug-coupons', `w${i}`);
    expect(ask('humbug-coupons', 'late')).toMatchObject({ code: 'visit_limit' });
    db.prepare("UPDATE visit SET status = 'done'").run();
    for (let i = 0; i < 55; i++) { ask('humbug-coupons', `d${i}`); db.prepare("UPDATE visit SET status = 'done'").run(); }
    expect(ask('humbug-coupons', 'last')).toMatchObject({ code: 'visit_limit' });
  });
  it('deletes the Ghost and says why when something breaks', async () => {
    const cases: [Partial<Machines>, string][] = [
      [{ fork: async () => { throw new Error('409'); } }, 'fork_failed'], [{ fork: async () => { throw new Error('402 spend limit'); } }, 'unavailable'],
      [{ run: async () => { throw new Error('ghost: stopped after 360 seconds'); } }, 'timed_out'], [{ run: async () => '' }, 'failed']];
    for (const [broken, code] of cases) {
      const v = id(ask('humbug-coupons', code)), m = machines([], broken);
      await step(db, m);
      expect([getVisit(db, v)!.errorCode, m.alive.size]).toEqual([code, 0]);
    }
  });
  it('marks a visit that was cut off and deletes what it left', async () => {
    const cut = id(ask('humbug-coupons', 'a')); id(ask('humbug-coupons', 'b'));
    db.prepare("UPDATE visit SET status = 'present' WHERE id = ?").run(cut);
    const m = machines(); m.alive.add('ytc-w-ghost-old');
    await step(db, m);
    expect(getVisit(db, cut)).toMatchObject({ status: 'failed', errorCode: 'worker_restarted' });
    expect([m.alive.size, m.most]).toEqual([0, 1]);
  });
  it('never runs two jobs at once', async () => {
    id(ask());
    await withLock(db, async () => expect(await step(db, machines())).toBe(false));
    expect(await step(db, machines())).toBe(true);
  });
  it("keeps no address, and can't match yesterday's", () => {
    const today = hashVisitor(db, '1.2.3.4');
    expect(today).not.toContain('1.2.3.4');
    db.prepare("UPDATE visitor_salt SET day = '2020-01-01'").run();
    expect(hashVisitor(db, '1.2.3.4')).not.toBe(today);
    expect(db.prepare('SELECT count(*) FROM visitor_salt').pluck().get()).toBe(1);
  });
});

describe('the API', () => {
  it('lists public projects, the featured one first', async () => {
    const { data } = await (await repos()).json();
    expect(data.map((r: { slug: string; isReady: boolean }) => [r.slug, r.isReady])).toEqual([['humbug-coupons', true], ['countersign', true], ['rowproof', false]]);
  });
  it('starts a visit and returns it in full', async () => {
    const reply = await post({ repoSlug: 'humbug-coupons' });
    expect(reply.status).toBe(202);
    const { data } = await reply.json();
    await step(db, machines());
    const detail = VisitDetail.parse((await (await visit(new Request('http://x'), at(data.visitId))).json()).data);
    expect(detail).toMatchObject({ verdict: 'breaks', alreadyFailing: ['a.test.js > old'], differences: [{ testName: 'coupon' }], finding: { title: 'coupon', breaksOn: '2027-06-30' }, otherFindings: [{ title: 'other' }], fix: null });
  });
  it('keeps what an old visit found after a later one finds something else', async () => {
    const old = id(ask('humbug-coupons', 'a')); await step(db, machines());
    ask('humbug-coupons', 'b'); await step(db, machines([...BREAKS.slice(0, -3), finding('coupon', '2027-01-01'), BREAKS.at(-1)]));
    expect(getVisit(db, old)!.finding!.breaksOn).toBe('2027-06-30');
  });
  it('refuses what it should', async () => {
    const code = async (r: Response) => [r.status, (await r.json()).error.code];
    expect(await code(await post({ repoSlug: 'nope' }))).toEqual([404, 'repo_not_found']);
    expect(await code(await post({ repoSlug: 'paper-trail' }))).toEqual([404, 'repo_not_found']); // not public
    expect(await code(await post({ repoSlug: 'rowproof' }))).toEqual([409, 'not_prepared']);
    expect(await code(await post({ repoSlug: 'humbug-coupons', extra: 1 }))).toEqual([400, 'bad_request']);
    expect(await code(await post({ repoSlug: 'humbug-coupons' }, { 'content-type': 'text/plain' }))).toEqual([400, 'bad_request']);
    expect(await code(await visit(new Request('http://x'), at('nope')))).toEqual([404, 'visit_not_found']);
    expect(await code(await events(new Request('http://x'), at('nope')))).toEqual([404, 'visit_not_found']);
  });
  it('says so when the worker is down', async () => {
    db.prepare('UPDATE worker SET seenAt = 0').run();
    expect((await post({ repoSlug: 'humbug-coupons' })).status).toBe(503);
  }, 10_000);

  const read = async (r: Response) => [...(await r.text()).matchAll(/^data: (.*)$/gm)].map((m) => JSON.parse(m[1]!) as VisitEvent);
  it('sends events as they happen, then ends, and can carry on from any point', async () => {
    const v = id(ask()), reading = events(new Request('http://x'), at(v)).then(read);
    await step(db, machines());
    const all = await reading;
    expect(all.map((e) => e.seq)).toEqual(all.map((_, i) => i + 1));
    expect([all[0]!.type, all.at(-1)!.type]).toEqual(['queued', 'verdict']);
    expect(await read(await events(new Request('http://x', { headers: { 'last-event-id': String(all.length - 2) } }), at(v)))).toEqual(all.slice(-2));
  });
});

it('reads the changed lines out of a patch', () => {
  const diff = '--- a/src/offer.js\n+++ b/src/offer.js\n@@ -3 +3 @@\n-const A = 1;\n+const A = 2;\n';
  expect([changedLines(diff, '-'), changedLines(diff, '+')]).toEqual([['const A = 1;'], ['const A = 2;']]);
});

describe('copying Template', () => {
  it('asks again when the connection is lost partway, and clears the half-made copy', async () => {
    const real = globalThis.fetch, sprites = new Sprites('key'), removed: string[] = [];
    sprites.remove = async (g) => { removed.push(g); };
    let asked = 0;
    globalThis.fetch = (async () => { if (!asked++) throw new Error('lost'); return new Response('{"type":"fork"}'); }) as typeof fetch;
    try { await sprites.fork('v1', 'ytc-w-ghost-a'); } finally { globalThis.fetch = real; }
    expect([asked, removed]).toEqual([2, ['ytc-w-ghost-a']]);
  });
});
