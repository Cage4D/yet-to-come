import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { GET as status } from '@/app/api/paste/route';
import { POST } from '@/app/api/visits/route';
import { type Db, openDb } from '@/db';
import { getLedger } from '@/db/ledger';
import { migrate } from '@/db/migrations';
import { mayLook, PASTE, requestPaste, setPaste, usedMs } from '@/db/paste';
import { seedRepos } from '@/db/seed-repos';
import { eventsAfter, getVisit, listRepos, requestVisit } from '@/db/visits';
import { readLink } from '@/paste/link';
import { look } from '@/paste/look';
import { tooLittle, visitWords } from '@/shared/words';
import { applyEvent, emptyView, viewOf } from '@/shared/visit-view';
import { runPasted } from '@/worker/pasted';
import { heartbeat, nextInLine, step } from '@/worker/queue';
import { CLEAN, type Machines } from '@/worker/sprites';

let db: Db, folder: string;
const kept = globalThis as { ytcDb?: Db };
beforeEach(() => {
  folder = mkdtempSync(join(tmpdir(), 'ytc-paste-'));
  db = kept.ytcDb = openDb(join(folder, 'a.db'));
  migrate(db); seedRepos(db); heartbeat(db); setPaste(db, true);
  db.prepare("UPDATE repo SET checkpointId = 'v9', presentCommit = 'abc' WHERE slug <> 'rowproof'").run();
});
afterEach(() => { vi.unstubAllGlobals(); db.close(); kept.ytcDb = undefined; rmSync(folder, { recursive: true, force: true }); });

describe('reading a link', () => {
  it.each([['https://github.com/sindresorhus/is-odd', 'sindresorhus/is-odd'], ['github.com/a/b.git', 'a/b'], [' https://www.github.com/A-1/x.y_z/ ', 'A-1/x.y_z']])('takes %s', (link, full) => {
    const p = readLink(link)!; expect(`${p.owner}/${p.name}`).toBe(full);
  });
  it.each(['', 'hello', 'http://github.com/a/b', 'https://gitlab.com/a/b', 'https://github.com/a', 'https://github.com/a/b/tree/main', 'https://github.com@evil.com/a/b', 'https://evil.com/github.com/a/b',
    'https://github.com/a/..', 'https://github.com/a/b?x=1', 'https://github.com/a/b;rm -rf', 'git@github.com:a/b', 'https://github.com/-a/b', 'https://github.com/a/$(id)', 'https://github.com/a/b\nhttps://github.com/c/d', 'https://github.com/a/.git'])('refuses %j', (link) => expect(readLink(link)).toBeNull());
});

const pages = ({ meta = {}, files = ['package.json', 'package-lock.json'], pkg = { devDependencies: { vitest: '1' } } as unknown, code = 200 } = {}) => async (url: string) =>
  url.startsWith('https://raw.') ? { status: 200, text: typeof pkg === 'string' ? pkg : JSON.stringify(pkg) }
    : url.includes('/git/trees/') ? { status: 200, text: JSON.stringify({ tree: files.map((path) => ({ path, type: 'blob' })) }) }
      : { status: code, text: JSON.stringify({ full_name: 'a/b', private: false, size: 10, ...meta }) };
