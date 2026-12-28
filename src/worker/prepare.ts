import { build } from 'esbuild';
import { z } from 'zod';
import type { Db } from '@/db';
import { type Sprites, TEMPLATE } from './sprites';

const Prepared = z.object({ presentCommit: z.string().regex(/^[\da-f]{40}$/), pastRef: z.string().min(1), pastRule: z.enum(['tag', 'commit_30d', 'first_commit']) });

/** One file with no imports, ready to run with node on a Sprite. */
export async function bundle(entry: string): Promise<string> {
  const made = await build({ entryPoints: [entry], bundle: true, write: false, platform: 'node', target: 'node24', format: 'esm', logLevel: 'error' });
  return made.outputFiles[0]!.text;
}

/** Puts a project on Template: clean machine, clone, install, block the network, check it's blocked, save a checkpoint. */
export async function prepare(db: Db, sprites: Sprites, slug: string, tell: (line: string) => void) {
  const repo = db.prepare('SELECT id, githubUrl, language FROM repo WHERE slug = ?').get(slug) as { id: string; githubUrl: string; language: string } | undefined;
  if (!repo) throw new Error(`There is no project called ${slug}`);
  if ((await sprites.ghosts()).length) throw new Error('A visit is running. Wait for it, or run "pnpm ytc cleanup".');
  const sh = (script: string, ms = 60_000) => sprites.run(TEMPLATE, ['bash', '-lc', script], { ms });

  let clean = (await sprites.checkpoints()).find((c) => c.comment === 'clean')?.id;
  if (!clean) {
    tell('Making the clean checkpoint');
    await sprites.blockNetwork();
    await sh('set -e; find /work /opt/ytc -mindepth 1 -maxdepth 1 -exec rm -rf {} +; node -v; python3 -V; git --version; faketime "2027-12-25 09:00:00" date +%F | grep -qx 2027-12-25');
    clean = await sprites.checkpoint('clean');
  }
  tell(`Going back to the clean checkpoint, ${clean}`);
  await sprites.restore(clean);

  try {
    await sprites.allowInstalls();
    tell(`Copying ${repo.githubUrl} and installing it`);
    await sprites.put(TEMPLATE, '/opt/ytc/prepare-repo.mjs', await bundle('src/ghost/prepare-repo.ts'));
    await sprites.put(TEMPLATE, '/opt/ytc/run-visit.mjs', await bundle('src/ghost/run-visit.ts'));
    const out = await sprites.run(TEMPLATE, ['node', '/opt/ytc/prepare-repo.mjs', JSON.stringify(repo)], { ms: 600_000 });
    const done = Prepared.parse(JSON.parse(out.trim().split('\n').at(-1)!));

    await sprites.blockNetwork();
    tell('Checking that the network is blocked and no connector is within reach');
    await sh(`! curl -sS -m 5 -o /dev/null https://github.com 2>/dev/null && ! curl -sS -m 5 -o /dev/null https://1.1.1.1 2>/dev/null || { echo 'The network is still open' >&2; exit 1; }`);
    const connector = JSON.parse((await sh('sprite-env connectors find github')) || '{}') as { match?: unknown };
    if (connector.match === 'connected') throw new Error('Template can reach the GitHub connector. Fix its access before running repo code.');

    const checkpointId = await sprites.checkpoint(`${slug} ${done.presentCommit.slice(0, 7)}`);
    db.prepare(`UPDATE repo SET checkpointId = @checkpointId, presentCommit = @presentCommit, pastRef = @pastRef, pastRule = @pastRule, preparedAt = @preparedAt WHERE id = @id`)
      .run({ id: repo.id, checkpointId, preparedAt: new Date().toISOString(), ...done });
    return { checkpointId, ...done };
  } finally {
    await sprites.blockNetwork();
  }
}
