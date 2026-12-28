import { formatDay } from '@/shared/dates';

type Props = {
  project: string;
  breaksOn: string | null; // null when the exact day didn't hold
  file: string | null;
  line: number | null;
  code: string | null;
  more?: { count: number; href: string };
  onWake?: () => void; // left out when there is no fix yet
};

/** One on a page, ever. */
export function Gravestone({ project, breaksOn, file, line, code, more, onWake }: Props) {
  return (
    <section className="ytc-grave">
      <div className="ytc-stone">
        <div>
          <h2 tabIndex={-1}>{project}</h2>
          <p>{breaksOn ? 'Breaks on ' : 'Breaks by '}<strong>{breaksOn ? formatDay(breaksOn) : 'Christmas 2027'}</strong></p>
          {code && <pre>{code.trim().split(/(?<= = )/).map((part, i) => <span key={i}>{part}</span>)}</pre>}
          {file && <p>{file}{line ? `, line ${line}` : ''}</p>}
        </div>
      </div>
      {more && more.count > 0 && <a className="ytc-link" href={more.href}>and {more.count} more</a>}
      {onWake ? <button className="ytc-button" type="button" onClick={onWake}>Wake up on Christmas morning</button> : <p>No fix yet.</p>}
    </section>
  );
}
