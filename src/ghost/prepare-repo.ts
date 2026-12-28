import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { pickPast } from '../core/past';

/** Runs on Template, or in local mode for our own sample. Never on Home. Clones a project twice and installs it from its own lockfile. */
const { githubUrl, language, commit, noScripts, work = '/work' } = JSON.parse(process.argv[2]!) as { githubUrl: string; language: 'node' | 'python'; commit?: string; noScripts?: boolean; work?: string };
const run = (cwd: string, cmd: string, ...args: string[]) =>
  execFileSync(cmd, args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'inherit'], env: { ...process.env, CI: '1', GIT_TERMINAL_PROMPT: '0' } }).trim();
const present = join(work, 'present'), past = join(work, 'past');

run(work, 'git', 'clone', '--quiet', githubUrl, present);
if (commit) run(present, 'git', 'checkout', '--quiet', commit);
const quiet = noScripts ? ['--ignore-scripts'] : [];
const chosen = pickPast({
  tags: run(present, 'git', 'tag', '--list').split('\n'),
  monthOld: run(present, 'git', 'rev-list', '-1', '--before=30.days.ago', 'HEAD'),
  first: run(present, 'git', 'rev-list', '--max-parents=0', 'HEAD').split('\n').at(-1)!,
});
run(work, 'git', 'clone', '--quiet', present, past);
run(past, 'git', 'checkout', '--quiet', chosen.ref);

for (const root of [present, past]) {
  const has = (file: string) => existsSync(join(root, file));
  if (language === 'python') throw new Error('Python projects are not set up yet');
  if (root === past && !has('package.json')) continue; // so early that there was nothing to install or test yet
  const pkg = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'));
  if (has('package-lock.json')) run(root, 'npm', 'ci', '--no-audit', '--no-fund', ...quiet);
  else if (has('pnpm-lock.yaml')) run(root, 'npx', '--yes', pkg.packageManager?.split('+')[0] ?? 'pnpm', 'install', '--frozen-lockfile', ...quiet);
  else if (Object.keys({ ...pkg.dependencies, ...pkg.devDependencies }).length) throw new Error('This project has no lockfile we can install from');
}
console.log(JSON.stringify({ presentCommit: run(present, 'git', 'rev-parse', 'HEAD'), pastRef: chosen.ref, pastRule: chosen.rule }));
