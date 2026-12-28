'use client';
import { useEffect, useState } from 'react';
import { formatDay } from '@/shared/dates';

type Props = { from: string; to: string; active: boolean };

const DAY = 86_400_000;
const RUN_MS = 2200;

/** Runs through the days when the real clock moves. The final date is always there as real text. */
export function ClockShift({ from, to, active }: Props) {
  const [shown, setShown] = useState(active ? from : to);
  useEffect(() => {
    if (!active || matchMedia('(prefers-reduced-motion: reduce)').matches) { setShown(to); return; }
    const a = Date.parse(from), days = Math.round((Date.parse(to) - a) / DAY), start = performance.now();
    let frame = requestAnimationFrame(function step(now) {
      const t = Math.min(1, Math.max(0, (now - start) / RUN_MS)), eased = t * t * (3 - 2 * t);
      setShown(new Date(a + Math.round(days * eased) * DAY).toISOString().slice(0, 10));
      if (t < 1) frame = requestAnimationFrame(step);
    });
    return () => cancelAnimationFrame(frame);
  }, [from, to, active]);
  const text = formatDay(shown), cut = text.lastIndexOf(' ');
  return (
    <p className="ytc-date">
      <time className="ytc-only-read" dateTime={to}>{formatDay(to)}</time>
      <span aria-hidden="true">{text.slice(0, cut)}</span><span aria-hidden="true">{text.slice(cut + 1)}</span>
    </p>
  );
}
