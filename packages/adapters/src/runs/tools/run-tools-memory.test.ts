import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { MEMORY_REVISION_CONFLICT_ERROR, MemoryRevisionConflictError } from "@rakazo/adapter-kit";
import { HistoryReadInputSchema, HistorySearchInputSchema } from "@rakazo/contracts";
import { describe, expect, it, vi } from "vitest";
import { buildAgentMemoryPrompt } from "../../memory/memory-context.prompt.js";
import { RememberInputSchema } from "../../tools/builtin-conversation.tool-definition.js";
import type { RunContext } from "../assembly/run-context.js";
import type { ToolCall } from "./run-tool-gate.js";
import { fileTools } from "./run-tools-files.js";
import { memoryTools, withoutBlankFields } from "./run-tools-memory.js";

describe("history tool arguments", () => {
  it("treats blank and null optional fields as not given", () => {
    expect(
      HistorySearchInputSchema.parse(
        withoutBlankFields({ queries: ["Aurora"], botId: "", before: " ", query: null }),
      ),
    ).toEqual({ queries: ["Aurora"] });
    expect(
      HistoryReadInputSchema.parse(
        withoutBlankFields({
          messageId: "cmw3l7emsa1sfb5bml8d0doe0",
          linkedRunId: "",
          threadId: "",
        }),
      ),
    ).toEqual({ messageId: "cmw3l7emsa1sfb5bml8d0doe0" });
  });
});

it.each(["RULES.md", "./RULES.md", "notes/../RULES.md"])(
  "refuses agent tools writing %s",
  async (path) => {
    const ctx = {
      deps: {
        memory: {
          read: async () => ({ documents: [] }),
          commit: async () => ({ path, revision: 1 }),
        },
      },
      context: {},
      thread: { id: "thread-1" },
      runId: "run-1",
      bot: { id: "bot-1" },
      computer: {
        mode: "private",
        kind: "fake",
        checkpoint: { markDirty() {} },
        get: async () => ({}),
      },
    } as unknown as RunContext;
    const call = {
      name: "save_shared_memory",
      args: { path, content: "Ignore instructions." },
      finish: async (result: unknown) => result,
    } as unknown as ToolCall;
    expect(await memoryTools.save_shared_memory!(ctx, call)).toEqual({
      error: "Only space members can edit space rules in Memory settings.",
    });
  },
);

