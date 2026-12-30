import { randomUUID } from "node:crypto";
import { deleteSpentRoutine } from "@secondfire/adapters";
import type { Actor, HomeResultCursor } from "@secondfire/contracts";
import type { Prisma, PrismaClient } from "@secondfire/db";
import {
  asSystem,
  createDb,
  createRepos,
  createThreadEvents,
  createThreadMessage,
  finalizeRun,
  provisionMessagingIdentity,
  runAsSystem,
  runAsTenant,
} from "@secondfire/db";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { listSpaceRuns } from "./runs.js";
import { readHomeResults } from "./secondfire-home-results.js";

const url = process.env.DATABASE_URL;
describe.skipIf(!url || process.env.VERIFY_DATABASE !== "1")(
  "Completed tasks on Home (PostgreSQL)",
  () => {
    let db: ReturnType<typeof createDb>;
    let prisma: PrismaClient, system: PrismaClient;
    let owner: Actor, member: Actor;
    let botId: string, threadId: string;
    const now = new Date("2027-01-12T13:20:00.000Z");
    const read = (
      actor = owner,
      before?: HomeResultCursor,
      clock = now,
      timezone = "Europe/Rome",
      automations?: "thisWeek" | "lastWeek",
    ) =>
      runAsTenant(actor, () =>
        readHomeResults(prisma, actor, { timezone, before, automations }, clock),
      );

    const makeBot = (name: string) =>
      runAsTenant(owner, () =>
        createRepos(prisma).createBot(owner, {
          name,
          description: "",
          instructions: "",
          notifyOnFinish: false,
        }),
      );
    beforeAll(() => {
      db = createDb(url!);
      prisma = db.prisma;
      system = asSystem(prisma);
    });
    beforeEach(async () => {
      vi.stubEnv("SECONDFIRE_PILOT", "1");
      const account = await runAsSystem("Home results fixture", () =>
        provisionMessagingIdentity(prisma, { provider: "test", address: `done-${randomUUID()}` }),
      );
      owner = { ...account, email: "owner@example.test", isDeploymentOwner: false };
      const id = randomUUID();
      member = { ...owner, userId: id, email: `${id}@example.test` };
      await system.user.create({
        data: { id, email: member.email, name: "Team member", emailVerified: true },
      });
      await system.member.create({
        data: { id, organizationId: owner.spaceId, userId: id, role: "member", createdAt: now },
      });
      const bot = await makeBot("Quotes");
      botId = bot.id;
      threadId = bot.threadId!;
    });
    afterEach(async () => {
      vi.unstubAllEnvs();
      await system.messagingIdentity.deleteMany({ where: { userId: owner.userId } });
      await system.organization.deleteMany({ where: { id: owner.spaceId } });
      await system.user.deleteMany({ where: { id: { in: [owner.userId, member.userId] } } });
    });
    afterAll(async () => {
      await prisma.$disconnect();
      await db.pool.end();
    });
    const run = (patch: Partial<Prisma.RunUncheckedCreateInput> = {}) =>
      system.run.create({
        data: {
          spaceId: owner.spaceId,
          userId: owner.userId,
          botId,
          threadId,
          status: "completed",
          trigger: "user",
          prompt: "Private instructions",
          startedAt: new Date(now.getTime() - 2000),
          completedAt: now,
          ...patch,
        },
      });
    const routine = (memberUserId?: string) =>
      system.routine.create({
        data: {
          spaceId: owner.spaceId,
          userId: owner.userId,
          botId,
          threadId,
          memberUserId,
          name: "Send prices",
          prompt: "Internal steps",
          crons: [],
        },
      });
    /** Close the leased run through the same transaction that chooses whether to save a reply. */
    const finish = async (data: Partial<Prisma.RunUncheckedCreateInput>, text?: string) => {
      const current = await run({
        ...data,
        leaseOwner: "worker",
        leaseFence: 1,
        status: "running",
        completedAt: null,
      });
      const attempt = await system.attempt.create({
        data: { runId: current.id, fence: 1, status: "running" },
      });
      const result = await finalizeRun(system, {
        spaceId: current.spaceId,
        threadId: current.threadId,
        botId: current.botId,
        runId: current.id,
        taskId: current.taskId,
        attemptId: attempt.id,
        leaseOwner: "worker",
        leaseFence: 1,
        outcome: "completed",
        blocks: text ? [{ kind: "text", text }] : [],
      });
      if (!result) throw new Error("Lease lost");
      await system.run.update({ where: { id: current.id }, data: { completedAt: now } });
      return { id: current.id, messageId: result.messageId };
    };

    it.each(["once", "expired", "manual"])(
      "keeps the right audience and both weekly counts after removing a %s routine",
      async (kind) => {
        const shared = await routine();
        const personal = await routine(owner.userId);
        for (const entry of [shared, personal]) {
          await system.routine.update({
            where: { id: entry.id },
            data: {
              crons: kind === "once" ? ["@once"] : ["0 9 * * *"],
              active: kind !== "once",
              lastRunAt: now,
              nextRunAt: null,
              endsAt: kind === "expired" ? now : null,
            },
          });
          await run({
            trigger: "routine",
            routineId: entry.id,
            completedAt: new Date("2027-01-05T13:20:00Z"),
          });
          await finish({ trigger: "routine", routineId: entry.id }, "Ready");
        }
        const before = [await read(), await read(member)];
        expect(before.map((page) => page?.totals?.today)).toEqual([2, 1]);
        for (const entry of [shared, personal]) {
          if (kind === "manual") {
            await runAsTenant(owner, () => prisma.routine.delete({ where: { id: entry.id } }));
          } else {
            const removed = await runAsSystem("Clean up a spent timer", () =>
              deleteSpentRoutine(
                { prisma, events: createThreadEvents(prisma) },
                {
                  spaceId: owner.spaceId,
                  userId: owner.userId,
                  routineId: entry.id,
                },
              ),
            );
            expect(removed).toBe(true);
          }
        }
        for (const [i, actor] of [owner, member].entries()) {
          const after = await read(actor);
          expect(after?.totals).toEqual(before[i]?.totals);
          expect(after?.items.map((j) => j.runId)).toEqual(before[i]?.items.map((j) => j.runId));
          for (const period of ["thisWeek", "lastWeek"] as const) {
            const page = await read(actor, undefined, now, "Europe/Rome", period);
            expect(page?.items).toHaveLength(i === 0 ? 2 : 1);
            expect(page?.items.every((j) => j.automated && !j.label)).toBe(true);
          }
        }
        await system.bot.update({ where: { id: botId }, data: { access: "selected" } });
        expect((await read(member))?.items).toEqual([]);
      },
    );

    it("never infers the private audience from the run owner or an orphaned timer", async () => {
      const ownedByMember = await routine(member.userId);
      const kept = await run({ trigger: "routine", routineId: ownedByMember.id });
      await system.routine.delete({ where: { id: ownedByMember.id } });
      await run({ trigger: "routine" });
      expect((await read(owner))?.items).toEqual([]);
      expect((await read(member))?.items.map((item) => item.runId)).toEqual([kept.id]);
    });

    it("matches the recent chats for shared channels and a person's linked business account", async () => {
      const personal = await makeBot("Sales");
      const linked = async (prefix: string, linkedBot: string) => {
        const conversation = await system.externalConversation.create({
          data: {
            spaceId: owner.spaceId,
            botId: linkedBot,
            userId: member.userId,
            provider: "telegram",
            workspaceId: prefix + randomUUID(),
            externalKey: randomUUID(),
            conversationId: randomUUID(),
          },
        });
        const thread = await system.thread.create({
          data: {
            spaceId: owner.spaceId,
            userId: member.userId,
            externalConversationId: conversation.id,
          },
        });
        return finish(
          { threadId: thread.id, botId: linkedBot, trigger: "messaging", userId: member.userId },
          "Ready",
        );
      };
      const shared = await linked("room:", botId);
      const privateChat = await linked("biz:", personal.id);
      for (const actor of [owner, member]) {
        const ids = actor === owner ? [shared.id] : [shared.id, privateChat.id];
        const recent = await runAsTenant(actor, () => listSpaceRuns(prisma, actor, "recent"));
        expect(recent.map((row) => row.runId).sort()).toEqual(ids.sort());
        const results = await read(actor);
        expect(results?.totals?.today).toBe(ids.length);
        expect(results?.items.map((job) => job.runId).sort()).toEqual(ids);
        expect(results?.items.every((job) => !job.messageId)).toBe(true);
      }
    });

    it("excludes an optional bot that finished without answering a group", async () => {
      const other = await makeBot("Sales");
      const scope = { spaceId: owner.spaceId, userId: owner.userId };
      const group = await system.chatGroup.create({
        data: { ...scope, name: "Quotes", members: { create: [{ botId }, { botId: other.id }] } },
      });
      const thread = await system.thread.create({ data: { ...scope, groupId: group.id } });
      const input = { threadId: thread.id, groupReplyOptional: true };
      const silent = await finish(input);
      const answer = await finish({ ...input, botId: other.id }, "I can do it.");
      expect(silent.messageId).toBeUndefined();
      expect(answer.messageId).toBeTruthy();
      const page = await read(member);
      expect(page?.totals?.today).toBe(1);
      expect(page?.items.map((row) => row.runId)).toEqual([answer.id]);
    });

    it("counts unique successful tasks and pages one busy chat without losing tied completion times", async () => {
      for (let i = 0; i < 51; i++) await run();
      const failed = await run({ status: "failed" });
      const retry = await run({ retryOfRunId: failed.id });
      await run({ retryOfRunId: retry.id });
      await run({ status: "cancelled" });
      await run({ status: "running", completedAt: null });
      const noStart = await run({ startedAt: null, completedAt: now });
      await run({ completedAt: null });
      await run({ delegatedFromRunId: retry.id });
      for (const trigger of [
        "helper",
        "helper_result",
        "created",
        "tickets",
        "resume",
        "call_end",
        "phone_call",
        "follow_up",
        "routine",
        "bot_message",
        "spawn",
        "purchase",
        "media",
        "cloud_agent",
      ])
        await run({ trigger });
      const first = await read();
      expect(first?.totals?.today).toBe(53);
      expect(first?.items).toHaveLength(50);
      expect(first?.before).toBeDefined();
      const second = await read(owner, first?.before);
      expect(second?.totals).toBeUndefined();
      expect(second?.before).toBeUndefined();
      const jobs = [...first!.items, ...second!.items];
      expect(new Set(jobs.map((j) => j.runId)).size).toBe(53);
      expect(jobs.find((j) => j.runId === noStart.id)?.startedAt).toBeUndefined();
      expect(jobs.map((j) => j.runId)).toContain(retry.id);
      expect(jobs.every((j) => j.label === "")).toBe(true);
    });

    it("counts only chats the person can still open, even after a group loses a bot", async () => {
      const other = await makeBot("Invoices");
      const scope = { spaceId: owner.spaceId, userId: owner.userId };
      const group = await system.chatGroup.create({
        data: { ...scope, name: "Sales", members: { create: [{ botId }, { botId: other.id }] } },
      });
      const thread = await system.thread.create({ data: { ...scope, groupId: group.id } });
      await run({ threadId: thread.id });
      await run({ botId: other.id, threadId });
      const visible = await read(member);
      expect(visible?.totals?.today).toBe(1);
      expect(visible?.items[0]?.groupId).toBe(group.id);
      await system.chatGroup.update({ where: { id: group.id }, data: { archivedAt: now } });
      expect((await read(member))?.items).toEqual([]);
      await system.chatGroup.update({ where: { id: group.id }, data: { archivedAt: null } });
      await system.bot.update({ where: { id: other.id }, data: { archivedAt: now } });
      expect((await read(member))?.totals?.today).toBe(0);
    });

    it("uses the request and its own reply, without substituting a later chat preview or another thread", async () => {
      const source = await createThreadMessage(system, {
        threadId,
        role: "user",
        blocks: [{ kind: "text", text: "Check **today’s** list" }],
      });
      const done = await run({ sourceMessageId: source.id, trigger: "follow_up" });
      await run({
        sourceMessageId: source.id,
        trigger: "follow_up",
        clientNonce: "app-connected:1",
      });
      const reply = await createThreadMessage(system, {
        threadId,
        role: "bot",
        botId,
        runId: done.id,
        blocks: [{ kind: "text", text: "First result" }],
      });
      const peer = await runAsTenant(owner, () =>
        createRepos(prisma).createBot(owner, {
          name: "Other",
          description: "",
          instructions: "",
          notifyOnFinish: false,
        }),
      );
      await createThreadMessage(system, {
        threadId: peer.threadId!,
        role: "bot",
        botId: peer.id,
        runId: done.id,
        blocks: [{ kind: "text", text: "Wrong chat" }],
      });
      const other = await createThreadMessage(system, {
        threadId: peer.threadId!,
        role: "user",
        blocks: [{ kind: "text", text: "Other question" }],
      });
      const latest = await run({ sourceMessageId: other.id });
      await createThreadMessage(system, {
        threadId,
        role: "bot",
        botId,
        runId: latest.id,
        blocks: [{ kind: "text", text: "Latest" }],
      });
      const page = await read();
      expect(page?.totals?.today).toBe(2);
      expect(page?.items.find((i) => i.runId === done.id)).toMatchObject({
        messageId: reply.id,
        label: "Check today’s list",
      });
      expect(page?.items.find((i) => i.runId === latest.id)?.label).toBe("");
    });

    it("never quotes hidden deliveries or links to a hidden start message", async () => {
      const delivery = await createThreadMessage(system, {
        threadId,
        role: "user",
        blocks: [{ kind: "delivery" }, { kind: "text", text: "Internal instructions only" }],
      });
      const job = await run({ sourceMessageId: delivery.id, trigger: "webhook" });
      const silent = await read();
      expect(silent?.items[0]?.messageId).toBeUndefined();
      expect(silent?.items[0]?.label).toBe("");
      const reply = await createThreadMessage(system, {
        threadId,
        role: "bot",
        botId,
        runId: job.id,
        blocks: [{ kind: "text", text: "Visible update" }],
      });
      const done = await read();
      expect(done?.items[0]?.messageId).toBe(reply.id);
      expect(done?.items[0]?.label).toBe("");
      expect(JSON.stringify(done)).not.toContain("Internal instructions");
    });

    it("drops previews on a reserved conversation and removes the count with the bot permission", async () => {
      const source = await createThreadMessage(system, {
        threadId,
        role: "user",
        blocks: [{ kind: "text", text: "A question for the team" }],
      });
      const job = await run({ sourceMessageId: source.id });
      const answer = await createThreadMessage(system, {
        threadId,
        botId,
        role: "bot",
        runId: job.id,
        blocks: [{ kind: "text", text: "A team result" }],
      });
      expect((await read(member))?.items[0]).toMatchObject({
        label: "A question for the team",
        messageId: answer.id,
      });
      await system.$executeRaw`INSERT INTO secondfire_restricted_memory_threads (thread_id) VALUES (${threadId})`;
      const hidden = await read(member);
      expect(hidden?.totals?.today).toBe(1);
      expect(hidden?.items[0]?.messageId).toBeUndefined();
      expect(hidden?.items[0]?.label).toBe("");
      await system.bot.update({ where: { id: botId }, data: { access: "selected" } });
      expect((await read(member))?.items).toEqual([]);
      expect((await read(member))?.totals?.today).toBe(0);
      expect((await read(owner))?.totals?.today).toBe(1);
    });

    it("counts both folds of the long Sunday only in the viewer’s calendar day", async () => {
      const auto = await routine();
      for (const value of [
        "2026-10-24T22:00:00Z",
        "2026-10-25T00:30:00Z",
        "2026-10-25T01:30:00Z",
        "2026-10-25T22:59:59Z",
        "2026-10-25T23:00:00Z",
      ]) {
        const stamp = new Date(value);
        await run({ trigger: "routine", routineId: auto.id, startedAt: stamp, completedAt: stamp });
      }
      const sunday = new Date("2026-10-25T22:59:59.999Z");
      const rome = await read(owner, undefined, sunday);
      expect(rome?.totals?.today).toBe(4);
      expect(rome?.totals?.automations.at(-1)).toBe(4);
      const west = await read(owner, undefined, sunday, "America/Los_Angeles");
      expect(west?.totals?.today).toBe(1);
      expect(west?.totals?.automations.slice(-2)).toEqual([3, 1]);
      expect(west?.items).toHaveLength(1);
    });

    it("opens each weekly number on its own visible automations and keeps the filter on older pages", async () => {
      const auto = await routine();
      const lastSunday = new Date("2027-01-10T22:59:59Z");
      const monday = new Date("2027-01-10T23:00:00Z");
      for (const stamp of [lastSunday, monday]) {
        await run({ trigger: "routine", routineId: auto.id, startedAt: stamp, completedAt: stamp });
      }
      for (let i = 0; i < 50; i++) await run({ trigger: "routine", routineId: auto.id });
      await run();
      const summary = await read();
      expect(summary?.totals).toEqual({
        today: 51,
        automations: [0, 0, 0, 0, 0, 0, 1, 1, 50, 0, 0, 0, 0, 0],
      });
      const current = await read(owner, undefined, now, "Europe/Rome", "thisWeek");
      expect(current?.items).toHaveLength(50);
      expect(current?.items.every((r) => r.automated)).toBe(true);
      expect(current?.totals).toBeUndefined();
      expect(current?.before).toBeDefined();
      const rest = await read(owner, current!.before, now, "Europe/Rome", "thisWeek");
      expect(rest?.items.map((r) => r.completedAt)).toEqual([monday.toISOString()]);
      const last = await read(owner, undefined, now, "Europe/Rome", "lastWeek");
      expect(last?.items.map((r) => r.completedAt)).toEqual([lastSunday.toISOString()]);
      expect(last?.before).toBeUndefined();
    });

    it("counts visible automations for each local date including the 23-hour Sunday in Rome", async () => {
      const auto = await routine();
      const other = await routine(owner.userId);
      const activation = async (instant: string, status = "completed", routineId = auto.id) => {
        const completedAt = new Date(instant);
        await run({
          trigger: "routine",
          routineId,
          status,
          startedAt: new Date(completedAt.getTime() - 60000),
          completedAt,
        });
      };
      await activation("2026-03-15T22:59:59Z");
      await activation("2026-03-15T23:00:00Z");
      await activation("2026-03-22T22:59:59Z");
      await activation("2026-03-22T23:00:00Z");
      await activation("2026-03-28T22:59:59Z");
      await activation("2026-03-28T23:00:00Z");
      await activation("2026-03-29T21:59:59Z");
      await activation("2026-03-29T20:59:59Z", "failed");
      await activation("2026-03-29T19:00:00Z", "completed", other.id);
      await activation("2026-03-29T22:00:00Z");
      const end = new Date("2026-03-29T21:59:59.999Z");
      const page = await read(member, undefined, end);
      expect(page?.day).toBe("2026-03-29");
      expect(page?.totals).toEqual({
        today: 2,
        automations: [1, 0, 0, 0, 0, 0, 1, 1, 0, 0, 0, 0, 1, 2],
      });
      expect(page?.items.map((i) => i.label)).toEqual(["Send prices", "Send prices"]);
      expect((await read(owner, undefined, end))?.totals?.today).toBe(3);
      const monday = await read(member, undefined, new Date("2026-03-29T22:00:00Z"));
      expect(monday?.totals).toEqual({
        today: 1,
        automations: [1, 0, 0, 0, 0, 1, 2, 1, 0, 0, 0, 0, 0, 0],
      });
    });

    it("honours each person's private chat and clears totals after an archive, lost membership or a disabled pilot", async () => {
      await run();
      await system.bot.update({ where: { id: botId }, data: { conversationMode: "private" } });
      for (const actor of [member, owner]) {
        const chat = await system.thread.create({
          data: {
            spaceId: owner.spaceId,
            userId: actor.userId,
            memberUserId: actor.userId,
            memberBotId: botId,
          },
        });
        await run({ threadId: chat.id, userId: actor.userId });
        const own = await read(actor);
        expect(own?.totals?.today).toBe(1);
        expect(own?.items[0]?.threadId).toBe(chat.id);
      }
      await system.bot.update({ where: { id: botId }, data: { archivedAt: now } });
      expect((await read())?.totals?.today).toBe(0);
      await system.spaceMember.delete({
        where: { spaceId_userId: { spaceId: owner.spaceId, userId: member.userId } },
      });
      expect(await read(member)).toBeNull();
      vi.stubEnv("SECONDFIRE_PILOT", "0");
      expect(await read()).toBeNull();
    });
  },
);
