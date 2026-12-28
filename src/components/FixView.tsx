import { formatDay } from '@/shared/dates';
import type { Fix, FixProof } from '@/shared/schema';
import { CodeChange } from './CodeChange';

type Props = {
  summary: string;
  diff: Pick<Fix, 'removed' | 'added'>;
  proof: FixProof;
  pullRequestUrl: string;
  openedBy: 'agent' | 'hand';
};

export function FixView({ summary, diff, proof, pullRequestUrl, openedBy }: Props) {
  return (
    <section className="ytc-stack">
      <h2 className="ytc-title" tabIndex={-1}>It&apos;s not too late.</h2>
      <p className="ytc-measure">{summary}</p>
      <CodeChange removed={diff.removed} added={diff.added} />
      <p>{proof.all ? 'All ' : ''}{proof.testCount} tests pass today and on {formatDay(proof.futureDate)}.</p>
      {openedBy === 'hand' && <p className="ytc-fine">Cage opened this pull request by hand.</p>}
      <a className="ytc-link" href={pullRequestUrl}>View the pull request</a>
    </section>
  );
}
