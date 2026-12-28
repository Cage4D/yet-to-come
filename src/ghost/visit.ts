import { readFileSync } from 'node:fs';
import { join, normalize } from 'node:path';
import { compare } from '../core/compare';
import { findDays } from '../core/day';
import { findLine, type ReadFile } from '../core/line';
import { count, testName, type Report, type TestResult } from '../core/results';
import type { RunnerMessage, VisitOrder } from '../shared/runner';
import type { Ghost } from '../shared/schema';
import { dateSeenBy, runTests, TimedOut } from './run-tests';

const LIVE = 120, TAIL = 80; // 200 lines a ghost: the first as they happen, then the last ones
const looksFailed = (line: string) => /^\s*(✖|×|✗|●|FAIL\b|FAILED\b|ERROR\b|E {2,}|(\w+)?Error\b)|^\s*\S+ [!=]==? \S+$/.test(line);

/** One whole visit: Past, Present, Yet to Come, the repeats and the day. Everything is told through `say`. */
export async function visit(order: VisitOrder, say: (message: RunnerMessage) => void): Promise<void> {
  const ms = (order.ghostSeconds ?? 90) * 1000, today = new Date().toISOString().slice(0, 10);
  const { runner, futureDate, present, folders } = order, christmas = `${futureDate} 09:00:00`;

  const ghost = async (name: Ghost, root: string, clockDate: string, clock?: string): Promise<Report> => {
    say({ type: 'ghost_started', ghost: name, clockDate });
    const seen = await dateSeenBy(runner, root, clock);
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
    await ghost('past', order.past, today);
    const now = await ghost('present', present, today);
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
    let broken = compare(now, later).broken;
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
    });

    const read: ReadFile = (path) => {
      const inside = normalize(path);
      if (inside.startsWith('..') || inside.startsWith('/')) return null;
      try { return readFileSync(join(present, inside), 'utf8'); } catch { return null; }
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
    say({ type: 'failed', code: error instanceof TimedOut ? 'timed_out' : 'failed', reason: String((error as Error).message).slice(0, 500) });
  }
}
