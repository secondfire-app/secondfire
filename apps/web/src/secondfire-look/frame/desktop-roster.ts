import type { Space, SpaceBot } from "@secondfire/contracts";
import { DESKTOP_RECENT_BOTS_LIMIT } from "@secondfire/contracts";
import { chatSnoozed, retry } from "@secondfire/core";
import { bestEffort } from "@secondfire/logging/best-effort";
import { useEffect, useEffectEvent } from "react";
import { desktopBridge } from "../../lib/platform/desktop";
import { spaceQueries, useQueryUserId } from "../../lib/query/query";
import { selectedSpaceId } from "../../lib/query/rpc";
import { countUnreadChats, sidebarGroupsForSpaces } from "../../pages/shell/sidebar/space-sidebar";
import { useNewLook } from "../look-choice";

const NO_SPACES: readonly Space[] = [];

/** The bots the menu lists, most recent first. */
export const recentBots = (spaces: readonly Space[], now: number): SpaceBot[] =>
  spaces
    .flatMap((space) => space.bots)
    .filter((bot) => !chatSnoozed(bot, now))
    .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
    .slice(0, DESKTOP_RECENT_BOTS_LIMIT);

export const unreadChats = (spaces: readonly Space[], now: number) =>
  countUnreadChats(sidebarGroupsForSpaces(spaces, "", undefined, now));

/** Reads again the list of the chats on screen, if any, and drops an older read of it. */
const ownLists = new Set<() => Promise<unknown> | undefined>();

/**
 * The Spaces a page tells the desktop menu and the Dock about by itself. In the new look it tells
 * them nothing: `DesktopActivityReport` does, with the round its reads belong to.
 */
export function useMenuSpaces(
  own: readonly Space[],
  refresh?: () => Promise<unknown>,
): readonly Space[] {
  const look = useNewLook(useQueryUserId());
  const refreshOwn = useEffectEvent(() => refresh?.());
  useEffect(() => {
    const list = () => refreshOwn();
    ownLists.add(list);
    return () => {
      ownLists.delete(list);
    };
  }, []);
  return desktopBridge()?.activity && look ? NO_SPACES : own;
}

/**
 * Gives the desktop menu back to an account that uses the current look, from whatever page it is
 * on. The desktop app may still hold it for the new look, turned off here or used by the last
 * account, and lets go only for what is read from now on.
 */
export function useDesktopMenuReturn(userId: string | undefined, look: boolean) {
  const activity = desktopBridge()?.activity;
  useEffect(() => {
    if (!activity || !userId || look) return;
    let attempt: AbortController | undefined;
    const giveBack = async (signal: AbortSignal) => {
      const round = await activity.leave();
      if (round === null || round < 0 || signal.aborted) return;
      const { spaces } = await retry(
        async () => {
          await Promise.all([...ownLists].map((refresh) => refresh()));
          const roster = spaceQueries(userId, selectedSpaceId()).spaces.list;
          return roster.call({ avatarFiles: true, inbox: true }, { signal });
        },
        { attempts: Number.POSITIVE_INFINITY, signal },
      );
      const { trayIcon } = await import("../../lib/platform/notification-icon.js");
      const now = Date.now();
      const icons = new Map<string, Promise<string | undefined>>();
      const bots = await Promise.all(
        recentBots(spaces, now).map(async (bot) => ({
          id: bot.id,
          name: bot.name,
          unread: bot.unread,
          icon: await trayIcon(bot, icons, icons),
        })),
      );
      if (signal.aborted) return;
      await activity.set({ round, unread: unreadChats(spaces, now), bots, activity: null });
    };
    const begin = () => {
      attempt?.abort();
      attempt = new AbortController();
      const { signal } = attempt;
      void bestEffort(
        "give the desktop menu back",
        giveBack(signal).catch((error: unknown) => {
          if (!signal.aborted) throw error;
        }),
      );
    };
    begin();
    const stop = activity.onRead(begin);
    return () => {
      attempt?.abort();
      stop();
    };
  }, [activity, userId, look]);
}
