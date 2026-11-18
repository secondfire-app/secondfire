/**
 * Koala: the activity list in the second look (sheet 46) has the rows of the list of agents —
 * a koala, what was done in strong letters, who did it under it, the time and the dot — and
 * shows the recent runs under small day titles: «Today», «Yesterday», then the date.
 */

import { i18n } from "@lingui/core";
import { t } from "@lingui/core/macro";
import { useKoalaListPage } from "./shell/koala-look";

/** The koala of a row: 44 on the phone's page, 40 in the column of a wide screen. */
export function useKoalaActivityKoala(): number {
  return useKoalaListPage() ? 44 : 40;
}

export type KoalaActivityDay<T> = { key: string; title: string; rows: T[] };

const dayStart = (date: Date) =>
  new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime();

function dayTitle(start: number, now: Date): string {
  if (start === dayStart(now)) return t`Today`;
  const yesterday = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1);
  if (start === yesterday.getTime()) return t`Yesterday`;
  return new Date(start).toLocaleDateString(i18n.locale || "en", {
    day: "numeric",
    month: "long",
  });
}

/** The rows (newest first) in days, in the order they come; an unreadable time counts as today. */
export function koalaActivityDays<T extends { updatedAt: string }>(
  rows: readonly T[],
  now = new Date(),
): KoalaActivityDay<T>[] {
  const keyOf = (row: T) => {
    const date = new Date(row.updatedAt);
    return Number.isNaN(date.getTime()) ? dayStart(now) : dayStart(date);
  };
  const starts = [...new Set(rows.map(keyOf))];
  return starts.map((start) => ({
    key: String(start),
    title: dayTitle(start, now),
    rows: rows.filter((row) => keyOf(row) === start),
  }));
}
