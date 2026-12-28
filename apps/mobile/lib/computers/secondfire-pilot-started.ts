import { stopChatKey } from "@secondfire/core";
import { useSyncExternalStore } from "react";
import type { PilotChat } from "./secondfire-pilot-chat";

/** The chats where Stop found an action already started, until the person closes the notice. */
const chats = new Set<string>();
const listeners = new Set<() => void>();
const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => void listeners.delete(listener);
};

export function setPilotStarted(chat: PilotChat, started: boolean) {
  if (started) chats.add(stopChatKey(chat));
  else chats.delete(stopChatKey(chat));
  for (const listener of listeners) listener();
}

/** Outlives the chat's screen, which the person may have left before the answer came. */
export function usePilotStarted(chat: PilotChat) {
  const read = () => chats.has(stopChatKey(chat));
  return useSyncExternalStore(subscribe, read, read);
}
