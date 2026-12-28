import { useLingui } from "@lingui/react/macro";
import type { NavLink } from "@secondfire/contracts";
import { pickWorkStatus } from "@secondfire/secondfire-brand/work-continuity";
import { useEffect } from "react";
import { captureApiRequestContext, fetchMobileJson } from "../../lib/api/api";
import type { MobileMe } from "../../lib/api/mobile-types";
import { useSpaceChanges } from "../../lib/api/roster-signals";
import { rpcQuery } from "../../lib/query/query";
import { useScreenQuery } from "../../lib/query/screen-query";
import { canCreateSkills } from "../../lib/settings/skill-access-secondfire";

export function useSecondfireThreadScreen({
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
          `${apiBase}/api/secondfire/johnny/status`,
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

export function useSecondfireWorkStatus(
  directBotId: string | undefined,
  threadId: string,
  revision: string,
  me: Pick<MobileMe, "canCreateSkills"> | undefined,
): string | null {
  const { t } = useLingui();
  const botId = canCreateSkills(me) ? directBotId : undefined;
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
