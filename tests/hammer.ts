import { openDb } from '@/db';

/** Another process writing to the same database as fast as it can, as the site and the worker's heartbeat do. */
const db = openDb(process.argv[2]!), end = Date.now() + 1500;
const beat = db.prepare('INSERT INTO worker VALUES (1, ?) ON CONFLICT (id) DO UPDATE SET seenAt = excluded.seenAt');
console.log('writing');
const go = () => { for (let i = 0; i < 20; i++) beat.run(Date.now()); if (Date.now() < end) setTimeout(go, 1); else db.close(); };
go();
