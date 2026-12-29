import type { Space } from "@secondfire/contracts";
import { useRef, useState, useSyncExternalStore } from "react";
import { useQueryUserId } from "../../lib/query/query";
import { useNewLook } from "../look-choice";

type Spaces = readonly Space[];

/**
 * The bots the desktop menu lists, around a time the screen was away. While `held` it lists none.
 * `read` is what an account's first read after the return found.
 */
type Menu = { held: boolean; read: { userId: string; spaces: Spaces } | null };
const LIVE: Menu = { held: false, read: null };
let menu = LIVE;
const listeners = new Set<() => void>();

function setMenu(next: Menu) {
  menu = next;
  for (const listener of listeners) listener();
}

/** The screen is back: no bot is named until it is read again. */
export const holdMenu = () => setMenu({ held: true, read: null });

export function releaseMenu(userId: string, spaces: Spaces) {
  if (menu.held) setMenu({ held: false, read: { userId, spaces } });
}

/** Nobody reports to the desktop app any more, so its menu follows the page as it always did. */
export const leaveMenu = () => setMenu(LIVE);

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** Whether the desktop menu waits for a new read before it names a bot again. */
export const useMenuHeld = () => useSyncExternalStore(subscribe, () => menu.held);

/**
 * The Spaces for the desktop menu and its number. The chats keep a list of their own, which may
 * have missed what changed while the screen was away: until it moves on, the new read stands in.
 */
export function useMenuSpaces(own: Space[]): Spaces {
  const { held, read } = useSyncExternalStore(subscribe, () => menu);
  const userId = useQueryUserId();
  const missed = useRef<Spaces | null>(null);
  if (held) missed.current = own;
  return read?.userId === userId && own === missed.current ? read.spaces : own;
}

/**
 * Tells the chats of one account from those of the next in the same window. They keep their lists
 * in memory, so another account needs new ones, or the desktop menu names the last person's bots.
 */
export function useAccountTurn(): number {
  const userId = useQueryUserId();
  const [account, setAccount] = useState({ userId, turn: 0 });
  const look = useNewLook(userId);
  const lookBefore = useNewLook(account.userId);
  if (account.userId === userId) return account.turn;
  const next = { userId, turn: account.turn + (look || lookBefore ? 1 : 0) };
  setAccount(next);
  return next.turn;
}
