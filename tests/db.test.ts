import { beforeEach, describe, expect, it } from 'vitest';
import { openDb, type Db } from '@/db';
import { migrate } from '@/db/migrations';
import { REPOS, seedRepos } from '@/db/seed-repos';

let db: Db;
beforeEach(() => { db = openDb(':memory:'); migrate(db); });
const now = '2026-12-28T10:00:00.000Z';
const finding = (kind: string, sourceUrl: string | null) => db.prepare(`
  INSERT INTO finding (id, repoId, kind, "key", title, sourceUrl, state, firstSeenAt, lastSeenAt)
  VALUES (?, 'humbug-coupons', ?, ?, 't', ?, 'new', ?, ?)`).run(`${kind}-${sourceUrl}`, kind, kind, sourceUrl, now, now);

describe('database', () => {
  it('applies each migration once', () => expect(migrate(db)).toEqual([]));

  it('seeds repo rows only, and can be run again', () => {
    seedRepos(db);
    db.prepare("UPDATE repo SET checkpointId = 'v1' WHERE slug = 'humbug-coupons'").run();
    seedRepos(db);
    expect(db.prepare('SELECT count(*) FROM repo').pluck().get()).toBe(REPOS.length);
    expect(db.prepare("SELECT checkpointId FROM repo WHERE slug = 'humbug-coupons'").pluck().get()).toBe('v1');
    for (const table of ['visit', 'ghost_run', 'test_result', 'finding', 'fix', 'visit_event', 'agent_log'])
      expect(db.prepare(`SELECT count(*) FROM ${table}`).pluck().get(), table).toBe(0);
  });

  it('features the sample, and only one repo', () => {
    seedRepos(db);
    expect(db.prepare('SELECT slug, isSample FROM repo WHERE isFeatured = 1').all()).toEqual([{ slug: 'humbug-coupons', isSample: 1 }]);
    expect(() => db.prepare("UPDATE repo SET isFeatured = 1 WHERE slug = 'rowproof'").run()).toThrow(/UNIQUE/);
  });

  it('refuses a published end date with no source', () => {
    seedRepos(db);
    expect(() => finding('scheduled', null)).toThrow(/CHECK/);
    expect(() => finding('scheduled', 'https://example.com')).not.toThrow();
    expect(() => finding('seen', null)).not.toThrow();
  });

  it('refuses an open fix with no pull request or proof', () => {
    seedRepos(db);
    finding('seen', null);
    expect(() => db.prepare("INSERT INTO fix (id, findingId, status, createdAt) VALUES ('f', 'seen-null', 'open', ?)").run(now)).toThrow(/CHECK/);
  });

  it('refuses rows for a repo that does not exist', () => expect(() => finding('seen', null)).toThrow(/FOREIGN KEY/));
});
