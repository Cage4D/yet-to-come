import { type Db, openDb } from '@/db';
import { PASTE, pasteIsOn, setPaste, usedMs } from '@/db/paste';
import { formatDay } from '@/shared/dates';
import type { VisitEvent } from '@/shared/schema';
import { claude } from '@/fix/agent';
import { openFix, proveFix } from '@/fix/fix';
import { findConnector, GitHub } from '@/fix/github';
import { loadKey } from './key';
import { withLock } from './lock';
import { nightly, note, tonight } from './nightly';
import { prepare } from './prepare';
import { keepAwake, tidy, visitorsLeft } from './queue';
import { Sprites } from './sprites';
import { createVisit, runVisit } from './visit';

/** Owner commands, run on Home: pnpm ytc prepare <slug>, visit <slug>, fix <slug>, open <slug>, nightly, cleanup, paste on|off. */
const [command, slug] = process.argv.slice(2);
const started = Date.now();
const tell = (line: string) => console.log(`${((Date.now() - started) / 1000).toFixed(1).padStart(6)} s  ${line}`);
const NAME = { past: 'Past', present: 'Present', future: 'Yet to Come' };

function show({ type, payload: p }: VisitEvent) {
  switch (type) {
    case 'install_step': return tell(`Installing: ${p.step}`);
    case 'installed': return tell(`Installed in ${(p.ms / 1000).toFixed(1)} s, network blocked`);
    case 'forked': return tell(`A fresh copy, in ${(p.ms / 1000).toFixed(1)} s`);
    case 'ghost_started': return tell(`${NAME[p.ghost]}, on ${formatDay(p.clockDate)}`);
    case 'log': return console.log(`          | ${p.line}`);
    case 'ghost_finished': return tell(`${NAME[p.ghost]}: ${p.passed} pass, ${p.failed} fail`);
    case 'difference': return tell(`Passed today, failed later: ${p.testId}: ${p.message}`);
    case 'dating': return tell(`Tried ${formatDay(p.triedDate)}: ${p.passed ? 'passes' : 'fails'}`);
    case 'verdict': return tell(`Verdict: ${p.verdict}`);
    case 'failed': return tell(`Failed: ${p.code}`);
  }
}

/** Waits for a visitor's visit to end rather than cutting in. */
async function alone<T>(db: Db, job: () => Promise<T>): Promise<T> {
  const done = await withLock(db, job, 120_000);
  if (!done) throw new Error('Another job is still running');
  return done.value;
}

async function main() {
  const db = openDb();
  if (command === 'paste') { // needs no key, so it works even if Fly doesn't answer
    if (slug === 'on' || slug === 'off') setPaste(db, slug === 'on');
    tell(`Pasting is ${pasteIsOn(db) ? 'on' : 'off'}. Used this month: ${(usedMs(db) / 60_000).toFixed(1)} of ${PASTE.monthMs / 60_000} minutes`);
    return db.close();
  }
  const sprites = new Sprites(loadKey());
  if (command === 'prepare' && slug) {
    const done = await alone(db, () => prepare(db, sprites, slug, tell));
    tell(`Ready. Checkpoint ${done.checkpointId}, today's code ${done.presentCommit.slice(0, 7)}, last release ${done.pastRef} (${done.pastRule})`);
  } else if (command === 'visit' && slug) {
    const { id, reason } = await alone(db, async () => {
      await tidy(db, sprites);
      const id = createVisit(db, slug, 'nightly');
      return { id, reason: await runVisit(db, sprites, id, show) };
    });
    for (const f of db.prepare(`SELECT title, breaksOn, file, line, code, lineRule FROM finding WHERE state <> 'gone' AND kind = 'seen' AND repoId = (SELECT repoId FROM visit WHERE id = ?)`).all(id) as Record<string, string>[])
      tell(`${f.title}: breaks ${f.breaksOn ? `on ${formatDay(f.breaksOn)}` : 'by Christmas 2027'}, ${f.file}, line ${f.line} (${f.lineRule}): ${f.code}`);
    tell(`Visit ${id} finished. Ghosts left: ${(await sprites.ghosts()).length}`);
    if (reason) throw new Error(reason);
  } else if (command === 'fix' && slug) {
    const id = await alone(db, async () => {
      await tidy(db, sprites);
      return proveFix({ db, machines: sprites, slug, draft: claude, tell, onEvent: show, secrets: [loadKey()] });
    });
    if (id) {
      const f = db.prepare('SELECT summary, diff FROM fix WHERE id = ?').get(id) as { summary: string; diff: string };
      console.log(`\n${f.summary}\n\n${f.diff}`);
      tell(`Proven, and not on GitHub yet. To open the pull request: pnpm ytc open ${slug}`);
    }
  } else if (command === 'open' && slug) {
    const connector = await findConnector();
    if (!connector) throw new Error("GitHub isn't connected");
    const url = await openFix({ db, github: new GitHub(connector), slug, tell });
    if (url) note(db, tonight(), db.prepare('SELECT id FROM repo WHERE slug = ?').pluck().get(slug) as string, 'open', 'Opened a pull request with the fix.', { url });
  } else if (command === 'nightly') {
    const connector = await findConnector();
    keepAwake('--for', '15m');
    const renew = setInterval(() => keepAwake('--for', '15m'), 600_000);
    try {
      await nightly({ db, machines: sprites, github: connector ? new GitHub(connector) : null, draft: claude, prepare: (s) => prepare(db, sprites, s, tell), tell, secrets: [loadKey()] });
    } finally {
      clearInterval(renew);
      if (!visitorsLeft(db)) keepAwake('--for', '1m'); // then Home may sleep. A visitor's visit asks for its own time
    }
    tell(`Finished. Ghosts left: ${(await sprites.ghosts()).length}`);
  } else if (command === 'cleanup') {
    const left = (await sprites.ghosts()).length;
    await alone(db, () => tidy(db, sprites));
    tell(`Deleted ${left} Ghosts`);
  } else {
    console.error('Use: pnpm ytc prepare <slug> | visit <slug> | fix <slug> | open <slug> | nightly | cleanup | paste on|off');
    process.exitCode = 1;
  }
  db.close();
}

main().catch((error: Error) => { console.error(error.message); process.exitCode = 1; });
