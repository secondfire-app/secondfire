import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useMatch } from "react-router-dom";
import { useSpaceQueries } from "../../lib/query/query";

/**
 * Koala fork, bacheca «Novità» (21/11/2026): one board for the whole installation, with each
 * person's read marks. The page lives at /app/news, one entry at /app/news/<id>.
 */
export const KOALA_NEWS_PATH = "/app/news";

export function koalaNewsEntryPath(id: string) {
  return `${KOALA_NEWS_PATH}/${encodeURIComponent(id)}`;
}

export function useKoalaNewsRoute() {
  const list = useMatch(KOALA_NEWS_PATH);
  const entry = useMatch(`${KOALA_NEWS_PATH}/:newsId`);
  return { active: Boolean(list || entry), newsId: entry?.params.newsId };
}

/** How many entries this person has not opened: the dot on the bell and on the account. */
export function useKoalaNewsUnread(): number {
  const queries = useSpaceQueries();
  const unread = useQuery({
    ...queries.koalaNews.unread.queryOptions(),
    refetchInterval: 5 * 60_000,
    refetchOnWindowFocus: true,
    staleTime: 60_000,
  });
  return unread.data?.unread ?? 0;
}

/** After the person opens or marks entries: the list, the counts and the dots follow. */
export function useKoalaNewsRefresh() {
  const client = useQueryClient();
  const queries = useSpaceQueries();
  return () => client.invalidateQueries({ queryKey: queries.koalaNews.key() });
}

/** «21 novembre 2026», in the person's language. */
export function koalaNewsDay(iso: string, locale: string | undefined) {
  return new Date(iso).toLocaleDateString(locale || "it", {
    day: "numeric",
    month: "long",
    year: "numeric",
  });
}

/** Whether the entry reached the board today, in the person's own time. */
export function koalaNewsIsToday(iso: string, now = new Date()) {
  return new Date(iso).toDateString() === now.toDateString();
}
