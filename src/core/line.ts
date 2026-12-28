import { posix } from 'node:path';
import { addDays } from './day';
import type { TestResult } from './results';

export type Where = { file: string; line: number; code: string | null; rule: 'stack' | 'written_date' | 'test' };
/** Reads a file in the repo by its path from the root, or returns null. */
export type ReadFile = (path: string) => string | null;

const isTest = (file: string) => /(^|\/)(tests?|__tests__|specs?)\/|\.(test|spec)\.\w+$|(^|\/)test_[^/]*\.py$|_test\.py$|(^|\/)conftest\.py$/.test(file);
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

/** The ways people write one day in code. JavaScript counts months from 0 and Python from 1. */
function writtenAs(day: string, python: boolean): RegExp {
  const [y, m, d] = day.split('-').map(Number) as [number, number, number];
  const name = MONTHS[m - 1]!, month = `(?:${name}|${name.slice(0, 3)})`, n = (v: number) => `0?${v}`;
  return new RegExp([
    `(?<!\\d)${y}(?<gap>[-/.])${n(m)}\\k<gap>${n(d)}(?!\\d)`,
    `\\(\\s*${y}\\s*,\\s*${n(python ? m : m - 1)}\\s*,\\s*${n(d)}\\s*[,)]`,
    `\\b${month}\\.? ${n(d)}(?:st|nd|rd|th)?,? ${y}\\b`,
    `(?<!\\d)${n(d)}(?:st|nd|rd|th)? ${month}\\.?,? ${y}\\b`,
  ].join('|'), 'i');
}

function importsOf(file: string, text: string, read: ReadFile): string[] {
  const here = posix.dirname(file), out: string[] = [];
  const firstThatExists = (paths: string[]) => paths.map((p) => posix.normalize(p)).find((p) => !p.startsWith('..') && read(p) !== null);
  if (file.endsWith('.py')) {
    for (const [, dots, module, names, plain] of text.matchAll(/^\s*(?:from\s+(\.*)([\w.]*)\s+import\s+([^\n]+)|import\s+([\w., ]+))/gm)) {
      const targets = plain
        ? plain.split(',').map((m) => m.trim().split(/\s+/)[0]!)
        : [module!, ...names!.replace(/[()\\]/g, '').split(',').map((n) => [module, n.trim().split(/\s+/)[0]].filter(Boolean).join('.'))];
      for (const target of targets.filter(Boolean)) {
        const path = target.replaceAll('.', '/');
        const bases = dots ? [posix.join(here, '../'.repeat(dots.length - 1), path)] : [path, posix.join('src', path), posix.join(here, path)];
        const hit = firstThatExists(bases.flatMap((b) => [`${b}.py`, `${b}/__init__.py`]));
        if (hit) out.push(hit);
      }
    }
    return out;
  }
  for (const [, path] of text.matchAll(/(?:\bfrom\s*|\bimport\s*\(?\s*|\brequire\s*\(\s*)['"](\.{1,2}\/[^'"]+)['"]/g)) {
    const base = posix.join(here, path!), bare = base.replace(/\.[cm]?jsx?$/, '');
    const ends = ['.ts', '.tsx', '.js', '.jsx', '.mjs', '.cjs', '.mts', '.cts', '.json'];
    const hit = firstThatExists([base, ...ends.map((e) => bare + e), ...ends.map((e) => `${base}/index${e}`)].filter((p) => /\.\w+$/.test(p)));
    if (hit) out.push(hit);
  }
  return out;
}

/**
 * The line to show. It is "where it fails", never "the cause".
 * 1. The first stack frame inside the repo that isn't a test.
 * 2. A date written in a file the test imports, when it equals the day it breaks or sits one day either side, and only one line has it.
 * 3. The test's own line.
 */
export function findLine(test: TestResult, breaksOn: string | null, read: ReadFile): Where | null {
  const at = (file: string, line: number, rule: Where['rule']): Where =>
    ({ file, line, code: read(file)?.split('\n')[line - 1]?.trim().slice(0, 300) || null, rule });

  const frame = test.frames.find((f) => !isTest(f.file));
  if (frame) return at(frame.file, frame.line, 'stack');

  if (breaksOn) {
    const days = [-1, 0, 1].map((n) => addDays(breaksOn, n));
    const seen = new Set([test.file]), queue = [test.file], hits: { file: string; line: number }[] = [];
    for (let file = queue.shift(); file && seen.size < 400; file = queue.shift()) {
      const text = read(file) ?? '';
      if (!isTest(file)) {
        const patterns = days.map((d) => writtenAs(d, file!.endsWith('.py')));
        text.split('\n').forEach((l, i) => { if (patterns.some((p) => p.test(l))) hits.push({ file: file!, line: i + 1 }); });
      }
      for (const next of importsOf(file, text, read)) if (!seen.has(next)) { seen.add(next); queue.push(next); }
    }
    if (hits.length === 1) return at(hits[0]!.file, hits[0]!.line, 'written_date');
  }

  const own = test.frames.find((f) => f.file === test.file)?.line ?? test.line;
  return own ? at(test.file, own, 'test') : null;
}
