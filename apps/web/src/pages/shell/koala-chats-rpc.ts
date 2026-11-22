import { createTanstackQueryUtils } from "@orpc/tanstack-query";
import type { SpaceQueries } from "../../lib/query/query";
import type { RpcClient } from "../../lib/query/rpc";

function chatFailure(error: unknown, threadId: string, method: PropertyKey) {
  if (typeof window === "undefined" || !error || typeof error !== "object") return;
  if (
    "code" in error &&
    error.code === "NOT_FOUND" &&
    ["get", "head", "subscribe"].includes(String(method))
  )
    window.dispatchEvent(new CustomEvent("koala-chats:revoked", { detail: { threadId } }));
  if (
    "message" in error &&
    error.message === "Share this chat with the mentioned people before calling them"
  )
    window.dispatchEvent(new CustomEvent("koala-chats:share-proposal", { detail: { threadId } }));
}
async function* watchedChat<T>(stream: AsyncIterable<T>, threadId: string) {
  try {
    yield* stream;
  } catch (error) {
    chatFailure(error, threadId, "subscribe");
    throw error;
  }
}

/** One immutable chat target for every existing composer, attachment and stream call. */
export function koalaScopeChatRpc(base: RpcClient, botId?: string, threadId?: string): RpcClient {
  if (!botId || !threadId) return base;
  return new Proxy(base, {
    get(target, key, receiver) {
      const namespace = Reflect.get(target, key, receiver);
      if (key !== "threads" && key !== "artifacts") return namespace;
      return new Proxy(namespace, {
        get(methods, method) {
          const call = Reflect.get(methods, method);
          return (input: Record<string, unknown>, ...args: unknown[]) => {
            const targetsChat =
              input?.botId === botId && (!input.threadId || input.threadId === threadId);
            const result = Reflect.apply(call, methods, [
              targetsChat ? { ...input, threadId } : input,
              ...args,
            ]);
            if (
              !targetsChat ||
              key !== "threads" ||
              !result ||
              typeof result !== "object" ||
              !("then" in result)
            )
              return result;
            return Promise.resolve(result).then(
              (value: unknown) => {
                // Koala fork, barra dell'owner (22/11/2026): the list of chats hears that this
                // one was read, so its unread mark goes without a reload.
                if (method === "markRead" && typeof window !== "undefined")
                  window.dispatchEvent(
                    new CustomEvent("koala-chats:read", { detail: { threadId } }),
                  );
                return method === "subscribe"
                  ? watchedChat(value as AsyncIterable<unknown>, threadId)
                  : value;
              },
              (error: unknown) => {
                chatFailure(error, threadId, method);
                throw error;
              },
            );
          };
        },
      });
    },
  });
}

/** Cache identity includes the chat even for upstream consumers whose input contains only botId. */
export function koalaScopeChatQueries(
  base: SpaceQueries,
  rpc: RpcClient,
  userId: string | null,
  spaceId: string | null,
  threadId?: string,
): SpaceQueries {
  if (!threadId) return base;
  const chat = createTanstackQueryUtils(rpc, {
    path: [`user:${userId ?? ""}`, `space:${spaceId ?? ""}`, `chat:${threadId}`],
  });
  return new Proxy(base, {
    get(target, key, receiver) {
      return key === "threads" || key === "artifacts"
        ? Reflect.get(chat, key)
        : Reflect.get(target, key, receiver);
    },
  });
}

/** ORPC keeps the path inside the first query-key entry, followed by input/options. */
export function koalaChatQueryKeyMatches(key: readonly unknown[], threadId: string) {
  return key.some((part) => Array.isArray(part) && part.includes(`chat:${threadId}`));
}
