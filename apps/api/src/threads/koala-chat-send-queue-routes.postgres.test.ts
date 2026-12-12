import { randomUUID } from "node:crypto";
import type { Actor } from "@rakazo/contracts";
import type { PrismaClient } from "@rakazo/db";
import { asSystem, createDb, provisionMessagingIdentity, runAsSystem } from "@rakazo/db";
import { Hono } from "hono";
import { afterAll, afterEach, beforeAll, beforeEach, expect, it } from "vitest";
import type { RouterDeps } from "../router.js";
import { mountChatSendQueue } from "./koala-chat-send-queue-routes.js";

const databaseUrl = process.env.DATABASE_URL;
const enabled = process.env.VERIFY_DATABASE === "1" && Boolean(databaseUrl);
const origin = "http://127.0.0.1:5173";

let prisma: PrismaClient;
let system: PrismaClient;
let close: () => Promise<void>;
let actor: Actor;
let botId: string;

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

  const submitted = await app.request("/api/koala-pilot/chat-queue/submit", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ botId, text: "Later", clientNonce: randomUUID() }),
  });
  expect(submitted.status).toBe(200);
  await expect.poll(() => followed.length).toBe(1);

  stopping.abort();

  expect(followed[0]?.aborted).toBe(true);
});
