import { type Db, openDb } from './index';

const kept = globalThis as { ytcDb?: Db };
/** The site's one connection. Kept across reloads in development. */
export const siteDb = () => (kept.ytcDb ??= openDb());
