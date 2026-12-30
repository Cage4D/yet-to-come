import { Fragment } from 'react';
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

/** Lets a long name, path or line of code wrap where a reader would expect it to. */
const wrap = (text: string) => text.split(/(?<=[/.(,])/).map((part, i) => <Fragment key={i}>{i > 0 && <wbr />}{part}</Fragment>);

/** One on a page, ever. */
export function Gravestone({ project, breaksOn, file, line, code, more, onWake }: Props) {
  const parts = code?.trim().split(/(?<= = )/) ?? [];
  const long = project.includes('/') || parts.some((part) => part.length > 34); // these would run over the carved border
  return (
    <section className="ytc-grave">
      <div className={long ? 'ytc-stone ytc-stone-long' : 'ytc-stone'}>
        <div>
          <h2 tabIndex={-1}>{wrap(project)}</h2>
          <p>{breaksOn ? 'Breaks on ' : 'Breaks by '}<strong>{breaksOn ? formatDay(breaksOn) : 'Christmas 2027'}</strong></p>
          {code && <pre>{parts.map((part, i) => <span key={i}>{long ? wrap(part) : part}</span>)}</pre>}
          {file && <p>{wrap(file)}{line ? `, line\u00a0${line}` : ''}</p>}
        </div>
      </div>
      {more && more.count > 0 && <a className="ytc-link" href={more.href}>and {more.count} more</a>}
      {onWake ? <button className="ytc-button" type="button" onClick={onWake}>Wake up on Christmas morning</button> : <p>No fix yet.</p>}
    </section>
  );
}
