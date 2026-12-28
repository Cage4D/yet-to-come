import { mkdirSync, readdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import Database from 'better-sqlite3';

export type Db = Database.Database;

/** Opens the database. The site and the worker each open their own connection to the same file. */
export function openDb(path = process.env.DATABASE_PATH ?? 'data/ytc.db'): Db {
  if (path !== ':memory:') mkdirSync(dirname(path), { recursive: true });
  const db = new Database(path);
  db.pragma('journal_mode = WAL');
  db.pragma('foreign_keys = ON');
  db.pragma('busy_timeout = 5000');
  return db;
}

/** Applies each new file in migrations/ once, in name order. Returns the names it applied. */
export function migrate(db: Db, folder = join(process.cwd(), 'migrations')): string[] {
  db.exec('CREATE TABLE IF NOT EXISTS migration (name TEXT PRIMARY KEY, appliedAt TEXT NOT NULL) STRICT');
  const done = new Set(db.prepare('SELECT name FROM migration').pluck().all() as string[]);
  const pending = readdirSync(folder).filter((f) => f.endsWith('.sql') && !done.has(f)).sort();
  for (const name of pending) {
    db.transaction(() => {
      db.exec(readFileSync(join(folder, name), 'utf8'));
      db.prepare('INSERT INTO migration VALUES (?, ?)').run(name, new Date().toISOString());
    })();
  }
  return pending;
}
