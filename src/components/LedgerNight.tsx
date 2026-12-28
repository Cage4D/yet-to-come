import { formatDay } from '@/shared/dates';
import type { LedgerNight as Night } from '@/shared/schema';
import { SampleLabel } from './SampleLabel';

type Props = { night: Night; heading?: string };
const count = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

/** Rows come from the agent's own log. */
export function LedgerNight({ night, heading }: Props) {
  const Heading = heading ? 'h2' : 'h3';
  return (
    <section className="ytc-stack">
      <Heading className="ytc-heading">{heading ?? formatDay(night.nightOf)}</Heading>
      <p className="ytc-measure">
        {heading && `${formatDay(night.nightOf)}. `}
        {night.checked
          ? `We checked ${count(night.checked, 'project', 'projects')} and ${count(night.tests, 'test that passes', 'tests that pass')} today. ${night.found ? `We found ${count(night.found, 'new failure', 'new failures')}.` : 'Nothing new.'}`
          : 'No project could be checked.'}
      </p>
      <ul className="ytc-list ledger-rows">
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
      </ul>
    </section>
  );
}
