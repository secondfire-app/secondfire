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
  /** The list shows what the bots are running instead of the chats. */
  activity: boolean;
  /** The row the keyboard was last on, so opening again returns to it. */
  row: string | null;
};

const CLOSED: ChatListState = {
  open: false,
  pinned: false,
  query: "",
  searching: false,
  filter: null,
  activity: false,
  row: null,
};

let state = CLOSED;
let account: string | undefined;
let scrolled = 0;
let opener: HTMLElement | null = null;
/** Who gets the keyboard back once the list is off the page. */
let back: HTMLElement | null = null;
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
export function openChatList({
  search = false,
  activity = false,
  from,
}: {
  search?: boolean;
  activity?: boolean;
  /** What gets the keyboard back, where the focused element will not stay on the page. */
  from?: HTMLElement | null;
} = {}) {
  if (!state.open) {
    const focused = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    opener = from ?? focused;
  }
  focusAsked += 1;
  set({ open: true, activity, searching: state.searching || search });
}

/** Closing gives the keyboard back to what opened the list. */
export function closeChatList() {
  back = opener;
  opener = null;
  focusAsked = 0;
  set({ open: false });
}

/** The list calls this as it leaves, when the page behind it can take the keyboard again. */
export function returnChatListFocus() {
  const target = back;
  back = null;
  if (target?.isConnected) target.focus();
}

export function toggleChatList() {
  if (state.open) closeChatList();
  else openChatList();
}

export const pinChatList = (pinned: boolean) => set({ pinned });
export const searchChatList = (query: string) => set({ query });
/** The box takes the keyboard as it appears. */
export function showChatSearch(searching: boolean) {
  if (searching) focusAsked += 1;
  set(searching ? { searching } : { searching, query: "" });
}
export const showChats = () => set({ activity: false });
export const keepChatListRow = (row: string) => {
  if (row !== state.row) set({ row });
};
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
