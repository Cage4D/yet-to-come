import { spawn } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createInterface } from 'node:readline';
import { parseReport, type Report, type Runner } from '../core/results';

export class TimedOut extends Error {}
/** Control codes out, one line, at most 500 characters. Text from a repo is never trusted. */
export const cleanLine = (raw: string) =>
  raw.replace(/\u001b(?:\[[0-?]*[ -/]*[@-~]|\][^\u0007]*(?:\u0007|\u001b\\)|.)/g, '').replace(/\t/g, '  ').replace(/[\u0000-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069]/g, '').slice(0, 500);

const python = (root: string) => (existsSync(join(root, '.venv/bin/python')) ? join(root, '.venv/bin/python') : 'python3');

/** Each runner prints its normal output for the log and writes a report file for the results. */
function command(runner: Runner, root: string, report: string, files: string[]): string[] {
  const bin = (name: string) => join(root, 'node_modules/.bin', name);
  switch (runner) {
    case 'vitest': return [bin('vitest'), 'run', '--reporter=default', '--reporter=json', `--outputFile.json=${report}`, ...files];
    case 'jest': return [bin('jest'), '--json', `--outputFile=${report}`, ...(files.length ? ['--runTestsByPath', ...files] : [])];
    case 'node-test': return ['node', '--test', '--test-reporter=spec', '--test-reporter-destination=stdout',
      '--test-reporter=junit', `--test-reporter-destination=${report}`, ...files];
    case 'pytest': return [python(root), '-m', 'pytest', '-o', 'junit_family=xunit1', '--continue-on-collection-errors', `--junitxml=${report}`, ...files];
  }
}

const environment = () => ({
  PATH: process.env.PATH, HOME: process.env.HOME, LANG: 'C.UTF-8', TZ: 'UTC', CI: '1', NO_COLOR: '1', FAKETIME_DONT_FAKE_MONOTONIC: '1',
}) as unknown as NodeJS.ProcessEnv;

type Options = { runner: Runner; root: string; clock?: string; files?: string[]; ms: number; onLine?: (line: string) => void };

function start(argv: string[], { root, clock, ms, onLine }: Pick<Options, 'root' | 'clock' | 'ms' | 'onLine'>): Promise<string> {
  const [cmd, ...args] = clock ? ['faketime', clock, ...argv] : argv;
  return new Promise((resolve, reject) => {
    // Its own process group, so stopping it also stops everything it started.
    const child = spawn(cmd!, args, { cwd: root, env: environment(), detached: true, stdio: ['ignore', 'pipe', 'pipe'] });
    let late = false, out = '';
    const stop = () => { try { process.kill(-child.pid!, 'SIGKILL'); } catch { /* already gone */ } };
    const timer = setTimeout(() => { late = true; stop(); }, ms);
    for (const stream of [child.stdout, child.stderr]) createInterface({ input: stream }).on('line', (raw) => {
      const line = cleanLine(raw);
      if (out.length < 2000) out += line + '\n';
      onLine?.(line);
    });
    child.on('error', (e) => { clearTimeout(timer); reject(e); });
    child.on('close', () => { clearTimeout(timer); stop(); if (late) reject(new TimedOut(`Stopped after ${Math.round(ms / 1000)} seconds`)); else resolve(out); });
  });
}

/** Runs a project's tests and reads the report. The exit code is ignored. A missing report is an error, never an empty pass. */
export async function runTests(options: Options): Promise<Report> {
  const folder = mkdtempSync(join(tmpdir(), 'ytc-')), report = join(folder, 'report');
  try {
    const out = await start(command(options.runner, options.root, report, options.files ?? []), options);
    if (!existsSync(report)) throw new Error(`The tests left no report. ${out.trim().slice(-300)}`);
    return parseReport(options.runner, readFileSync(report, 'utf8'), options.root);
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
}

/** Asks the project's own language what day it is, so we know the clock really moved. */
export async function dateSeenBy(runner: Runner, root: string, clock?: string): Promise<string> {
  const ask = runner === 'pytest' ? [python(root), '-c', 'import datetime; print(datetime.date.today().isoformat())'] : ['node', '-p', 'new Date().toISOString().slice(0, 10)'];
  return (await start(ask, { root, clock, ms: 15_000 })).trim();
}
