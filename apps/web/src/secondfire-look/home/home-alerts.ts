import type { Bot, Group, Me, Space } from "@secondfire/contracts";
import { useMemo, useRef } from "react";
import { useNavigate } from "react-router-dom";
import { useDesktopBadge } from "../../lib/platform/use-desktop-badge";
import { useQueryUserId } from "../../lib/query/query";
import { rpc, rpcForSpace } from "../../lib/query/rpc";
import { countUnreadChats, sidebarGroupsForSpaces } from "../../pages/shell/sidebar/space-sidebar";
import { useDesktopRecentBots } from "../../pages/shell/sidebar/use-desktop-recent-bots";
import { useBrowserNotifications } from "../../pages/shell/use-browser-notifications";
import { chatAlertRoute } from "../../pages/shell/use-shell-navigation";
import { useMenuSpaces } from "../frame/desktop-roster";
import { useWindowSpaceId } from "../look-reads";
import { useOpenSpace } from "../open-space";

/**
 * What the chats do for someone who is looking elsewhere: alerts, the number on the app's icon and
 * the bots in the tray. Home takes their place on screen, so it does the same, over the same one
 * stream. No chat is open here, so every alert shows.
 */
export function useHomeAlerts({
  me,
  bots,
  groups,
  spaces,
  now,
}: {
  me: Me | undefined;
  bots: Bot[];
  groups: Group[];
  spaces: readonly Space[];
  now: Date;
}) {
  const userId = useQueryUserId() ?? undefined;
  const spaceId = useWindowSpaceId();
  const navigate = useNavigate();
  const openSpace = useOpenSpace();
  const botsRef = useRef(bots);
  botsRef.current = bots;
  const groupsRef = useRef(groups);
  groupsRef.current = groups;
  const noChat = useRef<string | undefined>(undefined);
  useBrowserNotifications(bots, botsRef, {
    rpc: spaceId ? rpcForSpace(spaceId) : rpc,
    activeBotId: noChat,
    activeGroupId: noChat,
    groupsRef,
    meId: userId,
    notificationSounds: me?.chatPreferences?.notificationSounds,
    openChat: (chat) => {
      if (chat.spaceId) openSpace(chat.spaceId, chatAlertRoute(chat));
      else navigate(chatAlertRoute(chat));
    },
  });
  const at = now.getTime();
  const menuSpaces = useMenuSpaces(spaces);
  const unread = useMemo(
    () => countUnreadChats(sidebarGroupsForSpaces(menuSpaces, "", undefined, at)),
    [menuSpaces, at],
  );
  useDesktopBadge(unread);
  const openSpaceRef = useRef(openSpace);
  openSpaceRef.current = openSpace;
  const retryTray = useRef<(() => void) | null>(null);
  useDesktopRecentBots(menuSpaces, userId, at, openSpaceRef, retryTray);
}
