import { execFile } from 'node:child_process';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';

const run = promisify(execFile);
/** Reads and edits only. Hooks and the machine's own git settings are off, so nothing in the project can run. */
export const git = async (root: string, ...args: string[]) =>
  (await run('git', ['-c', 'core.hooksPath=/dev/null', '-c', 'protocol.ext.allow=never', '-C', root, ...args], {
    maxBuffer: 20e6, timeout: 60_000, env: { PATH: process.env.PATH, HOME: '/nonexistent', GIT_CONFIG_NOSYSTEM: '1', GIT_TERMINAL_PROMPT: '0' } as unknown as NodeJS.ProcessEnv,
  })).stdout;

/** A copy of the source at one commit, with nothing installed. Deleted when the job ends. */
export async function withSource<T>(githubUrl: string, commit: string, job: (root: string) => Promise<T>): Promise<T> {
  const folder = await mkdtemp(join(tmpdir(), 'ytc-source-')), root = join(folder, 'project');
  try {
    await git(folder, 'clone', '--quiet', '--no-checkout', githubUrl, root);
    await git(root, 'checkout', '--quiet', commit);
    return await job(root);
  } finally {
    await rm(folder, { recursive: true, force: true });
  }
}

/** Takes out anything that could give the agent orders, then remembers this as the starting point. */
export async function clearOrders(root: string) {
  const orders = (await git(root, 'ls-files', '-z')).split('\0').filter((f) => /(^|\/)(\.claude\/|CLAUDE(\.local)?\.md$|AGENTS\.md$|\.mcp\.json$)/.test(f));
  for (const f of orders) await rm(join(root, f), { force: true });
  await git(root, 'add', '--all');
}
export async function diffOf(root: string) {
  await git(root, 'add', '--all', '--intent-to-add');
  return git(root, 'diff', '--no-ext-diff', '--no-textconv', '--no-color');
}
export async function applyPatch(root: string, diff: string) {
  const file = join(root, '..', 'fix.patch');
  await writeFile(file, diff);
  await git(root, 'apply', '--whitespace=nowarn', file);
}
