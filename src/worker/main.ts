import { openDb } from '@/db';
import { migrate } from '@/db/migrations';
import { loadKey } from './key';
import { LocalMachines } from './local';
import { work } from './queue';
import { type Machines, Sprites } from './sprites';

/** The worker: takes waiting visits one at a time. Runs beside the site. */
const tell = (line: string) => console.log(`${new Date().toISOString()} worker: ${line}`);
const db = openDb();
migrate(db);

const live = process.env.SPRITES_MODE !== 'local';
let machines: Machines;
if (live) {
  machines = new Sprites(loadKey());
} else {
  const local = new LocalMachines(tell);
  await local.prepareSample(db);
  machines = local;
}

let stop = false;
for (const signal of ['SIGTERM', 'SIGINT'] as const) process.on(signal, () => { if (stop) process.exit(1); stop = true; });
await work(db, machines, { live, tell, stopped: () => stop });
db.close();
