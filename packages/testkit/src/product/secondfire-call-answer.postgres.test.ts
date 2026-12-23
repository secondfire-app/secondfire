import { randomUUID } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import type { createApp } from "@rakazo/api/app";
import { callClientNonce } from "@rakazo/core";
import { deferred } from "@rakazo/core/test-async";
import { storedMessageBlocks } from "@rakazo/db";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { discardBotIntroFromCreate } from "../discard-bot-intro.js";
import { sessionCookieHeader } from "../index.js";
import { asSystem } from "../system-db.js";

const databaseUrl = process.env.DATABASE_URL;
describe.skipIf(!databaseUrl || process.env.VERIFY_DATABASE !== "1")(
  "one answer per call (PostgreSQL)",
  () => {
    let handles: Awaited<ReturnType<typeof createApp>>;
    let dir: string;
    let cookie: string;
    const headers = { "content-type": "application/json", origin: "http://127.0.0.1:5173" };
    async function rpc<T>(procedure: string, input: unknown = {}) {
      const res = await handles.app.request(`/rpc/${procedure}`, {
        method: "POST",
        headers: { ...headers, cookie },
        body: JSON.stringify({ json: input }),
      });
      expect(res.status, procedure).toBe(200);
      const payload = (await res.json()) as { json: T };
      return discardBotIntroFromCreate(handles, cookie, procedure, payload.json);
    }
    beforeAll(async () => {
      dir = mkdtempSync(path.join(tmpdir(), "secondfire-call-"));
      const { createApp } = await import("@rakazo/api/app");
      handles = await createApp({
        databaseUrl: databaseUrl!,
        dataDir: dir,
        phoneCallsEnabled: true,
        sandboxProvider: "fake",
        agentRuntime: "scripted",
        wakeupDriver: "memory",
        defaultProvider: "scripted",
        defaultModel: "scripted",
      });
      const signup = await handles.app.request("/api/auth/sign-up/email", {
        method: "POST",
        headers,
        body: JSON.stringify({
          email: `call-${randomUUID()}@example.test`,
          name: "Call test",
          password: "test-password-123",
        }),
      });
      expect(signup.status).toBeLessThan(400);
      cookie = sessionCookieHeader(signup);
    });
    afterAll(async () => {
      try {
        await handles?.stop();
      } finally {
        if (dir) rmSync(dir, { recursive: true, force: true });
      }
    });

    it.each(["answered", "cancelled", "pending", "lost receipt"])(
      "hangs up after a %s request without reinterpreting it",
      async (scenario) => {
        const db = asSystem(handles.prisma);
        const me = await rpc<{ spaceId: string; userId: string }>("me");
        const { id: botId } = await rpc<{ id: string }>("bots/create", {
          name: `Call ${scenario}`,
          title: "",
          description: "",
          instructions: "",
          notifyOnFinish: false,
        });
        const thread = await db.thread.findUniqueOrThrow({ where: { botId } });
        const callId = randomUUID();
        const send = {
          botId,
          text: "Quanti lead nella riunione?",
          clientNonce: callClientNonce(callId),
          expectedThreadId: thread.id,
        };
        const answer = "Due lead.";
        const release = deferred();
        const started = deferred();
        const meeting = await db.meetingSession.create({
          data: {
            spaceId: me.spaceId,
            userId: me.userId,
            botId,
            provider: "emulator",
            platform: "google_meet",
            shareTranscript: true,
            expiresAt: new Date(Date.now() + 60_000),
            status: "ready",
            transcript: JSON.stringify([{ speaker: "Test", startMs: 0, text: answer }]),
            closedAt: new Date(),
          },
        });
        const model = vi.spyOn(handles.runtime, "run").mockImplementation(async function* () {
          started.resolve();
          await release.promise;
          yield {
            type: "tool",
            name: "read_meeting_transcript",
            args: { meeting_id: meeting.id },
            executionId: "lookup",
          };
          yield { type: "done", text: answer };
        });
        let runId: string;
        try {
          ({ runId } = await rpc<{ runId: string }>("threads/send", send));
          await started.promise;
          if (scenario === "lost receipt")
            expect(await rpc("threads/send", send)).toMatchObject({ runId });
          if (scenario === "cancelled") await rpc("threads/stop", { botId });
          else if (scenario !== "pending") {
            release.resolve();
            await handles.awaitIdle?.();
          }
          const hangUp = () => rpc("threads/endCall", { botId, callId, durationSeconds: 42 });
          await hangUp();
          if (scenario === "lost receipt") await hangUp();
        } finally {
          release.resolve();
          await handles.awaitIdle?.();
          model.mockRestore();
        }
        if (scenario !== "cancelled") {
          const event = await db.event.findFirstOrThrow({
            where: { runId, type: "agent.tool.completed" },
          });
          expect(event.payload).toMatchObject({
            name: "read_meeting_transcript",
            outcome: "succeeded",
          });
        }
        expect(await db.run.count({ where: { botId, trigger: "call_end" } })).toBe(0);
        const messages = await db.message.findMany({
          where: { threadId: thread.id, role: "bot" },
          orderBy: { seq: "asc" },
        });
        const blocks = messages.flatMap(storedMessageBlocks);
        expect(blocks.filter((b) => b.kind === "voice_call")).toEqual([
          {
            kind: "voice_call",
            callId,
            title: expect.stringMatching(/^(Call|Chiamata)$/),
            farewell: "",
            durationSeconds: 42,
          },
        ]);
        expect(blocks.filter((b) => b.kind === "text" && b.text === answer)).toHaveLength(
          scenario === "cancelled" ? 0 : 1,
        );
        expect((await db.run.findUniqueOrThrow({ where: { id: runId } })).status).toBe(
          scenario === "cancelled" ? "cancelled" : "completed",
        );
      },
    );
  },
);
