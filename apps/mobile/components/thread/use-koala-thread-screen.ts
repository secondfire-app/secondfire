import type { NavLink } from "@rakazo/contracts";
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
