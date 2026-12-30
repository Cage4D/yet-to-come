import { spawn } from 'node:child_process';
import { chmodSync, existsSync, lstatSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, relative } from 'node:path';
import { createInterface } from 'node:readline';
import { parseReport, type Report, type Runner } from '../core/results';
import { asGuest, stopGuest } from './guest';

export class TimedOut extends Error {}
const MOST_REPORT = 30_000_000, MOST_PRINTED = 50_000_000;
/** Control codes out, one line, at most 500 characters. Text from a repo is never trusted. */
export const cleanLine = (raw: string) =>
  raw.replace(/\u001b(?:\[[0-?]*[ -/]*[@-~]|\][^\u0007]*(?:\u0007|\u001b\\)|.)/g, '').replace(/\t/g, '  ').replace(/[\u0000-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069]/g, '').slice(0, 500);

const python = (root: string) => (existsSync(join(root, '.venv/bin/python')) ? join(root, '.venv/bin/python') : 'python3');
const under = (folder: string, file: string) => folder === '.' || file.startsWith(`${folder}/`);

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

type Options = { runner: Runner; root: string; clock?: string; folders?: string[]; files?: string[]; mayLackRunner?: boolean; stranger?: boolean; ms: number; onLine?: (line: string) => void };

function start(argv: string[], { root, clock, ms, onLine, stranger }: Pick<Options, 'root' | 'clock' | 'ms' | 'onLine' | 'stranger'>): Promise<string> {
  const moved = clock ? ['faketime', clock, ...argv] : argv;
  const [cmd, ...args] = stranger ? asGuest(moved, { TZ: 'UTC', NO_COLOR: '1', FAKETIME_DONT_FAKE_MONOTONIC: '1' }) : moved;
  return new Promise((resolve, reject) => {
    // Its own process group, so stopping it also stops everything it started.
    const child = spawn(cmd!, args, { cwd: root, env: environment(), detached: true, stdio: ['ignore', 'pipe', 'pipe'] });
    let late = false, out = '', printed = 0;
    const stop = () => { if (stranger) stopGuest(); try { process.kill(-child.pid!, 'SIGKILL'); } catch { /* already gone */ } };
    const timer = setTimeout(() => { late = true; stop(); }, ms);
    if (stranger) for (const stream of [child.stdout, child.stderr]) stream.on('data', (d: Buffer) => { printed += d.length; if (printed > MOST_PRINTED) stop(); });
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
  const { runner, root, folders = ['.'], ms } = options, until = Date.now() + ms;
  const all: Report = { tests: [], brokenFiles: [] };
  for (const folder of folders) {
    // An older version may not have this folder or file yet. That's no result, so it adds nothing.
    const cwd = join(root, folder), files = options.files?.filter((f) => under(folder, f) && existsSync(join(root, f))).map((f) => relative(cwd, join(root, f)));
    if (!existsSync(cwd) || files?.length === 0) continue;
    // A last release from before the project had tests has no runner to start. For today's code that stays an error.
    if (options.mayLackRunner && (runner === 'vitest' || runner === 'jest') && !existsSync(join(cwd, 'node_modules/.bin', runner))) continue;
    const box = mkdtempSync(join(tmpdir(), 'ytc-')), file = join(box, 'report');
    if (options.stranger) chmodSync(box, 0o777); // the tests run as another user
    try {
      const out = await start(command(runner, cwd, file, files ?? []), { ...options, root: cwd, ms: Math.max(1000, until - Date.now()) });
      if (!existsSync(file)) throw new Error(`The tests left no report. ${out.trim().slice(-300)}`);
      if (!lstatSync(file).isFile() || lstatSync(file).size > MOST_REPORT) throw new Error('The test report is too big to read.');
      const report = parseReport(runner, readFileSync(file, 'utf8'), root, folder);
      all.tests.push(...report.tests);
      all.brokenFiles.push(...report.brokenFiles);
    } finally {
      try { rmSync(box, { recursive: true, force: true }); } catch { /* another user's file, on a machine that's about to be deleted */ }
    }
  }
  return all;
}

/** Asks the project's own language what day it is, so we know the clock really moved. */
export async function dateSeenBy(runner: Runner, root: string, clock?: string, stranger?: boolean): Promise<string> {
  const ask = runner === 'pytest' ? [python(root), '-c', 'import datetime; print(datetime.date.today().isoformat())'] : ['node', '-p', 'new Date().toISOString().slice(0, 10)'];
  return (await start(ask, { root, clock, stranger, ms: 15_000 })).trim();
}
