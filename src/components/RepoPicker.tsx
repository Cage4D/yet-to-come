'use client';
import { useId } from 'react';
import { formatDay } from '@/shared/dates';
import type { RepoCard } from '@/shared/schema';
import { SampleLabel } from './SampleLabel';

type Props = { repos: RepoCard[]; value: string; onChange: (slug: string) => void };

const LANGUAGE = { node: 'Node', python: 'Python' } as const;

function lastResult({ lastVisit }: RepoCard): string {
  if (!lastVisit) return 'Not visited yet.';
  if (lastVisit.verdict === 'safe') return 'Safe until next Christmas.';
  if (lastVisit.verdict === 'baseline_failing') return "Its tests don't pass today, so we can't compare.";
  return lastVisit.breaksOn ? `Breaks on ${formatDay(lastVisit.breaksOn)}.` : 'Breaks by Christmas 2027.';
}

export function RepoPicker({ repos, value, onChange }: Props) {
  const name = useId();
  return (
    <fieldset className="ytc-repos">
      <legend className="ytc-heading">Choose a project</legend>
      {repos.map((repo) => (
        <label className="ytc-repo" key={repo.slug}>
          <input type="radio" name={name} value={repo.slug} checked={repo.slug === value} onChange={() => onChange(repo.slug)} />
          <b>{repo.name}</b>
          {repo.isSample ? <SampleLabel /> : <span />}
          <span className="ytc-fine">{LANGUAGE[repo.language]}. {lastResult(repo)}</span>
        </label>
      ))}
    </fieldset>
  );
}
