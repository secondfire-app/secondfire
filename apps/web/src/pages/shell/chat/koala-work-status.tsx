import { useLingui } from "@lingui/react/macro";
import { pickWorkStatus } from "@rakazo/koala-brand/work-continuity";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef } from "react";
import { useSpaceQueries } from "../../../lib/query/query";
import "./koala-work-status.css";

/** One quiet line above a direct chat while that bot still has open work. */
export function KoalaWorkStatus({
  botId,
  revision,
  threadId,
  enabled = true,
}: {
  botId: string;
  revision: string;
  threadId: string;
  enabled?: boolean;
}) {
  const { t } = useLingui();
  const queries = useSpaceQueries();
  const queryClient = useQueryClient();
  const list = queries.scratchpad.list.queryOptions({ input: { botId } });
  const items = useQuery({ ...list, enabled }).data;
  const queryKey = useRef(list.queryKey);
  queryKey.current = list.queryKey;
  useEffect(() => {
    if (!enabled) return;
    void queryClient.invalidateQueries({ queryKey: queryKey.current });
  }, [botId, enabled, queryClient, revision]);
  const status = pickWorkStatus(items ?? [], threadId);
  if (!status) return null;
  // Keep these templates in this function. A helper that receives `t` compiles to an empty string.
  const title = status.title;
  const name = status.phase === "waiting_bot" ? status.peer : "";
  const label =
    status.phase === "in_progress"
      ? status.stopReason
        ? t`Paused at limit: ${title}`
        : t`At work: ${title}`
      : status.phase === "waiting_user"
        ? t`Waiting for you`
        : name
          ? t`Waiting for ${name}`
          : t`Waiting for another agent`;
  return (
    <p
      role="status"
      aria-live="polite"
      data-testid="work-status"
      className="koala-work-status pointer-events-none absolute inset-x-0 top-16 z-10 truncate px-14 pe-40 text-center text-label font-medium"
    >
      {label}
    </p>
  );
}
