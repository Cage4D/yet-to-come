import { migrate, openDb } from './index';
import { seedRepos } from './seed-repos';

const db = openDb();
migrate(db);
console.log(`Seeded ${seedRepos(db)} repo rows. Nothing else is ever seeded.`);
db.close();
