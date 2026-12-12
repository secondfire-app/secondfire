import type {
  ChatQueueAction,
  ChatQueueActionOutput,
  ChatQueueErrorBody,
  ChatQueueSubmitInput,
  ChatQueueSubmitOutput,
  ChatQueueView,
} from "@rakazo/contracts";
import { CHAT_QUEUE_PATH } from "@rakazo/contracts";
import { selectedSpaceId } from "../query/rpc";

/** The first part of a queue read's query key: the Shell's `chatQueue` signal reads these again. */
export const CHAT_QUEUE_QUERY = "koala-chat-queue";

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

const TAB_QUEUE_PREFIX = "koala.chatSendQueue.";

/**
 * Removes the queues the first version kept in each tab's session storage. No queue there ever
 * held a message: no account on the server that ran it had a model to send one.
 * compat-shim(after v0.26.0): remove once no tab of that version is left open.
 */
export function forgetTabQueues() {
  try {
    if (typeof sessionStorage === "undefined") return;
    for (let index = sessionStorage.length - 1; index >= 0; index--) {
      const key = sessionStorage.key(index);
      if (key?.startsWith(TAB_QUEUE_PREFIX)) sessionStorage.removeItem(key);
    }
  } catch {
    // A tab that refuses its storage keeps nothing there either.
  }
}

/** The queue's routes (docs/koala/chat-send-queue.md), shared by every tab and the desktop app. */
export const chatQueueApi = {
  read: (chat: ChatQueueChat, signal?: AbortSignal) =>
    call<ChatQueueView>(`?${new URLSearchParams(chat)}`, undefined, signal),
  submit: (input: ChatQueueSubmitInput) => call<ChatQueueSubmitOutput>("/submit", input),
  change: (chat: ChatQueueChat, action: ChatQueueAction) =>
    call<ChatQueueActionOutput>("/action", { ...chat, ...action }),
};
