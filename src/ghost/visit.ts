import { lstatSync, readFileSync } from 'node:fs';
import { join, normalize } from 'node:path';
import { compare } from '../core/compare';
import { findDays } from '../core/day';
import { findLine, type ReadFile } from '../core/line';
import { count, testName, type Report, type TestResult } from '../core/results';
import type { RunnerMessage, VisitOrder } from '../shared/runner';
import type { Ghost } from '../shared/schema';
import { dateSeenBy, runTests as runAll, TimedOut } from './run-tests';

const MOST_TESTS = 3000, MOST_FILE = 2_000_000; // for a pasted project
const LIVE = 120, TAIL = 80; // 200 lines a ghost: the first as they happen, then the last ones
const looksFailed = (line: string) => /^\s*(✖|×|✗|●|FAIL\b|FAILED\b|ERROR\b|E {2,}|(\w+)?Error\b)|^\s*\S+ [!=]==? \S+$/.test(line);

/** One whole visit: Past, Present, Yet to Come, the repeats and the day. Everything is told through `say`. */
export async function visit(order: VisitOrder, say: (message: RunnerMessage) => void): Promise<void> {
  const ms = (order.ghostSeconds ?? 90) * 1000, today = new Date().toISOString().slice(0, 10);
  const { runner, futureDate, present, folders } = order, christmas = `${futureDate} 09:00:00`;
  const stranger = Boolean(order.stranger), end = order.stranger ? Date.now() + order.stranger.ms : Infinity;
  const runTests: typeof runAll = (options) => {
    const left = end - Date.now();
    if (left < 1000) throw new TimedOut('There was no time left');
    return runAll({ ...options, stranger, ms: Math.min(options.ms, left, options.root === order.past ? 30_000 : Infinity) });
  };

  const ghost = async (name: Ghost, root: string, clockDate: string, clock?: string): Promise<Report> => {
    say({ type: 'ghost_started', ghost: name, clockDate });
    const seen = await dateSeenBy(runner, root, clock, stranger);
    if (seen !== clockDate) throw new Error(`The clock says ${seen || 'nothing'}, not ${clockDate}`);
    let lines = 0;
    const tail: string[] = [], started = Date.now();
    const log = (line: string) => say({ type: 'log', ghost: name, line, failed: looksFailed(line) });
    const report = await runTests({
      runner, root, clock, ms, folders, files: order.files, mayLackRunner: name === 'past',
      onLine: (line) => { if (!line.trim()) return; if (lines++ < LIVE) log(line); else { tail.push(line); if (tail.length > TAIL) tail.shift(); } },
    });
    tail.forEach(log);
    say({
      type: 'ghost_finished', ghost: name, clockDate, passed: count(report, 'passed'), failed: count(report, 'failed') + report.brokenFiles.length,
      skipped: count(report, 'skipped'), durationMs: Date.now() - started,
      tests: [
        ...report.tests.map((t) => ({ id: t.id, status: t.status, message: t.message, file: t.file, line: t.frames.find((f) => f.file === t.file)?.line ?? t.line })),
        ...report.brokenFiles.map((f) => ({ id: f.file, status: 'failed' as const, message: f.message, file: f.file, line: f.frames[0]?.line ?? null })),
      ],
    });
    return report;
  };

  try {
    if (order.past) {
      try { await ghost('past', order.past, today); } catch (error) { if (!stranger) throw error; } // a stranger's old release says nothing about today's code
    }
    const now = await ghost('present', present, today);
    if (stranger && !now.tests.length && !now.brokenFiles.length) return say({ type: 'failed', code: 'no_tests', reason: 'No tests were found.' });
    if (stranger && now.tests.length > MOST_TESTS) return say({ type: 'failed', code: 'too_big', reason: `It has ${now.tests.length} tests. The most we take is ${MOST_TESTS}.` });
    if (count(now, 'passed') === 0) return say({ type: 'verdict', verdict: 'baseline_failing' });
    const later = await ghost('future', present, futureDate, christmas);

    if (order.proof) {
      const { testId, days } = order.proof, file = now.tests.find((t) => t.id === testId)?.file;
      for (const day of file ? days : []) {
        const report = await runTests({ runner, folders, root: present, clock: `${day} 12:00:00`, ms, files: [file!] });
        say({ type: 'dating', triedDate: day, passed: report.tests.some((t) => t.id === testId && t.status === 'passed') });
      }
    }

    // A failure only counts if it happens three times out of three, and the same test still passes today.
    const compared = compare(now, later);
    let broken = compared.broken;
    if (stranger && !broken.length && !compared.safe) return say({ type: 'failed', code: 'not_compared', reason: 'None of the tests that pass today ran on the later date.' });
    const filesOf = (ids: string[]) => [...new Set(broken.filter((t) => ids.includes(t.id)).map((t) => t.file))];
    const again = async (clock?: string) => {
      const report = await runTests({ runner, folders, root: present, clock, ms, files: filesOf(broken.map((t) => t.id)) });
      return clock ? new Set(compare(now, report).broken.map((t) => t.id)) : new Set(report.tests.filter((t) => t.status === 'passed').map((t) => t.id));
    };
    for (const clock of [christmas, christmas, undefined]) {
      if (!broken.length) break;
      const holds = await again(clock);
      broken = broken.filter((t) => holds.has(t.id));
    }
    if (!broken.length) return say({ type: 'verdict', verdict: 'safe' });
    for (const t of broken) say({ type: 'difference', testId: t.id, message: t.message });

    if (order.proof) return say({ type: 'verdict', verdict: 'breaks' });

    const days = await findDays(broken.map((t) => t.id), today, futureDate, async (day, ids) => {
      const report = await runTests({ runner, folders, root: present, clock: `${day} 12:00:00`, ms, files: filesOf(ids) });
      const failing = new Set(compare(now, report).broken.map((t) => t.id).filter((id) => ids.includes(id)));
      say({ type: 'dating', triedDate: day, passed: failing.size === 0 });
      return failing;
    }).catch((error) => { if (stranger && error instanceof TimedOut) return new Map<string, string | null>(); throw error; }); // we saw it fail, but ran out of time to find the day

    const read: ReadFile = (path) => {
      const inside = normalize(path);
      if (inside.startsWith('..') || inside.startsWith('/')) return null;
      try { const at = lstatSync(join(present, inside)); return at.isFile() && at.size < MOST_FILE ? readFileSync(join(present, inside), 'utf8') : null; } catch { return null; }
    };
    const earliestFirst = (a: TestResult, b: TestResult) => (days.get(a.id) ?? '9').localeCompare(days.get(b.id) ?? '9');
    for (const t of [...broken].sort(earliestFirst)) {
      const breaksOn = days.get(t.id) ?? null, where = findLine(t, breaksOn, read);
      say({
        type: 'finding', testId: t.id, title: testName(t.id).slice(0, 500), message: t.message, breaksOn,
        file: where?.file ?? null, line: where?.line ?? null, code: where?.code ?? null, lineRule: where?.rule ?? null,
      });
    }
    say({ type: 'verdict', verdict: 'breaks' });
  } catch (error) {
    const reason = String((error as Error).message).slice(0, 500), none = stranger && /no test(s| files| suites)? (were )?found/i.test(reason);
    say({ type: 'failed', code: error instanceof TimedOut ? 'timed_out' : none ? 'no_tests' : 'failed', reason });
  }
}
