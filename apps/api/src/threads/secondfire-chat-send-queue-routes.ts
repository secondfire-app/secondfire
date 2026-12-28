import { createRouterClient, ORPCError, onError } from "@orpc/server";
import type { Actor, ChatQueueErrorBody, ChatQueueView } from "@secondfire/contracts";
import {
  CHAT_QUEUE_INVALID_ERROR_CODE,
  CHAT_QUEUE_NO_CHAT_ERROR_CODE,
  CHAT_QUEUE_PATH,
  ChatQueueAction,
  ChatQueueSubmitInput,
  Id,
} from "@secondfire/contracts";
import { ClientError } from "@secondfire/core";
import { accountPreferencesChangesScope, IsolationError, runAsTenant } from "@secondfire/db";
import { getLogger } from "@secondfire/logging";
import type { Context, Hono } from "hono";
import * as z from "zod";
import { isTrustedOrigin } from "../auth/trusted-origins.js";
import { clientErrorStatus } from "../client-error-status.js";
import { cookieAuthenticated, crossSiteCookieGet } from "../http/rpc-route.js";
import type { createRouter, RouterDeps } from "../router.js";
import { handleRpcError } from "../rpc-errors.js";
import type { ChatQueueDeps, ChatQueueTarget } from "./secondfire-chat-send-queue-service.js";
import {
  changeChatQueue,
  drainChatQueue,
  readChatQueue,
  submitToChatQueue,
} from "./secondfire-chat-send-queue-service.js";
import { resolveThreadTarget } from "./thread-target.js";

const Chat = z
  .object({ botId: Id.optional(), groupId: Id.optional() })
  .refine((chat) => Boolean(chat.botId) !== Boolean(chat.groupId), {
    message: "Provide exactly one of botId or groupId",
  });
const RUN_ENDS = new Set(["run.completed", "run.failed", "run.cancelled"]);
/** A follower lives at most this long; the person's next visit or action starts another. */
const FOLLOW_MS = 12 * 60 * 60_000;

/**
 * The chat send queue's routes (docs/secondfire/chat-send-queue.md). Sends go through the app's own
 * `threads.send` as the person, so they pass every check a composer send passes.
 */
