import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Db } from './index';

/** Applies each new file in migrations/ once, in name order. Returns the names it applied. */
export function migrate(db: Db, folder = join(process.cwd(), 'migrations')): string[] {
  db.exec('CREATE TABLE IF NOT EXISTS migration (name TEXT PRIMARY KEY, appliedAt TEXT NOT NULL) STRICT');
  const done = new Set(db.prepare('SELECT name FROM migration').pluck().all() as string[]);
  const pending = readdirSync(folder).filter((f) => f.endsWith('.sql') && !done.has(f)).sort();
  for (const name of pending) {
    db.transaction(() => {
      db.exec(readFileSync(join(folder, name), 'utf8'));
      db.prepare('INSERT INTO migration VALUES (?, ?)').run(name, new Date().toISOString());
    }).immediate();
  }
  return pending;
}
