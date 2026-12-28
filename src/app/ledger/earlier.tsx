'use client';
import { useState } from 'react';
import { LedgerNight, Notice } from '@/components';
import type { Ledger, LedgerNight as Night } from '@/shared/schema';

export function EarlierNights({ first, cursor }: { first: Night[]; cursor: string | null }) {
  const [nights, setNights] = useState(first), [next, setNext] = useState(cursor);
  const [state, setState] = useState<'idle' | 'loading' | 'error'>('idle');
  const more = async () => {
    setState('loading');
    try {
      const reply = await fetch(`/api/ledger?cursor=${next}`, { cache: 'no-store' });
      if (!reply.ok) throw new Error(String(reply.status));
      const page = (await reply.json()).data as Ledger;
      setNights((had) => [...had, ...page.nights]);
      setNext(page.nextCursor);
      setState('idle');
    } catch { setState('error'); }
  };
  return (
    <section className="ledger-nights">
      <h2 className="ytc-heading">Earlier nights</h2>
      {nights.map((night) => <LedgerNight key={night.nightOf} night={night} />)}
      <div role="status">
        {state === 'error' && <Notice level={3} title="We couldn't load the earlier nights." action={{ label: 'Try again', onPress: more }} />}
        {next && state !== 'error' && <button className="ytc-link" type="button" onClick={more} disabled={state === 'loading'}>{state === 'loading' ? 'Loading…' : 'Show earlier nights'}</button>}
      </div>
    </section>
  );
}
