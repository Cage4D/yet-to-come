import type { Db } from './index';

/** Repo rows only. Visits, findings, fixes and log entries always come from real runs. */
export const REPOS = [
  { slug: 'humbug-coupons', name: 'humbug-coupons', repo: 'humbug-coupons', language: 'node', runner: 'node-test', isSample: 1, isFeatured: 1, isPublic: 1, nightly: 1 },
  { slug: 'countersign', name: 'Countersign', repo: 'countersign', language: 'node', runner: 'vitest', isSample: 0, isFeatured: 0, isPublic: 1, nightly: 1 },
  { slug: 'rowproof', name: 'Rowproof', repo: 'Rowproof', language: 'python', runner: 'pytest', isSample: 0, isFeatured: 0, isPublic: 1, nightly: 1 },
  { slug: 'paper-trail', name: 'Paper Trail', repo: 'paper-trail', language: 'node', runner: 'vitest', isSample: 0, isFeatured: 0, isPublic: 0, nightly: 1 },
] as const;

/** Safe to run again: it updates these columns and leaves prepared checkpoints alone. */
export function seedRepos(db: Db): number {
  const put = db.prepare(`
    INSERT INTO repo (id, slug, name, githubUrl, language, runner, isSample, isFeatured, isPublic, nightly)
    VALUES (@slug, @slug, @name, @githubUrl, @language, @runner, @isSample, @isFeatured, @isPublic, @nightly)
    ON CONFLICT (slug) DO UPDATE SET name = excluded.name, githubUrl = excluded.githubUrl, language = excluded.language,
      runner = excluded.runner, isSample = excluded.isSample, isFeatured = excluded.isFeatured,
      isPublic = excluded.isPublic, nightly = excluded.nightly`);
  db.transaction(() => {
    for (const { repo, ...row } of REPOS) put.run({ ...row, githubUrl: `https://github.com/Cage4D/${repo}` });
  })();
  return REPOS.length;
}