export function mountChatSendQueue(
  app: Hono,
  deps: RouterDeps,
  router: ReturnType<typeof createRouter>,
  sessionActor: (request: Request) => Promise<Actor | null>,
  server: {
    /** The origins the rest of the API trusts. */
    origins: Parameters<typeof isTrustedOrigin>[1];
    /** Aborts when the server stops, which ends every follower. */
    stopping: AbortSignal;
  },
) {
  const queue: ChatQueueDeps = {
    prisma: deps.prisma,
    maxAttachmentsPerMessage: deps.env.maxAttachmentsPerMessage,
    send: (actor, input) =>
      createRouterClient(router, {
        interceptors: [onError((error, { path }) => handleRpcError(error, path))],
        context: { actor },
      }).threads.send(input),
    changed: async (actor) => {
      await deps.events.publishSpaceChange?.(
        accountPreferencesChangesScope(actor.userId),
        "chatQueue",
      );
    },
  };
  const following = new Map<string, AbortController>();

  /**
   * While a queue has cards, this process follows its chat and drains it when a turn ends, so
   * the queue moves on with every window closed. Clients ask for a drain too; the queue's lock
   * lets only one send through.
   */
  function follow(actor: Actor, target: ChatQueueTarget, view: ChatQueueView) {
    const key = `${target.threadId}:${actor.userId}`;
    if (!view.cards.length || following.has(key) || server.stopping.aborted) return;
    const stop = new AbortController();
    following.set(key, stop);
    const timer = setTimeout(() => stop.abort(), FOLLOW_MS);
    timer.unref?.();
    const stopWithServer = () => stop.abort();
    server.stopping.addEventListener("abort", stopWithServer, { once: true });
    void runAsTenant(actor, async () => {
      const latest = await deps.prisma.event.aggregate({
        where: { threadId: target.threadId },
        _max: { seq: true },
      });
      // A turn that ended before the follower started is caught by this first drain.
      if ((await drainChatQueue(queue, actor, target)) === "empty") return;
      for await (const event of deps.events.follow(
        target.threadId,
        latest._max.seq ?? 0,
        stop.signal,
      )) {
        if (stop.signal.aborted) return;
        if (RUN_ENDS.has(event.type) && (await drainChatQueue(queue, actor, target)) === "empty")
          return;
        // The person's own message that started no turn (Johnny follows the chat) may have
        // cleared a pause: no turn end will come to drain after it.
        if (ownMessageWithoutTurn(event, actor)) {
          await queue.changed?.(actor);
          if ((await drainChatQueue(queue, actor, target)) === "empty") return;
        }
      }
    })
      .catch((error: unknown) => {
        if (!stop.signal.aborted) getLogger().warn("chat queue follower stopped", { error });
      })
      .finally(() => {
        clearTimeout(timer);
        server.stopping.removeEventListener("abort", stopWithServer);
        stop.abort();
        if (following.get(key) === stop) following.delete(key);
      });
  }

  const route = (handler: (c: Context, actor: Actor) => Promise<unknown>) => async (c: Context) => {
    // Queued words are the person's own, sometimes Reserved: never kept by a cache.
    c.header("cache-control", "no-store");
    const request = c.req.raw;
    const origin = request.headers.get("origin");
    if (origin && !isTrustedOrigin(origin, server.origins)) return c.body(null, 403);
    // A cookie change must come from a trusted page; a cookie read, not from another site.
    if (
      c.req.method === "GET"
        ? crossSiteCookieGet(request, server.origins)
        : cookieAuthenticated(request) && !origin
    )
      return c.body(null, 403);
    const actor = await sessionActor(request);
    if (!actor) return c.body(null, 401);
    try {
      return c.json(await runAsTenant(actor, () => handler(c, actor)));
    } catch (error) {
      const body = refusal(error);
      if (!body) throw error;
      return c.json(body, body.status as 400);
    }
  };
  const chatOf = async (actor: Actor, input: unknown): Promise<ChatQueueTarget> => {
    const chat = Chat.parse(input);
    const target = await resolveThreadTarget(deps.prisma, actor, chat);
    return target.kind === "bot"
      ? { threadId: target.threadId, botId: target.botId }
      : { threadId: target.threadId, groupId: target.groupId };
  };
  const body = (c: Context): Promise<unknown> =>
    c.req.json().catch((error: unknown) => {
      if (error instanceof SyntaxError)
        throw new ClientError("BAD_REQUEST", "Send a JSON body", CHAT_QUEUE_INVALID_ERROR_CODE);
      throw error;
    });

  app.get(
    CHAT_QUEUE_PATH,
    route(async (c, actor) => {
      const target = await chatOf(actor, c.req.query());
      const view = await readChatQueue(queue, actor, target);
      follow(actor, target, view);
      return view;
    }),
  );
  app.post(
    `${CHAT_QUEUE_PATH}/submit`,
    route(async (c, actor) => {
      const input = ChatQueueSubmitInput.parse(await body(c));
      const target = await chatOf(actor, input);
      const result = await submitToChatQueue(queue, actor, target, input);
      if (result.queued) follow(actor, target, result.queue);
      return result;
    }),
  );
  app.post(
    `${CHAT_QUEUE_PATH}/action`,
    route(async (c, actor) => {
      const input = await body(c);
      const target = await chatOf(actor, input);
      const result = await changeChatQueue(queue, actor, target, ChatQueueAction.parse(input));
      follow(actor, target, result.queue);
      return result;
    }),
  );
}

function ownMessageWithoutTurn(
  event: { type: string; runId?: string | null; payload: Record<string, unknown> },
  actor: Actor,
) {
  const { role, author } = event.payload;
  return (
    event.type === "thread.message.created" &&
    !event.runId &&
    role === "user" &&
    typeof author === "object" &&
    author !== null &&
    "id" in author &&
    author.id === actor.userId
  );
}

/**
 * What a refused request answers, in the shape the app's own requests use; undefined for a server
 * failure. The queue's own refusals carry its codes, so clients word them in the person's language.
 */
function refusal(error: unknown): ChatQueueErrorBody | undefined {
  if (error instanceof z.ZodError)
    return { error: "Invalid request", code: CHAT_QUEUE_INVALID_ERROR_CODE, status: 400 };
  if (error instanceof IsolationError)
    return { error: "Not found", code: CHAT_QUEUE_NO_CHAT_ERROR_CODE, status: 404 };
  if (error instanceof ClientError)
    return { error: error.message, code: error.code, status: clientErrorStatus(error.kind) };
  if (error instanceof ORPCError && error.status < 500)
    return {
      error: error.message,
      code: error.code,
      status: error.status,
      ...(error.data === undefined ? {} : { data: error.data }),
    };
  return undefined;
}
