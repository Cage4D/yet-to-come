import { openDb } from './index';
import { migrate } from './migrations';

const db = openDb();
const applied = migrate(db);
db.close();
console.log(applied.length ? `Applied ${applied.join(', ')}` : 'Already up to date');
