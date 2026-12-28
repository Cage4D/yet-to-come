'use client';
import { useEffect, useState } from 'react';
import type { VisitDetail, VisitEvent } from '@/shared/schema';
import { applyEvent, emptyView, type VisitView, viewOf } from '@/shared/visit-view';

const LOST_TRIES = 3, CHECK_MS = 3000;

/** Follows a visit to its end. If events can't get through after 3 tries, asks every 3 seconds instead. */
export function useVisit(first: VisitDetail) {
  const over = first.status === 'done' || first.status === 'failed';
  const [detail, setDetail] = useState(first);
  const [view, setView] = useState<VisitView>(() => (over ? viewOf(first) : { ...emptyView(), stage: first.status === 'queued' ? 'queued' : 'starting', position: first.position ?? 0 }));
  const [lost, setLost] = useState(false);

  useEffect(() => {
    if (over) return;
    let gone = false, tries = 0, timer: ReturnType<typeof setTimeout> | undefined;
    const url = `/api/visits/${first.id}`;
    const get = async () => {
      const reply = await fetch(url, { cache: 'no-store' });
      if (!reply.ok) throw new Error(String(reply.status));
      return (await reply.json()).data as VisitDetail;
    };
    /** The gravestone, the fix and the end dates come with the saved visit. */
    const finish = async () => {
      try { const saved = await get(); if (!gone) { setDetail(saved); setLost(false); } }
      catch { if (!gone) { setLost(true); timer = setTimeout(finish, CHECK_MS); } }
    };
    const check = async () => {
      try {
        const now = await get();
        if (gone) return;
        setLost(false);
        setView(viewOf(now));
        if (now.status === 'done' || now.status === 'failed') { setDetail(now); return; }
      } catch { if (!gone) setLost(true); }
      if (!gone) timer = setTimeout(check, CHECK_MS);
    };

    const events = new EventSource(`${url}/events`);
    events.addEventListener('visit', (message) => {
      tries = 0;
      setLost(false);
      const event = JSON.parse((message as MessageEvent<string>).data) as VisitEvent;
      setView((v) => applyEvent(v, event));
      if (event.type === 'verdict' || event.type === 'failed') { events.close(); void finish(); }
    });
    events.onopen = () => setLost(false);
    events.onerror = () => {
      setLost(true);
      if (++tries >= LOST_TRIES || events.readyState === EventSource.CLOSED) { events.close(); void check(); }
    };
    return () => { gone = true; clearTimeout(timer); events.close(); };
  }, [first.id, over]);

  return { detail, view, lost, live: !over };
}
