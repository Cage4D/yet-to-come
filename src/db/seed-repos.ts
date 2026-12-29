import type { Runner } from '@/core/results';
import type { RepoSetup } from '@/shared/runner';
import type { Db } from './index';

type Own = { slug: string; name: string; repo: string; language: 'node' | 'python'; runner: Runner; isSample: 0 | 1; isFeatured: 0 | 1; isPublic: 0 | 1; nightly: 0 | 1; setup?: RepoSetup };

/** Repo rows only. Visits, findings, fixes and log entries always come from real runs. */
export const REPOS: Own[] = [
  { slug: 'humbug-coupons', name: 'humbug-coupons', repo: 'humbug-coupons', language: 'node', runner: 'node-test', isSample: 1, isFeatured: 1, isPublic: 1, nightly: 1 },
  { slug: 'countersign', name: 'Countersign', repo: 'countersign', language: 'node', runner: 'vitest', isSample: 0, isFeatured: 0, isPublic: 1, nightly: 1,
    setup: { folders: ['packages/shared', 'packages/jobs', 'apps/api', 'apps/web'], noScripts: true, leftOut: "We don't run its agent tests, because they need a database and a local blockchain." } },
  // Python projects can't be installed yet, so this one waits.
  { slug: 'rowproof', name: 'Rowproof', repo: 'Rowproof', language: 'python', runner: 'pytest', isSample: 0, isFeatured: 0, isPublic: 1, nightly: 0 },
  { slug: 'paper-trail', name: 'Paper Trail', repo: 'paper-trail', language: 'node', runner: 'vitest', isSample: 0, isFeatured: 0, isPublic: 0, nightly: 1,
    setup: { folders: ['packages/shared', 'packages/core', 'apps/web', 'apps/api'], noScripts: true } },
  { slug: 'keel', name: 'Keel', repo: 'Keel', language: 'node', runner: 'vitest', isSample: 0, isFeatured: 0, isPublic: 0, nightly: 1,
    setup: { noScripts: true } }, // Prisma's own script downloads from a site the install rules block
  { slug: 'proofmark', name: 'Proofmark', repo: 'Proofmark', language: 'node', runner: 'vitest', isSample: 0, isFeatured: 0, isPublic: 0, nightly: 1,
    setup: { folders: ['apps/api', 'apps/web', 'packages/guard'] } },
  // 51 of its 57 tests need PostgreSQL, so a visit says too little to run every night.
  { slug: 'transaction-queue', name: 'transaction-queue', repo: 'transaction-queue', language: 'node', runner: 'vitest', isSample: 0, isFeatured: 0, isPublic: 0, nightly: 0,
    setup: { leftOut: 'The tests that can\'t pass here need PostgreSQL.' } },
];

/** Other people's projects, chosen by us and pinned to one commit. Never open to visitors, never in the nightly run, never fixed.
 * `isHeld` keeps one off the public site until Cage has told its maintainers. Held projects aren't listed here, because this file is public:
 * their rows are only in the database on Home, and seeding leaves them alone. */
export const OPEN_SOURCE: { slug: string; name: string; repo: string; runner: Runner; setup: RepoSetup; isHeld?: 1 }[] = [
  { slug: 'tough-cookie', name: 'tough-cookie', repo: 'salesforce/tough-cookie', runner: 'vitest', setup: { commit: 'a74b218ee5b1374f32c7cd9310a6fb44b5441643', noScripts: true } },
];

/** Safe to run again: it updates these columns and leaves prepared checkpoints alone. */
export function seedRepos(db: Db): number {
  const put = db.prepare(`
    INSERT INTO repo (id, slug, name, githubUrl, language, runner, isSample, isFeatured, isPublic, nightly, setup, isOpenSource, isHeld)
    VALUES (@slug, @slug, @name, @githubUrl, @language, @runner, @isSample, @isFeatured, @isPublic, @nightly, @setup, @isOpenSource, @isHeld)
    ON CONFLICT (slug) DO UPDATE SET name = excluded.name, githubUrl = excluded.githubUrl, language = excluded.language,
      runner = excluded.runner, isSample = excluded.isSample, isFeatured = excluded.isFeatured,
      isPublic = excluded.isPublic, nightly = excluded.nightly, setup = excluded.setup, isOpenSource = excluded.isOpenSource, isHeld = excluded.isHeld`);
  db.transaction(() => {
    const json = (setup?: RepoSetup) => (setup ? JSON.stringify(setup) : null);
    for (const { repo, setup, ...row } of REPOS) put.run({ ...row, githubUrl: `https://github.com/Cage4D/${repo}`, setup: json(setup), isOpenSource: 0, isHeld: 0 });
    for (const { repo, setup, isHeld = 0, ...row } of OPEN_SOURCE)
      put.run({ ...row, githubUrl: `https://github.com/${repo}`, setup: json(setup), isOpenSource: 1, isHeld, language: 'node', isSample: 0, isFeatured: 0, isPublic: 0, nightly: 0 });
  }).immediate();
  return REPOS.length + OPEN_SOURCE.length;
}
