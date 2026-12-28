import { z } from 'zod';
import { Ghost, Verdict } from './schema';

/** What the runner on the Ghost prints, one JSON object a line. Home drops any line that doesn't match. */
const Day = z.iso.date(), Count = z.int().nonnegative(), Text = z.string().max(500);

export const RunnerTest = z.object({
  id: z.string().max(1000), status: z.enum(['passed', 'failed', 'skipped']), message: Text.nullable(),
  file: z.string().max(500), line: z.int().positive().nullable(),
});
export const RunnerMessage = z.discriminatedUnion('type', [
  z.object({ type: z.literal('ghost_started'), ghost: Ghost, clockDate: Day }),
  z.object({ type: z.literal('log'), ghost: Ghost, line: Text, failed: z.boolean() }),
  z.object({
    type: z.literal('ghost_finished'), ghost: Ghost, clockDate: Day, passed: Count, failed: Count, skipped: Count, durationMs: Count,
    tests: z.array(RunnerTest).max(20_000),
  }),
  z.object({ type: z.literal('difference'), testId: z.string().max(1000), message: Text.nullable() }),
  z.object({ type: z.literal('dating'), triedDate: Day, passed: z.boolean() }),
  z.object({
    type: z.literal('finding'), testId: z.string().max(1000), title: Text, message: Text.nullable(), breaksOn: Day.nullable(),
    file: z.string().max(500).nullable(), line: z.int().positive().nullable(), code: Text.nullable(),
    lineRule: z.enum(['stack', 'written_date', 'test']).nullable(),
  }),
  z.object({ type: z.literal('verdict'), verdict: Verdict }),
  z.object({ type: z.literal('failed'), code: z.enum(['timed_out', 'failed']), reason: Text }),
]);
export type RunnerMessage = z.infer<typeof RunnerMessage>;
/** Given to the runner as its one argument. */
export type VisitOrder = { runner: 'vitest' | 'jest' | 'node-test' | 'pytest'; futureDate: string; past: string; present: string; ghostSeconds?: number; proof?: Proof };
/** Given when a fix is being proven: the test it mends must pass on every one of these days too. There's no search for a day. */
export type Proof = { testId: string; days: string[] };
