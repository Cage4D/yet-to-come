import { formatDay } from './dates';
import type { Verdict } from './schema';

const tests = (n: number) => `${n} ${n === 1 ? 'test' : 'tests'}`;
/** More tests failing today than passing leaves too little to call a project safe. */
export const tooLittle = (passedToday: number, failedToday: number) => failedToday > passedToday;

type Seen = { verdict: Verdict; passedToday: number; failedToday: number; broken: number; futureDate: string };
/** What a visit saw, in plain sentences. It names tests that fail, and never calls a project broken. */
export function visitWords({ verdict, passedToday, failedToday, broken, futureDate }: Seen): string {
  const then = formatDay(futureDate);
  if (verdict === 'baseline_failing') return "No tests pass today, so there's nothing to compare.";
  const first = verdict === 'breaks'
    ? `${tests(passedToday)} pass today, and ${broken} of them ${broken === 1 ? 'fails' : 'fail'} on ${then}.`
    : passedToday === 1 ? `1 test passes today and on ${then}.` : `${passedToday} tests pass today and on ${then}.`;
  if (!failedToday) return first;
  if (tooLittle(passedToday, failedToday)) return `${first} Most of its tests, ${failedToday}, can't pass on our copy today, so this says little about the project.`;
  return `${first} We left out ${failedToday} that already ${failedToday === 1 ? 'fails' : 'fail'} today.`;
}
