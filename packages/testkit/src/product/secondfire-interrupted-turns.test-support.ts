import { randomUUID } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { DestinationEmulator } from "@secondfire/adapters";
import type { createApp } from "@secondfire/api/app";
import { approvalEffectKey } from "@secondfire/core/node/approval-effect-key";
import { runAsSystem } from "@secondfire/db";
import { expect } from "vitest";
import { discardBotIntroFromCreate } from "../discard-bot-intro.js";
import { sessionCookieHeader } from "../index.js";
import type {
  ModelEmulatorRequest,
  ModelEmulatorResponse,
  ModelEmulatorStep,
} from "../model-emulator.js";
import { startModelEmulator } from "../model-emulator.js";
import { asSystem } from "../system-db.js";

export const NOTE = { collection: "notes", title: "Invoice", body: "Please pay by Friday." };
export const REWORDED = { ...NOTE, body: "Payment is due on Friday, thanks." };
export const OTHER = { ...NOTE, title: "Party", body: "Doors open at eight." };
export const WRITE = "destination.write";

export type Effect = { kind: string; request: object; status: string; result?: object };
export const sent: Effect = {
  kind: WRITE,
  request: NOTE,
  status: "completed",
  result: { id: "rec-0", written: true },
};

export const done: ModelEmulatorStep = {
  expect() {},
  response: { type: "text", text: "Done." },
};
export const writes = (...calls: Record<string, string>[]): ModelEmulatorResponse => ({
  type: "tools",
  calls: calls.map((args, index) => ({
    id: `w${index}${randomUUID().slice(0, 6)}`,
    name: "destination_write",
    arguments: args,
  })),
});
export const said = (request: ModelEmulatorRequest) =>
  request.messages.map(({ content }) =>
    Array.isArray(content)
      ? content.map((part: { text?: string }) => part.text ?? "").join("\n")
      : String(content ?? ""),
  );
/** The earlier actions a model was told of; none when it was told of nothing. */
export function listedIn(texts: string[]) {
  const lists = texts.flatMap((text) => [
    ...text.matchAll(/<earlier_actions>\n([\s\S]*?)\n<\/earlier_actions>/g),
  ]);
  expect(lists.length).toBeLessThanOrEqual(1);
  const lines = lists[0]?.[1]?.split("\n") ?? [];
  return lines.map(
    (line: string) => JSON.parse(line) as { tool: string; outcome: string; arguments: unknown },
  );
}
export const listed = (request: ModelEmulatorRequest) => listedIn(said(request));

/** An app whose bots take up turns that another worker left unfinished. */
export async function startInterruptedTurns(
  overrides: Partial<Parameters<typeof createApp>[0]> = {},
) {
  const databaseUrl = process.env.DATABASE_URL!;
  const headers = { "content-type": "application/json", origin: "http://127.0.0.1:5173" };
  const destination = new DestinationEmulator();
  const dir = mkdtempSync(path.join(tmpdir(), "secondfire-interrupted-"));
  const app = await import("@secondfire/api/app");
  const handles = await app.createApp({
    databaseUrl,
    realtimeDatabaseUrl: databaseUrl,
    dataDir: dir,
    sandboxProvider: "fake",
    agentRuntime: "pi",
    wakeupDriver: "memory",
    encryptionKey: "offline-interrupted-fixture-key",
    connectors: [destination],
    ...overrides,
  });
  const db = asSystem(handles.prisma);

  async function createBot(
    mode: "ask" | "never",
    model: Awaited<ReturnType<typeof startModelEmulator>>,
  ) {
    const before = destination.records.length;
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
    const modelChoice = { modelProvider: model.model.provider, modelId: model.model.id };
    await rpc("models/connect", {
      provider: model.model.provider,
      modelId: model.model.id,
      baseUrl: model.baseUrl,
      apiKey: "offline-key",
      contextWindow: 160_000,
      maxTokens: 4096,
    });
    const me = await rpc<{ spaceId: string; userId: string }>("me");
    const { id: botId } = await rpc<{ id: string }>("bots/create", {
      name: "Interrupted",
      title: "",
      description: "",
      instructions: "",
      notifyOnFinish: false,
    });
    await rpc("bots/update", { botId, ...modelChoice });
    await rpc("autoReview/set", { mode });
    const thread = await db.thread.findUniqueOrThrow({ where: { botId } });
    const owner = { spaceId: me.spaceId, botId, threadId: thread.id, userId: me.userId };

    const record = (runId: string, effects: Effect[]) =>
      db.externalEffect.createMany({
        data: effects.map((effect, index) => ({
          ...effect,
          spaceId: me.spaceId,
          runId,
          idempotencyKey: approvalEffectKey(runId, effect.kind, { ...effect.request, index }),
          createdAt: new Date(Date.now() - 60_000 + index),
        })),
      });
    const status = (runId: string, expected: string) =>
      expect
        .poll(
          async () => {
            const run = await db.run.findUniqueOrThrow({ where: { id: runId } });
            // A failed step says more than the run it failed.
            if (run.status === "failed") model.assertComplete();
            return run.status === expected ? expected : `${run.status} ${run.error ?? ""}`;
          },
          { timeout: 20_000 },
        )
        .toBe(expected);
    const card = async (runId: string) => {
      await status(runId, "waiting_input");
      const message = await db.message.findFirstOrThrow({
        where: { runId, role: "bot" },
        orderBy: { seq: "desc" },
      });
      const ask = (message.blocks as { kind: string; detail?: string }[]).find(
        ({ kind }) => kind === "ask",
      );
      return { id: message.id, detail: ask?.detail ?? "" };
    };
    return {
      id: botId,
      ...me,
      modelChoice,
      requests: model.requests,
      rpc,
      record,
      status,
      card,
      sent: () => destination.records.slice(before),
      send: async (text: string) =>
        (await rpc<{ runId: string }>("threads/send", { botId, text })).runId,
      answer: (runId: string, messageId: string, answer: string) =>
        rpc("threads/answer", { botId, runId, messageId, answer }),
      /** A turn whose worker died after these calls, taken up by another worker. */
      async restart(effects: Effect[]) {
        const task = await db.task.create({
          data: { ...owner, prompt: "Remind them about the invoice", status: "running" },
        });
        const { id: runId } = await db.run.create({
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
        await db.attempt.create({ data: { runId, fence: 1, status: "running" } });
        await record(runId, effects);
        await runAsSystem("background job run.continue", () =>
          handles.executor.continueRun(runId, "retry-worker"),
        );
        return runId;
      },
    };
  }
  type Bot = Awaited<ReturnType<typeof createBot>>;

  return {
    db,
    /** A person with a bot on a model that answers with these steps, checked when the test ends. */
    async withBot(
      mode: "ask" | "never",
      steps: ModelEmulatorStep[],
      use: (bot: Bot) => Promise<void>,
    ) {
      const model = await startModelEmulator({ apiKey: "offline-key", steps });
      try {
        await use(await createBot(mode, model));
        model.assertComplete();
      } finally {
        await model.close();
      }
    },
    async stop() {
      try {
        await handles.stop();
      } finally {
        rmSync(dir, { recursive: true, force: true });
      }
    },
  };
}
