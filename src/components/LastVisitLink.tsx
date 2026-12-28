import { formatAgo, formatDay } from '@/shared/dates';

type Props = { visitId: string; repoName: string; finishedAt: string; now?: number };

export function LastVisitLink({ visitId, repoName, finishedAt, now = Date.now() }: Props) {
  return (
    <a className="ytc-link" href={`/visit/${visitId}`}>
      <span>Last visit: {repoName}, <time dateTime={finishedAt} title={formatDay(finishedAt)} suppressHydrationWarning>{formatAgo(finishedAt, now)}</time></span>
    </a>
  );
}
