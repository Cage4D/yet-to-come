import { formatDay } from '@/shared/dates';
import type { ScheduledFinding } from '@/shared/schema';

type Props = { items: ScheduledFinding[] };

/** Dates somebody else published. Never mixed with failures we saw. */
export function EndDateList({ items }: Props) {
  if (items.length === 0) return null;
  return (
    <section className="ytc-stack">
      <h3 className="ytc-heading">Ending before then</h3>
      <ul className="ytc-list">
        {items.map((item) => (
          <li key={item.id}>
            <time dateTime={item.breaksOn}>{formatDay(item.breaksOn)}</time>
            <span>{item.title}</span>
            <a className="ytc-link" href={item.sourceUrl} aria-label={`Source: ${item.title}`}>Source</a>
          </li>
        ))}
      </ul>
    </section>
  );
}
