'use client';
import { useId, useState } from 'react';
import { formatDay } from '@/shared/dates';
import type { Ghost, LogLine } from '@/shared/schema';
import { LiveLog } from './LiveLog';

type Counts = { passed: number; failed: number };
type Props = {
  ghost: Ghost;
  date: string;
  status: 'waiting' | 'active' | 'passed' | 'failed' | 'stopped' | 'skipped';
  counts: Counts | null;
  lines: LogLine[];
};

const NAME = { past: 'Past', present: 'Present', future: 'Yet to Come' } as const;
const runs = (ghost: Ghost, date: string) =>
  ghost === 'past' ? 'Your last release, today' : ghost === 'present' ? "Today's code, today" : `Today's code, on ${formatDay(date)}`;

function result(status: Props['status'], counts: Counts | null): string {
  if (status === 'waiting') return 'Waiting';
  if (status === 'stopped') return 'Stopped';
  if (status === 'skipped') return "Didn't run";
  if (status === 'active' || !counts) return 'Running';
  return status === 'failed' ? `${counts.failed} fail` : `${counts.passed} pass`;
}

export function GhostPanel({ ghost, date, status, counts, lines }: Props) {
  const [choice, setChoice] = useState<{ status: string; open: boolean } | null>(null); // a new status forgets the reader's choice
  const id = useId();
  const canOpen = status !== 'waiting' && status !== 'skipped' && lines.length > 0;
  const open = canOpen && (choice?.status === status ? choice.open : status === 'active' || status === 'failed');
  return (
    <div className="ytc-ghost" data-status={status}>
      <h3 className="ytc-row-heading">
        <button className="ytc-row" type="button" disabled={!canOpen} aria-expanded={open} aria-controls={open ? id : undefined}
          onClick={() => setChoice({ status, open: !open })}>
          <span className="ytc-heading">{NAME[ghost]}</span>
          <span className="ytc-quiet">{runs(ghost, date)}</span>
          <span className="ytc-result">{result(status, counts)}</span>
        </button>
      </h3>
      {open && <LiveLog id={id} lines={lines} live={status === 'active'} label={`What ${NAME[ghost]} printed`} />}
    </div>
  );
}
