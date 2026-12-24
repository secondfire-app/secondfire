import { randomUUID } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { DestinationEmulator } from "@rakazo/adapters";
import type { createApp } from "@rakazo/api/app";
import { approvalEffectKey } from "@rakazo/core/node/approval-effect-key";
import { runAsSystem } from "@rakazo/db";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { discardBotIntroFromCreate } from "../discard-bot-intro.js";
import { sessionCookieHeader } from "../index.js";
import { asSystem } from "../system-db.js";

const databaseUrl = process.env.DATABASE_URL;
const NOTE = { collection: "notes", title: "Invoice", body: "Please pay by Friday." };
const REWORDED = { ...NOTE, body: "Payment is due on Friday, thanks." };
const OTHER = { ...NOTE, title: "Party", body: "Doors open at eight." };

describe.skipIf(!databaseUrl || process.env.VERIFY_DATABASE !== "1")(
  "actions of a turn that restarted (PostgreSQL)",
  () => {
    let handles: Awaited<ReturnType<typeof createApp>>;
    let db: Awaited<ReturnType<typeof createApp>>["prisma"];
    let dir: string;
    const destination = new DestinationEmulator();
    const headers = { "content-type": "application/json", origin: "http://127.0.0.1:5173" };

    beforeAll(async () => {
      dir = mkdtempSync(path.join(tmpdir(), "secondfire-interrupted-"));
      const { createApp } = await import("@rakazo/api/app");
      handles = await createApp({
        databaseUrl: databaseUrl!,
        dataDir: dir,
        sandboxProvider: "fake",
        agentRuntime: "scripted",
        wakeupDriver: "memory",
        defaultProvider: "scripted",
        defaultModel: "scripted",
        connectors: [destination],
      });
      db = asSystem(handles.prisma);
    });
    afterAll(async () => {
      try {
        await handles?.stop();
      } finally {
        if (dir) rmSync(dir, { recursive: true, force: true });
      }
    });

    /** A turn whose worker died after one write, in the approval mode the person chose. */
    async function interruptedTurn(mode: "ask" | "never", status: "executing" | "completed") {
      const signup = await handles.app.request("/api/auth/sign-up/email", {
        method: "POST",
        headers,
        body: JSON.stringify({
          email: `interrupted-${randomUUID()}@example.test`,
          name: "Interrupted test",
          password: "test-password-123",
        }),
      });
      expect(signup.status).toBeLessThan(400);
      const cookie = sessionCookieHeader(signup);
      const rpc = async <T>(procedure: string, input: unknown = {}) => {
        const res = await handles.app.request(`/rpc/${procedure}`, {
          method: "POST",
          headers: { ...headers, cookie },
          body: JSON.stringify({ json: input }),
        });
        expect(res.status, procedure).toBe(200);
        const payload = (await res.json()) as { json: T };
        return discardBotIntroFromCreate(handles, cookie, procedure, payload.json);
      };
      const me = await rpc<{ spaceId: string; userId: string }>("me");
      const { id: botId } = await rpc<{ id: string }>("bots/create", {
        name: "Interrupted",
        title: "",
        description: "",
        instructions: "",
        notifyOnFinish: false,
      });
      await rpc("autoReview/set", { mode });
      const thread = await db.thread.findUniqueOrThrow({ where: { botId } });
      const owner = { spaceId: me.spaceId, botId, threadId: thread.id, userId: me.userId };
      const task = await db.task.create({
        data: { ...owner, prompt: "Remind them about the invoice", status: "running" },
      });
      const run = await db.run.create({
        data: {
          ...owner,
          taskId: task.id,
          trigger: "user",
          status: "running",
          leaseOwner: "dead-worker",
          leaseFence: 1,
          leaseExpiresAt: new Date(Date.now() - 60_000),
          startedAt: new Date(Date.now() - 120_000),
        },
      });
      await db.attempt.create({ data: { runId: run.id, fence: 1, status: "running" } });
      const key = approvalEffectKey(run.id, "destination.write", NOTE);
      await db.externalEffect.create({
        data: {
          spaceId: me.spaceId,
          runId: run.id,
          kind: "destination.write",
          idempotencyKey: key,
          status,
          request: NOTE,
          ...(status === "completed" ? { result: { id: "rec-0", written: true } } : {}),
        },
      });
      return run;
    }

    async function restart(runId: string, writes: Record<string, string>[]) {
      const before = destination.records.length;
      const real = handles.runtime.run.bind(handles.runtime);
      const model = vi
        .spyOn(handles.runtime, "run")
        .mockImplementation(async function* (request, context) {
          if (request.runId !== runId) {
            yield* real(request, context);
            return;
          }
          for (const [index, args] of writes.entries())
            yield {
              type: "tool",
              name: "destination.write",
              args,
              executionId: `write-${index}`,
            };
          yield { type: "done", text: "Done." };
        });
      try {
        await runAsSystem("background job run.continue", () =>
          handles.executor.continueRun(runId, "retry-worker"),
        );
      } finally {
        model.mockRestore();
      }
      return destination.records.slice(before);
    }

    it.each(["executing", "completed"] as const)(
      "does not send a reworded copy of a write left %s when nobody is asked",
      async (status) => {
        const run = await interruptedTurn("never", status);
        expect(await restart(run.id, [REWORDED])).toEqual([]);
        const told = await db.event.findFirstOrThrow({
          where: { runId: run.id, type: "agent.tool.completed" },
        });
        expect(JSON.stringify(told.payload)).toContain("restarted");
      },
    );

    it("lets the bot go on with what is still missing", async () => {
      const run = await interruptedTurn("never", "completed");
      expect(await restart(run.id, [REWORDED, OTHER])).toMatchObject([OTHER]);
      await expect(db.run.findUniqueOrThrow({ where: { id: run.id } })).resolves.toMatchObject({
        status: "completed",
      });
    });

    it("warns on the next card that a similar action may already have gone through", async () => {
      const run = await interruptedTurn("ask", "executing");
      expect(await restart(run.id, [REWORDED, REWORDED])).toEqual([]);
      const message = await db.message.findFirstOrThrow({
        where: { runId: run.id, role: "bot" },
        orderBy: { seq: "desc" },
      });
      expect(message.blocks).toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            kind: "ask",
            status: "pending",
            detail: expect.stringMatching(/may already have gone through[\s\S]*Payment is due/),
          }),
        ]),
      );
    });
  },
);
