import { formatDay } from '@/shared/dates';
import type { Fix, FixProof } from '@/shared/schema';
import { CodeChange } from './CodeChange';

type Props = {
  summary: string;
  diff: Pick<Fix, 'removed' | 'added'>;
  proof: FixProof;
  pullRequestUrl: string;
  openedBy: 'agent' | 'hand';
  writtenBy: 'agent' | 'hand' | null;
  writtenAt: string;
};

export function FixView({ summary, diff, proof, pullRequestUrl, openedBy, writtenBy, writtenAt }: Props) {
  return (
    <section className="ytc-stack">
      <h2 className="ytc-title" tabIndex={-1}>It&apos;s not too late.</h2>
      <p className="ytc-measure">{summary}</p>
      <CodeChange removed={diff.removed} added={diff.added} />
      <p>{proof.all ? 'All ' : ''}{proof.testCount} tests pass today and on {formatDay(proof.futureDate)}.</p>
      <div className="ytc-stack ytc-measure">
        <p>
          {writtenBy === 'agent' && `Claude Code wrote this change on ${formatDay(writtenAt)}. `}{writtenBy === 'hand' && `Cage wrote this change on ${formatDay(writtenAt)}. `}
          We ran it on a fresh copy with no internet.
          {proof.days && ` The test that failed also passed on ${proof.days.count === 1 ? formatDay(proof.days.from) : `all ${proof.days.count} days we tried, from ${formatDay(proof.days.from)} to ${formatDay(proof.days.to)}`}.`}
          {openedBy === 'hand' ? ' Cage opened this pull request by hand.' : ' Our agent opened the pull request.'}
        </p>
        <a className="ytc-link" href={`/visit/${proof.visitId}`}>See the proof run</a>
      </div>
      <a className="ytc-link" href={pullRequestUrl}>View the pull request</a>
    </section>
  );
}