describe('looking before starting anything', () => {
  const at = { owner: 'a', name: 'b' };
  it('finds the runner', async () => {
    expect(await look(at, pages())).toEqual({ owner: 'a', name: 'b', runner: 'vitest' });
    expect(await look(at, pages({ pkg: { scripts: { test: 'node --import tsx --test' } }, files: ['package.json'] }))).toMatchObject({ runner: 'node-test' });
    expect(await look(at, pages({ pkg: { scripts: { test: 'jest' }, devDependencies: { vitest: '1', jest: '1' } } }))).toMatchObject({ runner: 'jest' });
  });
  it.each([
    ['missing', { code: 404 }, "can't find"], ['private', { meta: { private: true } }, "can't find"], ['huge', { meta: { size: 200_000 } }, 'too big'], ['no package.json', { files: ['go.mod'] }, "isn't a Node project"],
    ['yarn only', { files: ['package.json', 'yarn.lock'] }, 'lockfile'], ['no runner', { pkg: { devDependencies: { mocha: '1' } } }, "couldn't find Vitest"], ['unreadable', { pkg: '{' }, "couldn't read"],
    ['limited', { code: 403 }, "isn't answering"], ['an odd name', { meta: { full_name: '../x' } }, "can't find"],
  ])('refuses one that is %s, in plain words', async (_, page, words) => expect((await look(at, pages(page)) as { refused: string }).refused).toContain(words));
  it('says GitHub is busy when it breaks', async () => expect(await look(at, async () => { throw new Error('lost'); })).toMatchObject({ busy: true }));
});

const found = (name = 'b') => ({ owner: 'a', name, runner: 'vitest' as const });
const paste = (who = 'p', name = 'b') => { const r = requestPaste(db, found(name), who); if (!('visitId' in r)) throw new Error(r.code + r.message); return r; };
const choose = (who = 'q') => { const r = requestVisit(db, 'humbug-coupons', who); if (!('visitId' in r)) throw new Error(r.code); return r; };
const SHA = 'a'.repeat(40), T = (s: string) => [{ id: 'a.test.js > t', status: s, message: null, file: 'a.test.js', line: 1 }];
const ran = (ghost: string, clockDate: string) => [{ type: 'ghost_started', ghost, clockDate }, { type: 'ghost_finished', ghost, clockDate, passed: 1, failed: 0, skipped: 0, durationMs: 1, tests: T('passed') }];
const SAFE = [...ran('present', '2026-12-29'), ...ran('future', '2027-12-25'), { type: 'verdict', verdict: 'safe' }];
const READY = [{ type: 'step', step: 'copy' }, { type: 'step', step: 'present' }, { type: 'ready', presentCommit: SHA, past: null }];

/** Stands in for Fly, and writes down what was asked for, in order. */
function machines({ install = READY as unknown[], tests = SAFE as unknown[], hang = '', broken = '' } = {}) {
  const did: string[] = [], alive = new Set<string>();
  const m: Machines & { did: string[]; alive: Set<string> } = {
    did, alive, ghosts: async () => [...alive], put: async (_, p) => { did.push(`put ${p}`); },
    fork: async (c, g) => { did.push(`fork ${c}`); alive.add(g); }, remove: async (g) => { did.push('remove'); alive.delete(g); }, network: async (_, open) => { did.push(open ? 'open' : 'block'); },
    run: async (_, argv, { onLine, signal }) => {
      const what = argv[1] === '-lc' ? (argv[2]!.includes('useradd') ? 'lock' : 'check') : argv[1]!.includes('install') ? 'install' : 'tests';
      did.push(what);
      if (what === broken) throw new Error('The network is still open');
      for (const line of what === 'install' ? install : what === 'tests' ? tests : []) onLine?.(JSON.stringify(line));
      if (what === hang) await new Promise((_, no) => signal!.addEventListener('abort', () => no(signal!.reason)));
      return '';
    },
  };
  return m;
}
const quick = { visitMs: 400, graceMs: 300 };

