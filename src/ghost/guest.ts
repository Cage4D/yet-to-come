import { spawn, spawnSync } from 'node:child_process';
import { dirname } from 'node:path';
import { createInterface } from 'node:readline';

/** A pasted project's code only ever runs as this user, who has no admin rights and can't touch the runner. See LOCK_DOWN in src/worker/pasted.ts. */
const HOME = '/home/guest', MOST_OUTPUT = 20_000_000;
const PATH = `${dirname(process.execPath)}:/usr/local/bin:/usr/bin:/bin`;

/** Nothing is passed on from our own environment except what's named here. */
export const asGuest = (argv: string[], env: Record<string, string | undefined> = {}) =>
  ['sudo', '-n', '-u', 'guest', 'env', '-i', ...Object.entries({ ...env, PATH, HOME, LANG: 'C.UTF-8', CI: '1' }).filter(([, v]) => v !== undefined).map(([k, v]) => `${k}=${v}`), ...argv];
/** Everything it started, including what it tried to leave behind. */
export const stopGuest = () => { spawnSync('sudo', ['-n', 'pkill', '-KILL', '-u', 'guest']); };

/** Runs one command as the guest and gives back its output. Rejects with the last lines if it fails.
 *  `env -C` enters the folder as the guest, because our own user can't open the guest's home. */
export function guest(argv: string[], { cwd, ms, env }: { cwd: string; ms: number; env?: Record<string, string | undefined> }): Promise<string> {
  const [cmd, ...args] = asGuest(['env', '-C', cwd, ...argv], env);
  return new Promise((resolve, reject) => {
    const child = spawn(cmd!, args, { cwd: '/', stdio: ['ignore', 'pipe', 'pipe'] });
    const out: string[] = [], tail: string[] = [];
    let size = 0, stopped = '';
    const stop = (why: string) => { stopped ||= why; stopGuest(); };
    const timer = setTimeout(() => stop(`It took more than ${Math.round(ms / 1000)} seconds.`), ms);
    for (const [stream, into] of [[child.stdout, out], [child.stderr, tail]] as const) {
      stream.on('data', (d: Buffer) => { size += d.length; if (size > MOST_OUTPUT) stop('It printed too much.'); });
      createInterface({ input: stream }).on('line', (l) => { into.push(l); if (into.length > 5000) into.shift(); });
    }
    child.on('error', (e) => { clearTimeout(timer); reject(e); });
    child.on('close', (code) => {
      clearTimeout(timer);
      if (stopped) reject(new Error(stopped));
      else if (code !== 0) reject(new Error([...out.slice(-40), ...tail.slice(-40)].join('\n')));
      else resolve(out.join('\n').trim());
    });
  });
}
