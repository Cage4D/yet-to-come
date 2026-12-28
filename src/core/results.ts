/** Turns what a test runner wrote into one shape. The runner's exit code is never used as a result. */

export type Runner = 'vitest' | 'jest' | 'node-test' | 'pytest';
export type Frame = { file: string; line: number };
export type TestResult = {
  id: string; // file path plus full name
  file: string;
  name: string;
  status: 'passed' | 'failed' | 'skipped';
  message: string | null;
  frames: Frame[]; // innermost first, inside the repo only
  line: number | null; // the test's own line, when the runner gives it
};
/** A file that couldn't be loaded, so none of its tests ran. */
export type BrokenFile = { file: string; message: string; frames: Frame[] };
export type Report = { tests: TestResult[]; brokenFiles: BrokenFile[] };

export const SEPARATOR = ' > ';
export const testName = (id: string) => id.slice(id.indexOf(SEPARATOR) + SEPARATOR.length);

const inRepo = (path: string, root: string) => {
  const clean = path.replace(/^file:\/\//, '');
  if (clean.startsWith(root + '/')) return clean.slice(root.length + 1);
  return clean.startsWith('/') ? null : clean.replace(/^\.\//, '');
};

function jsFrames(stack: string, root: string): Frame[] {
  const frames: Frame[] = [];
  for (const [, path, line] of stack.matchAll(/^\s+at .*?((?:file:\/\/)?\/[^\s()]+?):(\d+):\d+\)?\s*$/gm)) {
    const file = inRepo(path!, root);
    if (file && !file.includes('node_modules/')) frames.push({ file, line: Number(line) });
  }
  return frames;
}

/** pytest prints the outermost call first. */
function pyFrames(text: string, root: string): Frame[] {
  const frames: Frame[] = [];
  for (const [, path, line] of text.matchAll(/^([^\s:]+\.py):(\d+):/gm)) {
    const file = inRepo(path!, root);
    if (file && !file.includes('site-packages/')) frames.push({ file, line: Number(line) });
  }
  return frames.reverse();
}

/** The short, useful part of a failure message. */
export function shortMessage(raw: string): string {
  const text = raw.replace(/\u001b\[[0-9;]*m/g, '').replace(/\n\s+at [\s\S]*$/, '').trim();
  const values = text.match(/Expected: (.*)\nReceived: (.*)/);
  if (values) return `Expected: ${values[1]}, received: ${values[2]}`.slice(0, 500);
  const lines = text
    .replace(/^(AssertionError|Error)( \[\w+\])?: /, '')
    .replace(/^Expected values to be (strictly )?(deep-)?equal:\s*/i, '')
    .replace(/ \/\/ Object\.is equality/, '')
    .split('\n').map((l) => l.trim()).filter(Boolean);
  return (lines[0] ?? 'failed').slice(0, 500);
}

/** Two tests can share a name, so later ones get a number. */
function unique(tests: TestResult[]): TestResult[] {
  const seen = new Map<string, number>();
  for (const t of tests) {
    const n = (seen.get(t.id) ?? 0) + 1;
    seen.set(t.id, n);
    if (n > 1) t.id = `${t.id} (${n})`;
  }
  return tests;
}

type JestFile = {
  name: string; status: string; message?: string;
  assertionResults: { fullName: string; ancestorTitles: string[]; title: string; status: string; failureMessages?: string[] | null }[];
};

/** Vitest and Jest write the same JSON. */
function parseJest(text: string, root: string): Report {
  const files = (JSON.parse(text) as { testResults: JestFile[] }).testResults;
  const tests: TestResult[] = [], brokenFiles: BrokenFile[] = [];
  for (const f of files) {
    const file = inRepo(f.name, root) ?? f.name;
    if (f.status === 'failed' && f.assertionResults.length === 0) {
      const raw = f.message ?? '';
      const message = raw.replace(/^\s*● .*\n+/, '');
      brokenFiles.push({ file, message: shortMessage(message), frames: jsFrames(raw, root) });
    }
    for (const a of f.assertionResults) {
      const name = [...a.ancestorTitles, a.title].filter(Boolean).join(SEPARATOR);
      const raw = a.failureMessages?.[0] ?? '';
      const status = a.status === 'passed' ? 'passed' : a.status === 'failed' ? 'failed' : 'skipped';
      tests.push({ id: file + SEPARATOR + name, file, name, status, message: status === 'failed' ? shortMessage(raw) : null, frames: jsFrames(raw, root), line: null });
    }
  }
  return { tests: unique(tests), brokenFiles };
}

type Node = { tag: string; at: Record<string, string>; text: string; kids: Node[] };
const ENTITY: Record<string, string> = { lt: '<', gt: '>', amp: '&', quot: '"', apos: "'" };
const plain = (s: string) => s.replace(/&(?:#x([\da-f]+)|#(\d+)|(\w+));/gi, (all, hex, dec, name) =>
  hex ? String.fromCodePoint(parseInt(hex, 16)) : dec ? String.fromCodePoint(Number(dec)) : ENTITY[name] ?? all);

/** Enough XML for JUnit files. node:test leaves ">" bare inside attributes, so tags can't be cut at the first ">". */
function parseXml(xml: string): Node {
  const top: Node = { tag: '', at: {}, text: '', kids: [] }, open = [top];
  const token = /<!--[\s\S]*?-->|<\?[\s\S]*?\?>|<!\[CDATA\[([\s\S]*?)\]\]>|<\/([\w:-]+)\s*>|<([\w:-]+)((?:\s+[\w:-]+\s*=\s*"[^"]*")*)\s*(\/?)>|([^<]+)/g;
  for (const [, cdata, close, tag, attributes, empty, text] of xml.matchAll(token)) {
    const here = open.at(-1)!;
    if (tag) {
      const at = Object.fromEntries([...attributes!.matchAll(/([\w:-]+)\s*=\s*"([^"]*)"/g)].map(([, k, v]) => [k!, plain(v!)]));
      const node: Node = { tag, at, text: '', kids: [] };
      here.kids.push(node);
      if (!empty) open.push(node);
    } else if (close) {
      if (here.tag !== close) throw new Error(`The test report is cut short at </${close}>`);
      open.pop();
    } else here.text += cdata ?? plain(text ?? '');
  }
  if (open.length !== 1) throw new Error('The test report is cut short');
  return top;
}

function parseJunit(xml: string, root: string, runner: 'node-test' | 'pytest'): Report {
  const tests: TestResult[] = [], brokenFiles: BrokenFile[] = [];
  const visit = (node: Node, suites: string[]) => {
    for (const kid of node.kids) {
      if (kid.tag === 'testsuites') visit(kid, suites);
      else if (kid.tag === 'testsuite') visit(kid, runner === 'node-test' ? [...suites, kid.at.name ?? ''] : suites);
      else if (kid.tag === 'testcase') {
        const file = inRepo(kid.at.file ?? '', root) ?? kid.at.file ?? '';
        const bad = kid.kids.find((k) => k.tag === 'failure' || k.tag === 'error');
        const frames = !bad ? [] : runner === 'pytest' ? pyFrames(bad.text, root) : jsFrames(bad.text, root);
        const name = kid.at.name ?? '';
        const wholeFile = runner === 'pytest' ? bad?.at.message === 'collection failure' : inRepo(name, root) === file;
        if (wholeFile) {
          if (bad) brokenFiles.push({ file, message: shortMessage(bad.text.match(/^E\s+(.*)$/m)?.[1] ?? 'The test file could not be loaded'), frames });
          continue;
        }
        const module = file.replace(/\.py$/, '').replaceAll('/', '.');
        const group = runner === 'pytest' ? (kid.at.classname ?? '').replace(module, '').split('.').filter(Boolean) : suites;
        const full = [...group, name].join(SEPARATOR);
        const status = bad ? 'failed' : kid.kids.some((k) => k.tag === 'skipped') ? 'skipped' : 'passed';
        const own = kid.at.line === undefined ? null : Number(kid.at.line) + 1; // pytest counts lines from 0
        tests.push({ id: file + SEPARATOR + full, file, name: full, status, message: bad ? shortMessage(bad.at.message || bad.text) : null, frames, line: own });
      }
    }
  };
  visit(parseXml(xml), []);
  return { tests: unique(tests), brokenFiles };
}

/** `root` is the project's top folder, such as /work/present, and every path is given from there. pytest names files from the `folder` it ran in. */
export function parseReport(runner: Runner, text: string, root: string, folder = '.'): Report {
  if (runner === 'vitest' || runner === 'jest') return parseJest(text, root);
  if (folder !== '.' && runner === 'pytest') throw new Error('Python tests in a subfolder are not set up yet');
  return parseJunit(text, root, runner);
}

export const count = (report: Report, status: TestResult['status']) => report.tests.filter((t) => t.status === status).length;
