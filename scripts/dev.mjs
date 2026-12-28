// The site and its worker together, for development. Visits run our own sample on this computer unless SPRITES_MODE says otherwise.
import { spawn, spawnSync } from 'node:child_process';

const env = { ...process.env, SPRITES_MODE: process.env.SPRITES_MODE ?? 'local' };
const bin = (name) => `node_modules/.bin/${name}`;
if (spawnSync(bin('tsx'), ['src/db/seed.ts'], { stdio: 'inherit', env }).status) process.exit(1);
const running = [
  spawn(bin('next'), ['dev', ...process.argv.slice(2)], { stdio: 'inherit', env }),
  spawn(bin('tsx'), ['src/worker/main.ts'], { stdio: 'inherit', env }),
];
const stop = () => running.forEach((p) => p.kill('SIGTERM'));
for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP']) process.on(signal, stop);
for (const p of running) p.on('exit', (code) => { process.exitCode ||= code ?? 0; stop(); });
