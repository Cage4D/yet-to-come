'use client';
import { useEffect, useRef } from 'react';
import type { LogLine } from '@/shared/schema';

type Props = { lines: LogLine[]; live: boolean; label?: string; id?: string };

/** Follows new lines until the reader scrolls up. Text from repos is only ever rendered as plain text. */
export function LiveLog({ lines, live, label = 'What the tests printed', id }: Props) {
  const box = useRef<HTMLPreElement>(null);
  const following = useRef(true);
  useEffect(() => {
    if (live && following.current && box.current) box.current.scrollTop = box.current.scrollHeight;
  }, [lines, live]);
  return (
    <pre className="ytc-log" id={id} ref={box} role="region" aria-label={label} tabIndex={0} data-lenis-prevent
      onScroll={({ currentTarget: b }) => { following.current = b.scrollHeight - b.scrollTop - b.clientHeight < 24; }}>
      {lines.map((line, i) => line.failed ? <b key={i}>{line.text}{'\n'}</b> : <span key={i}>{line.text}{'\n'}</span>)}
    </pre>
  );
}
