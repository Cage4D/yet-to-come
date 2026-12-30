import { execFileSync } from 'node:child_process';
import { pickPast } from '../core/past';
import type { InstallMessage } from '../shared/runner';
import { guest, stopGuest } from './guest';
import { cleanLine } from './run-tests';

/** Runs on a Ghost, for a pasted project. Clones it and installs it from its own lockfile, as a user with no rights. Prints one JSON message a line. */
const { githubUrl, ms } = JSON.parse(process.argv[2]!) as { githubUrl: string; ms: number };
const until = Date.now() + ms, say = (m: InstallMessage) => process.stdout.write(JSON.stringify(m) + '\n');
const present = '/work/present', past = '/work/past', MOST_MB = 400;
const { NODE_EXTRA_CA_CERTS, GIT_SSL_CAINFO } = process.env;
const run = (cwd: string, argv: string[]) => guest(argv, { cwd, ms: Math.max(1000, until - Date.now()), env: { NODE_EXTRA_CA_CERTS, GIT_SSL_CAINFO, GIT_TERMINAL_PROMPT: '0', GIT_LFS_SKIP_SMUDGE: '1', NPM_CONFIG_UPDATE_NOTIFIER: 'false' } });
class TooBig extends Error {}

/** Settings files can run code while the network is open, so only plain layout settings are kept. Runs as the guest, so a link inside the project leads nowhere useful. */
const TIDY = `
const fs = require('fs'), keep = /^\\s*(legacy-peer-deps|strict-peer-deps|strict-peer-dependencies|auto-install-peers|shamefully-hoist|node-linker|hoist|hoist-pattern\\[\\]|public-hoist-pattern\\[\\])\\s*=\\s*[\\w*@/.-]+\\s*$/;
for (const f of ['.pnpmfile.cjs', '.pnpmfile.mjs', '.pnpmfile.js']) fs.rmSync(f, { force: true, recursive: true });
let kept = '';
try { if (fs.lstatSync('.npmrc').isFile()) kept = fs.readFileSync('.npmrc', 'utf8').split('\\n').filter((l) => keep.test(l)).join('\\n'); } catch {}
fs.rmSync('.npmrc', { force: true, recursive: true });
if (kept) fs.writeFileSync('.npmrc', kept + '\\n');
let pkg = {}; try { pkg = JSON.parse(fs.readFileSync('package.json', 'utf8')); } catch {}
const has = (f) => { try { return fs.lstatSync(f).isFile(); } catch { return false; } };
console.log(JSON.stringify({ npm: has('package-lock.json'), pnpm: has('pnpm-lock.yaml'), manager: String(pkg.packageManager ?? ''), needs: Object.keys({ ...pkg.dependencies, ...pkg.devDependencies }).length > 0 }));
`;

async function install(root: string) {
  const { npm, pnpm, manager, needs } = JSON.parse(await run(root, ['node', '-e', TIDY])) as { npm: boolean; pnpm: boolean; manager: string; needs: boolean };
  if (npm) await run(root, ['npm', 'ci', '--ignore-scripts', '--no-audit', '--no-fund', '--registry=https://registry.npmjs.org/']);
  else if (pnpm) {
    // pnpm comes from npm by exact version, and never from inside the project.
    const version = manager.match(/^pnpm@(\d+\.\d+\.\d+)(?:\+.*)?$/)?.[1] ?? 'latest', at = `/home/guest/pnpm-${version}`;
    await run('/home/guest', ['npm', 'install', '--prefix', at, '--ignore-scripts', '--no-audit', '--no-fund', `pnpm@${version}`]);
    await run(root, ['node', `${at}/node_modules/pnpm/bin/pnpm.cjs`, 'install', '--frozen-lockfile', '--ignore-scripts', '--ignore-pnpmfile', '--registry=https://registry.npmjs.org/']);
  } else if (needs) throw new Error("It has no npm or pnpm lockfile we can install from.");
  await fits();
}
async function fits() {
  const mb = Number(execFileSync('sudo', ['-n', 'du', '-sm', '/work'], { encoding: 'utf8' }).split(/\s/)[0]);
  if (mb > MOST_MB * 5) throw new TooBig(`It takes ${mb} MB once installed.`);
}
/** The lines that say what went wrong, not the whole log. */
function short(raw: string): string {
  const lines = raw.split('\n').map((l) => cleanLine(l).replace(/^npm (error|ERR!)\s*/i, '').trim()).filter((l) => l && !/^(A complete log|code |errno )|_logs\//.test(l));
  const useful = lines.filter((l) => /err|not |fail|unsupported|invalid|missing|denied|took|space/i.test(l));
  return (useful.length ? useful : lines).slice(0, 3).join(' ').slice(0, 400) || 'It stopped without saying why.';
}

try {
  say({ type: 'step', step: 'copy' });
  await run('/work', ['git', 'clone', '--quiet', `${githubUrl}.git`, present]);
  const mb = Number(execFileSync('sudo', ['-n', 'du', '-sm', present], { encoding: 'utf8' }).split(/\s/)[0]);
  if (mb > MOST_MB) throw new TooBig(`It is ${mb} MB. The most we take is ${MOST_MB} MB.`);
  const git = (...args: string[]) => run(present, ['git', ...args]);
  const presentCommit = await git('rev-parse', 'HEAD');
  const chosen = pickPast({
    tags: (await git('tag', '--list')).split('\n'),
    monthOld: await git('rev-list', '-1', '--before=30.days.ago', 'HEAD'),
    first: (await git('rev-list', '--max-parents=0', 'HEAD')).split('\n').at(-1)!,
  });

  say({ type: 'step', step: 'present' });
  await install(present);

  // An old release that no longer installs says nothing about today's code, so Past is left out and the visit goes on.
  say({ type: 'step', step: 'past' });
  let older = true;
  try {
    await run('/work', ['git', 'clone', '--quiet', present, past]);
    await run(past, ['git', '-c', 'advice.detachedHead=false', 'checkout', '--quiet', chosen.ref]);
    await install(past);
  } catch (error) {
    if (error instanceof TooBig) throw error;
    older = false;
  }
  say({ type: 'ready', presentCommit, past: older ? chosen : null });
} catch (error) {
  say({ type: 'failed', code: error instanceof TooBig ? 'too_big' : 'install_failed', reason: short((error as Error).message) });
} finally {
  stopGuest();
}
