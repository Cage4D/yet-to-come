const DAY = 864e5;
export const addDays = (day: string, n: number) => new Date(Date.parse(day) + n * DAY).toISOString().slice(0, 10);
const between = (a: string, b: string) => Math.round((Date.parse(b) - Date.parse(a)) / DAY);

/** Runs these tests on that day and returns the ones that fail. */
export type FailingOn = (day: string, ids: string[]) => Promise<Set<string>>;

/**
 * Finds the first day each test fails, by halving the time between today, when all pass, and the later date, when all fail.
 * Then it runs the day before and the day itself again. If those don't hold, the day is null and we say "by Christmas".
 * Tests that break on different days are searched in turn, at most `groups` times.
 */
export async function findDays(ids: string[], today: string, later: string, failingOn: FailingOn, groups = 3): Promise<Map<string, string | null>> {
  const found = new Map<string, string | null>(ids.map((id) => [id, null]));
  let left = ids, from = today;
  for (let g = 0; g < groups && left.length; g++) {
    let good = from, bad = later;
    while (between(good, bad) > 1) {
      const middle = addDays(good, Math.floor(between(good, bad) / 2));
      if ((await failingOn(middle, left)).size) bad = middle;
      else good = middle;
    }
    const before = await failingOn(addDays(bad, -1), left);
    const onDay = await failingOn(bad, left);
    if (before.size || !onDay.size) break;
    for (const id of onDay) found.set(id, bad);
    left = left.filter((id) => !onDay.has(id));
    from = bad;
  }
  return found;
}
