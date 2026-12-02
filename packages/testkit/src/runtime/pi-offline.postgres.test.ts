import { randomUUID } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { ComposioConnector, FakeComposioClient, PiAgentRuntime } from "@rakazo/adapters";
import { createDb } from "@rakazo/db";
import { grantConnectedKoalaTestModel } from "@rakazo/db/koala-access-fixtures-test-support";
import { describe, expect, it, vi } from "vitest";
import { discardBotIntroRun } from "../discard-bot-intro.js";
import { readEvalRunFile } from "../evals/run-file-evidence.js";
import { sessionCookieHeader } from "../index.js";
import { emuModelGateway, startModelEmulator } from "../model-emulator.js";
import { asSystem } from "../system-db.js";

type App = { request: (input: string, init?: RequestInit) => Response | Promise<Response> };
const databaseAvailable = process.env.VERIFY_DATABASE === "1" && Boolean(process.env.DATABASE_URL);
const fixtureOrigin = "http://127.0.0.1:5173";

function queryText(command: unknown): string {
  if (typeof command === "string") return command;
  if (
    command &&
    typeof command === "object" &&
    "text" in command &&
    typeof command.text === "string"
  )
    return command.text;
  return "";
}

describe.skipIf(!databaseAvailable)("offline Pi product journey", () => {
  it("completes a real tool turn with the saved model and never reads an archived external memory configuration", async () => {
    const fixtureKey = "offline-product-fixture-key";
    const model = await startModelEmulator({
      apiKey: fixtureKey,
      steps: [
        {
          expect(request) {
            expect(JSON.stringify(request.messages)).toContain("Save hello to notes/result.txt.");
            expect(request.tools).toContainEqual(
              expect.objectContaining({
                function: expect.objectContaining({ name: "write_file" }),
              }),
            );
          },
          response: {
            type: "tool",
            id: "product-write",
            name: "write_file",
            arguments: { path: "notes/result.txt", content: "hello" },
          },
        },
        {
          expect(request) {
            const result = request.messages.findLast((message) => message.role === "tool");
            expect(result?.tool_call_id).toBe("product-write");
            expect(JSON.parse(String(result?.content))).toMatchObject({
              ok: true,
              path: "notes/result.txt",
            });
          },
          response: {
            type: "tool",
            id: "product-shell",
            name: "shell",
            arguments: { command: "wc -c notes/result.txt" },
          },
        },
        {
          expect(request) {
            const result = request.messages.findLast((message) => message.role === "tool");
            expect(result?.tool_call_id).toBe("product-shell");
          },
          response: { type: "text", text: "Saved notes/result.txt." },
        },
      ],
    });
    const dataDir = await mkdtemp(path.join(tmpdir(), "rakazo-offline-product-"));
    const db = createDb(process.env.DATABASE_URL!);
    // Observe SQL on the actual application pool, including reads inside transactions.
    // The fixture and the final read below use the same pool to validate the observation.
    const statements: Array<() => string[]> = [];
    db.pool.on("connect", (client) => {
      const queries = vi.spyOn(client, "query");
      statements.push(() => queries.mock.calls.map(([command]) => queryText(command)));
    });
    const configQueries = () =>
      statements.flatMap((read) => read()).filter((sql) => sql.includes("space_memory_configs"));
    vi.stubEnv("KOALA_EXTERNAL_MEMORY_PROVIDERS", undefined);
    let stop: (() => Promise<void>) | undefined;
    try {
      const { createApp } = await import("@rakazo/api/app");
      const handles = await createApp({
        prisma: db.prisma,
        databaseUrl: process.env.DATABASE_URL!,
        realtimeDatabaseUrl: process.env.DATABASE_URL!,
        authUrl: fixtureOrigin,
        webOrigin: fixtureOrigin,
        dataDir,
        sandboxProvider: "fake",
        agentRuntime: "pi",
        runtime: new PiAgentRuntime({ gateway: emuModelGateway }),
        wakeupDriver: "memory",
        signupsEnabled: "true",
        composio: new ComposioConnector({ client: new FakeComposioClient() }),
        encryptionKey: "offline-model-fixture-encryption-key",
      });
      stop = handles.stop;
      const signup = await handles.app.request("/api/auth/sign-up/email", {
        method: "POST",
        headers: { "content-type": "application/json", origin: fixtureOrigin },
        body: JSON.stringify({
          email: `offline-pi-${randomUUID()}@rakazo.test`,
          password: "password12",
          name: "Offline fixture",
        }),
      });
      expect(signup.status).toBeLessThan(400);
      const cookie = sessionCookieHeader(signup);
      const company = await rpc<{ id: string; modelId?: string }>(
        handles.app,
        cookie,
        "models/connect",
        {
          provider: model.model.provider,
          modelId: model.model.id,
          baseUrl: model.baseUrl,
          apiKey: fixtureKey,
          contextWindow: 160_000,
          maxTokens: 4096,
        },
      );
      const bot = await rpc<{ id: string }>(handles.app, cookie, "bots/create", {
        name: "File fixture",
        title: "",
        description: "",
        instructions: "Complete the task.",
        notifyOnFinish: false,
      });
      await discardBotIntroRun(handles, cookie, bot.id);
      const actor = await rpc<{ spaceId: string; userId: string }>(handles.app, cookie, "me", {});
      await grantConnectedKoalaTestModel(handles.prisma, actor, company, bot.id);
      await rpc(handles.app, cookie, "bots/update", {
        botId: bot.id,
        modelProvider: model.model.provider,
        modelId: model.model.id,
      });
      const fixture = asSystem(handles.prisma);
      const { userId, spaceId } = await fixture.bot.findUniqueOrThrow({ where: { id: bot.id } });
      const secret = await fixture.secret.create({
        data: {
          userId,
          spaceId,
          kind: "memory-provider",
          ciphertext: "synthetic-inactive-secret",
        },
      });
      const archived = await fixture.spaceMemoryConfig.create({
        data: {
          spaceId,
          userId,
          provider: "hindsight",
          settings: { mode: "local", baseUrl: "http://127.0.0.1:1" },
          secretId: secret.id,
        },
      });
      const beforeTurn = configQueries().length;
      expect(beforeTurn).toBeGreaterThan(0);
      expect(await rpc(handles.app, cookie, "memory/providerConfig")).toBeNull();
      expect(await rpc(handles.app, cookie, "memory/providers")).toEqual([]);
      for (const [procedure, input] of [
        [
          "memory/connectProvider",
          { provider: "hindsight", settings: {}, credentials: {}, defaultMemoryScope: "shared" },
        ],
        ["memory/updateProvider", { settings: {}, credentials: {} }],
        ["memory/setDefaultScope", { defaultMemoryScope: "shared" }],
        ["memory/disconnectProvider", {}],
        ["bots/update", { botId: bot.id, memoryScope: "shared" }],
      ] as const) {
        const response = await handles.app.request(`/rpc/${procedure}`, {
          method: "POST",
          headers: { "content-type": "application/json", cookie, origin: fixtureOrigin },
          body: JSON.stringify({ json: input }),
        });
        expect(response.status, procedure).toBe(403);
        expect(await response.text()).toContain("I fornitori di memoria esterni sono disattivati");
      }
      const sent = await rpc<{ runId: string }>(handles.app, cookie, "threads/send", {
        botId: bot.id,
        text: "Save hello to notes/result.txt.",
      });
      await expect
        .poll(
          async () => {
            const run = await asSystem(handles.prisma).run.findUnique({
              where: { id: sent.runId },
              select: { status: true, error: true },
            });
            if (run?.status === "failed") return run.error ?? "failed";
            return run?.status;
          },
          { timeout: 15_000, interval: 100 },
        )
        .toBe("completed");
      model.assertComplete();
      expect(configQueries()).toHaveLength(beforeTurn);
      expect(await fixture.spaceMemoryConfig.findUniqueOrThrow({ where: { spaceId } })).toEqual(
        archived,
      );
      expect(configQueries().length).toBeGreaterThan(beforeTurn);
      expect(
        await readEvalRunFile(handles, { ...actor, botId: bot.id }, sent.runId, "notes/result.txt"),
      ).toBe("hello");
      const thread = await rpc<{ messages: Array<{ role: string; blocks: unknown[] }> }>(
        handles.app,
        cookie,
        "threads/get",
        { botId: bot.id },
      );
      const messages = JSON.stringify(thread.messages);
      expect(messages).toContain("Saved notes/result.txt.");
      expect(messages).not.toContain(fixtureKey);
      const tools = await asSystem(handles.prisma).event.findMany({
        where: { botId: bot.id, type: "agent.tool.called" },
        orderBy: { seq: "asc" },
        select: { payload: true },
      });
      expect(tools).toHaveLength(2);
      expect(JSON.stringify(tools[0])).toContain("write_file");
      const commands = await rpc<Array<Record<string, unknown>>>(
        handles.app,
        cookie,
        "computer/commands",
        { botId: bot.id },
      );
      expect(commands).toEqual([
        expect.objectContaining({
          executionId: JSON.stringify(["pi-tool", "main", "product-write"]),
          kind: "write_file",
          command: "notes/result.txt",
          status: "done",
          exitCode: 0,
          bytes: 5,
        }),
        expect.objectContaining({
          executionId: JSON.stringify(["pi-tool", "main", "product-shell"]),
          kind: "shell",
          command: "wc -c notes/result.txt",
          status: "done",
          exitCode: 0,
        }),
        // Koala fork, file dei risultati in chat (22/11/2026): the file the agent saved and did
        // not attach reaches the chat at the end of the turn, and the activity says so.
        expect.objectContaining({
          kind: "attach_file",
          command: "notes/result.txt",
          status: "done",
          exitCode: 0,
          bytes: 5,
        }),
      ]);
    } finally {
      try {
        await stop?.();
      } finally {
        vi.unstubAllEnvs();
        await db.pool.end();
        await model.close();
        await rm(dataDir, { recursive: true, force: true });
      }
    }
  }, 30_000);
});

async function rpc<T>(
  app: App,
  cookie: string,
  procedure: string,
  input: unknown = {},
): Promise<T> {
  const response = await app.request(`/rpc/${procedure}`, {
    method: "POST",
    headers: { "content-type": "application/json", cookie, origin: fixtureOrigin },
    body: JSON.stringify({ json: input }),
  });
  const body = (await response.json()) as { json?: T; error?: { message?: string } };
  if (response.status >= 400 || body.error)
    throw new Error(`${procedure}: ${body.error?.message ?? response.status}`);
  return body.json as T;
}
