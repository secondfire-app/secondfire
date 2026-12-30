import type { HomeResult, HomeResults } from "@secondfire/contracts";

/** Match the days by their calendar dates, independently of the phone's UTC offset. */
export function resultWeeks(day: string, counts: readonly number[]) {
  const today = (new Date(day).getUTCDay() + 6) % 7;
  const previous = counts.slice(0, 7);
  const current = counts.slice(7, 14);
  const sum = (week: number[]) => week.reduce((total, value) => total + value, 0);
  const max = Math.max(4, ...counts);
  return {
    thisWeek: sum(current),
    lastWeek: sum(previous),
    today,
    max,
    days: current.map((done, index) => ({
      done,
      previous: previous[index]!,
      today: index === today,
    })),
  };
}

/** A refusal at any point invalidates earlier pages. A run can move between pages during an update. */
export function resultPages(pages: readonly (HomeResults | null)[]) {
  const first = pages[0];
  if (!first) return null;
  // An older page can arrive after midnight. Keep the last consistent first page while it
  // is refreshed. A refusal anywhere, even after the date change, still clears every title.
  const dayChanged = pages.some((page) => page && page.day !== first.day);
  const items = new Map<string, HomeResult>();
  for (const page of pages) {
    if (!page) return null;
    if (dayChanged && page !== first) continue;
    for (const row of page.items) items.set(row.runId, row);
  }
  return {
    items: [...items.values()],
    day: first.day,
    dayChanged,
    today: first.totals?.today,
    weeks: first.totals && resultWeeks(first.day, first.totals.automations),
  };
}

/** A short preview gives repeated work one place. The complete list keeps every run in time order. */
export function resultHighlights(rows: HomeResult[], limit: number) {
  const groups = new Map<string, { first: HomeResult; count: number; order: number }>();
  for (const [order, job] of rows.entries()) {
    const key = job.label ? JSON.stringify([job.threadId, job.botId, job.label]) : job.runId;
    const match = groups.get(key);
    if (match) match.count++;
    else groups.set(key, { first: job, count: 1, order });
  }
  return [...groups.values()]
    .sort((a, b) => b.count - a.count)
    .slice(0, limit)
    .sort((a, b) => a.order - b.order)
    .map((g) => g.first);
}
