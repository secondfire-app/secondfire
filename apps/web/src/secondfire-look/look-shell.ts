import { useEffect } from "react";
import { queryClient, spaceQueries } from "../lib/query/query";
import { selectedSpaceId } from "../lib/query/rpc";
import type { SpaceRoster } from "../pages/shell/sidebar/use-space-roster";
import { rosterQuery } from "./look-reads";
import { newLookShown } from "./look-shown";

/** Share the chats' roster with the frame without a second read. */
export function useShellInFrame(
  { bots, groups, botSections, spaces, bootstrapMe }: SpaceRoster,
  shellSpaceId: string | null,
  userId: string | undefined,
) {
  const shown = newLookShown();
  const spaceId = shellSpaceId ?? bootstrapMe?.spaceId;
  useEffect(() => {
    if (!shown || !spaceId || !userId) return;
    const selected = selectedSpaceId();
    if (selected && selected !== spaceId) return;
    const space = spaces.find((item) => item.id === spaceId);
    if (!space) return;
    const queries = spaceQueries(userId, selected);
    queryClient.setQueryData(rosterQuery(queries).queryKey, (previous) => ({
      current: {
        id: spaceId,
        name: space.name,
        paused: space.paused,
        bots,
        groups,
        botSections,
        externalConversations: previous?.current.externalConversations ?? [],
      },
      spaces,
      firstBotDue: previous?.firstBotDue ?? false,
    }));
  }, [shown, userId, spaceId, bots, groups, botSections, spaces]);
}
