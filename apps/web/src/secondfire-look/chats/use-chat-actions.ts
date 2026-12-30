import type { Me, Space, SpaceNavigation } from "@secondfire/contracts";
import { useCallback } from "react";
import { useNavigate } from "react-router-dom";
import type { SpaceQueries } from "../../lib/query/query";
import { queryClient } from "../../lib/query/query";
import { rpcForSpace } from "../../lib/query/rpc";
import { lastChatPath } from "../../lib/spaces/last-chat";
import { useChatMenu } from "../../pages/shell/chat/chat-context-menu";
import type { ShellDialogsState } from "../../pages/shell/shell-dialogs";
import { useChatSnooze } from "../../pages/shell/sidebar/use-chat-snooze";
import { dialogsOnScreen } from "../look-dialogs";
import { rosterQuery, updateRoster } from "../look-reads";
import { useOpenSpace } from "../open-space";

/** What a row of the list can do, the same menu as the chats' own list. */
export function useChatActions({
  queries,
  me,
  roster,
  spaces,
}: {
  queries: SpaceQueries;
  me: Me | undefined;
  roster: SpaceNavigation | undefined;
  spaces: Space[];
}) {
  const openSpace = useOpenSpace();
  const navigate = useNavigate();
  const rpc = rpcForSpace(me?.spaceId ?? "");
  const refresh = useCallback(async () => {
    await queryClient.invalidateQueries({ queryKey: rosterQuery(queries).queryKey });
  }, [queries]);
  const setSpaces = (next: Space[] | ((current: Space[]) => Space[])) =>
    updateRoster(queries, (current) => ({
      ...current,
      spaces: typeof next === "function" ? next(current.spaces) : next,
    }));
  const snooze = useChatSnooze({
    rpc,
    openSpaceId: me?.spaceId,
    // The frame's roster is one read, so only its Spaces are written and then read again.
    setBots: () => {},
    setGroups: () => {},
    setSpaces,
    refreshBots: refresh,
  });
  const clientOf = (id: string) => {
    const chat = spaces
      .flatMap((space) => [...space.bots, ...space.groups])
      .find((c) => c.id === id);
    return rpcForSpace(chat?.spaceId ?? me?.spaceId ?? "").threads;
  };
  const menu = useChatMenu({
    bots: roster?.current.bots ?? [],
    groups: roster?.current.groups ?? [],
    spaces,
    rpc,
    sections: roster?.current.botSections ?? [],
    spaceId: me?.spaceId,
    setSpaces,
    refreshBots: refresh,
    read: {
      markBotRead: async (botId) => {
        await clientOf(botId).markRead({ botId });
        await refresh();
      },
      markBotUnread: async (botId) => {
        await clientOf(botId).markUnread({ botId });
        await refresh();
      },
      toggleGroupUnread: (groupId, unread) => {
        const threads = clientOf(groupId);
        void (unread ? threads.markUnread({ groupId }) : threads.markRead({ groupId })).then(
          refresh,
        );
      },
    },
    snooze,
    // The menu only calls the setters, which whichever set is on screen has registered.
    dialogs: dialogsOnScreen() as ShellDialogsState,
    openChatSettings: (kind, id, spaceId = me?.spaceId) => {
      const path = `${kind === "bot" ? `/app/${id}` : `/app/g/${id}`}?open=settings`;
      if (spaceId) void openSpace(spaceId, path);
    },
    openSpaceChat: (spaceId, path) => void openSpace(spaceId, path),
  });
  /** A group is made in a panel beside a chat, so this opens one. */
  const newGroup = () => {
    const first = roster?.current.bots[0];
    const chat = lastChatPath() ?? (first ? `/app/${first.id}` : null);
    if (chat) navigate(`${chat}?open=create-group`);
  };
  return { menu, snooze, refresh, newGroup, openSpace };
}
