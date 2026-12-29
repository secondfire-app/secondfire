import type { Bot, BotSection, Group, Space } from "@secondfire/contracts";
import { useEffect } from "react";
import { queryClient } from "../lib/query/query";
import type { ShellDialogsState } from "../pages/shell/shell-dialogs";
import { useDialogsOnScreen } from "./look-dialogs";
import { rosterQuery, useLookQueries, useWindowSpaceId } from "./look-reads";
import { newLookShown } from "./look-shown";

/**
 * Called by the chats while they are open: they already follow the roster and own its dialogs, so
 * the frame around them uses those instead of reading the same things again.
 */
export function useShellInFrame({
  dialogs,
  spaceId,
  bots,
  groups,
  botSections,
  spaces,
}: {
  dialogs: ShellDialogsState;
  spaceId: string | null;
  bots: Bot[];
  groups: Group[];
  botSections: BotSection[];
  spaces: Space[];
}) {
  useDialogsOnScreen(dialogs);
  const queries = useLookQueries();
  const shown = newLookShown();
  const selected = useWindowSpaceId();
  const name = spaces.find((space) => space.id === spaceId)?.name;
  useEffect(() => {
    if (!shown || !spaceId || name === undefined || (selected && selected !== spaceId)) return;
    queryClient.setQueryData(rosterQuery(queries).queryKey, (previous) => ({
      current: {
        id: spaceId,
        name,
        bots,
        groups,
        botSections,
        externalConversations: previous?.current.externalConversations ?? [],
      },
      spaces,
      firstBotDue: previous?.firstBotDue ?? false,
    }));
  }, [shown, queries, selected, spaceId, name, bots, groups, botSections, spaces]);
}