describe('running a pasted project', () => {
  it('locks down, installs, blocks the network, checks, then tests, on a clean copy that is always deleted', async () => {
    const { visitId } = paste(), m = machines();
    await step(db, m);
    expect(m.did).toEqual([`fork ${CLEAN}`, 'lock', 'put /opt/ytc/install-guest.mjs', 'put /opt/ytc/run-visit.mjs', 'open', 'install', 'block', 'check', 'tests', 'remove']);
    expect(m.alive.size).toBe(0);
    const v = getVisit(db, visitId)!;
    expect(v).toMatchObject({ verdict: 'safe', commit: SHA, install: { step: 'block' }, repo: { name: 'a/b', isPasted: true } });
    expect(viewOf(v)).toMatchObject({ install: { status: 'passed' }, ghosts: { past: { status: 'skipped' }, present: { status: 'passed' } } });
    expect(eventsAfter(db, visitId, 0).reduce(applyEvent, emptyView()).install.status).toBe('passed');
    expect(usedMs(db)).toBeGreaterThan(0);
  });
  it('never runs a test when the network is still open', async () => {
    const { visitId } = paste(), m = machines({ broken: 'check' });
    await step(db, m);
    expect(m.did).not.toContain('tests');
    expect([getVisit(db, visitId)!.errorCode, m.alive.size]).toEqual(['failed', 0]);
  });
  it('says why it could not be installed', async () => {
    const { visitId } = paste(), m = machines({ install: [{ type: 'step', step: 'copy' }, { type: 'failed', code: 'install_failed', reason: 'peer missing' }] });
    await step(db, m);
    expect(getVisit(db, visitId)).toMatchObject({ errorCode: 'install_failed', why: 'peer missing' });
    expect(viewOf(getVisit(db, visitId)!).install.status).toBe('stopped');
    expect(m.alive.size).toBe(0);
  });
  it.each(['install', 'tests'])('stops one that hangs in %s', async (hang) => {
    const { visitId } = paste(), m = machines({ hang, tests: [] });
    await runPasted(db, m, visitId, quick);
    expect([getVisit(db, visitId)!.errorCode, m.alive.size]).toEqual(['timed_out', 0]);
  });
  it('stops when pasting is switched off', async () => {
    const { visitId } = paste(), m = machines({ hang: 'install' }), going = runPasted(db, m, visitId, { visitMs: 5000, graceMs: 5000 });
    setTimeout(() => setPaste(db, false), 50);
    await going;
    expect([getVisit(db, visitId)!.errorCode, m.alive.size]).toEqual(['unavailable', 0]);
  });
  it('makes way for a listed project, then starts again once, and gives up the second time', async () => {
    const { visitId } = paste(), late = { visitMs: 5000, graceMs: 100 };
    choose();
    await runPasted(db, machines({ hang: 'tests', tests: ran('present', '2026-12-29') }), visitId, late);
    const back = getVisit(db, visitId)!;
    expect(back).toMatchObject({ status: 'queued', madeWay: true, runs: [], install: null });
    const events = eventsAfter(db, visitId, 0);
    expect(events).toMatchObject([{ type: 'queued', payload: { again: true } }]);
    expect(events[0]!.seq).toBeGreaterThan(3); // a page that's watching sees it as new
    await runPasted(db, machines({ hang: 'tests', tests: [] }), visitId, late);
    expect(getVisit(db, visitId)!.errorCode).toBe('made_way');
  });
});

describe('never calling too little safe', () => {
  it('counts skipped tests, and half is not enough', () => {
    expect([tooLittle(18, 1, 2206), tooLittle(4, 4), tooLittle(76, 6, 1), tooLittle(167, 0)]).toEqual([true, true, false, false]);
    expect(visitWords({ verdict: 'safe', passedToday: 18, failedToday: 1, skippedToday: 2206, filesNotRun: 1, broken: 0, futureDate: '2027-12-25' })).toBe("18 tests pass today and on 25 December 2027. Another 2207 were skipped or can't pass on our copy today, so this says little about the project.");
  });
  it('leaves out an old release that never finished, and goes on', () => {
    const seen = [{ type: 'ghost_started', payload: { ghost: 'past', clockDate: '2026-12-29' } }, { type: 'ghost_started', payload: { ghost: 'present', clockDate: '2026-12-29' } }].map((e, i) => ({ ...e, seq: i + 1, at: '2026-12-29T00:00:00.000Z' }) as Parameters<typeof applyEvent>[1]);
    const { past, present } = seen.reduce(applyEvent, emptyView()).ghosts;
    expect([past.status, present.status]).toEqual(['skipped', 'active']);
  });
});

