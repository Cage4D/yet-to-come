import { existsSync, readFileSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';
import { compare } from '@/core/compare';
import { addDays, findDays } from '@/core/day';
import { findLine } from '@/core/line';
import { count, parseReport, shortMessage, testName, type Runner, type TestResult } from '@/core/results';

const ROOT = '/work/present';
/** Saved output from the real runners: the same small project on a normal day, then after its date has passed. */
const saved = (runner: Runner, when: 'today' | 'later') =>
  parseReport(runner, readFileSync(`tests/fixtures/${runner}-${when}.${runner === 'vitest' || runner === 'jest' ? 'json' : 'xml'}`, 'utf8'), ROOT);

const js = (folder: string) => ({
  file: `${folder}/offer.test.js`, load: `${folder}/load.test.js`, open: 'offer > is "open" & <ready>', check: 'offer > checks without throwing',
  passes: 5 - 1, source: { file: 'src/offer.js', line: 4 },
});
const cases: [Runner, ReturnType<typeof js>][] = [
  ['vitest', js('vitest')], ['jest', js('jest')], ['node-test', js('node')],
  ['pytest', { file: 'tests/test_offer.py', load: 'tests/test_load.py', open: 'TestOffer > test_is_open', check: 'TestOffer > test_checks', passes: 5, source: { file: 'src/offer.py', line: 11 } }],
];

describe.each(cases)('%s', (runner, want) => {
  const today = saved(runner, 'today'), later = saved(runner, 'later');
  const id = (name: string) => `${want.file} > ${name}`;

  it('reads every result, with ids made of the file and the full name', () => {
    expect([count(today, 'passed'), count(today, 'failed'), count(today, 'skipped')]).toEqual([want.passes, 0, 1]);
    expect(today.tests.map((t) => t.id)).toEqual(expect.arrayContaining([id(want.open), id(want.check)]));
    expect(testName(id(want.open))).toBe(want.open);
  });
  it('reads the failures and where they happened', () => {
    const check = later.tests.find((t) => t.id === id(want.check))!;
    expect(check.status).toBe('failed');
    expect(check.message).toMatch(/offer <closed> & gone$/);
    expect(check.frames).toContainEqual(want.source);
    expect(findLine(check, null, () => null)).toMatchObject({ ...want.source, rule: 'stack' });
  });
  it('notices a file that could not load', () => {
    expect(later.brokenFiles.map((f) => f.file)).toEqual([want.load]);
    expect(later.tests.some((t) => t.file === want.load)).toBe(false);
  });
  it('finds what broke between the two dates, including tests in a file that no longer loads', () => {
    const { broken, alreadyFailing, safe } = compare(today, later);
    expect(broken.map((t) => t.id).sort()).toEqual([id(want.check), id(want.open), today.tests.find((t) => t.file === want.load)!.id].sort());
    expect(alreadyFailing).toEqual([]);
    expect(safe).toBe(want.passes - 3);
  });
  it('leaves out tests that already fail today', () => {
    const { broken, alreadyFailing } = compare(later, later);
    expect(broken).toEqual([]);
    expect(alreadyFailing).toEqual(expect.arrayContaining([id(want.open), want.load]));
  });
  it('rejects a report that is cut short', () => {
    const file = `tests/fixtures/${runner}-later.${existsSync(`tests/fixtures/${runner}-later.json`) ? 'json' : 'xml'}`;
    expect(() => parseReport(runner, readFileSync(file, 'utf8').slice(0, -60), ROOT)).toThrow();
  });
});

describe('short messages', () => {
  it.each([
    ['Expected values to be strictly equal:\n\n20 !== 15\n', '20 !== 15'],
    ['AssertionError: expected false to be true // Object.is equality\n    at /x.js:1:2', 'expected false to be true'],
    ['Error: expect(received).toBe(expected)\n\nExpected: true\nReceived: false\n    at x', 'Expected: true, received: false'],
    ['', 'failed'],
  ])('%j', (raw, want) => expect(shortMessage(raw)).toBe(want));
});

describe('finding the day', () => {
  /** Tests that fail from a day onwards. */
  const world = (days: Record<string, string>) => vi.fn(async (day: string, ids: string[]) => new Set(ids.filter((id) => day >= days[id]!)));

  it('finds the first bad day in about ten runs', async () => {
    const run = world({ a: '2027-06-30', b: '2027-06-30' });
    expect([...(await findDays(['a', 'b'], '2026-12-28', '2027-12-25', run))]).toEqual([['a', '2027-06-30'], ['b', '2027-06-30']]);
    expect(run.mock.calls.length).toBeLessThanOrEqual(12);
    expect(run.mock.calls.slice(-2).map(([day]) => day)).toEqual(['2027-06-29', '2027-06-30']);
  });
  it.each(['2026-12-29', '2027-03-01', '2027-12-24', '2027-12-25'])('is exact on %s', async (day) =>
    expect((await findDays(['a'], '2026-12-28', '2027-12-25', world({ a: day }))).get('a')).toBe(day));
  it('gives each test its own day', async () =>
    expect(Object.fromEntries(await findDays(['a', 'b'], '2026-12-28', '2027-12-25', world({ a: '2027-09-01', b: '2027-02-14' })))).toEqual({ a: '2027-09-01', b: '2027-02-14' }));
  it('gives no exact day when the failure does not hold', async () => {
    let n = 0;
    expect((await findDays(['a'], '2026-12-28', '2027-12-25', async () => new Set(n++ > 3 ? ['a'] : []))).get('a')).toBeNull();
  });
  it('crosses the end of a year and a leap day', () => {
    expect(addDays('2026-12-31', 1)).toBe('2027-01-01');
    expect(addDays('2028-02-28', 1)).toBe('2028-02-29');
  });
});

describe('finding the line', () => {
  const failed = (file: string, line = 10): TestResult => ({ id: `${file} > t`, file, name: 't', status: 'failed', message: '20 !== 15', frames: [{ file, line }], line: null });
  const files = (all: Record<string, string>) => (path: string) => all[path] ?? null;
  const shop = {
    'test/basket.test.js': "import { pay } from '../src/basket.js';\nconst at = '2027-06-30';",
    'src/basket.js': "import { isOpen } from './offer.js';",
    'src/offer.js': "// Offer\nexport const OFFER = {};\nconst ENDS_ON = new Date('2027-06-30');",
  };

  it('finds a written date through imports, and ignores the test file', () =>
    expect(findLine(failed('test/basket.test.js'), '2027-06-30', files(shop))).toEqual(
      { file: 'src/offer.js', line: 3, code: "const ENDS_ON = new Date('2027-06-30');", rule: 'written_date' }));
  it.each(["new Date(2027, 5, 30)", "Date.UTC(2027, 5, 30, 12)", "'June 30, 2027'", "'30 Jun 2027'", "'2027/6/30'", "'2027-06-30T12:00:00Z'", "'2027-07-01'", "'2027-06-29'"])('knows %s', (date) =>
    expect(findLine(failed('test/basket.test.js'), '2027-06-30', files({ ...shop, 'src/offer.js': `const E = ${date};` }))).toMatchObject({ line: 1, rule: 'written_date' }));
  it.each(["new Date(2027, 6, 30)", "'2027-06-28'", "'12027-06-301'", "'2026-06-30'"])('does not mistake %s', (date) =>
    expect(findLine(failed('test/basket.test.js'), '2027-06-30', files({ ...shop, 'src/offer.js': `const E = ${date};` }))).toMatchObject({ rule: 'test' }));
  it('counts months from 1 in Python, and follows Python imports', () =>
    expect(findLine(failed('tests/test_shop.py'), '2027-06-30', files({
      'tests/test_shop.py': 'from shop.basket import pay', 'src/shop/basket.py': 'from . import offer', 'src/shop/offer.py': 'ENDS = date(2027, 6, 30)',
    }))).toMatchObject({ file: 'src/shop/offer.py', line: 1, rule: 'written_date' }));
  it("falls back to the test's own line when two lines have the date", () =>
    expect(findLine(failed('test/basket.test.js', 2), '2027-06-30', files({ ...shop, 'src/basket.js': "import './offer.js'; const x = '2027-06-30';" }))).toMatchObject({ file: 'test/basket.test.js', line: 2, rule: 'test' }));
  it('shows no written date when the exact day is unknown', () =>
    expect(findLine(failed('test/basket.test.js'), null, files(shop))).toMatchObject({ rule: 'test' }));
  it('says nothing when there is nothing to show', () =>
    expect(findLine({ ...failed('a.test.js'), frames: [] }, null, files({}))).toBeNull());
});
