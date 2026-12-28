import { execFile } from 'node:child_process';
import { promisify } from 'node:util';

const AUTHOR = { name: 'Cage4D', email: '157614968+Cage4D@users.noreply.github.com' };
type Json = Record<string, any>;

/** Finds the Sprite's GitHub connector. It adds the login itself, so there's no token here. */
export async function findConnector(): Promise<string | null> {
  try {
    const { stdout } = await promisify(execFile)('sprite-env', ['connectors', 'find', 'github']);
    const found = JSON.parse(stdout) as { match?: string; connector?: { gateway_base_url?: string } };
    return found.match === 'connected' ? found.connector?.gateway_base_url ?? null : null;
  } catch {
    return null;
  }
}

export class GitHub {
  constructor(private readonly base: string, private readonly fetcher: typeof fetch = fetch) {}
  async call(method: string, path: string, body?: unknown): Promise<Json> {
    const reply = await this.fetcher(this.base + path, {
      method, body: body === undefined ? undefined : JSON.stringify(body), signal: AbortSignal.timeout(20_000),
      headers: { Accept: 'application/vnd.github+json', 'Content-Type': 'application/json', 'User-Agent': 'yet-to-come' },
    });
    const text = await reply.text();
    let json: Json = {};
    try { json = JSON.parse(text); } catch { /* an error page */ }
    if (!reply.ok) throw new Error(`GitHub said ${reply.status} to ${method} ${path}: ${String(json.message ?? text).slice(0, 200)}`);
    return json;
  }
}

export type Change = { path: string; content: string; was: string }; // was: the id of the file as we read it
export type PullRequest = { repo: string; base: string; commit: string; branch: string; title: string; body: string; changes: Change[] };

/** Opens a pull request, and never merges one. Stops if the project has moved on since we proved the fix. */
export async function openPullRequest(github: GitHub, pr: PullRequest): Promise<string> {
  const at = `/repos/${pr.repo}`;
  const head = (await github.call('GET', `${at}/git/ref/heads/${pr.base}`)).object.sha as string;
  if (head !== pr.commit) throw new Error(`${pr.repo} has changed since the fix was proven. Prepare it and prove it again.`);
  await github.call('POST', `${at}/git/refs`, { ref: `refs/heads/${pr.branch}`, sha: pr.commit });
  try {
    for (const { path, content, was } of pr.changes) {
      await github.call('PUT', `${at}/contents/${path.split('/').map(encodeURIComponent).join('/')}`, {
        message: pr.title, content: Buffer.from(content).toString('base64'), sha: was, branch: pr.branch, author: AUTHOR, committer: AUTHOR,
      });
    }
    return (await github.call('POST', `${at}/pulls`, { title: pr.title, head: pr.branch, base: pr.base, body: pr.body })).html_url as string;
  } catch (error) {
    // Our own branch, made a moment ago and in no pull request. Taking it away lets the next try start clean.
    await github.call('DELETE', `${at}/git/refs/heads/${pr.branch}`).catch(() => {});
    throw error;
  }
}
