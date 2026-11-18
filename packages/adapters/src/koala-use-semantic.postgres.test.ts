import type { AdapterContext, SemanticMemoryProvider } from "@rakazo/adapter-kit";
import { runAsSystem } from "@rakazo/db";
import { createKoalaUseFixture } from "@rakazo/db/koala-use-test-support";
import { MarkdownMemoryStore } from "@rakazo/memory";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { retainRunConversation } from "./memory/conversation-memory.js";
import { loadRunMemoryContext } from "./memory/memory-context.js";
import type { RunContext } from "./runs/assembly/run-context.js";
import type { ToolCall } from "./runs/tools/run-tool-gate.js";
import { memoryTools } from "./runs/tools/run-tools-memory.js";
import { compactHistory } from "./runtime/context/history-compaction.js";

const suite = process.env.VERIFY_DATABASE === "1" ? describe : describe.skip;
const PRIVATE = "Invented private semantic detail eucalyptus-509";

suite("Koala semantic isolation with a provider double and restricted PostgreSQL", () => {
  let fixture: Awaited<ReturnType<typeof createKoalaUseFixture>>;
  let store: MarkdownMemoryStore;
  const stored: string[] = [];
  const provider: SemanticMemoryProvider = {
    connectionIdentity: "invented-semantic-provider",
    describe: () => ({
      id: "invented",
      contractVersion: "1",
      adapterVersion: "1",
      capabilities: { recall: true, save: true, purgeHistory: true, sharedScope: true },
    }),
    recall: async () => ({ ok: true, value: stored.map((memory) => ({ memory, score: 1 })) }),
    save: async (request) => {
      stored.push(request.content);
      return { ok: true, value: undefined };
    },
    retainConversation: async (request) => {
      stored.push(...request.turns.map((turn) => turn.content));
      return { ok: true, value: {} };
    },
    purgeHistory: async () => ({ ok: true, value: undefined }),
  };
  const context = (key: "M" | "N"): AdapterContext => ({
    ...fixture.runs[key],
    runId: fixture.runs[key].id,
    traceId: "test",
    operationId: "test",
    signal: new AbortController().signal,
  });
  const work = <T>(action: () => Promise<T>) =>
    runAsSystem("exercise private semantic memory", action);

  beforeAll(async () => {
    fixture = await createKoalaUseFixture();
    store = new MarkdownMemoryStore(fixture.db);
    await work(() =>
      fixture.db.message.create({
        data: {
          id: fixture.id("semantic-reply"),
          threadId: fixture.runs.M.threadId,
          runId: fixture.runs.M.id,
          botId: fixture.runs.M.botId,
          role: "bot",
          seq: 2,
          blocks: [{ kind: "text", text: PRIVATE }],
        },
      }),
    );
  }, 120_000);
  afterAll(async () => {
    await fixture?.cleanup();
  });

  it("does not retain a private conversation in the common provider", async () => {
    stored.length = 0;
    await work(() =>
      retainRunConversation(
        {
          prisma: fixture.db,
          memoryProviders: { resolve: async () => ({ provider, defaultScope: "shared" }) },
          jobs: { enqueue: async () => {} },
        } as never,
        fixture.runs.M.id,
      ),
    );
    expect(
      await provider.recall(
        { query: PRIVATE, scope: "shared", botId: fixture.runs.N.botId, limit: 10 },
        context("N"),
      ),
    ).toEqual({ ok: true, value: [] });
  });

  it("keeps an explicit private semantic save in the chat document", async () => {
    stored.length = 0;
    const run = fixture.runs.M;
    const ctx = {
      deps: { prisma: fixture.db, memory: store },
      run,
      runId: run.id,
      bot: { id: run.botId },
      thread: { id: run.threadId },
      context: context("M"),
      memory: { semantic: provider, scope: "shared" },
    } as unknown as RunContext;
    await work(() =>
      memoryTools.save_memory!(ctx, {
        args: { content: PRIVATE },
        finish: async (value: unknown) => value,
      } as unknown as ToolCall),
    );
    expect(
      await provider.recall(
        { query: PRIVATE, scope: "shared", botId: fixture.runs.N.botId, limit: 10 },
        context("N"),
      ),
    ).toEqual({ ok: true, value: [] });
    expect(
      JSON.stringify(await work(() => loadRunMemoryContext(store, run.botId, context("M")))),
    ).toContain(PRIVATE);
    expect(
      JSON.stringify(await work(() => loadRunMemoryContext(store, run.botId, context("N")))),
    ).not.toContain(PRIVATE);
  });

  it("keeps a private compaction summary local instead of exporting it to semantic memory", async () => {
    stored.length = 0;
    const run = fixture.runs.M;
    await work(() =>
      fixture.db.message.createMany({
        data: Array.from({ length: 150 }, (_, index) => ({
          id: fixture.id(`compact-${index}`),
          threadId: run.threadId,
          botId: run.botId,
          role: "bot",
          seq: index === 0 ? 0 : index + 2,
          blocks: [{ kind: "text", text: "Invented private history" }],
        })),
      }),
    );
    await work(() =>
      fixture.db.thread.update({ where: { id: run.threadId }, data: { nextMessageSeq: 152 } }),
    );
    await work(() =>
      compactHistory(
        {
          prisma: fixture.db,
          jobs: { enqueue: async () => {} },
          resolveModel: async () => ({ provider: "fake", id: "fake" }),
          runtime: {
            describe: () => ({ capabilities: { compaction: true } }),
            async *run() {
              yield { type: "done", text: PRIVATE };
            },
          },
          memoryProviders: { resolve: async () => ({ provider, defaultScope: "shared" }) },
        } as never,
        run.threadId,
        run.userId,
      ),
    );
    const thread = await work(() =>
      fixture.db.thread.findUniqueOrThrow({ where: { id: run.threadId } }),
    );
    expect(thread.historyCompactedUpToSeq).not.toBeNull();
    expect(stored).toEqual([]);
  });
  it("refuses a private forgetting reason without calling the common provider", async () => {
    const forget = vi.fn(async () => ({ ok: true as const, value: undefined }));
    const run = fixture.runs.M;
    const result = await work(() =>
      memoryTools.forget_memory!(
        {
          deps: { prisma: fixture.db },
          run,
          runId: run.id,
          bot: { id: run.botId },
          thread: { id: run.threadId },
          context: context("M"),
          memory: { semantic: { ...provider, forget }, scope: "shared" },
        } as unknown as RunContext,
        {
          args: { id: "invented-fact", reason: PRIVATE },
          finish: async (value: unknown) => value,
        } as unknown as ToolCall,
      ),
    );
    expect(result).toHaveProperty("error", expect.stringContaining("Agent activity"));
    expect(forget).not.toHaveBeenCalled();
  });

  it("never sends a private question to a provider whose chat-based recall may write it", async () => {
    const retained: string[] = [];
    const unsafe: SemanticMemoryProvider = {
      ...provider,
      describe: () => ({ ...provider.describe(), id: "honcho" }),
      recall: async (request) => {
        const value = retained.map((memory) => ({ memory, score: 1 }));
        retained.push(request.query);
        return { ok: true, value };
      },
    };
    const makeContext = (key: "M" | "automatic") => {
      const run = fixture.runs[key];
      return {
        deps: { prisma: fixture.db },
        run,
        runId: run.id,
        bot: { id: run.botId },
        thread: { id: run.threadId },
        context: {
          ...run,
          runId: run.id,
          traceId: "test",
          operationId: "test",
          signal: new AbortController().signal,
        },
        memory: { semantic: unsafe, scope: "shared" },
      } as unknown as RunContext;
    };
    const call = {
      args: { query: PRIVATE },
      finish: async (value: unknown) => value,
    } as unknown as ToolCall;
    expect(await work(() => memoryTools.recall_memory!(makeContext("M"), call))).toEqual({
      ok: true,
      value: [],
    });
    expect(retained).toEqual([]);
    expect(await work(() => memoryTools.recall_memory!(makeContext("automatic"), call))).toEqual({
      ok: true,
      value: [],
    });
  });
});
