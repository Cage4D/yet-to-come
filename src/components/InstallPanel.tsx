import type { InstallStep } from '@/shared/schema';

type Props = { status: 'waiting' | 'active' | 'passed' | 'stopped'; step: InstallStep | null; ms: number | null };

const DOING: Record<InstallStep, string> = {
  copy: 'Copying it from GitHub',
  present: "Installing today's code",
  past: 'Installing the last release',
  block: 'Cutting the internet connection',
};
const seconds = (ms: number) => { const n = Math.max(1, Math.round(ms / 1000)); return `${n} ${n === 1 ? 'second' : 'seconds'}`; };

/** Only for a pasted project. The listed ones are installed before anyone visits. Looks like a ghost's row, and moves only when a real step starts. */
export function InstallPanel({ status, step, ms }: Props) {
  const doing = status === 'passed' ? 'Installed, then the internet was cut' : step ? DOING[step] : 'A fresh copy, on its own small computer';
  return (
    <div className="ytc-ghost" data-status={status}>
      <div className="ytc-row ytc-row-plain">
        <h3 className="ytc-heading">Installing</h3>
        <span className="ytc-quiet">{doing}</span>
        <span className="ytc-result">{status === 'passed' ? (ms === null ? 'Done' : seconds(ms)) : status === 'active' ? 'Running' : status === 'stopped' ? 'Stopped' : 'Waiting'}</span>
      </div>
    </div>
  );
}