describe('fair use', () => {
  it('puts listed projects first', async () => {
    const p = paste(), l = choose();
    expect([p.position, l.position]).toEqual([0, 0]);
    expect(nextInLine(db)).toBe(l.visitId);
    expect(getVisit(db, p.visitId)!.position).toBe(1);
  });
  it('gives each visitor two a day and everyone ten', () => {
    const end = () => db.prepare("UPDATE visit SET status = 'done', startedAt = createdAt, ghostMs = 1000").run();
    paste('x', '1'); end(); paste('x', '2'); end();
    expect(requestPaste(db, found('3'), 'x')).toMatchObject({ status: 429, code: 'paste_limit' });
    for (let i = 0; i < 8; i++) { paste(`y${i}`); end(); }
    expect(requestPaste(db, found(), 'z')).toMatchObject({ code: 'paste_limit' });
    expect('visitId' in requestVisit(db, 'humbug-coupons', 'x')).toBe(true); // the listed ones have their own limits
  });
  it('stops before the month runs over, and counts a cut-off visit in full', () => {
    const { visitId } = paste();
    db.prepare("UPDATE visit SET status = 'failed', startedAt = createdAt WHERE id = ?").run(visitId);
    expect(usedMs(db)).toBe(PASTE.visitMs);
    db.prepare('UPDATE visit SET ghostMs = ?').run(PASTE.monthMs - PASTE.visitMs + 1);
    expect(requestPaste(db, found(), 'new')).toMatchObject({ code: 'paste_limit' });
  });
  it('limits how often we ask GitHub', () => {
    for (let i = 0; i < PASTE.looksPerVisitor; i++) expect(mayLook(db, 'x')).toBeNull();
    expect(mayLook(db, 'x')).toMatchObject({ code: 'paste_limit' });
    expect(mayLook(db, 'y')).toBeNull();
  });
  it('gives the same visit to someone who pastes twice', () => expect(paste().visitId).toBe(paste().visitId));
  it('keeps results off the list and the Ledger', async () => {
    paste(); await step(db, machines());
    expect(JSON.stringify([listRepos(db), getLedger(db)])).not.toContain('a/b');
  });
});

describe('the API', () => {
  const post = (githubLink: string) => POST(new Request('http://x/api/visits', { method: 'POST', body: JSON.stringify({ githubLink }), headers: { 'content-type': 'application/json' } }));
  const answers = (page = {}) => vi.stubGlobal('fetch', async (url: string) => { const { status, text } = await pages(page)(url); return new Response(text, { status }); });
  it('starts a visit from a link', async () => {
    answers();
    const reply = await post('https://github.com/a/b');
    expect(reply.status).toBe(202);
    expect(getVisit(db, (await reply.json()).data.visitId)!.repo.githubUrl).toBe('https://github.com/a/b');
  });
  it('treats a link to a listed project as that project, and never asks GitHub', async () => {
    vi.stubGlobal('fetch', () => { throw new Error('asked'); });
    const { data } = await (await post('github.com/cage4d/humbug-coupons')).json();
    expect(getVisit(db, data.visitId)!.repo).toMatchObject({ slug: 'humbug-coupons', isSample: true, isPasted: false });
  });
  it('refuses a bad link, and everything when switched off', async () => {
    answers({ code: 404 });
    expect([(await post('nope')).status, (await (await post('github.com/a/b')).json()).error.message]).toEqual([422, "We can't find a public project at that link."]);
    setPaste(db, false);
    expect((await (await post('github.com/a/b')).json()).error.code).toBe('paste_off');
    expect((await (await status()).json()).data).toEqual({ on: false });
    expect((await post('github.com/Cage4D/humbug-coupons')).status).toBe(202);
  });
  it('is off until someone switches it on', () => { db.prepare('DELETE FROM setting').run(); expect(mayLook(db, 'x')).toMatchObject({ code: 'paste_off' }); });
});