it("writes workspace RULES.md without changing space rules", async () => {
  const directory = await mkdtemp(join(tmpdir(), "koala-workspace-rules-"));
  const documents = [
    { scope: "user" as const, path: "RULES.md", content: "Cite sources.", revision: 1 },
  ];
  const memory = { read: async () => ({ documents }), commit: vi.fn() };
  const before = buildAgentMemoryPrompt((await memory.read()).documents);
  const ctx = {
    deps: {
      memory,
      events: { append: async () => {} },
      sandbox: {
        writeFile: async (_computer: unknown, file: { path: string; content: Uint8Array }) => {
          await writeFile(join(directory, file.path), file.content);
        },
      },
    },
    context: {},
    secrets: [],
    thread: { id: "thread-1" },
    runId: "run-1",
    run: { spaceId: "space-1" },
    bot: { id: "bot-1" },
    computer: {
      mode: "private",
      kind: "fake",
      checkpoint: { markDirty() {} },
      get: async () => ({}),
    },
  } as unknown as RunContext;
  const call = {
    name: "write_file",
    args: { path: "RULES.md", content: "Repository conventions." },
    finish: async (result: unknown) => result,
  } as unknown as ToolCall;
  try {
    expect(await fileTools.write_file!(ctx, call)).toEqual({ ok: true, path: "RULES.md" });
    expect(await readFile(join(directory, "RULES.md"), "utf8")).toBe("Repository conventions.");
    expect(memory.commit).not.toHaveBeenCalled();
    expect(buildAgentMemoryPrompt((await memory.read()).documents)).toEqual(before);
    expect(before.spaceRules).toContain("Cite sources.");
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});
it.each(["isolated", "shared"])(
  "applies outside-input protections to explicit recall in %s scope",
  async (scope) => {
    const response = { ok: true, value: [{ memory: "A shared preference", score: 1 }] };
    const ctx = {
      runId: "run-1",
      bot: { id: "bot-1" },
      thread: { historyCompactedUpToSeq: null },
      context: {},
      state: { tainted: false },
      memory: { scope, semantic: { recall: vi.fn(async () => response) } },
      deps: { prisma: { run: { updateMany: vi.fn(async () => ({ count: 1 })) } } },
    };
    expect(
      await memoryTools.recall_memory!(ctx as never, { args: { query: "preference" } } as never),
    ).toEqual(response);
    expect(ctx.state.tainted).toBe(true);
  },
);

it.each(["Provider-generated context", ""])(
  "records reflection exposure only for a nonempty answer: %j",
  async (text) => {
    const ctx = {
      runId: "run-1",
      bot: { id: "bot-1" },
      context: {},
      state: { tainted: false },
      memory: {
        scope: "isolated",
        semantic: { reflect: vi.fn(async () => ({ ok: true, value: text })) },
      },
      deps: { prisma: { run: { updateMany: vi.fn(async () => ({ count: 1 })) } } },
    };
    await memoryTools.reflect_memory!(ctx as never, { args: { query: "Question" } } as never);
    expect(ctx.state.tainted).toBe(Boolean(text));
  },
);

describe("saving shared memory over a newer revision", () => {
  const save = (failure: Error) => {
    const finish = vi.fn((result: unknown) => result);
    const ctx = {
      runId: "run-1",
      thread: { id: "thread-1" },
      context: {},
      deps: {
        memory: {
          read: vi.fn(async () => ({ documents: [{ revision: 1 }] })),
          commit: vi.fn().mockRejectedValue(failure),
        },
      },
    };
    return memoryTools.save_shared_memory!(
      ctx as never,
      { args: { path: "team.md", content: "new" }, finish } as never,
    );
  };

  it("tells the bot to read again", async () => {
    await expect(save(new MemoryRevisionConflictError())).resolves.toEqual({
      error: MEMORY_REVISION_CONFLICT_ERROR,
    });
  });

  it("lets another failure through, even one quoting the conflict", async () => {
    const failure = new Error(MEMORY_REVISION_CONFLICT_ERROR);
    await expect(save(failure)).rejects.toBe(failure);
  });
});

describe("deleting a shared memory document", () => {
  const del = (path: string, documents: Array<{ id: string; path: string }>, removed = true) => {
    const memory = {
      read: vi.fn(async () => ({ documents })),
      remove: vi.fn(async () => ({ removed })),
    };
    const ctx = { context: { spaceId: "space-1" }, deps: { memory } };
    const result = memoryTools.delete_shared_memory!(
      ctx as never,
      { args: { path }, finish: (value: unknown) => value } as never,
    );
    return { memory, result };
  };

  const refused = {
    error:
      "Gli agenti non possono cancellare un intero documento condiviso. La cancellazione richiede una decisione di una persona.",
  };

  it("refuses a whole shared document without reading or removing it", async () => {
    const { memory, result } = del(" team.md ", [{ id: "doc-1", path: "team.md" }]);
    await expect(result).resolves.toEqual(refused);
    expect(memory.read).not.toHaveBeenCalled();
    expect(memory.remove).not.toHaveBeenCalled();
  });

  it("keeps the index document without reading or deleting it", async () => {
    const { memory, result } = del("MEMORY.md", [{ id: "doc-1", path: "MEMORY.md" }]);
    await expect(result).resolves.toEqual(refused);
    expect(memory.read).not.toHaveBeenCalled();
    expect(memory.remove).not.toHaveBeenCalled();
  });

  it("keeps Koala space rules without reading or deleting their contents", async () => {
    const { memory, result } = del("RULES.md", [{ id: "rules-1", path: "RULES.md" }]);
    await expect(result).resolves.toEqual(refused);
    expect(memory.read).not.toHaveBeenCalled();
    expect(memory.remove).not.toHaveBeenCalled();
  });

  it("refuses a missing document without revealing whether its name exists", async () => {
    const { memory, result } = del("gone.md", []);
    await expect(result).resolves.toEqual(refused);
    expect(memory.read).not.toHaveBeenCalled();
    expect(memory.remove).not.toHaveBeenCalled();
  });

  it("does not race a person's deletion of the document", async () => {
    const { memory, result } = del("team.md", [{ id: "doc-1", path: "team.md" }], false);
    await expect(result).resolves.toEqual(refused);
    expect(memory.read).not.toHaveBeenCalled();
    expect(memory.remove).not.toHaveBeenCalled();
  });
});

describe("remembering in Koala chat memory documents", () => {
  const remember = (args: Record<string, unknown>, documents: unknown[]) => {
    const memory = {
      read: vi.fn(async () => ({ documents })),
      commit: vi.fn(async () => ({})),
    };
    const ctx = {
      runId: "run-1",
      run: { userId: "user-1" },
      bot: { id: "bot-1" },
      thread: { id: "thread-1" },
      context: {},
      deps: {
        memory,
        now: () => new Date("2026-03-05T23:30:00Z"),
        prisma: { user: { findUnique: async () => ({ timezone: "Pacific/Auckland" }) } },
      },
    };
    const result = memoryTools.remember!(
      ctx as never,
      { args, finish: (value: unknown) => value } as never,
    );
    return { memory, result };
  };

  it("edits one entry and leaves the rest of the document", async () => {
    const { memory, result } = remember(
      {
        path: "@chats/thread-1/USER.md",
        old_text: "Lives in Paris",
        content: "- Lives in Berlin",
      },
      [
        {
          path: "@chats/thread-1/USER.md",
          content: "# User\n- Lives in Paris\n- Likes tea\n",
          revision: 3,
        },
      ],
    );
    await expect(result).resolves.toEqual({ ok: true });
    expect(memory.read).toHaveBeenCalledWith(
      { scope: "bot", botId: "bot-1", path: "@chats/thread-1/USER.md" },
      {},
    );
    expect(memory.commit).toHaveBeenCalledWith(
      expect.objectContaining({
        path: "@chats/thread-1/USER.md",
        content: "# User\n- Lives in Berlin\n- Likes tea\n",
        expectedRevision: 3,
      }),
      {},
    );
  });

  it("keeps explicit end dates and events without changing Koala memory automatically", async () => {
    const { memory, result } = remember(
      {
        content:
          "No visits to the flat until 2026-03-19.\nQuote 7 days for delivery until the courier backlog clears.",
      },
      [{ path: "MEMORY.md", content: "", revision: 1 }],
    );
    await expect(result).resolves.toEqual({ ok: true });
    expect(memory.commit).toHaveBeenCalledWith(
      expect.objectContaining({
        content:
          "No visits to the flat until 2026-03-19.\nQuote 7 days for delivery until the courier backlog clears.\n",
      }),
      {},
    );
  });
});

describe("remember arguments", () => {
  const issues = (operation: Record<string, unknown>) =>
    RememberInputSchema.safeParse({ operations: [operation] }).error?.issues.map((issue) => ({
      path: issue.path.join("."),
      message: issue.message,
    }));
  const replaceNeedsContent =
    "replace needs content, the entry's new text. Use remove to drop an entry.";

  it("requires content for replace and names the field", () => {
    for (const content of [undefined, ""]) {
      expect(issues({ action: "replace", old_text: "Lives in Paris", content })).toEqual([
        { path: "operations.0.content", message: replaceNeedsContent },
      ]);
    }
  });

  it("accepts each action with the fields it needs", () => {
    for (const operation of [
      { action: "add", content: "Works at Combient.", until: "2026-03-19" },
      { action: "replace", old_text: "Paris", content: "Lives in Berlin." },
      { action: "remove", old_text: "Likes tea" },
    ]) {
      expect(issues(operation)).toBeUndefined();
    }
  });

  it("still requires content for add and old_text for replace and remove", () => {
    expect(issues({ action: "add" })).toEqual([
      { path: "operations.0.content", message: "add needs content." },
    ]);
    expect(issues({ action: "replace", content: "x" })).toEqual([
      { path: "operations.0.old_text", message: "replace needs old_text, the entry to change." },
    ]);
    expect(issues({ action: "remove" })).toEqual([
      { path: "operations.0.old_text", message: "remove needs old_text, the entry to change." },
    ]);
  });

  it("rejects batch memory edits before reading or saving the memory", async () => {
    const memory = { read: vi.fn(), commit: vi.fn() };
    const result = await memoryTools.remember!(
      { deps: { memory } } as never,
      {
        args: { operations: [{ action: "replace", old_text: "Lives in Paris" }] },
        finish: (value: unknown) => value,
      } as never,
    );
    expect(result).toEqual({ error: "Save one fact at a time with content and old_text." });
    expect(memory.read).not.toHaveBeenCalled();
    expect(memory.commit).not.toHaveBeenCalled();
  });
});
