'use client';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { ClockShift, EndDateList, FixView, GhostPanel, Gravestone, InstallPanel, Notice, SafeResult, SampleLabel, SideBySide, SiteFooter, SiteHeader } from '@/components';
import { SEPARATOR } from '@/core/results';
import { callTheGhosts } from '@/shared/call';
import { formatDay } from '@/shared/dates';
import type { VisitDetail, VisitErrorCode } from '@/shared/schema';
import { tooLittle, visitWords } from '@/shared/words';
import { GHOSTS, type VisitView } from '@/shared/visit-view';
import { useVisit } from './use-visit';

const WENT_WRONG: Record<VisitErrorCode, string> = {
  fork_failed: "We couldn't start this visit.",
  timed_out: 'This visit took too long, so we stopped it.',
  worker_restarted: 'This visit was cut off.',
  unavailable: "That's all the live visits for now.",
  failed: "This visit stopped before it finished.",
  install_failed: "We couldn't install this project.",
  too_big: 'This project is too big for us to run.',
  no_tests: "We couldn't find any tests to run.",
  not_compared: "Its tests didn't run on both dates, so we can't compare.",
  made_way: 'Someone was waiting for a listed project, so we stopped this one.',
};
/** What a visitor can make of it, when the project is one they pasted. */
const PASTED_HELP: Partial<Record<VisitErrorCode, string>> = {
  timed_out: 'A pasted project gets 3 minutes to install and run.',
  install_failed: "We install from the project's own lockfile, on Node 26, without running install scripts.",
  no_tests: 'We looked in the top folder, using its own test runner.',
  made_way: 'You can paste it again later.',
};
const NAME = { past: 'Past', present: 'Present', future: 'Yet to Come' } as const;
const CLOCK_MS = 2300, READ_MS = 4500;

/** One sentence for people who can't see the page change. Never the log. */
function spoken(view: VisitView): string {
  if (view.stage === 'queued' && view.position > 0) return `You're number ${view.position} in line.`;
  if (view.verdict === 'breaks') return 'Finished. A test that passes today fails next Christmas.';
  if (view.verdict === 'safe' && view.ghosts.present.counts && tooLittle(view.ghosts.present.counts.passed, view.ghosts.present.counts.failed, view.ghosts.present.counts.skipped)) return "Finished. Too few tests ran to say it's safe.";
  if (view.verdict === 'safe') return "Finished. You're safe until next Christmas.";
  if (view.verdict === 'baseline_failing') return "This project's tests don't pass today, so we can't compare.";
  if (view.errorCode) return WENT_WRONG[view.errorCode];
  if (view.differences.length) return 'Same test, two dates. It passes today and fails next Christmas. Finding the day it breaks.';
  const ghost = [...GHOSTS].reverse().find((g) => view.ghosts[g].status !== 'waiting');
  if (!ghost) return view.install.status === 'active' ? 'Installing the project.' : 'Calling the ghosts…';
  const { status, counts } = view.ghosts[ghost];
  return counts ? `${NAME[ghost]} finished. ${counts.passed} pass, ${counts.failed} fail.` : status === 'active' ? `${NAME[ghost]} is running.` : '';
}

/** Brings a part into view once, when it appears, unless the reader has moved the page themselves. */
function useFollow(live: boolean) {
  const moved = useRef(false), free = useRef(0);
  useEffect(() => {
    if (!live) return;
    const mine = () => { moved.current = true; };
    const keys = (e: KeyboardEvent) => { if (['ArrowDown', 'ArrowUp', 'PageDown', 'PageUp', 'Home', 'End', ' ', 'Tab'].includes(e.key)) mine(); };
    const drag = (e: PointerEvent) => { if (e.clientX >= document.documentElement.clientWidth) mine(); };
    addEventListener('wheel', mine, { passive: true }); addEventListener('touchmove', mine, { passive: true });
    addEventListener('keydown', keys); addEventListener('pointerdown', drag);
    return () => { removeEventListener('wheel', mine); removeEventListener('touchmove', mine); removeEventListener('keydown', keys); removeEventListener('pointerdown', drag); };
  }, [live]);
  /** `hold` is how long this part keeps the screen before the next one may take it. The result itself is already on the page. */
  return useRef((part: HTMLElement, hold: number, block?: ScrollLogicalPosition) => {
    const at = Math.max(performance.now(), free.current);
    free.current = at + hold;
    const timer = setTimeout(() => { if (!moved.current) show(part, block); }, at - performance.now());
    return () => { clearTimeout(timer); if (free.current === at + hold) free.current = at; };
  }).current;
}
const still = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
const show = (part: HTMLElement, block: ScrollLogicalPosition = 'start') => part.scrollIntoView({ behavior: still() ? 'instant' : 'smooth', block });

