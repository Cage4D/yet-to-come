'use client';
import { Notice, SiteHeader } from '@/components';
import './ledger.css';

export default function LedgerError() {
  return (
    <div className="ytc-root ytc-page ledger" data-theme="morning">
      <SiteHeader current="ledger" />
      <main><Notice level={1} title="We couldn't load the ledger." action={{ label: 'Try again', onPress: () => location.reload(), main: true }} /></main>
    </div>
  );
}
