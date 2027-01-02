import { randomUUID } from "node:crypto";
import { createRouterClient } from "@orpc/server";
import { changeBlock, homeCallScope, phoneCallCardNonce } from "@secondfire/adapters";
import type {
  Actor,
  HomeCallCursor,
  PhoneCallEndReason,
  PhoneCallStatus,
} from "@secondfire/contracts";
import type { Prisma, PrismaClient } from "@secondfire/db";
import {
  asSystem,
  createDb,
  createThreadMessage,
  provisionMessagingIdentity,
  runAsSystem,
  runAsTenant,
} from "@secondfire/db";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { RouterDeps } from "../router.js";
import { createRouter } from "../router.js";

const url = process.env.DATABASE_URL;
const number = "+12025550129";
const plan = { facts: [], plan: { fields: [] }, human: true, optedOut: false, answers: [] };
describe.skipIf(!url || process.env.VERIFY_DATABASE !== "1")(
  "phone follow-ups on Home (PostgreSQL)",
  () => {
    let db: ReturnType<typeof createDb>;
    let system: PrismaClient;
    let identity: Awaited<ReturnType<typeof provisionMessagingIdentity>>;
    let owner: Actor;
    let peer: Actor;
    const changes = vi.fn(async () => {});
    beforeAll(() => {
      db = createDb(url!, { encryptContent: true });
      system = asSystem(db.prisma);
    });
    beforeEach(async () => {
      vi.stubEnv("SECONDFIRE_PILOT", "1");
      changes.mockClear();
      identity = await runAsSystem("phone owner", () =>
        provisionMessagingIdentity(db.prisma, {
          provider: "test",
          address: `reader-${randomUUID()}`,
        }),
      );
      owner = { ...identity, email: "owner@example.test", isDeploymentOwner: false };
      const userId = randomUUID();
      peer = { ...owner, userId, email: `${userId}@example.test` };
      const { spaceId } = owner;
      await system.user.create({ data: { id: userId, email: peer.email, name: "Other member" } });
      await system.member.create({
        data: {
          id: randomUUID(),
          organizationId: spaceId,
          userId,
          role: "member",
          createdAt: new Date(),
        },
      });
      await system.spaceMember.update({
        where: { spaceId_userId: { spaceId, userId } },
        data: { role: "admin" },
      });
    });
    afterEach(async () => {
      vi.unstubAllEnvs();
      await system.messagingIdentity.deleteMany({ where: { userId: owner.userId } });
      await system.organization.deleteMany({ where: { id: owner.spaceId } });
      await system.user.deleteMany({ where: { id: { in: [owner.userId, peer.userId] } } });
    });
    afterAll(async () => {
      await db.prisma.$disconnect();
      await db.pool.end();
    });
    const api = (actor = owner, enabled = true) => {
      const router = createRouter({
        prisma: db.prisma,
        env: {},
        events: { publishSpaceChange: changes },
        phoneCalls: { enabled: () => enabled },
      } as unknown as RouterDeps);
      const calls = createRouterClient(router, { context: { actor } }).phoneCalls;
      return {
        available: () => runAsTenant(actor, () => calls.homeAvailable()),
        read: (before?: HomeCallCursor) => runAsTenant(actor, () => calls.home({ before })),
        finish: (callId: string) => runAsTenant(actor, () => calls.finishFollowUp({ callId })),
      };
    };
    async function add(
      facts: Prisma.InputJsonValue = plan,
      status: PhoneCallStatus = "ended",
      reason: PhoneCallEndReason = "completed",
    ) {
      const { spaceId, userId, botId, threadId } = identity;
      const run = await system.run.create({
        data: {
          threadId,
          spaceId,
          userId,
          botId,
          prompt: "Call for a quote",
          status: "completed",
          trigger: "user",
        },
      });
      const id = randomUUID();
      const label = "A fictional customer";
      const goal = "Ask for a quote";
      const endReason = status === "ended" ? reason : undefined;
      await system.phoneCall.create({
        data: {
          id,
          spaceId,
          userId,
          botId,
          threadId,
          runId: run.id,
          status,
          provider: "test",
          toNumber: number,
          toLabel: label,
          goal,
          facts,
          streamTokenHash: randomUUID(),
          maxSeconds: 60,
          endReason,
          connectedAt: status === "connected" ? new Date("2027-01-12T10:00:00Z") : null,
          endedAt: status === "ended" ? new Date() : null,
          outcome: "Private outcome",
          transcript: [{ speaker: "party", text: "Private transcript", atMs: 0 }],
        },
      });
      const message = await createThreadMessage(system, {
        threadId,
        botId,
        role: "bot",
        runId: run.id,
        clientNonce: phoneCallCardNonce(id),
        blocks: [
          {
            kind: "phone_call",
            callId: id,
            to: number,
            toLabel: label,
            goal,
            status,
            endReason,
            lines: 1,
          },
        ],
      });
      return { id, messageId: message.id, runId: run.id };
    }

    it("only returns visible cards for this caller, even for an administrator", async () => {
      const { id, messageId } = await add();
      expect(await api().available()).toBe(true);
      const page = await api().read();
      expect(page?.calls).toMatchObject([
        {
          callId: id,
          messageId,
          status: "follow_up",
          label: "A fictional customer",
          goal: "Ask for a quote",
        },
      ]);
      expect(JSON.stringify(page)).not.toMatch(/Private|answers|toNumber|12025550129/);
      expect((await api(peer).read())?.calls).toEqual([]);
      expect(await api(peer).finish(id)).toBe(false);
      expect(await api(owner, false).available()).toBe(false);
      expect(await api(owner, false).read()).toBeNull();
      vi.stubEnv("SECONDFIRE_PILOT", "0");
      expect(await api().available()).toBe(false);
      expect(await api().read()).toBeNull();
      expect(await api().finish(id)).toBe(false);
      vi.stubEnv("SECONDFIRE_PILOT", "1");
      await system.bot.update({
        where: { id: identity.botId },
        data: { conversationMode: "private" },
      });
      expect((await api().read())?.calls).toEqual([]);
      expect(await api().finish(id)).toBe(false);
      await system.bot.update({
        where: { id: identity.botId },
        data: { conversationMode: "shared" },
      });
      await system.message.delete({ where: { id: messageId } });
      expect((await api().read())?.calls).toEqual([]);
      expect(await api().finish(id)).toBe(false);
      expect(changes).not.toHaveBeenCalled();
    });

    it("keeps a reserved chat off Home and checks the restriction again before closing a follow-up", async () => {
      const { id } = await add();
      expect((await api().read())?.calls[0]?.callId).toBe(id);
      await system.$executeRaw`INSERT INTO secondfire_restricted_memory_threads (thread_id) VALUES (${identity.threadId})`;
      expect((await api().read())?.calls).toEqual([]);
      expect(await api().finish(id)).toBe(false);
      expect(changes).not.toHaveBeenCalled();
    });

    it("distinguishes unanswered calls and live calls from requests for a person", async () => {
      const busy = await add([], "ended", "busy");
      const noAnswer = await add([], "ended", "no_answer");
      const live = await add([], "connected");
      const change = await add({
        ...plan,
        booking: { start: "2027-01-12T12:00:00Z", status: "booked", changeRequested: true },
      });
      await add({ ...plan, optedOut: true });
      await add({ ...plan, unchecked: true });
      await add({ ...plan, human: false });
      const booked = await add({
        ...plan,
        booking: { start: "2027-01-12T12:00:00Z", status: "booked" },
      });
      const uncertain = await add({
        ...plan,
        booking: { start: "2027-01-12T12:00:00Z", status: "uncertain" },
      });
      await add({
        ...plan,
        human: false,
        booking: { start: "2027-01-12T12:00:00Z", status: "booked" },
      });
      await add({ human: true });
      const page = await api().read();
      expect(page?.calls).toHaveLength(6);
      const byId = new Map(page?.calls.map((item) => [item.callId, item]));
      expect(byId.get(live.id)).toMatchObject({
        status: "connected",
        runId: live.runId,
        connectedAt: "2027-01-12T10:00:00.000Z",
      });
      expect(byId.get(noAnswer.id)?.status).toBe("no_answer");
      expect(byId.get(busy.id)?.status).toBe("busy");
      expect(byId.get(change.id)?.status).toBe("change");
      for (const { id } of [booked, uncertain]) {
        expect(byId.get(id)?.status).toBe("follow_up");
        expect(await api().finish(id)).toBe(true);
      }
      for (const row of [live, busy, noAnswer]) expect(await api().finish(row.id)).toBe(false);
      expect(await api().finish(change.id)).toBe(true);
    });

    it("retires old unanswered attempts but never ages out an explicit follow-up", async () => {
      const missed = await add([], "ended", "no_answer");
      const busy = await add([], "ended", "busy");
      const keep = await add();
      const lastWeek = new Date(Date.now() - 8 * 86_400_000);
      await system.phoneCall.updateMany({
        where: { id: { in: [missed.id, busy.id, keep.id] } },
        data: { createdAt: lastWeek, endedAt: lastWeek },
      });
      const fresh = await add([], "ended", "no_answer");
      expect((await api().read())?.calls.map((row) => row.callId)).toEqual([fresh.id, keep.id]);
      expect(await api().finish(keep.id)).toBe(true);
    });

    it("honors a later Space block, the media handover and loss of membership", async () => {
      const { id } = await add();
      await system.phoneCall.update({ where: { id }, data: { wakePending: true } });
      expect((await api().read())?.calls).toEqual([]);
      expect(await api().finish(id)).toBe(false);
      await system.phoneCall.update({ where: { id }, data: { wakePending: false } });
      expect((await api().read())?.calls).toHaveLength(1);
      expect(
        await runAsTenant(owner, () =>
          changeBlock(db.prisma, owner, { action: "add", number, name: null }),
        ),
      ).toBe("changed");
      expect((await api().read())?.calls).toEqual([]);
      expect(await api().finish(id)).toBe(false);
      await system.spaceMember.deleteMany({
        where: { userId: owner.userId, spaceId: owner.spaceId },
      });
      expect(await api().read()).toBeNull();
      expect(await api().finish(id)).toBe(false);
    });

    it("pages past closed cases without dropping two calls with the same timestamp", async () => {
      const ids: string[] = [];
      for (let index = 0; index < 51; index++) ids.push((await add()).id);
      await add({ ...plan, optedOut: true });
      await system.phoneCall.updateMany({
        where: { spaceId: owner.spaceId },
        data: { createdAt: new Date("2027-01-03T08:30:00Z") },
      });
      const client = api();
      const first = await client.read();
      expect(first?.calls).toHaveLength(50);
      expect(first?.before).toMatchObject({ callId: first?.calls.at(-1)?.callId });
      const last = await client.read(first?.before);
      expect(last?.before).toBeUndefined();
      expect(last?.calls).toHaveLength(1);
      expect(
        [...(first?.calls ?? []), ...(last?.calls ?? [])].map((item) => item.callId).sort(),
      ).toEqual(ids.sort());
    });

    it("finishes once on two devices without changing the saved answers or the call card", async () => {
      const { id, messageId } = await add({ ...plan, futureField: "preserved" });
      const old = await system.message.findUniqueOrThrow({
        where: { id: messageId },
        select: { blocks: true },
      });
      expect(old.blocks).toMatchObject([{ kind: "phone_call", callId: id }]);
      const done = await Promise.all([api().finish(id), api().finish(id)]);
      expect(done.sort()).toEqual([false, true]);
      expect(changes).toHaveBeenCalledExactlyOnceWith(
        homeCallScope(owner.spaceId, owner.userId),
        "homeCalls",
      );
      expect((await api().read())?.calls).toEqual([]);
      expect(
        (await system.phoneCall.findUniqueOrThrow({ where: { id }, select: { facts: true } }))
          .facts,
      ).toEqual({
        ...plan,
        futureField: "preserved",
        handledAt: expect.any(String),
      });
      expect(
        (
          await system.message.findUniqueOrThrow({
            where: { id: messageId },
            select: { blocks: true },
          })
        ).blocks,
      ).toEqual(old.blocks);
    });
  },
);
