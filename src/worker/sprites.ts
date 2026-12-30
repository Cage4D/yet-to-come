import { createInterface } from 'node:readline';
import { SpritesClient } from '@fly/sprites';

export const TEMPLATE = 'ytc-w-template';
export const GHOST_PREFIX = 'ytc-w-ghost-';
/** Template with its tools and no project on it, saved on 28 December 2026. */
export const CLEAN = 'v2';
const API = 'https://api.sprites.dev';
const BLOCKED = [{ domain: '*', action: 'deny' as const }];
/** Only while a project is being installed. */
const INSTALL = ['github.com', 'registry.npmjs.org', 'pypi.org', 'files.pythonhosted.org'].map((domain) => ({ domain, action: 'allow' as const }));

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
/** Everything here runs repo code, so it may only ever touch these machines. */
function mustBeWorker(name: string) {
  if (!name.startsWith('ytc-w-')) throw new Error(`Refusing to touch ${name}`);
}

/** Only while a pasted project is being installed. Node projects need nothing else. */
const INSTALL_PASTED = ['github.com', 'registry.npmjs.org'].map((domain) => ({ domain, action: 'allow' as const }));

/** `signal` stops the command early, and its reason becomes the error. `most` is the most bytes it may print. */
export type RunOptions = { onLine?: (line: string) => void; ms: number; signal?: AbortSignal; most?: number };

/** What a visit needs from the place it runs. */
export type Machines = {
  ghosts(): Promise<string[]>;
  fork(checkpointId: string, ghost: string): Promise<void>;
  run(name: string, argv: string[], options: RunOptions): Promise<string>;
  put(name: string, path: string, text: string): Promise<void>;
  remove(ghost: string): Promise<void>;
  /** Opens a Ghost to GitHub and npm for an install, or closes it to everything. */
  network(ghost: string, open: boolean): Promise<void>;
};

export class Sprites implements Machines {
  readonly #token: string;
  readonly #client: SpritesClient;
  constructor(token: string) {
    if (!token) throw new Error('SPRITES_TOKEN is missing. It lives on ytc-home only.');
    this.#token = token;
    this.#client = new SpritesClient(token);
  }

