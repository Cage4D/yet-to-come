import { testName } from '@/core/results';
import type { Difference, Ghost, LogLine, Verdict, VisitDetail, VisitErrorCode, VisitEvent } from './schema';

export type GhostStatus = 'waiting' | 'active' | 'passed' | 'failed' | 'stopped' | 'skipped';
export type GhostView = { status: GhostStatus; date: string | null; counts: { passed: number; failed: number } | null; lines: LogLine[] };
/** What the page shows of a visit. A live visit and a saved one end up with the same view. */
export type VisitView = {
  seq: number;
  stage: 'queued' | 'starting' | 'running' | 'done' | 'failed';
  position: number;
  ghosts: Record<Ghost, GhostView>;
  differences: Difference[];
  tried: { date: string; passed: boolean } | null;
  verdict: Verdict | null;
  errorCode: VisitErrorCode | null;
};

export const GHOSTS: Ghost[] = ['past', 'present', 'future'];
const MAX_LINES = 200;
const nobody = (): GhostView => ({ status: 'waiting', date: null, counts: null, lines: [] });
export const emptyView = (): VisitView => ({
  seq: 0, stage: 'starting', position: 0, ghosts: { past: nobody(), present: nobody(), future: nobody() }, differences: [], tried: null, verdict: null, errorCode: null,
});

/** Once a visit ends, nobody is still running or waiting. */
function end(view: VisitView): VisitView {
  const ghosts = { ...view.ghosts };
  for (const g of GHOSTS) {
    if (ghosts[g].status === 'active') ghosts[g] = { ...ghosts[g], status: 'stopped' };
    if (ghosts[g].status === 'waiting') ghosts[g] = { ...ghosts[g], status: 'skipped' };
  }
  return { ...view, ghosts };
}

export function applyEvent(view: VisitView, event: VisitEvent): VisitView {
  if (event.seq <= view.seq) return view; // seen before, after a reconnect
  const next = { ...view, seq: event.seq };
  const ghost = (name: Ghost, change: Partial<GhostView>) => ({ ...next, ghosts: { ...view.ghosts, [name]: { ...view.ghosts[name], ...change } } });
  switch (event.type) {
    case 'queued': return { ...next, stage: 'queued', position: event.payload.position };
    case 'forked': return { ...next, stage: 'running' };
    case 'ghost_started': return { ...ghost(event.payload.ghost, { status: 'active', date: event.payload.clockDate }), stage: 'running' };
    case 'log': {
      const { ghost: name, line, failed } = event.payload;
      return ghost(name, { lines: [...view.ghosts[name].lines, { text: line, failed }].slice(-MAX_LINES) });
    }
    case 'ghost_finished': {
      const { ghost: name, passed, failed } = event.payload;
      return ghost(name, { status: failed ? 'failed' : 'passed', counts: { passed, failed } });
    }
    case 'difference': return { ...next, differences: [...view.differences, { ...event.payload, testName: testName(event.payload.testId) }] };
    case 'dating': return { ...next, tried: { date: event.payload.triedDate, passed: event.payload.passed } };
    case 'verdict': return end({ ...next, stage: 'done', verdict: event.payload.verdict });
    case 'failed': return end({ ...next, stage: 'failed', errorCode: event.payload.code });
  }
}

/** For a saved visit, and for checking on a live one when events can't get through. */
export function viewOf(detail: VisitDetail): VisitView {
  const view = emptyView(), over = detail.status === 'done' || detail.status === 'failed';
  for (const r of detail.runs) view.ghosts[r.ghost] = { status: r.failed ? 'failed' : 'passed', date: r.clockDate, counts: { passed: r.passed, failed: r.failed }, lines: r.log };
  if (detail.status === 'past' || detail.status === 'present' || detail.status === 'future') {
    const now = view.ghosts[detail.status];
    if (now.status === 'waiting') view.ghosts[detail.status] = { ...now, status: 'active' };
  }
  const full: VisitView = {
    ...view, seq: over ? detail.lastSeq : 0, position: detail.position ?? 0, differences: detail.differences, verdict: detail.verdict, errorCode: detail.errorCode,
    stage: detail.status === 'done' || detail.status === 'failed' || detail.status === 'queued' ? detail.status : detail.status === 'forking' ? 'starting' : 'running',
  };
  return over ? end(full) : full;
}
