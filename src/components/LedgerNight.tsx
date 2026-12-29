import { formatDay } from '@/shared/dates';
import type { LedgerNight as Night } from '@/shared/schema';
import { nightWords } from '@/shared/words';
import { SampleLabel } from './SampleLabel';

type Props = { night: Night; heading?: string };

/** Rows come from the agent's own log. */
export function LedgerNight({ night, heading }: Props) {
  const Heading = heading ? 'h2' : 'h3';
  return (
    <section className="ytc-stack">
      <Heading className="ytc-heading">{heading ?? formatDay(night.nightOf)}</Heading>
      <p className="ytc-measure">
        {heading && `${formatDay(night.nightOf)}. `}
        {nightWords(night)}
      </p>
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
