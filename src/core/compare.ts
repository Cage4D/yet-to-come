import type { Report, TestResult } from './results';

export type Compared = {
  broken: TestResult[]; // passed today, failed with the later date
  alreadyFailing: string[]; // failed today, so left out
  safe: number; // passed on both dates
};

/** Compares today's code on two dates, by test id. */
export function compare(today: Report, later: Report): Compared {
  const after = new Map(later.tests.map((t) => [t.id, t]));
  const cannotLoad = new Map(later.brokenFiles.map((f) => [f.file, f]));
  const broken: TestResult[] = [];
  let safe = 0;
  for (const test of today.tests) {
    if (test.status !== 'passed') continue;
    const then = after.get(test.id), file = cannotLoad.get(test.file);
    if (then?.status === 'failed') broken.push(then);
    else if (then?.status === 'passed') safe++;
    // The date can stop a whole file from loading. Its tests vanish from the report, which is a failure and not a pass.
    else if (!then && file) broken.push({ ...test, status: 'failed', message: file.message, frames: file.frames });
  }
  return {
    broken,
    alreadyFailing: [...today.tests.filter((t) => t.status === 'failed').map((t) => t.id), ...today.brokenFiles.map((f) => f.file)],
    safe,
  };
}
