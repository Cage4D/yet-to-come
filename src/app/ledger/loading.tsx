import { SiteHeader } from '@/components';
import './ledger.css';

export default function Loading() {
  return (
    <div className="ytc-root ytc-page ledger" data-theme="morning">
      <SiteHeader current="ledger" />
      <main>
        <h1 className="ytc-title">What the ghosts found in Cage&apos;s projects</h1>
        <div className="ledger-outline" role="status"><span className="ytc-only-read">Loading the ledger</span><div /><div /><div /></div>
      </main>
    </div>
  );
}
