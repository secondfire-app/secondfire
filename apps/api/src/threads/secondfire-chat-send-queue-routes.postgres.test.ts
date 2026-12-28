import { randomUUID } from "node:crypto";
import type { Actor } from "@secondfire/contracts";
import { deferred } from "@secondfire/core/test-async";
import type { PrismaClient } from "@secondfire/db";
import { asSystem, createDb, provisionMessagingIdentity, runAsSystem } from "@secondfire/db";
import { Hono } from "hono";
import { afterAll, afterEach, beforeAll, beforeEach, expect, it, vi } from "vitest";
import type { RouterDeps } from "../router.js";
import { mountChatSendQueue } from "./secondfire-chat-send-queue-routes.js";

const databaseUrl = process.env.DATABASE_URL;
const enabled = process.env.VERIFY_DATABASE === "1" && Boolean(databaseUrl);
const origin = "http://127.0.0.1:5173";

let prisma: PrismaClient;
let system: PrismaClient;
let close: () => Promise<void>;
let actor: Actor;
let botId: string;
let threadId: string;

beforeAll(() => {
  if (!enabled) return;
  const db = createDb(databaseUrl!);
  prisma = db.prisma;
  system = asSystem(prisma);
  close = async () => {
    await prisma.$disconnect();
    await db.pool.end();
  };
});
beforeEach(async () => {
  if (!enabled) return;
  const identity = await runAsSystem("test fixture", () =>
    provisionMessagingIdentity(prisma, { provider: "test", address: `queue-${randomUUID()}` }),
  );
  actor = { spaceId: identity.spaceId, userId: identity.userId } as Actor;
  botId = identity.botId;
  threadId = identity.threadId;
  const task = await system.task.create({
    data: {
      spaceId: actor.spaceId,
      userId: actor.userId,
      botId,
      threadId: identity.threadId,
      prompt: "Working",
      status: "running",
    },
  });
  await system.run.create({
    data: {
      spaceId: actor.spaceId,
      userId: actor.userId,
      botId,
      threadId: identity.threadId,
      taskId: task.id,
      status: "running",
      trigger: "user",
    },
  });
});
afterEach(async () => {
  if (!enabled || !actor) return;
  await system.messagingIdentity.deleteMany({ where: { userId: actor.userId } });
  await system.organization.deleteMany({ where: { id: actor.spaceId } });
  await system.user.deleteMany({ where: { id: actor.userId } });
});
afterAll(async () => {
  await close?.();
});

it.skipIf(!enabled)("stops following a chat's turns when the server stops", async () => {
  const followed: AbortSignal[] = [];
  const stopping = new AbortController();
  const app = new Hono();
  mountChatSendQueue(
    app,
    {
      prisma,
      env: { webOrigin: origin },
      events: {
        publishSpaceChange: async () => {},
        // A chat whose turn never ends: the follower waits until something stops it.
        follow: async function* (_threadId: string, _cursor: number, signal: AbortSignal) {
          followed.push(signal);
          await new Promise((resolve) => signal.addEventListener("abort", resolve, { once: true }));
          yield* [];
        },
      },
    } as unknown as RouterDeps,
    {} as never,
    async () => actor,
    { origins: { webOrigin: origin, apiUrl: origin, authUrl: origin }, stopping: stopping.signal },
  );

  const submitted = await app.request("/api/secondfire/chat-queue/submit", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ botId, text: "Later", clientNonce: randomUUID() }),
  });
  expect(submitted.status).toBe(200);
  await expect.poll(() => followed.length).toBe(1);

  stopping.abort();

  expect(followed[0]?.aborted).toBe(true);
});

it.skipIf(!enabled)("drains when the person's own message starts no turn", async () => {
  const stopping = new AbortController();
  const published = vi.fn(async () => {});
  const listening = deferred();
  const go = deferred();
  const app = new Hono();
  mountChatSendQueue(
    app,
    {
      prisma,
      env: { webOrigin: origin },
      events: {
        publishSpaceChange: published,
        // A message Johnny stored for the person: no turn started with it.
        follow: async function* (_threadId: string, _cursor: number, signal: AbortSignal) {
          listening.resolve();
          await go.promise;
          yield {
            type: "thread.message.created",
            runId: null,
            payload: { role: "user", author: { id: actor.userId, name: "Person" } },
          };
          await new Promise((resolve) => signal.addEventListener("abort", resolve, { once: true }));
        },
      },
    } as unknown as RouterDeps,
    {} as never,
    async () => actor,
    { origins: { webOrigin: origin, apiUrl: origin, authUrl: origin }, stopping: stopping.signal },
  );
  const submitted = await app.request("/api/secondfire/chat-queue/submit", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ botId, text: "Later", clientNonce: randomUUID() }),
  });
  expect(submitted.status).toBe(200);
  // The follower's first drain found the turn still working; it now listens to the chat.
  await listening.promise;
  await system.run.updateMany({
    where: { threadId, status: "running" },
    data: { status: "completed", completedAt: new Date() },
  });
  published.mockClear();

  go.resolve();

  try {
    await expect.poll(() => published.mock.calls.length, { timeout: 5_000 }).toBeGreaterThan(0);
  } finally {
    stopping.abort();
  }
});
