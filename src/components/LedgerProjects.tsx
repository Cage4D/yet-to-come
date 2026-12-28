import { formatDay } from '@/shared/dates';
import type { LedgerRepo } from '@/shared/schema';
import { visitWords } from '@/shared/words';
import { SampleLabel } from './SampleLabel';

type Props = { repos: LedgerRepo[]; openSource?: boolean };

/** What the latest visit to each project saw. It says which test fails and when, never that a project is broken. */
export function LedgerProjects({ repos, openSource }: Props) {
  return (
    <ul className="ytc-list ledger-rows">
      {repos.map(({ slug, name, isSample, githubUrl, filesRun, visit, findings }) => (
        <li key={slug}>
          <span className="ledger-name"><a className="ytc-credit" href={githubUrl}>{name}</a>{isSample && <SampleLabel />}</span>
          <div className="ledger-saw">
            <p>{visitWords(visit)}</p>
            {findings.map(({ finding }) => (
              <p key={finding.id}>&ldquo;{finding.title}&rdquo; fails from {finding.breaksOn ? <time dateTime={finding.breaksOn}>{formatDay(finding.breaksOn)}</time> : 'some day before then'}.</p>
            ))}
            <p className="ytc-fine">
              Checked on {formatDay(visit.finishedAt)}, at commit <a className="ytc-credit" href={`${githubUrl}/commit/${visit.commit}`}>{visit.commit.slice(0, 7)}</a>.
              {openSource && filesRun !== null && ` We ran ${filesRun} of its test files, not all of them.`}
            </p>
          </div>
          <span className="ledger-links">
            {[...new Set(findings.flatMap(({ fix }) => fix?.pullRequestUrl ?? []))].map((url) => <a key={url} className="ytc-link" href={url} aria-label={`Pull request for ${name}`}>Pull request</a>)}
            <a className="ytc-link" href={`/visit/${visit.id}`} aria-label={`The visit to ${name}`}>The visit</a>
          </span>
        </li>
      ))}
    </ul>
  );
}
