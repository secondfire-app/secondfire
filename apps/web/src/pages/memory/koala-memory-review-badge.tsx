import { useLingui } from "@lingui/react/macro";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect } from "react";
import { useSpaceQueries } from "../../lib/query/query";
import { KOALA_MEMORY_REVIEW_EVENT } from "./koala-memory-review";

const REFRESH_MS = 5 * 60_000;

/** Koala fork: how many keeper questions wait, beside «Memoria» even when the page is closed. */
export function KoalaMemoryReviewBadge() {
  const { t } = useLingui();
  const queries = useSpaceQueries();
  const client = useQueryClient();
  const summary = useQuery({
    ...queries.memoryKeeper.summary.queryOptions(),
    retry: false,
    refetchInterval: REFRESH_MS,
  });
  useEffect(() => {
    const refresh = () =>
      void client.invalidateQueries({ queryKey: queries.memoryKeeper.summary.key() });
    window.addEventListener(KOALA_MEMORY_REVIEW_EVENT, refresh);
    return () => window.removeEventListener(KOALA_MEMORY_REVIEW_EVENT, refresh);
  }, [client, queries]);
  const open = summary.data?.open ?? 0;
  if (!open) return null;
  return (
    <span
      className="koala-memory-review-badge"
      data-testid="sidebar-memory-review"
      role="status"
      aria-label={t`${open} to review`}
    >
      {open > 99 ? "99+" : open}
    </span>
  );
}
