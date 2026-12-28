import type {
  ChatQueueAction,
  ChatQueueActionOutput,
  ChatQueueErrorBody,
  ChatQueueSubmitInput,
  ChatQueueSubmitOutput,
  ChatQueueView,
} from "@secondfire/contracts";
import { CHAT_QUEUE_PATH } from "@secondfire/contracts";
import { selectedSpaceId } from "../query/rpc";

/** The first part of a queue read's query key: the Shell's `chatQueue` signal reads these again. */
export const CHAT_QUEUE_QUERY = "secondfire-chat-queue";

/** The chat a queue belongs to. */
export type ChatQueueChat = { botId: string } | { groupId: string };

/** A refusal from the queue's routes, with the status, code and data the app's own request errors carry. */
class ChatQueueRefusal extends Error {
  readonly status: number;
  readonly code: string | undefined;
  readonly data: unknown;

  constructor(body: ChatQueueErrorBody) {
    super(body.error);
    this.status = body.status;
    this.code = body.code;
    this.data = body.data;
  }
}

async function call<T>(path: string, body?: object, signal?: AbortSignal): Promise<T> {
  const spaceId = selectedSpaceId();
  const response = await fetch(`${CHAT_QUEUE_PATH}${path}`, {
    method: body ? "POST" : "GET",
    signal,
    credentials: "same-origin",
    headers: {
      "content-type": "application/json",
      ...(spaceId ? { "x-rakazo-space-id": spaceId } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  const json = response.headers.get("content-type")?.includes("application/json")
    ? ((await response.json()) as unknown)
    : undefined;
  if (response.ok) return json as T;
  throw new ChatQueueRefusal(
    (json as ChatQueueErrorBody | undefined) ?? {
      error: response.statusText,
      status: response.status,
    },
  );
}

/** Preserve obsolete per-tab data without submitting it to the server queue. */
export async function migrateTabQueues() {
  if (typeof sessionStorage === "undefined") return;
  const previous = "koala.chatSendQueue.";
  const current = "secondfire.chatSendQueue.";
  const owner = sessionStorage.getItem(`${previous}owner`);
  const targetOwner = sessionStorage.getItem(`${current}owner`);
  const all = Object.keys(sessionStorage);
  if (owner !== targetOwner && all.some((key) => key.startsWith(current))) return;
  const keys = all.filter((key) => key.startsWith(previous));
  if (
    keys.some((key) => {
      const saved = sessionStorage.getItem(current + key.slice(previous.length));
      return saved !== null && saved !== sessionStorage.getItem(key);
    })
  )
    return;
  // A quota failure can leave a partial copy. Keep its owner and retry from the intact original.
  if (owner !== null) sessionStorage.setItem(`${current}owner`, owner);
  for (const key of keys) {
    if (key !== `${previous}owner`)
      sessionStorage.setItem(current + key.slice(previous.length), sessionStorage.getItem(key)!);
  }
  for (const key of keys) sessionStorage.removeItem(key);
}

/** The queue's routes (docs/secondfire/chat-send-queue.md), shared by every tab and the desktop app. */
export const chatQueueApi = {
  read: (chat: ChatQueueChat, signal?: AbortSignal) =>
    call<ChatQueueView>(`?${new URLSearchParams(chat)}`, undefined, signal),
  submit: (input: ChatQueueSubmitInput) => call<ChatQueueSubmitOutput>("/submit", input),
  change: (chat: ChatQueueChat, action: ChatQueueAction) =>
    call<ChatQueueActionOutput>("/action", { ...chat, ...action }),
};