  #sprite(name: string) {
    mustBeWorker(name);
    return this.#client.sprite(name);
  }

  /** Runs one command and returns its output. Throws if it fails or takes too long. */
  async run(name: string, argv: string[], { onLine, ms, signal, most }: RunOptions): Promise<string> {
    const child = this.#sprite(name).spawn(argv[0]!, argv.slice(1));
    const out: string[] = [], err: string[] = [];
    let broken!: (error: unknown) => void;
    const failed = new Promise<never>((_, reject) => { broken = reject; child.on('error', reject); });
    failed.catch(() => {}); // it may fail after the race below is over
    const read = (stream: NodeJS.ReadableStream, into: string[], tell?: (line: string) => void) =>
      new Promise<void>((done) => createInterface({ input: stream }).on('line', (l) => { into.push(l); if (into.length > 5000) into.shift(); try { tell?.(l); } catch (error) { broken(error); } }) // one bad line ends this visit, not the whole worker
        .on('close', done));
    const stopped = () => broken(signal!.reason);
    if (signal?.aborted) stopped();
    signal?.addEventListener('abort', stopped, { once: true });
    let size = 0;
    if (most) for (const s of [child.stdout, child.stderr]) s.on('data', (d: Buffer) => { size += d.length; if (size > most) broken(new Error(`${name}: it printed too much`)); });
    let ended = false;
    const streams = Promise.all([read(child.stdout, out, onLine), read(child.stderr, err)]);
    let timer: NodeJS.Timeout | undefined;
    const late = new Promise<never>((_, reject) => { timer = setTimeout(() => { child.kill('SIGKILL'); reject(new Error(`${name}: stopped after ${ms / 1000} seconds`)); }, ms); });
    try {
      const code = await Promise.race([child.wait(), late, failed]);
      ended = true;
      await Promise.race([streams, wait(2000)]);
      if (code !== 0) throw new Error(`${name}: ${argv[0]} ended with ${code}. ${err.slice(-15).join('\n').slice(-1500)}`);
      return out.join('\n');
    } finally {
      clearTimeout(timer);
      signal?.removeEventListener('abort', stopped);
      if (!ended) child.kill('SIGKILL');
    }
  }

  async network(ghost: string, open: boolean) {
    if (!ghost.startsWith(GHOST_PREFIX)) throw new Error(`Refusing to change ${ghost}`);
    await this.#sprite(ghost).updateNetworkPolicy({ rules: open ? INSTALL_PASTED : BLOCKED });
  }

  async put(name: string, path: string, text: string) {
    await this.#sprite(name).filesystem('/').writeFile(path, text, { mode: 0o644 });
  }

  /** The SDK has no fork, so this is a direct call. The reply is a stream that ends with a fork event. */
  async fork(checkpointId: string, ghost: string): Promise<void> {
    mustBeWorker(ghost);
    let last = '';
    for (let tries = 0; tries < 3; tries++) {
      if (tries) await wait(1500 * tries);
      let reply: Response, text: string;
      try {
        reply = await fetch(`${API}/v1/sprites/${TEMPLATE}/fork`, {
          method: 'POST', signal: AbortSignal.timeout(20_000), // it takes about 3 seconds
          body: JSON.stringify({ id: checkpointId, new_sprite_name: ghost }),
          headers: { Authorization: `Bearer ${this.#token}`, 'Content-Type': 'application/json', 'Sprites-Api-Version': '2026-12-01' },
        });
        text = (await reply.text()).replaceAll(this.#token, '<key>');
      } catch (error) { // no answer, or the connection was lost partway
        last = (error as Error).message;
        await this.remove(ghost);
        continue;
      }
      if (reply.ok) {
        const events = text.split('\n').flatMap((l) => { try { return [JSON.parse(l) as { type?: string }]; } catch { return []; } });
        if (events.at(-1)?.type === 'fork') return;
      }
      last = `${reply.status} ${text.trim().slice(-300)}`;
      if (!reply.ok && reply.status !== 409 && reply.status !== 429 && reply.status < 500) break;
      if (reply.ok || reply.status >= 500) await this.remove(ghost); // it may be half made
    }
    throw new Error(`Couldn't copy ${TEMPLATE}: ${last}`);
  }

  async ghosts(): Promise<string[]> {
    return (await this.#client.listAllSprites(GHOST_PREFIX)).map((s) => s.name).filter((n) => n.startsWith(GHOST_PREFIX));
  }

  /** Deletes a Ghost and checks that it's gone. */
  async remove(ghost: string): Promise<void> {
    if (!ghost.startsWith(GHOST_PREFIX)) throw new Error(`Refusing to delete ${ghost}`);
    let last: unknown;
    for (let tries = 0; tries < 5; tries++) {
      try { await this.#client.deleteSprite(ghost); } catch (error) { last = error; }
      if (!(await this.ghosts()).includes(ghost)) return;
      await wait(1000);
    }
    throw new Error(`${ghost} is still there. Run "pnpm ytc cleanup". ${last instanceof Error ? last.message : ''}`);
  }

  allowInstalls = () => this.#sprite(TEMPLATE).updateNetworkPolicy({ rules: INSTALL });
  blockNetwork = () => this.#sprite(TEMPLATE).updateNetworkPolicy({ rules: BLOCKED });
  checkpoints = () => this.#sprite(TEMPLATE).listCheckpoints();

  async checkpoint(comment: string): Promise<string> {
    const before = new Set((await this.checkpoints()).map((c) => c.id));
    const stream = await this.#sprite(TEMPLATE).createCheckpoint(comment);
    await stream.processAll((m) => { if (m.type === 'error') throw new Error(`Checkpoint failed: ${JSON.stringify(m)}`); });
    const made = (await this.checkpoints()).find((c) => !before.has(c.id) && c.comment === comment);
    if (!made) throw new Error('The checkpoint was not saved');
    return made.id;
  }
}
