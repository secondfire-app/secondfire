import { randomUUID } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import type {
  AgentHomeStore,
  AgentRuntime,
  ArtifactStore,
  SandboxProvider,
  SecretStore,
} from "@secondfire/adapter-kit";
import { createBackgroundJobHandlers } from "@secondfire/adapters";
import type { createApp } from "@secondfire/api/app";
import type { PrismaClient, ThreadEvents } from "@secondfire/db";
import { assertBotIdleForModeSwitch, runAsSystem } from "@secondfire/db";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { discardBotIntroFromCreate } from "../discard-bot-intro.js";
import { sessionCookieHeader } from "../index.js";
import { asSystem } from "../system-db.js";

const databaseUrl = process.env.DATABASE_URL;
const headers = { "content-type": "application/json", origin: "http://127.0.0.1:5173" };

/** Our row policy hides these runs from the job that has to stop them; see recheckHiddenRun. */
describe.skipIf(!databaseUrl || process.env.VERIFY_DATABASE !== "1")(
  "a queued run whose Space pauses or whose person loses access (PostgreSQL)",
  () => {
    let handles: Awaited<ReturnType<typeof createApp>>;
    let system: PrismaClient;
    let dir: string;
    let runtime: { mockRestore(): void };

    beforeAll(async () => {
      dir = mkdtempSync(path.join(tmpdir(), "secondfire-race-"));
      const { createApp } = await import("@secondfire/api/app");
      handles = await createApp({
        databaseUrl: databaseUrl!,
        dataDir: dir,
        sandboxProvider: "fake",
        agentRuntime: "scripted",
        wakeupDriver: "memory",
        defaultProvider: "scripted",
        defaultModel: "scripted",
      });
      system = asSystem(handles.prisma);
    });
    afterEach(() => runtime?.mockRestore());
    afterAll(async () => {
      await handles?.stop();
      if (dir) rmSync(dir, { recursive: true, force: true });
    });

    /** The job as the worker runs it: as the run's owner, under row security. */
    const continueRun = (runId: string) =>
      createBackgroundJobHandlers({
        executor: handles.executor,
        prisma: handles.prisma,
        sandbox: {} as SandboxProvider,
        home: {} as AgentHomeStore,
        artifacts: {} as ArtifactStore,
        jobs: { enqueue: vi.fn(), cancel: vi.fn() } as never,
        events: {} as ThreadEvents,
        workerId: "race-worker",
        runtime: handles.runtime as unknown as AgentRuntime,
        secretStore: {} as SecretStore,
        memoryProviders: { resolve: vi.fn(async () => null) },
      })["run.continue"]({ runId });

    async function queuedRun(privateChat = false) {
      const signup = await handles.app.request("/api/auth/sign-up/email", {
        method: "POST",
        headers,
        body: JSON.stringify({
          email: `race-${randomUUID()}@example.test`,
          name: "Race",
          password: "test-password-123",
        }),
      });
      const cookie = sessionCookieHeader(signup);
      const rpc = async <T>(procedure: string, input: unknown = {}) => {
        const res = await handles.app.request(`/rpc/${procedure}`, {
          method: "POST",
          headers: { ...headers, cookie },
          body: JSON.stringify({ json: input }),
        });
        expect(res.status, procedure).toBe(200);
        const { json } = (await res.json()) as { json: T };
        return discardBotIntroFromCreate(handles, cookie, procedure, json);
      };
      const { spaceId, userId } = await rpc<{ spaceId: string; userId: string }>("me");
      const { id: botId } = await rpc<{ id: string }>("bots/create", {
        name: "Race bot",
        title: "",
        description: "",
        instructions: "",
        notifyOnFinish: false,
      });
      if (privateChat)
        await system.bot.update({ where: { id: botId }, data: { conversationMode: "private" } });
      const thread = privateChat
        ? await system.thread.create({
            data: { spaceId, userId, memberBotId: botId, memberUserId: userId },
          })
        : await system.thread.findUniqueOrThrow({ where: { botId } });
      const owner = { spaceId, userId, botId, threadId: thread.id };
      const task = await system.task.create({
        data: { ...owner, prompt: "Hello", status: "queued" },
      });
      const run = await system.run.create({
        data: { ...owner, taskId: task.id, status: "queued", trigger: "user" },
      });
      runtime = vi.spyOn(handles.runtime, "run");
      return { ...owner, runId: run.id };
    }
    const statusOf = async (id: string) =>
      (await system.run.findUniqueOrThrow({ where: { id } })).status;

    /** Loses access, runs the job, gets access back, and runs a job left over from before. */
    async function expectCancelledForGood(
      runId: string,
      lose: () => Promise<unknown>,
      restore: () => Promise<unknown>,
    ) {
      await lose();
      await continueRun(runId);
      expect(await statusOf(runId)).toBe("cancelled");
      await restore();
      await continueRun(runId);
      expect(await statusOf(runId)).toBe("cancelled");
      expect(handles.runtime.run).not.toHaveBeenCalled();
      expect(await system.event.count({ where: { runId, type: "run.cancelled" } })).toBe(1);
    }

    it("cancels it when the Space is paused", async () => {
      const { runId, spaceId } = await queuedRun();
      const pause = (pausedAt: Date | null) =>
        system.space.update({ where: { id: spaceId }, data: { pausedAt } });
      await expectCancelledForGood(
        runId,
        () => pause(new Date()),
        () => pause(null),
      );
    });

    it("cancels it when the person is deactivated", async () => {
      const { runId, userId } = await queuedRun();
      const deactivate = (deactivatedAt: Date | null) =>
        system.user.update({ where: { id: userId }, data: { deactivatedAt } });
      await expectCancelledForGood(
        runId,
        () => deactivate(new Date()),
        () => deactivate(null),
      );
    });

    it("starts it when the person is back before it could be cancelled", async () => {
      const { runId, spaceId, userId, threadId } = await queuedRun();
      const where = { spaceId_userId: { spaceId, userId } };
      const membership = await system.spaceMember.findUniqueOrThrow({ where });
      await system.spaceMember.delete({ where });
      const job = await system.$transaction(async (tx) => {
        await tx.$queryRaw`SELECT id FROM threads WHERE id = ${threadId} FOR UPDATE`;
        const waiting = continueRun(runId);
        // The job saw the person gone, and now waits for this thread to cancel the run.
        await expect
          .poll(async () => {
            const [row] = await system.$queryRaw<{ blocked: number }[]>`
              SELECT count(*)::int AS blocked FROM pg_stat_activity
              WHERE datname = current_database() AND wait_event_type = 'Lock'
                AND query LIKE 'SELECT id FROM threads%'`;
            return row?.blocked;
          })
          .toBe(1);
        await system.spaceMember.create({ data: membership });
        return { waiting };
      });
      await job.waiting;
      expect(handles.runtime.run).toHaveBeenCalledOnce();
      expect(await statusOf(runId)).toBe("completed");
    });

    it("cancels it when the person is removed, and the bot's chats can change mode", async () => {
      const { runId, botId, spaceId, userId } = await queuedRun(true);
      const where = { spaceId_userId: { spaceId, userId } };
      const membership = await system.spaceMember.findUniqueOrThrow({ where });
      const switchMode = () =>
        runAsSystem("check a mode switch", () =>
          handles.prisma.$transaction((tx) => assertBotIdleForModeSwitch(tx, botId)),
        );
      await expect(switchMode()).rejects.toThrow("Wait for this bot to finish");
      await expectCancelledForGood(
        runId,
        async () => {
          await system.spaceMember.delete({ where });
        },
        async () => {
          await switchMode();
          await system.spaceMember.create({ data: membership });
        },
      );
    });
  },
);
