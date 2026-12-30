'use client';
import { useState, type ReactNode } from 'react';
import {
  CallButton, ClockShift, CodeChange, EndDateList, FixView, GhostPanel, Gravestone, HowItWorks, InstallPanel, LastVisitLink, LedgerNight, LinkField, LiveLog,
  Notice, RepoPicker, SafeResult, SampleLabel, SideBySide, SiteFooter, SiteHeader, StoryPanel, TextLink,
} from '@/components';
import type { LogLine, RepoCard, ScheduledFinding } from '@/shared/schema';
import './gallery.css';

/** Example data for looking at components. This page doesn't exist in production, and nothing here is saved or shown to visitors. */
const NOW = Date.parse('2026-12-28T12:00:00Z');
const log = (text: string, failed = false): LogLine => ({ text, failed });
const passing = ['adds up the basket: passed', 'an empty basket costs nothing: passed', 'full price at the till: passed'].map((t) => log(t));
const failing = [log('node --test'), log('adds up the basket: passed'), log('the coupon takes 25% off: failed', true), log('20 !== 15', true)];
const repos: RepoCard[] = [
  { slug: 'humbug-coupons', name: 'humbug-coupons', language: 'node', isSample: true, isFeatured: true, isReady: true,
    lastVisit: { id: 'example', finishedAt: '2026-12-28T10:00:00Z', verdict: 'breaks', breaksOn: '2027-06-30' } },
  { slug: 'countersign', name: 'Countersign', language: 'node', isSample: false, isFeatured: false, isReady: true, lastVisit: null },
  { slug: 'rowproof', name: 'Rowproof', language: 'python', isSample: false, isFeatured: false, isReady: true,
    lastVisit: { id: 'example-2', finishedAt: '2026-12-27T10:00:00Z', verdict: 'safe', breaksOn: null } },
];
const endDates: ScheduledFinding[] = [{
  id: 'node22', kind: 'scheduled', title: 'Support for Node 22 ends', message: null, state: 'new', breaksOn: '2027-04-30',
  firstSeenAt: '2026-12-28T10:00:00Z', lastSeenAt: '2026-12-28T10:00:00Z',
  sourceUrl: 'https://raw.githubusercontent.com/nodejs/Release/main/schedule.json',
}];
const stone = { project: 'humbug-coupons', file: 'src/offer.js', line: 3, code: "const ENDS_ON = new Date('2027-06-30');" };
const diff = {
  removed: ["const ENDS_ON = new Date('2027-06-30');"],
  added: ['const ENDS_ON = new Date(Date.UTC(new Date().getUTCFullYear() + 1, 5, 30));'],
};
const proof = { visitId: 'example', testCount: 6, all: true, futureDate: '2027-12-25', days: { count: 13, from: '2027-06-30', to: '2028-06-24' } };
const none = () => {};

function Part({ name, theme = 'night', children }: { name: string; theme?: 'night' | 'morning'; children: ReactNode }) {
  return (
    <section className="dev-part ytc-root" data-theme={theme} data-part={name} style={{ padding: 0 }}>
      <p className="dev-label">{name}</p>
      <div style={{ padding: '20px 32px 48px' }}>{children}</div>
    </section>
  );
}

function Picker() {
  const [value, setValue] = useState('humbug-coupons');
  return <RepoPicker repos={repos} value={value} onChange={setValue} />;
}
function Paste() {
  const [link, setLink] = useState('');
  return <LinkField value={link} onChange={setLink} />;
}
function Shift() {
  const [run, setRun] = useState(0);
  return <><ClockShift key={run} from="2026-12-28" to="2027-12-25" active={run > 0} /><TextLink onPress={() => setRun(run + 1)}>Move the clock</TextLink></>;
}
function Streaming() {
  const [lines, setLines] = useState(failing);
  return <><LiveLog lines={lines} live /><TextLink onPress={() => setLines([...lines, ...passing])}>Add three lines</TextLink></>;
}

