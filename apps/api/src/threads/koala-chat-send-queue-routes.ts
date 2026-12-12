import { createRouterClient, ORPCError, onError } from "@orpc/server";
import type { Actor, ChatQueueErrorBody, ChatQueueView } from "@rakazo/contracts";
import { CHAT_QUEUE_PATH, ChatQueueAction, ChatQueueSubmitInput, Id } from "@rakazo/contracts";
import { ClientError } from "@rakazo/core";
import { accountPreferencesChangesScope, IsolationError, runAsTenant } from "@rakazo/db";
import { getLogger } from "@rakazo/logging";
import type { Context, Hono } from "hono";
import * as z from "zod";
import { clientErrorStatus } from "../client-error-status.js";
import type { createRouter, RouterDeps } from "../router.js";
import { handleRpcError } from "../rpc-errors.js";
import type { ChatQueueDeps, ChatQueueTarget } from "./koala-chat-send-queue-service.js";
import {
  changeChatQueue,
  drainChatQueue,
  readChatQueue,
  submitToChatQueue,
} from "./koala-chat-send-queue-service.js";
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
 * The chat send queue's routes (docs/koala/chat-send-queue.md). Sends go through the app's own
 * `threads.send` as the person, so they pass every check a composer send passes.
 */
export function mountChatSendQueue(
  app: Hono,
  deps: RouterDeps,
  router: ReturnType<typeof createRouter>,
  sessionActor: (request: Request) => Promise<Actor | null>,
) {
  const queue: ChatQueueDeps = {
    prisma: deps.prisma,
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
    if (!view.cards.length || following.has(key)) return;
    const stop = new AbortController();
    following.set(key, stop);
    const timer = setTimeout(() => stop.abort(), FOLLOW_MS);
    timer.unref?.();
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
        if (RUN_ENDS.has(event.type) && (await drainChatQueue(queue, actor, target)) === "empty")
          return;
      }
    })
      .catch((error: unknown) => {
        if (!stop.signal.aborted) getLogger().warn("chat queue follower stopped", { error });
      })
      .finally(() => {
        clearTimeout(timer);
        stop.abort();
        if (following.get(key) === stop) following.delete(key);
      });
  }

  const route = (handler: (c: Context, actor: Actor) => Promise<unknown>) => async (c: Context) => {
    const origin = c.req.header("origin");
    if (origin && origin !== deps.env.webOrigin && origin !== "rakazo://") return c.body(null, 403);
    if (c.req.method !== "GET" && c.req.header("cookie") && origin !== deps.env.webOrigin)
      return c.body(null, 403);
    const actor = await sessionActor(c.req.raw);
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
      if (error instanceof SyntaxError) throw new ClientError("BAD_REQUEST", "Send a JSON body");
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

/** What a refused request answers, in the shape the app's own requests use; undefined for a server failure. */
function refusal(error: unknown): ChatQueueErrorBody | undefined {
  if (error instanceof z.ZodError)
    return { error: "Invalid request", code: "BAD_REQUEST", status: 400 };
  if (error instanceof IsolationError)
    return { error: "Not found", code: "NOT_FOUND", status: 404 };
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
