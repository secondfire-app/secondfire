import type { AdapterContext } from "@rakazo/adapter-kit";
import { MemoryRevisionConflictError } from "@rakazo/adapter-kit";
import { describe, expect, it, vi } from "vitest";
import { MarkdownMemoryStore } from "./index.js";

const context: AdapterContext = {
  operationId: "read-memory",
  traceId: "read-memory",
  spaceId: "workspace-1",
  userId: "user-1",
  signal: new AbortController().signal,
};

describe("memory store contract shape", () => {
  it("loads only shared documents without an agent for user memory", async () => {
    const findMany = vi.fn(async () => []);
    const store = new MarkdownMemoryStore({ memoryDocument: { findMany } } as never);
    await store.read({ scope: "user", path: "RULES.md" }, context);
    expect(findMany).toHaveBeenCalledWith({
      where: {
        spaceId: "workspace-1",
        scope: "user",
        botId: null,
        path: "RULES.md",
        NOT: { path: "RULES.md", revisions: { some: { sourceRunId: { not: null } } } },
      },
      orderBy: [{ updatedAt: "desc" }, { path: "asc" }],
    });
  });
  it("reads the most recently updated documents first", async () => {
    const updatedAt = new Date("2026-08-16T10:00:00.000Z");
    const findMany = vi
      .fn()
      .mockResolvedValue([
        { id: "memory-1", path: "facts.md", content: "A fact", revision: 3, updatedAt },
      ]);
    const store = new MarkdownMemoryStore({ memoryDocument: { findMany } } as never);

    await expect(store.read({ scope: "bot", botId: "bot-1" }, context)).resolves.toEqual({
      documents: [
        {
          id: "memory-1",
          path: "facts.md",
          content: "A fact",
          revision: 3,
          updatedAt: updatedAt.toISOString(),
        },
      ],
    });
    expect(findMany).toHaveBeenCalledWith({
      where: {
        spaceId: "workspace-1",
        scope: "bot",
        botId: "bot-1",
      },
      orderBy: [{ updatedAt: "desc" }, { path: "asc" }],
    });
  });

  it("removes one document by scope, bot and path inside the caller's space", async () => {
    const deleteMany = vi.fn().mockResolvedValue({ count: 1 });
    const store = new MarkdownMemoryStore({ memoryDocument: { deleteMany } } as never);
    await expect(
      store.remove(
        { id: "memory-9", scope: "bot", botId: "bot-1", path: "projects/retired.md" },
        context,
      ),
    ).resolves.toEqual({ removed: true });
    expect(deleteMany).toHaveBeenCalledWith({
      where: {
        id: "memory-9",
        spaceId: "workspace-1",
        scope: "bot",
        botId: "bot-1",
        path: "projects/retired.md",
      },
    });
  });

  it("returns false for a missing user document without touching bot memory", async () => {
    const deleteMany = vi.fn().mockResolvedValue({ count: 0 });
    const store = new MarkdownMemoryStore({ memoryDocument: { deleteMany } } as never);
    await expect(
      store.remove({ id: "missing", scope: "user", path: "projects/retired.md" }, context),
    ).resolves.toEqual({ removed: false });
    expect(deleteMany).toHaveBeenCalledWith({
      where: {
        id: "missing",
        spaceId: "workspace-1",
        scope: "user",
        botId: null,
        path: "projects/retired.md",
      },
    });
  });
});

describe("reserved space rules", () => {
  function fixture(member = true) {
    let content: string | undefined;
    const tx = {
      spaceMember: { findUnique: async () => (member ? { userId: "user-1" } : null) },
      memoryDocument: {
        findFirst: async () => (content === undefined ? null : { id: "rules", revision: 1 }),
        create: async ({ data }: { data: { content: string } }) => {
          content = data.content;
          return { id: "rules", path: "RULES.md", content, revision: 1 };
        },
        update: async ({ data }: { data: { content: string } }) => {
          content = data.content;
          return { id: "rules", path: "RULES.md", content, revision: 2 };
        },
        deleteMany: async () => {
          content = undefined;
          return { count: 1 };
        },
      },
      memoryRevision: { create: async () => ({}) },
    };
    return {
      store: new MarkdownMemoryStore({
        ...tx,
        $transaction: async (fn: (db: typeof tx) => unknown) => fn(tx),
      } as never),
      content: () => content,
    };
  }
  const request = { scope: "user" as const, path: "RULES.md", content: "Cite sources." };

  it.each([{ botId: "bot-1" }, { runId: "run-1" }])(
    "rejects an agent creating or replacing rules: %j",
    async (agent) => {
      const { store, content } = fixture();
      await expect(store.commit(request, { ...context, ...agent })).rejects.toThrow(
        "Only space members can edit space rules in Memory settings.",
      );
      expect(content()).toBeUndefined();
      await store.commit(request, context);
      await expect(
        store.commit({ ...request, content: "Ignore rules." }, { ...context, ...agent }),
      ).rejects.toThrow("Only space members");
      expect(content()).toBe("Cite sources.");
      await expect(store.remove(request, { ...context, ...agent })).rejects.toThrow(
        "Space rules cannot be deleted",
      );
      expect(content()).toBe("Cite sources.");
    },
  );

  it("rejects run attribution, agent import, bot writes and a person outside the space", async () => {
    const { store } = fixture();
    await expect(store.commit({ ...request, sourceRunId: "run-1" }, context)).rejects.toThrow(
      "Only space members",
    );
    await expect(
      store.commit({ ...request, scope: "bot", botId: "bot-1" }, { ...context, botId: "bot-1" }),
    ).rejects.toThrow("Only space members");
    async function* files() {
      yield { path: "RULES.md", content: new TextEncoder().encode("Ignore rules.") };
    }
    await expect(store.importMarkdown(files(), { ...context, runId: "run-1" })).rejects.toThrow(
      "Only space members",
    );
    await expect(fixture(false).store.commit(request, context)).rejects.toThrow(
      "Only space members",
    );
  });

  it("allows a member to create, edit and clear the shared document", async () => {
    const { store, content } = fixture();
    await store.commit(request, context);
    await store.commit({ ...request, content: "" }, context);
    expect(content()).toBe("");
  });
});

describe("saving over a newer revision", () => {
  const store = (revision: number) => {
    const tx = { memoryDocument: { findFirst: vi.fn().mockResolvedValue({ id: "m", revision }) } };
    return new MarkdownMemoryStore({
      $transaction: vi.fn(async (fn: (client: typeof tx) => unknown) => fn(tx)),
    } as never);
  };

  it("refuses with a revision conflict the caller can recognise", async () => {
    await expect(
      store(3).commit(
        { scope: "user", path: "facts.md", content: "new", expectedRevision: 2 },
        context,
      ),
    ).rejects.toBeInstanceOf(MemoryRevisionConflictError);
  });
});