type Follow = ReturnType<typeof useFollow>;
function Part({ live, follow, screen, children }: { live: boolean; follow: Follow; screen?: boolean; children: ReactNode }) {
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => (live ? follow(box.current!, READ_MS) : undefined), [live, follow]);
  return <div ref={box} className={`visit-part${screen ? ' is-screen' : ''}${live ? ' is-new' : ''}`}>{children}</div>;
}

/** The date runs for a moment, and nothing takes the screen from it. It sits above the other parts, so it always asks first. */
function Clock({ today, future, shifted, live, follow }: { today: string; future: string; shifted: boolean; live: boolean; follow: Follow }) {
  const box = useRef<HTMLDivElement>(null), run = live && shifted;
  useEffect(() => (run ? follow(box.current!, still() ? 0 : CLOCK_MS, 'nearest') : undefined), [run, follow]);
  return <div ref={box} className="visit-clock"><ClockShift from={today} to={shifted ? future : today} active={run} /></div>;
}

function Failed({ detail, code }: { detail: VisitDetail; code: VisitErrorCode }) {
  const [state, setState] = useState<'idle' | 'starting' | string>('idle');
  const again = async () => {
    setState('starting');
    const reply = await callTheGhosts({ repoSlug: detail.repo.slug });
    if ('visitId' in reply) location.assign(`/visit/${reply.visitId}`);
    else setState(reply.error.message);
  };
  const last = detail.lastSavedVisit;
  if (detail.repo.isPasted) return (
    <div className="ytc-stack">
      <Notice title={WENT_WRONG[code]} body={PASTED_HELP[code]} action={{ label: 'Choose another project', href: '/#try', main: true }} />
      {detail.why && ['install_failed', 'too_big', 'failed'].includes(code) && <><h3 className="ytc-only-read">What it said</h3><p className="visit-names">{detail.why}</p></>}
    </div>
  );
  return (
    <Notice title={state === 'idle' || state === 'starting' ? WENT_WRONG[code] : state} body="Nothing is wrong with the project."
      action={state === 'idle' ? { label: 'Try again', onPress: again, main: true } : state === 'starting' ? { label: 'Calling the ghosts…', onPress: () => {}, main: true } : undefined}
      also={last ? { label: 'See the last visit', href: `/visit/${last.id}` } : undefined} />
  );
}

function LeftOut({ tests, files }: { tests: string[]; files: string[] }) {
  if (!tests.length && !files.length) return null;
  const names = [...tests, ...files];
  return (
    <section className="ytc-stack visit-left-out">
      {tests.length > 0 && <p>{tests.length === 1 ? '1 test already fails today. We left it out.' : `${tests.length} tests already fail today. We left them out.`}</p>}
      {files.length > 0 && <p>{files.length === 1 ? "1 test file can't run on our copy. We left it out." : `${files.length} test files can't run on our copy. We left them out.`}</p>}
      <ul className="visit-names">{names.slice(0, 20).map((t) => <li key={t}>{t}</li>)}{names.length > 20 && <li>and {names.length - 20} more</li>}</ul>
    </section>
  );
}

