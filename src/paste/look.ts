import { z } from 'zod';
import type { Project } from './link';

/** Looks at a public project through GitHub's public pages, with no login, before any small computer starts. Runs none of its code. */
export type Runner = 'vitest' | 'jest' | 'node-test';
export type Found = Project & { runner: Runner };
export type Refused = { refused: string; busy?: true };

const MOST_KB = 100_000;
const Meta = z.object({ full_name: z.string(), private: z.boolean(), size: z.number() });
const Tree = z.object({ tree: z.array(z.object({ path: z.string(), type: z.string() })) });
const Words = z.record(z.string(), z.string()).catch({});
const Package = z.object({ scripts: Words, dependencies: Words, devDependencies: Words });

async function read(url: string, most: number): Promise<{ status: number; text: string }> {
  const reply = await fetch(url, { signal: AbortSignal.timeout(8000), headers: { Accept: '*/*' } });
  const parts: Uint8Array[] = [];
  let size = 0;
  for await (const part of reply.body ?? []) {
    size += part.length;
    if (size > most) return { status: 413, text: '' };
    parts.push(part);
  }
  return { status: reply.status, text: Buffer.concat(parts).toString('utf8') };
}
const json = (text: string): unknown => { try { return JSON.parse(text); } catch { return null; } };

/** The runner its own test command names, or the one it installs. */
export function runnerOf(pkg: z.infer<typeof Package>): Runner | null {
  const script = pkg.scripts.test ?? '', has = (name: string) => name in pkg.dependencies || name in pkg.devDependencies;
  if (/\bnode\b[^&|;]*\s--test\b/.test(script)) return 'node-test';
  const named = (['vitest', 'jest'] as const).filter(has);
  return named.find((n) => new RegExp(`\\b${n}\\b`).test(script)) ?? named[0] ?? null;
}

export async function look({ owner, name }: Project, get = read): Promise<Found | Refused> {
  const busy: Refused = { refused: "GitHub isn't answering us right now.", busy: true };
  const missing: Refused = { refused: "We can't find a public project at that link." };
  try {
    const about = await get(`https://api.github.com/repos/${owner}/${name}`, 200_000);
    if (about.status === 404 || about.status === 451) return missing;
    const meta = Meta.safeParse(json(about.text));
    if (about.status !== 200 || !meta.success) return busy;
    const real = meta.data.full_name.match(/^([\w-]+)\/([\w.-]+)$/); // a project that moved answers with its new name
    if (meta.data.private || !real) return missing;
    if (meta.data.size > MOST_KB) return { refused: 'That project is too big for us to run. The most we take is 100 MB.' };
    const project = { owner: real[1]!, name: real[2]! }, full = `${project.owner}/${project.name}`;

    const top = await get(`https://api.github.com/repos/${full}/git/trees/HEAD`, 2_000_000);
    if (top.status === 404 || top.status === 409) return { refused: "That project doesn't have any code yet." };
    const tree = Tree.safeParse(json(top.text));
    if (top.status !== 200 || !tree.success) return busy;
    const files = new Set(tree.data.tree.filter((f) => f.type === 'blob').map((f) => f.path));
    if (!files.has('package.json')) return { refused: "That isn't a Node project. We looked for a package.json in its top folder." };

    const file = await get(`https://raw.githubusercontent.com/${full}/HEAD/package.json`, 300_000);
    if (file.status !== 200) return busy;
    const pkg = Package.safeParse(json(file.text));
    if (!pkg.success) return { refused: "We couldn't read that project's package.json." };
    const needs = Object.keys({ ...pkg.data.dependencies, ...pkg.data.devDependencies }).length > 0;
    if (needs && !files.has('package-lock.json') && !files.has('pnpm-lock.yaml')) return { refused: 'That project needs an npm or pnpm lockfile, so we install exactly what it uses.' };
    const runner = runnerOf(pkg.data);
    return runner ? { ...project, runner } : { refused: "We couldn't find Vitest, Jest or node:test in that project." };
  } catch {
    return busy;
  }
}
