import { randomUUID } from "node:crypto";
import { createRouterClient } from "@orpc/server";
import type { ComputerActionRequest } from "@secondfire/adapter-kit";
import type { Actor } from "@secondfire/contracts";
import { deferred } from "@secondfire/core/test-async";
import type { PrismaClient } from "@secondfire/db";
import { asSystem, bootstrapUserSpace, createDb } from "@secondfire/db";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import type { RouterDeps } from "../router.js";
import { createRouter } from "../router.js";

const databaseUrl = process.env.DATABASE_URL;
describe.skipIf(process.env.VERIFY_DATABASE !== "1" || !databaseUrl)(
  "teaching batch authorization and ordering",
  () => {
    let db: ReturnType<typeof createDb>;
    let system: PrismaClient;
    let actor: Actor;
    let viewer: Actor;
    let botId: string;
    let computerId: string;
    let skillId: string;
    const leaseId = randomUUID();
    const streamId = randomUUID();
    const act = vi.fn(async (_ref: unknown, request: ComputerActionRequest) => ({
      completed: request.actions.length,
      ...(request.windowTitle ? { windowTitle: "Example window" } : {}),
    }));
    const sandbox = { act, setScreenControl: async () => {} };
    const client = (caller = actor) =>
      createRouterClient(
        createRouter({
          prisma: db.prisma,
          env: {},
          sandbox,
          jobs: { enqueue: async () => {}, cancel: async () => {} },
          events: { notify: async () => {}, releaseUserControl: async () => false },
        } as unknown as RouterDeps),
        { context: { actor: caller } },
      );

    beforeAll(async () => {
      db = createDb(databaseUrl!, { encryptContent: false });
      system = asSystem(db.prisma);
      const userId = randomUUID();
      const email = `${userId}@example.test`;
      await system.user.create({ data: { id: userId, name: "Example teacher", email } });
      const { spaceId } = await bootstrapUserSpace(system, { id: userId });
      actor = { userId, spaceId, email, isDeploymentOwner: false };
      const viewerId = randomUUID();
      const viewerEmail = `${viewerId}@example.test`;
      viewer = { userId: viewerId, spaceId, email: viewerEmail, isDeploymentOwner: false };
      const { organizationId } = await system.space.findUniqueOrThrow({ where: { id: spaceId } });
      await system.user.create({
        data: { id: viewerId, name: "Example viewer", email: viewerEmail },
      });
      await system.member.create({
        data: {
          id: randomUUID(),
          organizationId,
          userId: viewerId,
          role: "member",
          createdAt: new Date(),
        },
      });
      await system.spaceMember.upsert({
        where: { spaceId_userId: { spaceId, userId: viewerId } },
        create: {
          id: randomUUID(),
          spaceId,
          organizationId,
          userId: viewerId,
          role: "member",
          createdAt: new Date(),
        },
        update: {},
      });
      const computer = await system.computer.create({
        data: {
          spaceId,
          userId,
          scope: "team",
          scopeKey: randomUUID(),
          homeKey: randomUUID(),
          state: "running",
          kind: "docker",
          providerRef: "example-computer",
          controlHolder: "user",
          controlLeaseId: leaseId,
          controlUserId: userId,
          controlLeaseExpiresAt: new Date(Date.now() + 60_000),
        },
      });
      computerId = computer.id;
      const bot = await system.bot.create({
        data: {
          spaceId,
          userId,
          computerId,
          name: "Example bot",
          color: "blue",
        },
      });
      botId = bot.id;
      await system.computer.update({ where: { id: computerId }, data: { controlBotId: botId } });
      const skill = await system.taughtSkill.create({
        data: {
          spaceId,
          botId,
          userId,
          status: "recording",
          goal: "Example lesson",
          expiresAt: new Date(Date.now() + 60_000),
          recording: { events: [], snapshots: [], controlLeaseId: leaseId },
        },
      });
      skillId = skill.id;
    });

    afterAll(async () => {
      if (!db) return;
      try {
        if (actor) {
          await system.organization.deleteMany({
            where: { members: { some: { userId: actor.userId } } },
          });
          await system.user.deleteMany({
            where: { id: { in: [actor.userId, viewer?.userId].filter(Boolean) } },
          });
        }
      } finally {
        await db.prisma.$disconnect();
        await db.pool.end();
      }
    });

    it("refuses a second member who can view the screen but does not hold control", async () => {
      await expect(
        client(viewer).computer.input({
          botId,
          kind: "batch",
          payload: {
            skillId,
            streamId: randomUUID(),
            sequence: 1,
            gestures: [{ kind: "key", key: "a" }],
          },
        }),
      ).rejects.toMatchObject({ code: "FORBIDDEN" });
      expect(act).not.toHaveBeenCalled();
    });

    it("refuses an expired recording before reserving input", async () => {
      await system.taughtSkill.update({ where: { id: skillId }, data: { expiresAt: new Date(0) } });
      try {
        await expect(
          client().computer.input({
            botId,
            kind: "batch",
            payload: {
              skillId,
              streamId: randomUUID(),
              sequence: 1,
              gestures: [{ kind: "key", key: "a" }],
            },
          }),
        ).rejects.toMatchObject({ code: "CONFLICT" });
        expect(act).not.toHaveBeenCalled();
      } finally {
        await system.taughtSkill.update({
          where: { id: skillId },
          data: { expiresAt: new Date(Date.now() + 60_000) },
        });
      }
    });

    it("refuses the batch if control changes after the receipt is reserved", async () => {
      const locked = deferred();
      const release = deferred();
      const racedStream = randomUUID();
      const revoke = system.$transaction(async (tx) => {
        await tx.computer.update({ where: { id: computerId }, data: { state: "suspending" } });
        locked.resolve();
        await release.promise;
      });
      await locked.promise;
      const pending = client().computer.input({
        botId,
        kind: "batch",
        payload: {
          skillId,
          streamId: racedStream,
          sequence: 1,
          gestures: [{ kind: "key", key: "a" }],
        },
      });
      const refused = expect(pending).rejects.toMatchObject({ code: "CONFLICT" });
      try {
        await vi.waitFor(async () => {
          const row = await system.taughtSkill.findUniqueOrThrow({ where: { id: skillId } });
          expect(row.secondfireInputSequences).toMatchObject({
            [racedStream]: { sequence: 1, applied: false },
          });
        });
      } finally {
        release.resolve();
        await revoke;
      }
      try {
        await refused;
        expect(act).not.toHaveBeenCalled();
      } finally {
        await system.computer.update({ where: { id: computerId }, data: { state: "running" } });
      }
    });

    it("appends only applied entries once, redacts protected text, and waits for input before Stop", async () => {
      const rpc = client();
      const input = (sequence: number, stream = streamId, protectedInput = false) =>
        rpc.computer.input({
          botId,
          kind: "batch",
          payload: {
            skillId,
            streamId: stream,
            sequence,
            gestures: protectedInput
              ? [{ kind: "clipboard", text: "example-protected", sensitive: true }]
              : [{ kind: "key", key: "a" }],
          },
        });
      const row = () => system.taughtSkill.findUniqueOrThrow({ where: { id: skillId } });
      act.mockRejectedValueOnce(new Error("lost acknowledgement"));
      const uncertain = randomUUID();
      await expect(input(1, uncertain)).rejects.toThrow("lost acknowledgement");
      await expect(input(1, uncertain)).rejects.toThrow("could not be confirmed");
      await expect(input(2, uncertain)).rejects.toThrow("could not be confirmed");
      await expect(input(2)).rejects.toThrow("could not be confirmed");
      await input(1);
      await input(1);
      await input(2, streamId, true);
      expect(act).toHaveBeenCalledTimes(3);
      expect(await row()).toMatchObject({
        recording: {
          events: [
            { kind: "key", key: "a" },
            { kind: "clipboard", sensitive: true },
          ],
        },
      });
      expect(JSON.stringify((await row()).recording)).not.toContain("example-protected");

      await system.computer.update({
        where: { id: computerId },
        data: { controlLeaseId: randomUUID() },
      });
      await expect(input(3)).rejects.toMatchObject({ code: "CONFLICT" });
      expect(act).toHaveBeenCalledTimes(3);
      await system.computer.update({
        where: { id: computerId },
        data: { controlLeaseId: null, controlHolder: "none" },
      });
      await expect(input(3)).rejects.toMatchObject({ code: "FORBIDDEN" });
      await system.computer.update({
        where: { id: computerId },
        data: { controlLeaseId: leaseId, controlHolder: "user" },
      });

      const applying = deferred();
      const release = deferred();
      act.mockImplementationOnce(async (_ref, request) => {
        applying.resolve();
        await release.promise;
        return { completed: request.actions.length };
      });
      const pending = input(3);
      await applying.promise;
      const stop = rpc.skills.stop({ skillId });
      try {
        expect((await row()).status).toBe("recording");
        expect(act).toHaveBeenCalledTimes(4);
      } finally {
        release.resolve();
      }
      await pending;
      await expect(stop).resolves.toMatchObject({
        status: "draft",
        recording: {
          events: [
            { kind: "key" },
            { kind: "clipboard" },
            { kind: "key" },
            { kind: "snapshot", summary: "Example window" },
          ],
        },
      });
      await expect(input(4)).rejects.toMatchObject({ code: "CONFLICT" });
      expect(act).toHaveBeenCalledTimes(5);
    });
  },
);
