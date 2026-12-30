'use client';
import { useCallback, useEffect, useState } from 'react';
import { CallButton, LastVisitLink, LinkField, Notice, RepoPicker } from '@/components';
import { callTheGhosts } from '@/shared/call';
import type { ApiError, RepoCard } from '@/shared/schema';

/** The live section. The heading and button are there before the projects arrive, and the night works without them. */
export function TrySection() {
  const [repos, setRepos] = useState<RepoCard[] | 'loading' | 'error'>('loading');
  const [slug, setSlug] = useState('');
  const [canPaste, setCanPaste] = useState(false); // the field appears only while pasting is switched on
  const [link, setLink] = useState('');
  const [starting, setStarting] = useState(false);
  const [refused, setRefused] = useState<ApiError['error'] | null>(null);

  const load = useCallback(async () => {
    setRepos('loading');
    try {
      const reply = await fetch('/api/repos', { cache: 'no-store' });
      if (!reply.ok) throw new Error(String(reply.status));
      const ready = ((await reply.json()).data as RepoCard[]).filter((r) => r.isReady);
      setRepos(ready);
      setSlug((now) => (ready.some((r) => r.slug === now) ? now : ready[0]?.slug ?? ''));
    } catch {
      setRepos('error');
    }
    try { setCanPaste((await (await fetch('/api/paste', { cache: 'no-store' })).json()).data.on === true); } catch { setCanPaste(false); }
  }, []);
  useEffect(() => {
    void load();
    // Coming back with the browser's own back button can restore this page exactly as it was left.
    const back = (e: PageTransitionEvent) => { if (e.persisted) { setStarting(false); void load(); } };
    addEventListener('pageshow', back);
    return () => removeEventListener('pageshow', back);
  }, [load]);

  const pasted = canPaste ? link.trim() : ''; // a pasted link takes the place of the chosen project
  const call = async () => {
    setStarting(true);
    setRefused(null);
    const reply = await callTheGhosts(pasted ? { githubLink: pasted } : { repoSlug: slug });
    if ('visitId' in reply) location.assign(`/visit/${reply.visitId}`); // a full page load, because the night has no cleanup
    else { setStarting(false); setRefused(reply.error); }
  };

  const list = Array.isArray(repos) ? repos : [], chosen = pasted ? undefined : list.find((r) => r.slug === slug);
  return (
    <section id="try" className="ytc-root" data-theme="morning">
      <h2>Try it live</h2>
      <p>Choose a project. The ghosts run its tests on all three dates while you watch.</p>
      <div className="ytc-stack try-parts">
        {repos === 'loading' && <div className="ytc-repos try-outline" role="status"><span className="ytc-only-read">Loading the projects</span><div /><div /><div /></div>}
        {repos === 'error' && <Notice level={3} title="We couldn't load the projects." action={{ label: 'Try again', onPress: load }} />}
        {Array.isArray(repos) && !list.length && <Notice level={3} title="No projects are ready yet. Check back soon." />}
        {list.length > 0 && <RepoPicker repos={list} value={pasted ? '' : slug} onChange={(s) => { setSlug(s); setLink(''); setRefused(null); }} />}
        {list.length > 0 && canPaste && <form className="try-form" onSubmit={(e) => { e.preventDefault(); if (pasted && !starting) void call(); }}>
          <LinkField value={link} disabled={starting} onChange={(l) => { setLink(l); setRefused(null); }} /></form>}
        {refused?.code !== 'visit_limit' && !(Array.isArray(repos) && !list.length) &&
          <CallButton status={starting ? 'starting' : chosen || pasted ? 'idle' : 'disabled'} onPress={call} />}
        <div role="status">
          {refused && <Notice level={3} title={refused.message} body={refused.latestVisitId ? undefined : refused.action}
            action={refused.latestVisitId ? { label: 'See the last visit', href: `/visit/${refused.latestVisitId}`, main: refused.code === 'visit_limit' } : undefined} />}
        </div>
        {chosen?.lastVisit && !refused && <LastVisitLink visitId={chosen.lastVisit.id} repoName={chosen.name} finishedAt={chosen.lastVisit.finishedAt} />}
      </div>
    </section>
  );
}
