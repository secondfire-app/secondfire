import { useLingui } from "@lingui/react/macro";
import type { NavLink } from "@rakazo/contracts";
import { pickWorkStatus } from "@rakazo/koala-brand/work-continuity";
import { useEffect } from "react";
import { captureApiRequestContext, fetchMobileJson } from "../../lib/api/api";
import { useSpaceChanges } from "../../lib/api/roster-signals";
import { rpcQuery } from "../../lib/query/query";
import { useScreenQuery } from "../../lib/query/screen-query";

export function useKoalaThreadScreen({
  focused,
  navLinks,
  threadId,
  shownThreadId,
  groupId,
}: {
  focused: boolean;
  navLinks?: readonly Pick<NavLink, "id">[];
  threadId?: string;
  shownThreadId?: string;
  groupId?: string;
}) {
  const enabled =
    focused && Boolean(threadId && navLinks?.some(({ id }) => id === "koala-officina"));
  const review = useScreenQuery(
    {
      queryKey: [...rpcQuery("me").queryKey, "johnny/status", threadId],
      async queryFn({ signal }) {
        const { apiBase, headers } = await captureApiRequestContext();
        const { response, body } = await fetchMobileJson<{ reviewEnabled?: boolean }>(
          `${apiBase}/api/koala-pilot/johnny/status`,
          {
            method: "POST",
            headers: { ...headers, "content-type": "application/json" },
            body: JSON.stringify({ kind: "native", id: threadId }),
            signal,
          },
          {},
          apiBase,
        );
        return response.ok && body.reviewEnabled === true;
      },
    },
    { enabled },
  );
  useSpaceChanges("johnny", review.refetch, enabled);

  return {
    showReview: enabled && review.data === true,
    voice: { threadId: threadId ?? shownThreadId, groupId },
  };
}

export function useKoalaWorkStatus(
  botId: string | undefined,
  threadId: string,
  revision: string,
): string | null {
  const { t } = useLingui();
  const enabled = Boolean(botId);
  const read = rpcQuery("scratchpad/list", { botId: botId ?? "" });
  const query = useScreenQuery(read, { enabled });
  const { refetch } = query;
  useEffect(() => {
    if (botId) void refetch();
  }, [botId, revision, refetch]);
  useSpaceChanges("scratchpad", refetch, enabled);
  const status = enabled ? pickWorkStatus(query.data ?? [], threadId) : null;
  if (!status) return null;
  // Keep these templates in this function. A helper that receives `t` compiles to an empty string.
  const title = status.title;
  const name = status.phase === "waiting_bot" ? status.peer : "";
  return status.phase === "in_progress"
    ? status.stopReason
      ? t`Paused at limit: ${title}`
      : t`At work: ${title}`
    : status.phase === "waiting_user"
      ? t`Waiting for you`
      : name
        ? t`Waiting for ${name}`
        : t`Waiting for another agent`;
}