export function Visit({ first }: { first: VisitDetail }) {
  const { detail, view, lost, live } = useVisit(first);
  const [awake, setAwake] = useState(false);
  const [settled, setSettled] = useState(false); // the server and the browser agree on the first picture, then the clock may move
  useEffect(() => setSettled(true), []);
  const follow = useFollow(live);
  const morning = useRef<HTMLDivElement>(null);

  const { finding, fix, repo } = detail;
  const today = view.ghosts.present.date ?? view.ghosts.past.date ?? detail.createdAt.slice(0, 10);
  const shifted = view.ghosts.future.date !== null;
  const shown = finding ? { testName: finding.title, message: finding.message } : view.differences[0];
  const canWake = Boolean(fix?.proof && fix.pullRequestUrl && fix.summary);
  const waiting = view.stage === 'queued' && view.position > 0;
  const calling = live && !waiting && view.install.status === 'waiting' && GHOSTS.every((g) => view.ghosts[g].status === 'waiting');
  const finished = view.stage === 'done' || view.stage === 'failed';

  const wake = () => { setAwake(true); requestAnimationFrame(() => { show(morning.current!); morning.current!.querySelector('h2')!.focus({ preventScroll: true }); }); };
  const present = view.ghosts.present.counts, little = present !== null && tooLittle(present.passed, present.failed, present.skipped);
  const files = detail.alreadyFailing.filter((t) => !t.includes(SEPARATOR)); // a whole file, not a test in it
  const theme = awake || view.verdict === 'safe' ? 'morning' : 'night';

  return (
    <div className="ytc-root ytc-page visit" data-theme={theme}>
      <SiteHeader />
      <main>
        <p className="ytc-only-read" role="status">{live ? spoken(view) : ''}</p>
        <section className="visit-ghosts">
          <div className="visit-head">
            <h1 className="ytc-heading">{repo.name}</h1>
            {repo.isSample && <SampleLabel />}
          </div>
          {repo.isSample && <p className="ytc-fine">We made this small project for the demo. The tests, the failure and the fix are real.</p>}
          {repo.isPasted && <p className="ytc-fine">Someone pasted a link to this public project. Anyone with the link to this page can see these results.</p>}
          <Clock today={today} future={detail.futureDate} shifted={shifted} live={live && settled} follow={follow} />
          {!live && finished && <p>{detail.isProof ? 'This run checked a fix' : 'This visit ran'} on {formatDay(detail.finishedAt ?? detail.createdAt)}.</p>}
          {waiting && <Notice title={`You're number ${view.position} in line.`} body={view.again ? "Someone chose a listed project, so we stopped yours. It starts again by itself." : 'Visits run one at a time.'}
            action={detail.lastSavedVisit ? { label: 'See the last visit', href: `/visit/${detail.lastSavedVisit.id}` } : undefined} />}
          {calling && !lost && <p>Calling the ghosts…</p>}
          {lost && <p>Reconnecting…</p>}
          <h2 className="ytc-only-read">The three ghosts</h2>
          <div className="ytc-ghosts">
            {repo.isPasted && <InstallPanel {...view.install} />}
            {GHOSTS.map((g) => <GhostPanel key={g} ghost={g} date={detail.futureDate} status={view.ghosts[g].status} counts={view.ghosts[g].counts} lines={view.ghosts[g].lines} />)}
          </div>
          {finished && view.verdict !== 'baseline_failing' && <LeftOut tests={detail.alreadyFailing.filter((t) => !files.includes(t))} files={files} />}
        </section>

        {view.errorCode && <Part live={live} follow={follow}><Failed detail={detail} code={view.errorCode} /></Part>}
        {view.verdict === 'baseline_failing' && <Part live={live} follow={follow}>
          <Notice title="This project's tests don't pass today, so we can't compare." body={repo.isPasted ? 'Tests that need a database, the internet or a build step can fail on our copy.' : undefined} action={{ label: 'Choose another project', href: '/#try' }} />
        </Part>}

        {shown && view.stage !== 'failed' && view.verdict !== 'safe' && <Part live={live} follow={follow} screen>
          <SideBySide testName={shown.testName} today={{ date: today }} future={{ date: detail.futureDate, message: shown.message }} />
          {view.verdict === null && <p className="visit-finding">Finding the day it breaks…{view.tried && <span aria-hidden="true"> {formatDay(view.tried.date)} {view.tried.passed ? 'passes' : 'fails'}.</span>}</p>}
        </Part>}

        {finding && view.verdict === 'breaks' && <>
          <Part live={live} follow={follow} screen>
            <Gravestone project={repo.name} breaksOn={finding.breaksOn} file={finding.file} line={finding.line} code={finding.code}
              more={detail.otherFindings.length ? { count: detail.otherFindings.length, href: '#more' } : undefined} onWake={canWake ? wake : undefined} />
          </Part>
          {awake && fix && <div ref={morning} className="visit-part is-screen">
            <FixView summary={fix.summary!} diff={fix} proof={fix.proof!} pullRequestUrl={fix.pullRequestUrl!} openedBy={fix.openedBy ?? 'agent'} writtenBy={fix.writtenBy} writtenAt={fix.createdAt} />
          </div>}
          {detail.otherFindings.length > 0 && <section id="more" className="visit-part ytc-stack">
            <h2 className="ytc-heading">Also breaking</h2>
            <ul className="ytc-list">{detail.otherFindings.map((f) => (
              <li key={f.id}><span>{f.breaksOn ? <time dateTime={f.breaksOn}>{formatDay(f.breaksOn)}</time> : 'By Christmas 2027'}</span><span>{f.title}</span><span className="ytc-fine">{f.file}{f.line ? `, line ${f.line}` : ''}</span></li>
            ))}</ul>
          </section>}
        </>}

        {view.verdict === 'safe' && <Part live={live} follow={follow}>
          {little ? <Notice title="Too few tests ran to say it's safe." body={visitWords({ verdict: 'safe', passedToday: present!.passed, failedToday: present!.failed, skippedToday: present!.skipped, filesNotRun: files.length, broken: 0, futureDate: detail.futureDate })} />
          : <SafeResult testCount={view.ghosts.future.counts?.passed ?? 0} all={!detail.alreadyFailing.length && !view.ghosts.future.counts?.failed && !present?.skipped} />}
        </Part>}
        {(view.verdict === 'safe' || view.verdict === 'breaks') && detail.endDates.length > 0 && <div className="visit-part"><EndDateList items={detail.endDates} /></div>}
      </main>
      <SiteFooter />
    </div>
  );
}
