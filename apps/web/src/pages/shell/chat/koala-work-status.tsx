import { useLingui } from "@lingui/react/macro";
import { pickWorkStatus, type WorkStatus } from "@rakazo/koala-brand/work-continuity";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef } from "react";
import { useSpaceQueries } from "../../../lib/query/query";

function workStatusLabel(
  status: WorkStatus,
  t: ReturnType<typeof useLingui>["t"],
): string {
  if (status.phase === "in_progress") {
    const title = status.title;
    return t`At work: ${title}`;
  }
  if (status.phase === "waiting_user") return t`Waiting for you`;
  if (status.peer) {
    const name = status.peer;
    return t`Waiting for ${name}`;
  }
  return t`Waiting for another agent`;
}

/** One quiet line above a direct chat while that bot still has open work. */
export function KoalaWorkStatus({ botId, revision }: { botId: string; revision: string }) {
  const { t } = useLingui();
  const queries = useSpaceQueries();
  const queryClient = useQueryClient();
  const list = queries.scratchpad.list.queryOptions({ input: { botId } });
  const items = useQuery(list).data;
  const queryKey = useRef(list.queryKey);
  queryKey.current = list.queryKey;
  useEffect(() => {
    void queryClient.invalidateQueries({ queryKey: queryKey.current });
  }, [botId, queryClient, revision]);
  const status = pickWorkStatus(items ?? []);
  if (!status) return null;
  return (
    <p
      role="status"
      aria-live="polite"
      data-testid="work-status"
      className="pointer-events-none absolute inset-x-0 top-16 z-10 truncate px-14 text-center text-xs font-medium text-[#4F5BD5] dark:text-[#6571E1]"
    >
      {workStatusLabel(status, t)}
    </p>
  );
}
