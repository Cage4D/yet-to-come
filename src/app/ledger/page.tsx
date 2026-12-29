import type { Metadata } from 'next';
import { LedgerNight, LedgerProjects, Notice, SiteFooter, SiteHeader } from '@/components';
import { getLedger } from '@/db/ledger';
import { siteDb } from '@/db/site';
import { EarlierNights } from './earlier';
import './ledger.css';

export const dynamic = 'force-dynamic';
export const metadata: Metadata = { title: 'Ledger: Yet to Come' };

/** True for a night in the last day and a half, so an old one is never called last night. */
const recent = (nightOf: string) => Date.now() - Date.parse(nightOf) < 48 * 3_600_000;

export default function LedgerPage() {
  const { waiting, repos, openSource, held, nights, nextCursor } = getLedger(siteDb()), [latest, ...earlier] = nights;
  const failing = openSource.filter((r) => r.findings.length).length;
  return (
    <div className="ytc-root ytc-page ledger" data-theme="morning">
      <SiteHeader current="ledger" />
      <main>
        <h1 className="ytc-title">What the ghosts found in Cage&apos;s projects</h1>
        <p className="ytc-measure">This is the log of Cage&apos;s own agent. It lives on a Sprite, checks Cage&apos;s side projects, finds what will break by next Christmas, and writes a fix for Cage to read.</p>
        {latest ? <LedgerNight night={latest} heading={recent(latest.nightOf) ? 'Last night' : 'The latest night'} waiting={waiting} /> : <Notice title="The first night's visit hasn't happened yet." />}
        {repos.length > 0 && <section className="ytc-stack">
          <h2 className="ytc-heading">Where each project stands</h2>
          <LedgerProjects repos={repos} />
        </section>}
        {openSource.length > 0 && <section className="ytc-stack">
          <h2 className="ytc-heading">Open-source projects we checked</h2>
          <p className="ytc-measure">
            We chose these ourselves. They aren&apos;t partners or users of Yet to Come. We checked {openSource.length + held}, and {failing} of the {openSource.length} shown here {failing === 1 ? 'has' : 'have'} tests that pass today and fail with the later date.
            {held > 0 && ` We don't name the other ${held === 1 ? 'one' : held} yet, because ${held === 1 ? 'its' : 'their'} maintainers haven't been told what we saw.`}{' '}
            We report what we saw and don&apos;t write fixes for them.
          </p>
          <LedgerProjects repos={openSource} />
        </section>}
        {(earlier.length > 0 || nextCursor) && <EarlierNights first={earlier} cursor={nextCursor} />}
      </main>
      <SiteFooter />
    </div>
  );
}
