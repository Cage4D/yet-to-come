import { describe, expect, it } from 'vitest';
import { formatAgo, formatDay } from '@/shared/dates';
import { CreateVisitRequest, Finding, VisitEvent } from '@/shared/schema';

describe('visit events', () => {
  it('accepts a real event and fills in the default', () =>
    expect(VisitEvent.parse({ seq: 1, type: 'log', payload: { ghost: 'past', line: 'ok' } }).payload).toEqual({ ghost: 'past', line: 'ok', failed: false }));
  it.each([
    { seq: 1, type: 'made_up', payload: {} },
    { seq: 1, type: 'ghost_finished', payload: { ghost: 'past', passed: -1, failed: 0 } },
    { seq: 1, type: 'dating', payload: { triedDate: '2027-02-30', passed: true } },
    { seq: 1, type: 'log', payload: { ghost: 'past', line: 'x'.repeat(501) } },
  ])('drops a line that does not match: %j', (line) => expect(VisitEvent.safeParse(line).success).toBe(false));
});

describe('findings', () => {
  const base = { id: 'a', title: 't', message: null, state: 'new', firstSeenAt: '2026-12-28T10:00:00Z', lastSeenAt: '2026-12-28T10:00:00Z' };
  it('needs a source for a published date', () => {
    expect(Finding.safeParse({ ...base, kind: 'scheduled', breaksOn: '2027-04-30' }).success).toBe(false);
    expect(Finding.safeParse({ ...base, kind: 'scheduled', breaksOn: '2027-04-30', sourceUrl: 'https://nodejs.org' }).success).toBe(true);
    expect(Finding.safeParse({ ...base, kind: 'scheduled', breaksOn: '2027-04-30', sourceUrl: 'javascript:alert(1)' }).success).toBe(false);
  });
});

it('refuses extra fields when starting a visit', () =>
  expect(CreateVisitRequest.safeParse({ repoSlug: 'a', githubUrl: 'https://example.com' }).success).toBe(false));

it('writes dates the same way in every timezone', () => {
  expect(formatDay('2027-06-30')).toBe('30 June 2027');
  const now = Date.parse('2026-12-28T12:00:00Z');
  expect([formatAgo('2026-12-28T11:59:40Z', now), formatAgo('2026-12-28T11:59:00Z', now), formatAgo('2026-12-28T10:00:00Z', now), formatAgo('2026-12-26T10:00:00Z', now)])
    .toEqual(['just now', '1 minute ago', '2 hours ago', '26 December 2026']);
});
