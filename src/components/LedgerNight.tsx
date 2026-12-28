import { formatDay } from '@/shared/dates';
import type { LedgerNight as Night } from '@/shared/schema';

type Props = { night: Night; heading?: string };

/** Rows come from the agent's own log. */
export function LedgerNight({ night, heading }: Props) {
  return (
    <section className="ytc-stack">
      <h2 className="ytc-heading">{heading ?? formatDay(night.nightOf)}</h2>
      <ul className="ytc-list">
        {night.entries.map((entry, i) => (
          <li key={i}>
            <span>{entry.repoName}</span>
            <span>{entry.message}</span>
            {entry.pullRequestUrl ? <a className="ytc-link" href={entry.pullRequestUrl}>Pull request</a> : <span />}
          </li>
        ))}
      </ul>
    </section>
  );
}
