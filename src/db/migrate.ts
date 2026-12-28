import { migrate, openDb } from './index';

const db = openDb();
const applied = migrate(db);
db.close();
console.log(applied.length ? `Applied ${applied.join(', ')}` : 'Already up to date');
