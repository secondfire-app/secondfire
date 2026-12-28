import { randomUUID } from "node:crypto";
import { createRouterClient } from "@orpc/server";
import { loadUserIncomingCalls } from "@secondfire/adapters";
import type { Actor } from "@secondfire/contracts";
import { callRequestClientNonce } from "@secondfire/core";
import type { PrismaClient } from "@secondfire/db";
import { asSystem, createDb, restrictedMemoryThreadIds } from "@secondfire/db";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { RouterDeps } from "../router.js";
import { createRouter } from "../router.js";

const databaseUrl = process.env.DATABASE_URL;
const enabled =
  (process.env.SECONDFIRE_PILOT_VERIFY ?? process.env.KOALA_PILOT_VERIFY) === "1" &&
  process.env.VERIFY_DATABASE === "1";

describe.skipIf(!enabled || !databaseUrl)(
  "Reserved chat previews under PostgreSQL row security",
  () => {
    const spaceId = randomUUID();
    const userId = randomUUID();
    const organizationId = randomUUID();
    const email = `${userId}@example.test`;
    const actor: Actor = { spaceId, userId, email, isDeploymentOwner: false };
    let app: ReturnType<typeof createDb>;
    let system: PrismaClient;
    let bots: Array<{ botId: string; threadId: string }>;

    const api = () =>
      createRouterClient(
        createRouter({
          prisma: app.prisma,
          env: { phoneCallsEnabled: true, phoneCallRingSeconds: 300 },
          events: { notify: vi.fn(async () => {}), notifyIncomingCalls: vi.fn(async () => {}) },
          jobs: { enqueueIn: vi.fn(async () => {}) },
        } as unknown as RouterDeps),
        { context: { actor } },
      );

    async function markReserved(threadId: string) {
      await system.$executeRaw`INSERT INTO secondfire_restricted_memory_threads (thread_id) VALUES (${threadId})`;
    }

    beforeEach(() => {
      vi.stubEnv("SECONDFIRE_PILOT", "1");
    });

    beforeAll(async () => {
      app = createDb(databaseUrl!, { encryptContent: false });
      system = asSystem(app.prisma);
      const createdAt = new Date();
      await system.organization.create({
        data: { id: organizationId, name: "Example Team", slug: organizationId, createdAt },
      });
      await system.user.create({ data: { id: userId, name: "Example User", email } });
      await system.member.create({
        data: { id: randomUUID(), organizationId, userId, role: "owner", createdAt },
      });
      await system.space.create({ data: { id: spaceId, organizationId, name: "Example Team" } });
      await system.spaceMember.upsert({
        where: { spaceId_userId: { spaceId, userId } },
        create: { id: randomUUID(), spaceId, organizationId, userId, role: "owner", createdAt },
        update: { role: "owner" },
      });
      bots = [];
      for (const name of ["For reserved calls", "For ordinary calls", "Third bot"]) {
        const { id: botId } = await system.bot.create({
          data: { spaceId, userId, name, color: "#000" },
        });
        const { id: threadId } = await system.thread.create({ data: { spaceId, userId, botId } });
        bots.push({ botId, threadId });
      }
    });

    afterAll(async () => {
      if (!app) return;
      try {
        await system.space.deleteMany({ where: { id: spaceId } });
        await system.user.deleteMany({ where: { id: userId } });
        await system.organization.deleteMany({ where: { id: organizationId } });
      } finally {
        await app.prisma.$disconnect();
        await app.pool.end();
      }
    });

    it.each([true, false])(
      "keeps the correct preview during group edits (Reserved=%s)",
      async (reserved) => {
        const client = api();
        const botIds = bots.map(({ botId }) => botId);
        const group = await client.groups.create({
          name: "Example group",
          botIds: botIds.slice(0, 2),
        });
        const text = "Sample group message";
        await system.message.create({
          data: {
            threadId: group.threadId,
            seq: 1,
            role: "user",
            blocks: [{ kind: "text", text }],
          },
        });
        if (reserved) await markReserved(group.threadId);
        const preview = reserved ? "" : text;

        for (const edit of [{ name: "Renamed group" }, { pinned: true }, { botIds }]) {
          await expect(client.groups.update({ groupId: group.id, ...edit })).resolves.toMatchObject(
            {
              preview,
            },
          );
        }
        await expect(client.groups.get({ groupId: group.id })).resolves.toMatchObject({
          preview,
          messages: [{ blocks: [{ kind: "text", text }] }],
        });
      },
    );

    it("treats a side chat of a Reserved chat as Reserved for previews", async () => {
      const parent = bots[2]!.threadId;
      const anchor = await system.message.create({
        data: { threadId: parent, seq: 10, role: "user", blocks: [{ kind: "text", text: "Ask" }] },
      });
      const side = await system.thread.create({
        data: { spaceId, userId, memberUserId: userId, sideChatOfMessageId: anchor.id },
      });
      await expect(restrictedMemoryThreadIds(system, [side.id])).resolves.toEqual(new Set());
      await markReserved(parent);
      await expect(restrictedMemoryThreadIds(system, [side.id, parent])).resolves.toEqual(
        new Set([side.id, parent]),
      );
    });

    it("rings and answers calls while keeping Reserved text in the chat", async () => {
      const client = api();
      const expiresAt = new Date(Date.now() + 300_000).toISOString();
      const text = { reason: "Sample reason", opening: "Sample opening" };
      const cases = bots.slice(0, 2).map((bot, index) => ({
        ...bot,
        callId: randomUUID(),
        reserved: index === 0,
      }));
      for (const { botId, threadId, callId, reserved } of cases) {
        await system.message.create({
          data: {
            threadId,
            botId,
            seq: 1,
            role: "bot",
            clientNonce: callRequestClientNonce(callId),
            blocks: [{ kind: "call_request", status: "ringing", callId, expiresAt, ...text }],
          },
        });
        if (reserved) await markReserved(threadId);
      }

      const roster = await client.bots.list();
      const calls = await loadUserIncomingCalls(app.prisma, userId);
      for (const { botId, callId, reserved } of cases) {
        const expected = reserved ? { reason: "", opening: "" } : text;
        const ringing = { callId, expiresAt, ...expected };
        expect(roster.find(({ id }) => id === botId)?.incomingCall).toEqual(ringing);
        expect(calls.find(({ id }) => id === botId)?.incomingCall).toEqual(ringing);
        const answerKey = randomUUID();
        await expect(client.threads.answerCall({ botId, callId, answerKey })).resolves.toEqual({
          ...expected,
          answerKey,
        });
        await expect(client.threads.messages({ botId })).resolves.toMatchObject({
          messages: [{ blocks: [{ kind: "call_request", status: "answered", callId, ...text }] }],
        });
      }
    });
  },
);
