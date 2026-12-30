import { readFileSync } from 'node:fs';
import { renderToStaticMarkup as html } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { FixView, GhostPanel, Gravestone, LiveLog, RepoPicker, SideBySide, SiteFooter } from '@/components';

const text = (s: string) => s.replace(/<[^>]*>/g, '').replace(/&#x27;/g, "'").replace(/\s+/g, ' ').trim();
const none = () => {};
const repo = { slug: 'humbug-coupons', name: 'humbug-coupons', language: 'node', isSample: true, isFeatured: true, isReady: true, lastVisit: null } as const;

describe('components', () => {
  it('always labels the sample, and only the sample', () => {
    expect(html(<RepoPicker repos={[repo]} value="humbug-coupons" onChange={none} />)).toContain('>Sample<');
    expect(html(<RepoPicker repos={[{ ...repo, isSample: false }]} value="" onChange={none} />)).not.toContain('Sample');
  });
  it('says when a project has no saved visit', () =>
    expect(text(html(<RepoPicker repos={[repo]} value="" onChange={none} />))).toContain('Not visited yet.'));
  it('writes pass and fail in words', () => {
    const s = text(html(<SideBySide testName="t" today={{ date: '2026-12-28' }} future={{ date: '2027-12-25', message: '20 !== 15' }} />));
    expect(s).toContain('Todaypasses'); expect(s).toContain('25 December 2027fails20, not 15');
  });
  it('renders text from a repo as plain text', () =>
    expect(html(<LiveLog live={false} lines={[{ text: '<img src=x onerror=alert(1)>', failed: true }]} />)).toContain('&lt;img'));
  it('opens the active and failed ghosts, and not a waiting one', () => {
    const at = (status: 'waiting' | 'active' | 'passed' | 'failed') =>
      html(<GhostPanel ghost="future" date="2027-12-25" status={status} counts={{ passed: 4, failed: 2 }} lines={[{ text: 'line', failed: false }]} />);
    expect(['waiting', 'active', 'passed', 'failed'].map((s) => at(s as 'waiting').includes('aria-expanded="true"'))).toEqual([false, true, false, true]);
    expect(text(at('failed'))).toContain("Today's code, on 25 December 20272 fail");
  });
  it('hides the wake button when there is no fix, and gives no exact day when there is none', () => {
    const s = html(<Gravestone project="p" breaksOn={null} file="a.js" line={3} code={null} />);
    expect(s).not.toContain('Wake up'); expect(text(s)).toContain('Breaks by Christmas 2027'); expect(text(s)).toContain('No fix yet.');
  });
  it('keeps long names inside the border, and leaves the sample as it was designed', () => {
    const long = html(<Gravestone project="owner/name" breaksOn={null} file="a/b.js" line={3} code={null} />);
    expect(long).toContain('ytc-stone-long'); expect(long).toContain('owner/<wbr/>name'); expect(text(long)).toContain('a/b.js, line 3');
    expect(html(<Gravestone project="humbug-coupons" breaksOn="2027-06-30" file="src/offer.js" line={3} code="const ENDS_ON = new Date(Date.UTC(2027, 5, 30));" />)).not.toContain('ytc-stone-long');
  });
  it('says so when a person opened the pull request', () => {
    const at = (openedBy: 'agent' | 'hand') => text(html(<FixView summary="s" diff={{ removed: [], added: [] }} openedBy={openedBy}
      proof={{ visitId: 'v', testCount: 6, all: true, futureDate: '2027-12-25', days: { count: 13, from: '2027-06-30', to: '2028-06-24' } }} pullRequestUrl="https://github.com" writtenBy="agent" writtenAt="2026-12-28T10:00:00Z" />));
    expect(at('hand')).toContain('by hand'); expect(at('agent')).not.toContain('by hand');
    expect(at('agent')).toContain('Claude Code wrote this change on 28 December 2026.'); expect(at('agent')).toContain('all 13 days we tried, from 30 June 2027 to 24 June 2028');
  });
  it('keeps the footer word for word, with both credit links', () => {
    const approved = readFileSync('docs/design/approved/index.html', 'utf8').match(/<footer><p>([\s\S]*?)<\/p>/)![1]!;
    const footer = html(<SiteFooter />);
    expect(text(footer.match(/<p>([\s\S]*?)<\/p>/)![1]!)).toBe(text(approved));
    for (const [, href] of approved.matchAll(/href="([^"]+)"/g)) expect(footer).toContain(href);
  });
});
