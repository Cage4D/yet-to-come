import { formatDay } from '@/shared/dates';

type Props = { testName: string; today: { date: string }; future: { date: string; message: string | null } };

/** "20 !== 15" reads as "20, not 15". Any other message is shown as it came. */
const plain = (message: string) => message.replace(/^(\S+) !== (\S+)$/, '$1, not $2');

export function SideBySide({ testName, today, future }: Props) {
  return (
    <section className="ytc-stack">
      <h2 className="ytc-title" tabIndex={-1}>Same test. Two dates.</h2>
      <p className="ytc-lead">“{testName}”</p>
      <div className="ytc-two">
        <div>
          <p className="ytc-quiet"><time dateTime={today.date}>Today</time></p>
          <p className="ytc-verdict">passes</p>
        </div>
        <div className="is-broken">
          <p className="ytc-quiet"><time dateTime={future.date}>{formatDay(future.date)}</time></p>
          <p className="ytc-verdict">fails</p>
          {future.message && <p>{plain(future.message)}</p>}
        </div>
      </div>
    </section>
  );
}
