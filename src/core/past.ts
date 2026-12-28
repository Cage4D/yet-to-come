export type Past = { ref: string; rule: 'tag' | 'commit_30d' | 'first_commit' };

/** The last release: the newest version tag, or the newest commit at least 30 days old, or the first commit. */
export function pickPast({ tags, monthOld, first }: { tags: string[]; monthOld: string; first: string }): Past {
  const versions = tags.flatMap((tag) => {
    const m = tag.trim().match(/^v?(\d+)\.(\d+)\.(\d+)$/);
    return m ? [{ tag: tag.trim(), n: m.slice(1).map(Number) as [number, number, number] }] : [];
  }).sort((a, b) => b.n[0] - a.n[0] || b.n[1] - a.n[1] || b.n[2] - a.n[2]);
  if (versions[0]) return { ref: versions[0].tag, rule: 'tag' };
  return monthOld ? { ref: monthOld, rule: 'commit_30d' } : { ref: first, rule: 'first_commit' };
}
