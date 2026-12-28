import { chmodSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { pickPast } from '@/core/past';
import { openDb, type Db } from '@/db';
import { migrate } from '@/db/migrations';
import { seedRepos } from '@/db/seed-repos';
import { cleanLine } from '@/ghost/run-tests';
import { visit } from '@/ghost/visit';
import { RunnerMessage, type VisitOrder } from '@/shared/runner';
import { createVisit, recorder } from '@/worker/visit';

const box = mkdtempSync(join(tmpdir(), 'ytc-test-'));
const path = process.env.PATH;
const later = new Date(Date.now() + 100 * 864e5).toISOString().slice(0, 10), christmas = new Date(Date.now() + 360 * 864e5).toISOString().slice(0, 10);
function project(name: string, files: Record<string, string>) {
  const root = join(box, name);
  for (const [file, text] of Object.entries({ 'package.json': '{"type":"module"}', ...files })) { mkdirSync(join(root, file, '..'), { recursive: true }); writeFileSync(join(root, file), text); }
  return root;
}
async function run(present: string, ghostSeconds?: number, more: Partial<VisitOrder> = {}) {
  const said: RunnerMessage[] = [];
  await visit({ runner: 'node-test', futureDate: christmas, past: present, present, ghostSeconds, ...more }, (m) => said.push(RunnerMessage.parse(m)));
  return said;
}
const T = "import test from 'node:test'; import assert from 'node:assert/strict';\n";

beforeAll(() => { process.env.PATH = `${resolve('tests/stand-in')}:${path}`; });
afterAll(() => { process.env.PATH = path; rmSync(box, { recursive: true, force: true }); });

describe('a whole visit, with a stand-in for the clock', () => {
  it('finds the test, the day and the line, and saves them', async () => {
    const said = await run(project('breaks', {
      'src/offer.js': `// Offer\n\nconst ENDS = new Date('${later}');\nexport const open = () => new Date() < ENDS;`,
      'test/a.test.js': `${T}import { open } from '../src/offer.js';\ntest('adds', () => assert.equal(1, 1));\ntest('is open', () => assert.equal(open() ? 15 : 20, 15));`,
    }));
    expect(said.at(-1)).toEqual({ type: 'verdict', verdict: 'breaks' });
    expect(said.filter((m) => m.type === 'ghost_finished').map((m) => [m.ghost, m.passed, m.failed])).toEqual([['past', 2, 0], ['present', 2, 0], ['future', 1, 1]]);
    expect(said.find((m) => m.type === 'finding')).toMatchObject({ testId: 'test/a.test.js > is open', message: '20 !== 15', breaksOn: later, file: 'src/offer.js', line: 3, lineRule: 'written_date' });
    expect(said.some((m) => m.type === 'log' && m.failed)).toBe(true);

    const db = openDb(':memory:'); migrate(db); seedRepos(db);
    db.prepare("UPDATE repo SET checkpointId = 'v1', presentCommit = 'abc'").run();
    const id = createVisit(db, 'humbug-coupons', 'judge'), save = recorder(db, id);
    said.forEach((m) => save.line(JSON.stringify(m)));
    expect(db.prepare('SELECT status, verdict FROM visit').get()).toEqual({ status: 'done', verdict: 'breaks' });
    expect(db.prepare('SELECT title, breaksOn, file, line, state FROM finding').all()).toEqual([{ title: 'is open', breaksOn: later, file: 'src/offer.js', line: 3, state: 'new' }]);
    expect(db.prepare('SELECT count(*) FROM test_result').pluck().get()).toBe(6);
  }, 30_000);

  it('runs only the files and folders it is told to, and copes when the last release lacks them', async () => {
    const root = project('parts', {
      'apps/one/test/a.test.js': `${T}test('one', () => assert.ok(new Date() < new Date('${later}')));`,
      'apps/one/test/skip.test.js': `${T}test('needs a server', () => assert.fail());`,
      'apps/two/test/b.test.js': `${T}test('two', () => {});`,
    });
    const said = await run(root, undefined, { past: project('older', {}), folders: ['apps/one', 'apps/two'], files: ['apps/one/test/a.test.js', 'apps/two/test/b.test.js'] });
    expect(said.filter((m) => m.type === 'ghost_finished').map((m) => [m.ghost, m.passed, m.failed])).toEqual([['past', 0, 0], ['present', 2, 0], ['future', 1, 1]]);
    expect(said.find((m) => m.type === 'finding')).toMatchObject({ testId: 'apps/one/test/a.test.js > one', breaksOn: later });
  }, 30_000);

  it("allows a last release with no test runner, but never today's code", async () => {
    const vitest = join(resolve('node_modules/.bin'), 'vitest'), root = project('has-runner', { 'a.test.js': "import { test } from 'vitest'; test('ok', () => {});", 'node_modules/.bin/vitest': `#!/bin/sh\nexec ${vitest} "$@"\n` });
    chmodSync(join(root, 'node_modules/.bin/vitest'), 0o755);
    const early = project('no-runner', {});
    const said = await run(root, undefined, { runner: 'vitest', past: early });
    expect(said.find((m) => m.type === 'ghost_finished')).toMatchObject({ ghost: 'past', passed: 0, failed: 0 });
    expect(said.at(-1)).toEqual({ type: 'verdict', verdict: 'safe' });
    expect((await run(early, undefined, { runner: 'vitest' })).at(-1)).toMatchObject({ type: 'failed', code: 'failed' });
  }, 30_000);

  it('says safe when nothing changes, and leaves out a test that already fails', async () => {
    const said = await run(project('safe', { 'a.test.js': `${T}test('ok', () => {});\ntest('bad', () => assert.equal(1, 2));` }));
    expect(said.at(-1)).toEqual({ type: 'verdict', verdict: 'safe' });
    expect(said.some((m) => m.type === 'difference')).toBe(false);
  }, 30_000);
  it("won't call a test broken when it only fails sometimes", async () => {
    const said = await run(project('flaky', { 'a.test.js': `${T}import { existsSync, writeFileSync } from 'node:fs';\ntest('flaky', () => { if (Date.now() < ${Date.now() + 30 * 864e5}) return; const seen = existsSync('seen'); writeFileSync('seen', ''); assert.ok(seen); });` }));
    expect(said.at(-1)).toEqual({ type: 'verdict', verdict: 'safe' });
  }, 30_000);
  it("can't compare when every test fails today", async () =>
    expect((await run(project('down', { 'a.test.js': `${T}test('bad', () => assert.ok(false));` }))).at(-1)).toEqual({ type: 'verdict', verdict: 'baseline_failing' }), 30_000);
  it('stops tests that never end', async () =>
    expect((await run(project('stuck', { 'a.test.js': `${T}setInterval(() => {}, 1000); test('waits', () => new Promise(() => {}));` }), 2)).at(-1)).toMatchObject({ type: 'failed', code: 'timed_out' }), 30_000);
  it('fails, and never says safe, when the clock does not move', async () => {
    process.env.PATH = `${project('still', { faketime: '' })}:${process.env.PATH}`;
    const fake = join(box, 'still/faketime');
    writeFileSync(fake, '#!/bin/sh\nshift\nexec "$@"\n', { mode: 0o755 });
    (await import('node:fs')).chmodSync(fake, 0o755);
    const said = await run(project('noclock', { 'a.test.js': `${T}test('ok', () => {});` }));
    process.env.PATH = `${resolve('tests/stand-in')}:${path}`;
    expect(said.at(-1)).toMatchObject({ type: 'failed', code: 'failed', reason: expect.stringContaining('The clock says') });
  }, 30_000);
});

describe('saving what the Ghost says', () => {
  let db: Db, id: string;
  beforeEach(() => { db = openDb(':memory:'); migrate(db); seedRepos(db); db.prepare("UPDATE repo SET checkpointId = 'v1', presentCommit = 'abc'").run(); id = createVisit(db, 'humbug-coupons', 'judge'); });
  const finding = { type: 'finding', testId: 'a > b', title: 'b', message: null, breaksOn: '2027-06-30', file: null, line: null, code: null, lineRule: null };
  const say = (visitId: string, ...all: unknown[]) => { const save = recorder(db, visitId); all.forEach((m) => save.line(JSON.stringify(m))); return save; };

  it('drops lines that are not ours', () => {
    const save = recorder(db, id);
    for (const line of ['hello', '{"type":"verdict","verdict":"hacked"}', '{"type":"log"}', '[]', 'null']) save.line(line);
    expect(db.prepare('SELECT count(*) FROM visit_event').pluck().get()).toBe(0);
  });
  it('ignores anything after the verdict', () => {
    say(id, { type: 'verdict', verdict: 'safe' }, { type: 'verdict', verdict: 'breaks' }).fail('failed');
    expect(db.prepare('SELECT status, verdict FROM visit').get()).toEqual({ status: 'done', verdict: 'safe' });
  });
  it('keeps one row for a finding, then marks it gone', () => {
    const state = () => db.prepare('SELECT state FROM finding').pluck().all();
    say(id, finding, { type: 'verdict', verdict: 'breaks' }); expect(state()).toEqual(['new']);
    say(createVisit(db, 'humbug-coupons', 'nightly'), finding, { type: 'verdict', verdict: 'breaks' }); expect(state()).toEqual(['open']);
    say(createVisit(db, 'humbug-coupons', 'fix_check'), { type: 'verdict', verdict: 'safe' }); expect(state()).toEqual(['open']);
    say(createVisit(db, 'humbug-coupons', 'nightly'), { type: 'verdict', verdict: 'safe' }); expect(state()).toEqual(['gone']);
  });
});

it('strips colours and control codes from a line', () =>
  expect(cleanLine('\u001b[31mred\u001b[0m\u0007 \u202eback\tend')).toBe('red back  end'));

it('picks the last release', () => {
  const rest = { monthOld: 'm', first: 'f' };
  expect(pickPast({ ...rest, tags: ['v1.9.0', 'v1.10.0', 'latest', 'v2.0.0-beta.1'] })).toEqual({ ref: 'v1.10.0', rule: 'tag' });
  expect(pickPast({ ...rest, tags: [''] })).toEqual({ ref: 'm', rule: 'commit_30d' });
  expect(pickPast({ tags: [], monthOld: '', first: 'f' })).toEqual({ ref: 'f', rule: 'first_commit' });
});
