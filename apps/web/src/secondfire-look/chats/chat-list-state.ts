import { useSyncExternalStore } from "react";
import { readStoredString, writeStoredString } from "../../lib/preferences/stored-preference";

export type ChatFilter = "waiting" | "unread" | "groups" | null;

type ChatListState = {
  open: boolean;
  /** The person wants the list to stay beside every page. It only docks in a wide window. */
  pinned: boolean;
  /** What the person typed and where they were in the list, kept while it is closed. */
  query: string;
  searching: boolean;
  filter: ChatFilter;
};

const CLOSED: ChatListState = {
  open: false,
  pinned: false,
  query: "",
  searching: false,
  filter: null,
};

let state = CLOSED;
let account: string | undefined;
let scrolled = 0;
let opener: HTMLElement | null = null;
let focusAsked = 0;
const listeners = new Set<() => void>();

const storageKey = (userId: string) => `secondfire.chatList.${userId}`;

function set(next: Partial<ChatListState>) {
  state = { ...state, ...next };
  // The list stays as it was left only while it is pinned.
  if (account) {
    writeStoredString(storageKey(account), state.pinned ? (state.open ? "open" : "closed") : null);
  }
  for (const listener of listeners) listener();
}

/** Takes up this account's choice. Another account starts from its own. */
export function useChatListState(userId: string | undefined): ChatListState {
  if (userId && userId !== account) {
    account = userId;
    scrolled = 0;
    const saved = readStoredString(storageKey(userId));
    state = { ...CLOSED, pinned: saved !== null, open: saved === "open" };
  }
  return useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    () => state,
  );
}

/** Opening takes the keyboard into the list; `search` puts it in the search box. */
export function openChatList({ search = false } = {}) {
  if (!state.open) {
    opener = document.activeElement instanceof HTMLElement ? document.activeElement : null;
  }
  focusAsked += 1;
  set({ open: true, searching: state.searching || search });
}

/** Closing gives the keyboard back to what opened the list. */
export function closeChatList() {
  const back = opener;
  opener = null;
  focusAsked = 0;
  set({ open: false });
  if (back?.isConnected) back.focus();
}

export function toggleChatList() {
  if (state.open) closeChatList();
  else openChatList();
}

export const pinChatList = (pinned: boolean) => set({ pinned });
export const searchChatList = (query: string) => set({ query });
export const showChatSearch = (searching: boolean) =>
  set(searching ? { searching } : { searching, query: "" });
export const filterChatList = (filter: ChatFilter) => set({ filter });

export const chatListScroll = () => scrolled;
export const keepChatListScroll = (top: number) => {
  scrolled = top;
};

/** A number that grows with every request to take the keyboard, and is zero once served. */
export const chatListFocus = () => focusAsked;
export const chatListFocused = () => {
  focusAsked = 0;
};
