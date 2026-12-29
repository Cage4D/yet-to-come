import { formatDay } from '@/shared/dates';
import type { LedgerNight as Night, LedgerWaiting } from '@/shared/schema';
import { nightWords } from '@/shared/words';
import { SampleLabel } from './SampleLabel';

type Props = { night: Night; heading?: string; waiting?: LedgerWaiting[] };
const failures = (n: number, kind: string) => `${n} ${kind} ${n === 1 ? 'failure' : 'failures'}`;

/** What the agent did with the night, in the order it did it, and what only Cage can do next. */
function Steps({ night, waiting }: { night: Night; waiting: LedgerWaiting[] }) {
  const { checked, tests, remembered, found, did } = night;
  return (
    <dl className="ledger-steps ytc-measure">
      <dt>Checked</dt><dd>{checked} {checked === 1 ? 'project' : 'projects'}, and the {tests} tests that pass today.</dd>
      <dt>Remembered</dt><dd>{remembered ? `${failures(remembered, 'known')}, still there.` : 'No known failures.'}</dd>
      <dt>Found</dt><dd>{found ? `${failures(found, 'new')}.` : 'Nothing new.'}</dd>
      <dt>Did</dt><dd>{did.length ? did.join(' ') : 'No fix written.'}</dd>
      <dt>Waiting for Cage</dt>
      <dd>{waiting.length ? waiting.map((w, i) => (
        <span className="ledger-wait" key={i}>
          <span>{w.kind === 'merge' ? <>Merge the <a className="ytc-credit" href={w.pullRequestUrl!}>pull request for {w.repoName}</a>.</> : w.kind === 'read' ? `Read the proven fix for ${w.repoName}.` : `Fix ${w.repoName} by hand. The agent's two tries weren't good enough.`}</span>
          {w.isSample && <SampleLabel />}
        </span>
      )) : 'Nothing.'}</dd>
    </dl>
  );
}

/** Rows come from the agent's own log. */
export function LedgerNight({ night, heading, waiting }: Props) {
  const Heading = heading ? 'h2' : 'h3';
  return (
    <section className="ytc-stack">
      <Heading className="ytc-heading">{heading ?? formatDay(night.nightOf)}</Heading>
      <p className="ytc-measure">
        {heading && `${formatDay(night.nightOf)}. `}
        {nightWords(night)}
      </p>
      {waiting && night.checked > 0 && <Steps night={night} waiting={waiting} />}
      {night.entries.length > 0 && <ul className="ytc-list ledger-rows">
        {night.entries.map((entry, i) => (
          <li key={i}>
            <span className="ledger-name">{entry.repoName ?? 'All projects'}{entry.isSample && <SampleLabel />}</span>
            <span>{entry.message}</span>
            <span className="ledger-links">
              {entry.pullRequestUrl && <a className="ytc-link" href={entry.pullRequestUrl} aria-label={`Pull request for ${entry.repoName}`}>Pull request</a>}
              {entry.visitId && <a className="ytc-link" href={`/visit/${entry.visitId}`} aria-label={`The visit to ${entry.repoName} on ${formatDay(night.nightOf)}`}>The visit</a>}
            </span>
          </li>
        ))}
      </ul>}
    </section>
  );
}