export function Gallery() {
  return (
    <main className="dev" data-theme="morning">
      <header className="ytc-root"><h1 className="ytc-title">Components</h1><p>Development only. Everything on this page is example data.</p></header>
      <Part name="SiteHeader, home"><SiteHeader current="home" /></Part>
      <Part name="SiteHeader, ledger" theme="morning"><SiteHeader current="ledger" /></Part>
      <Part name="CallButton, idle"><CallButton status="idle" onPress={none} /></Part>
      <Part name="CallButton, starting"><CallButton status="starting" onPress={none} /></Part>
      <Part name="CallButton, disabled" theme="morning"><CallButton status="disabled" onPress={none} /></Part>
      <Part name="TextLink, link and button"><TextLink href="#top">See the last visit</TextLink> <TextLink onPress={none}>Show earlier nights</TextLink></Part>
      <Part name="SampleLabel" theme="morning"><SampleLabel /></Part>
      <Part name="RepoPicker" theme="morning"><Picker /></Part>
      <Part name="LinkField" theme="morning"><Paste /></Part>
      <Part name="InstallPanel, waiting, active, done, stopped"><div className="ytc-ghosts">
        <InstallPanel status="waiting" step={null} ms={null} /><InstallPanel status="active" step="present" ms={null} /><InstallPanel status="passed" step="block" ms={24000} /><InstallPanel status="stopped" step="copy" ms={null} />
      </div></Part>
      <Part name="LastVisitLink" theme="morning"><LastVisitLink visitId="example" repoName="humbug-coupons" finishedAt="2026-12-28T10:00:00Z" now={NOW} /></Part>
      <Part name="LastVisitLink, older" theme="morning"><LastVisitLink visitId="example" repoName="humbug-coupons" finishedAt="2026-12-26T10:00:00Z" now={NOW} /></Part>
      <Part name="StoryPanel"><div style={{ position: 'relative', height: 260 }}><StoryPanel title="Past" line="Your last release, today." result="All 3 tests pass." /></div></Part>
      <Part name="GhostPanel, waiting, active, passed, failed">
        <div className="ytc-ghosts">
          <GhostPanel ghost="past" date="2026-12-28" status="passed" counts={{ passed: 3, failed: 0 }} lines={passing} />
          <GhostPanel ghost="present" date="2026-12-28" status="active" counts={null} lines={passing} />
          <GhostPanel ghost="present" date="2026-12-28" status="active" counts={null} lines={[]} />
          <GhostPanel ghost="future" date="2027-12-25" status="waiting" counts={null} lines={[]} />
          <GhostPanel ghost="future" date="2027-12-25" status="failed" counts={{ passed: 4, failed: 2 }} lines={failing} />
        </div>
      </Part>
      <Part name="ClockShift"><Shift /></Part>
      <Part name="LiveLog, live"><Streaming /></Part>
      <Part name="SideBySide"><SideBySide testName="the coupon takes 25% off" today={{ date: '2026-12-28' }} future={{ date: '2027-12-25', message: '20 !== 15' }} /></Part>
      <Part name="Gravestone"><Gravestone {...stone} breaksOn="2027-06-30" more={{ count: 1, href: '#more' }} onWake={none} /></Part>
      <Part name="Gravestone, no exact day, no fix yet"><Gravestone {...stone} breaksOn={null} /></Part>
      <Part name="CodeChange" theme="morning"><CodeChange {...diff} /></Part>
      <Part name="FixView" theme="morning"><FixView summary="The coupon's end date was typed into the code. Now the code works it out each year." diff={diff} proof={proof} pullRequestUrl="https://github.com/Cage4D/humbug-coupons/pulls" openedBy="agent" writtenBy="agent" writtenAt="2026-12-28T10:00:00Z" /></Part>
      <Part name="FixView, opened by hand" theme="morning"><FixView summary="The coupon's end date was typed into the code." diff={diff} proof={proof} pullRequestUrl="https://github.com/Cage4D/humbug-coupons/pulls" openedBy="hand" writtenBy="agent" writtenAt="2026-12-28T10:00:00Z" /></Part>
      <Part name="SafeResult" theme="morning"><SafeResult testCount={551} /></Part>
      <Part name="EndDateList" theme="morning"><EndDateList items={endDates} /></Part>
      <Part name="LedgerNight" theme="morning">
        <LedgerNight heading="Last night" night={{ nightOf: '2026-12-27', checked: 2, tests: 557, found: 1, status: 'finished', planned: 2, lateStart: null, remembered: 1, did: [], entries: [
          { repoSlug: 'humbug-coupons', repoName: 'humbug-coupons', isSample: true, visitId: 'example', message: 'Found a new failure and opened a fix', pullRequestUrl: 'https://github.com/Cage4D/humbug-coupons/pulls' },
          { repoSlug: 'rowproof', repoName: 'Rowproof', isSample: false, visitId: 'example-2', message: 'Nothing new', pullRequestUrl: null },
        ] }} />
      </Part>
      <Part name="Notice, in line"><Notice title="You're number 2 in line." body="Visits run one at a time." action={{ label: 'See the last visit', href: '#' }} /></Part>
      <Part name="Notice, couldn't start"><Notice title="We couldn't start this visit." body="Nothing is wrong with the project. Try again, or see the last one." action={{ label: 'Try again', onPress: none, main: true }} /></Part>
      <Part name="Notice, limit reached" theme="morning"><Notice title="That's all the live visits for now." body="You can still see everything the last one found." action={{ label: 'See the last visit', href: '#' }} /></Part>
      <Part name="Notice, empty ledger" theme="morning"><Notice title="The first night's visit hasn't happened yet." /></Part>
      <Part name="HowItWorks" theme="morning"><HowItWorks /></Part>
      <Part name="SiteFooter" theme="morning"><SiteFooter /></Part>
    </main>
  );
}
