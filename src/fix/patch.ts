/** Rules every patch must pass before it goes near a Ghost or GitHub. */
const LIMIT = { files: 5, lines: 200 };
const OFF_LIMITS: [RegExp, string][] = [
  [/(^|\/)(tests?|__tests__|specs?|__snapshots__|fixtures)\/|\.(test|spec)\.\w+$|(^|\/)test_[^/]*\.py$|_test\.py$|(^|\/)conftest\.py$/, 'a test'],
  [/(^|\/)(package-lock\.json|npm-shrinkwrap\.json|pnpm-lock\.yaml|yarn\.lock|bun\.lockb?|uv\.lock|poetry\.lock|Pipfile\.lock)$/, 'a lockfile'],
  [/^\.(github|gitlab|circleci)\/|^\.gitlab-ci\.yml$/, 'a workflow'],
  [/(^|\/)(\.claude\/|CLAUDE\.md$|\.mcp\.json$|\.git|\.env)/, 'a settings file'],
];

/** The files a patch changes, or the reason it's refused. */
export function checkPatch(diff: string, secrets: string[] = []): { files: string[] } | { refused: string } {
  if (!diff.trim()) return { refused: 'Nothing was changed' };
  if (secrets.some((s) => s && diff.includes(s))) return { refused: 'The patch contains a key' };
  const heads = [...diff.matchAll(/^diff --git a\/(.+) b\/(.+)$/gm)];
  if (!heads.length || heads.some(([, a, b]) => a !== b)) return { refused: 'It moves or renames a file' };
  if (/^(new file mode|deleted file mode|old mode|rename |copy |GIT binary patch|Binary files )/m.test(diff)) return { refused: 'It adds, deletes or changes the kind of a file' };
  const files = heads.map(([, a]) => a!);
  if (files.length > LIMIT.files) return { refused: `It changes ${files.length} files. The most is ${LIMIT.files}` };
  for (const file of files) for (const [pattern, what] of OFF_LIMITS) if (pattern.test(file)) return { refused: `It changes ${what}: ${file}` };
  const changed = diff.split('\n').filter((l) => /^[-+](?![-+]{2} )/.test(l)).length;
  if (changed > LIMIT.lines) return { refused: `It changes ${changed} lines. The most is ${LIMIT.lines}` };
  return { files };
}
