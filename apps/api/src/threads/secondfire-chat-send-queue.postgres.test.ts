import { randomUUID } from "node:crypto";
import type { Actor, MessageBlock } from "@secondfire/contracts";
import { QUESTION_WAITING_ERROR_CODE } from "@secondfire/contracts";
import type { PrismaClient } from "@secondfire/db";
import {
  asSystem,
  createDb,
  createThreadMessage,
  provisionMessagingIdentity,
  runAsSystem,
  runAsTenant,
} from "@secondfire/db";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { sendThreadMessage } from "./thread-dispatch.js";
import type { ThreadTarget } from "./thread-target.js";

const databaseUrl = process.env.DATABASE_URL;
const enabled = process.env.VERIFY_DATABASE === "1" && Boolean(databaseUrl);

describe.skipIf(!enabled)(
  "queued messages and a question the person has not seen (PostgreSQL)",
  () => {
    let prisma: PrismaClient;
    let system: PrismaClient;
    let close: () => Promise<void>;
    let actor: Actor;
    let bot: Extract<ThreadTarget, { kind: "bot" }>;
    let group: Extract<ThreadTarget, { kind: "group" }>;
    let peerId: string;
    const question: MessageBlock = {
      kind: "ask",
      text: "Which city?",
      status: "pending",
      actions: [
        { id: "choice-1", label: "Berlin" },
        { id: "choice-2", label: "Paris" },
      ],
    };

    beforeAll(() => {
      const db = createDb(databaseUrl!);
      prisma = db.prisma;
      system = asSystem(prisma);
      close = async () => {
        await prisma.$disconnect();
        await db.pool.end();
      };
    });
    beforeEach(async () => {
      const identity = await runAsSystem("test fixture", () =>
        provisionMessagingIdentity(prisma, {
          provider: "test",
          address: `queued-send-${randomUUID()}`,
        }),
      );
      actor = { spaceId: identity.spaceId, userId: identity.userId } as Actor;
      bot = {
        kind: "bot",
        botId: identity.botId,
        threadId: identity.threadId,
        bot: { computer: null },
      } as Extract<ThreadTarget, { kind: "bot" }>;
      const peer = await system.bot.create({
        data: { spaceId: actor.spaceId, userId: actor.userId, name: "Beta", color: "primary" },
      });
      peerId = peer.id;
      const chatGroup = await system.chatGroup.create({
        data: {
          spaceId: actor.spaceId,
          userId: actor.userId,
          name: "Group",
          members: { create: [{ botId: identity.botId }, { botId: peer.id }] },
          thread: { create: { spaceId: actor.spaceId, userId: actor.userId } },
        },
        include: { thread: true },
      });
      group = {
        kind: "group",
        groupId: chatGroup.id,
        threadId: chatGroup.thread!.id,
        groupName: chatGroup.name,
        members: [],
        memberBotIds: [identity.botId, peer.id],
      };
    });
    afterEach(async () => {
      if (!actor) return;
      await system.messagingIdentity.deleteMany({ where: { userId: actor.userId } });
      await system.organization.deleteMany({ where: { id: actor.spaceId } });
      await system.user.deleteMany({ where: { id: actor.userId } });
    });
    afterAll(async () => {
      await close?.();
    });

    /** A bot has just asked the person something, in the given chat. */
    async function asks(threadId: string, botId = bot.botId, updatedAt = new Date()) {
      const task = await system.task.create({
        data: {
          spaceId: actor.spaceId,
          userId: actor.userId,
          botId,
          threadId,
          prompt: "Choose a city",
          status: "waiting_input",
        },
      });
      const run = await system.run.create({
        data: {
          spaceId: actor.spaceId,
          userId: actor.userId,
          botId,
          threadId,
          taskId: task.id,
          status: "waiting_input",
          trigger: "user",
          checkpoint: JSON.stringify({ pending: true }),
          updatedAt,
        },
      });
      await system.attempt.create({ data: { runId: run.id, fence: 1, status: "waiting_input" } });
      const card = await createThreadMessage(system, {
        threadId,
        botId,
        runId: run.id,
        role: "bot",
        blocks: [question],
      });
      return { run, card };
    }

    function send(target: ThreadTarget, input: { queued?: { questionsOnScreen: string[] } }) {
      return runAsTenant(actor, () =>
        sendThreadMessage(
          {
            prisma,
            sandbox: {} as never,
            events: { notify: vi.fn() } as never,
            jobs: { enqueue: vi.fn() } as never,
          },
          actor,
          target,
          { text: "Paris", mentions: [], clientNonce: randomUUID(), ...input },
        ),
      );
    }

    it.each(["bot", "group"] as const)(
      "refuses queued words in a %s chat instead of answering the question, and saves nothing",
      async (kind) => {
        const target = kind === "bot" ? bot : group;
        const { run, card } = await asks(target.threadId);

        await expect(send(target, { queued: { questionsOnScreen: [] } })).rejects.toMatchObject({
          code: QUESTION_WAITING_ERROR_CODE,
        });

        expect(await system.run.findUniqueOrThrow({ where: { id: run.id } })).toMatchObject({
          status: "waiting_input",
        });
        expect(await system.message.findUniqueOrThrow({ where: { id: card.id } })).toMatchObject({
          blocks: [question],
        });
        expect(await system.message.count({ where: { threadId: target.threadId } })).toBe(1);

        // Typed by the person with the question on screen, the same words answer it.
        const answered = await send(target, {});
        expect(answered.runIds).toEqual([run.id]);
      },
    );

    it("answers only the question on screen: a newer one in a group refuses Send now", async () => {
      const shown = await asks(group.threadId, bot.botId, new Date(Date.now() - 60_000));
      const newer = await asks(group.threadId, peerId);

      // The plain message would answer the newest question, which has not reached the screen.
      await expect(
        send(group, { queued: { questionsOnScreen: [shown.card.id] } }),
      ).rejects.toMatchObject({ code: QUESTION_WAITING_ERROR_CODE });
      for (const { run } of [shown, newer])
        expect(await system.run.findUniqueOrThrow({ where: { id: run.id } })).toMatchObject({
          status: "waiting_input",
        });
      expect(await system.message.count({ where: { threadId: group.threadId } })).toBe(2);

      // Once it is on screen too, Send now answers it, as the same words typed would.
      const answered = await send(group, {
        queued: { questionsOnScreen: [shown.card.id, newer.card.id] },
      });
      expect(answered.runIds).toEqual([newer.run.id]);
    });

    it("answers the question on screen in a bot chat", async () => {
      const { run, card } = await asks(bot.threadId);

      const answered = await send(bot, { queued: { questionsOnScreen: [card.id] } });

      expect(answered.runIds).toEqual([run.id]);
    });

    it("refuses queued words while the bot waits for the person to take over its computer", async () => {
      const task = await system.task.create({
        data: {
          spaceId: actor.spaceId,
          userId: actor.userId,
          botId: bot.botId,
          threadId: bot.threadId,
          prompt: "Sign in",
          status: "waiting_takeover",
        },
      });
      const run = await system.run.create({
        data: {
          spaceId: actor.spaceId,
          userId: actor.userId,
          botId: bot.botId,
          threadId: bot.threadId,
          taskId: task.id,
          status: "waiting_takeover",
          trigger: "user",
        },
      });

      await expect(send(bot, { queued: { questionsOnScreen: [] } })).rejects.toMatchObject({
        code: QUESTION_WAITING_ERROR_CODE,
      });

      expect(await system.message.count({ where: { threadId: bot.threadId } })).toBe(0);
      expect(await system.steeringMessage.count({ where: { runId: run.id } })).toBe(0);
      expect(await system.run.findUniqueOrThrow({ where: { id: run.id } })).toMatchObject({
        status: "waiting_takeover",
      });
    });
  },
);
