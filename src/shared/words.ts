import { formatDay } from './dates';
import type { LedgerNight, Verdict } from './schema';

const tests = (n: number) => `${n} ${n === 1 ? 'test' : 'tests'}`;
/** When half its tests or more fail or are skipped today, too little ran to call a project safe. */
export const tooLittle = (passedToday: number, failedToday: number, skippedToday = 0) => failedToday + skippedToday >= passedToday;

type Seen = { verdict: Verdict; passedToday: number; failedToday: number; skippedToday?: number; filesNotRun: number; broken: number; futureDate: string };
/** What was left out, in words. A file that can't load on our copy is our limit, not a failing test. */
export function leftOutWords(tests: number, files: number): string {
  const parts = [
    tests ? `${tests} ${tests === 1 ? 'test that already fails' : 'tests that already fail'} today` : '',
    files ? `${files} test ${files === 1 ? 'file' : 'files'} that can't run on our copy` : '',
  ].filter(Boolean);
  return parts.length ? `We left out ${parts.join(' and ')}.` : '';
}
/** What a visit saw, in plain sentences. It names tests that fail, and never calls a project broken. `failedToday` counts files that couldn't run too. */
export function visitWords({ verdict, passedToday, failedToday, skippedToday = 0, filesNotRun, broken, futureDate }: Seen): string {
  const then = formatDay(futureDate);
  if (verdict === 'baseline_failing') return "No tests pass today, so there's nothing to compare.";
  const first = verdict === 'breaks'
    ? `${tests(passedToday)} pass today, and ${broken} of them ${broken === 1 ? 'fails' : 'fail'} on ${then}.`
    : passedToday === 1 ? `1 test passes today and on ${then}.` : `${passedToday} tests pass today and on ${then}.`;
  if (tooLittle(passedToday, failedToday, skippedToday)) {
    const not = skippedToday ? `Another ${failedToday + skippedToday} were skipped or can't pass on our copy today` : failedToday === passedToday ? `Another ${failedToday} can't pass on our copy today` : `Most of its tests, ${failedToday}, can't pass on our copy today`;
    return `${first} ${not}, so this says little about the project.`;
  }
  return [first, leftOutWords(failedToday - filesNotRun, filesNotRun)].filter(Boolean).join(' ');
}

const count = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;
/** One night in plain sentences. A night that was missed, ran late or stopped partway says so first. */
export function nightWords({ status, planned, lateStart, checked, tests, found }: LedgerNight): string {
  if (status === 'missed') return "The run due at 02:00 UTC didn't happen, so nothing was checked.";
  const late = lateStart ? `The run due at 02:00 UTC didn't happen. This one started at ${lateStart.slice(11, 16)} UTC instead.` : '';
  const saw = checked
    ? `We checked ${count(checked, 'project', 'projects')} and ${count(tests, 'test that passes', 'tests that pass')} today. ${found ? `We found ${count(found, 'new failure', 'new failures')}.` : 'Nothing new.'}`
    : status === 'running' ? '' : 'No project could be checked.';
  const cut = status === 'running' ? 'The run is still going.' : status === 'stopped' ? `The run stopped partway${planned ? `, before it had finished all ${planned} projects` : ''}.` : '';
  return [late, cut, saw].filter(Boolean).join(' ');
}
