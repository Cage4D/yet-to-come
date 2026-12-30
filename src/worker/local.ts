import { execFile, spawn } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { basename, delimiter, dirname, join, resolve } from 'node:path';
import { createInterface } from 'node:readline';
import { promisify } from 'node:util';
import type { Db } from '@/db';
import type { VisitOrder } from '@/shared/runner';
import { bundle, Prepared } from './prepare';
import { GHOST_PREFIX, type Machines, type RunOptions } from './sprites';

const ROOT = resolve(dirname(process.env.DATABASE_PATH ?? 'data/ytc.db'), 'local'), READY = join(ROOT, 'ready');

/**
 * For working on the site without a Sprite. Runs our own sample, and nothing else, in a folder on this computer.
 * There is no blocked network here, so it is never used in production.
 */
export class LocalMachines implements Machines {
  readonly #env: NodeJS.ProcessEnv;
  constructor(tell: (line: string) => void) {
    if (process.env.NODE_ENV === 'production' || existsSync('/.sprite')) throw new Error('Local mode is for development only');
    const found = (process.env.PATH ?? '').split(delimiter).some((p) => existsSync(join(p, 'faketime')));
    if (!found) tell('faketime is not installed, so the stand-in from tests/ moves the clock');
    this.#env = { ...process.env, PATH: found ? process.env.PATH : `${process.env.PATH}${delimiter}${resolve('tests/stand-in')}` };
  }

  async prepareSample(db: Db) {
    const repo = db.prepare('SELECT id, githubUrl, language, checkpointId FROM repo WHERE isSample = 1').get() as { id: string; githubUrl: string; language: string; checkpointId: string | null };
    writeAll(ROOT, { 'run-visit.mjs': await bundle('src/ghost/run-visit.ts'), 'prepare-repo.mjs': await bundle('src/ghost/prepare-repo.ts') });
    if (repo.checkpointId === 'local' && existsSync(READY)) return;
    rmSync(READY, { recursive: true, force: true });
    mkdirSync(READY, { recursive: true });
    const { stdout } = await promisify(execFile)('node', [join(ROOT, 'prepare-repo.mjs'), JSON.stringify({ ...repo, work: READY })]);
    const done = Prepared.parse(JSON.parse(stdout.trim().split('\n').at(-1)!));
    db.prepare(`UPDATE repo SET checkpointId = 'local', presentCommit = @presentCommit, pastRef = @pastRef, pastRule = @pastRule, preparedAt = @at WHERE id = @id`)
      .run({ id: repo.id, at: new Date().toISOString(), ...done });
  }

  ghosts = async () => (existsSync(ROOT) ? readdirSync(ROOT).filter((n) => n.startsWith(GHOST_PREFIX)) : []);
  async fork(checkpointId: string, ghost: string) {
    if (checkpointId !== 'local') throw new Error('Only the sample can be visited in local mode');
    cpSync(READY, join(ROOT, ghost), { recursive: true });
  }
  async remove(ghost: string) {
    if (!ghost.startsWith(GHOST_PREFIX)) throw new Error(`Refusing to delete ${ghost}`);
    rmSync(join(ROOT, ghost), { recursive: true, force: true });
  }
  network = async () => { throw new Error('Pasted projects only run on a Sprite, never on this computer'); };
  put = async (ghost: string, path: string, text: string) => writeFileSync(join(ROOT, ghost, basename(path)), text);
  async run(ghost: string, argv: string[], { onLine, ms }: RunOptions) {
    if (argv[0] === 'git') return (await promisify(execFile)('git', ['-C', join(ROOT, ghost, 'present'), 'apply', '--whitespace=nowarn', join(ROOT, ghost, basename(argv.at(-1)!))])).stdout;
    const order = { ...(JSON.parse(argv.at(-1)!) as VisitOrder), past: join(ROOT, ghost, 'past'), present: join(ROOT, ghost, 'present') };
    const child = spawn('node', [join(ROOT, 'run-visit.mjs'), JSON.stringify(order)], { env: this.#env, stdio: ['ignore', 'pipe', 'inherit'], timeout: ms });
    const out: string[] = [];
    const read = new Promise((done) => createInterface({ input: child.stdout }).on('line', (l) => { out.push(l); onLine?.(l); }).on('close', done));
    await new Promise((done, failed) => child.on('close', done).on('error', failed));
    await read;
    return out.join('\n');
  }
}

function writeAll(folder: string, files: Record<string, string>) {
  mkdirSync(folder, { recursive: true });
  for (const [name, text] of Object.entries(files)) writeFileSync(join(folder, name), text);
}
