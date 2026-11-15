import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createRouterClient } from "@orpc/server";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { RouterDeps } from "./router.js";
import { createRouter } from "./router.js";

let directory: string;
beforeEach(async () => {
  directory = await mkdtemp(join(tmpdir(), "koala-receipts-"));
});
afterEach(async () => {
  await rm(directory, { recursive: true, force: true });
});
const actor = {
  spaceId: "space-a",
  userId: "user-a",
  email: "invented@example.test",
  isDeploymentOwner: false,
};
function fixture(
  options: {
    disabled?: boolean;
    spaceId?: string;
    session?: boolean;
    consultant?: boolean;
    member?: boolean;
    guest?: boolean;
  } = {},
) {
  const saved: Record<string, unknown>[] = [];
  const findMany = vi.fn(
    async ({
      where,
      take,
      orderBy,
    }: {
      where: { spaceId: string; path: string };
      take: number;
      orderBy: unknown;
    }) => {
      expect(take).toBe(20);
      expect(orderBy).toEqual([{ createdAt: "desc" }, { id: "desc" }]);
      return saved
        .filter((r) => r.spaceId === where.spaceId && r.path === where.path)
        .sort((a, b) => (b.createdAt as Date).getTime() - (a.createdAt as Date).getTime())
        .slice(0, take);
    },
  );
  const member = vi.fn(async () =>
    options.member === false
      ? null
      : { role: options.guest ? "guest" : "member", member: { role: "member" } },
  );
  const prisma = {
    consultantAccount: {
      findUnique: async () => (options.consultant ? { userId: "user-a" } : null),
    },
    spaceMember: { findUnique: member },
    user: {
      findUnique: async () => ({ id: "user-a", name: "Invented Person" }),
      findUniqueOrThrow: async () => ({ name: "Invented Person" }),
    },
    bot: {
      findMany: async () => [],
      findFirst: async ({ where }: { where: { id: string; spaceId: string } }) =>
        where.id === "bot-visible" && where.spaceId === "space-a"
          ? { id: "bot-visible", thread: { id: "chat-visible" } }
          : null,
    },
    thread: {
      findFirst: async ({ where }: { where: { id: string; spaceId: string } }) =>
        where.spaceId === "space-a"
          ? {
              id: where.id,
              botId: where.id === "chat-visible" ? "bot-visible" : "bot-hidden",
              groupId: null,
            }
          : null,
    },
    memoryReceipt: {
      findMany,
      createMany: async ({ data }: { data: Record<string, unknown>[] }) => {
        saved.push(...data);
        return { count: data.length };
      },
    },
  };
  const deps = {
    prisma,
    env: options.disabled ? {} : { memorySheets: { directory, spaceId: "space-a" } },
  } as unknown as RouterDeps;
  const client = createRouterClient(createRouter(deps), {
    context: {
      actor: { ...actor, spaceId: options.spaceId ?? actor.spaceId },
      sessionId: options.session === false ? undefined : "session",
    },
  });
  const add = (patch: Record<string, unknown> = {}) =>
    saved.push({
      id: `receipt-${saved.length}`,
      spaceId: "space-a",
      path: "notes/fact.md",
      botName: "Invented Agent",
      userName: "Invented Person",
      sourceAuthorName: null,
      toolName: "write",
      originType: "user",
      createdAt: new Date("2026-11-16T10:00:00Z"),
      sourceThreadId: "chat-visible",
      sourceMessageId: "message-visible",
      ...patch,
    });
  return { client, saved, add, findMany, member };
}
it("lists only the latest 20 receipts in the session space and requested sheet", async () => {
  const f = fixture();
  for (let n = 0; n < 23; n++) f.add({ createdAt: new Date(Date.UTC(2026, 10, 16, 10, n)) });
  f.add({ spaceId: "space-b", userName: "Must not leak" });
  f.add({ path: "other.md" });
  const result = await f.client.memoryReceipts.list({ path: "./notes/fact.md" });
  expect(result.receipts).toHaveLength(20);
  expect(result.receipts[0]).toMatchObject({
    botName: "Invented Agent",
    userName: "Invented Person",
    originType: "user",
    createdAt: "2026-11-16T10:22:00.000Z",
    sourceThreadId: "chat-visible",
    sourceMessageId: "message-visible",
  });
  expect(JSON.stringify(result)).not.toContain("Must not leak");
  expect(f.findMany).toHaveBeenCalledWith(
    expect.objectContaining({ where: { spaceId: "space-a", path: "notes/fact.md" } }),
  );
});
it("redacts both source identifiers when the chat cannot be opened", async () => {
  const f = fixture();
  f.add({ sourceThreadId: "chat-hidden", sourceMessageId: "secret-message" });
  const result = await f.client.memoryReceipts.list({ path: "notes/fact.md" });
  expect(result.receipts[0]).toMatchObject({
    botName: "Invented Agent",
    sourceThreadId: null,
    sourceMessageId: null,
  });
  expect(JSON.stringify(result)).not.toContain("chat-hidden");
  expect(JSON.stringify(result)).not.toContain("secret-message");
});
it.each([
  [{ disabled: true }, "NOT_FOUND"],
  [{ spaceId: "space-b" }, "FORBIDDEN"],
  [{ session: false }, "UNAUTHORIZED"],
  [{ consultant: true }, "FORBIDDEN"],
  [{ member: false }, "FORBIDDEN"],
  [{ guest: true }, "FORBIDDEN"],
] as const)("rejects unavailable or unauthorized receipt access: %j", async (options, code) => {
  const f = fixture(options);
  await expect(f.client.memoryReceipts.list({ path: "notes/fact.md" })).rejects.toMatchObject({
    code,
  });
  expect(f.findMany).not.toHaveBeenCalled();
});
it("does not query membership or receipts when memory is unconfigured", async () => {
  const f = fixture({ disabled: true });
  await expect(f.client.memoryReceipts.list({ path: "notes/fact.md" })).rejects.toMatchObject({
    code: "NOT_FOUND",
  });
  expect(f.member).not.toHaveBeenCalled();
  expect(f.findMany).not.toHaveBeenCalled();
});
it("records every successful human create and edit without an agent", async () => {
  const f = fixture();
  const first = await f.client.memorySheets.write({
    path: "notes/fact.md",
    content: "# Invented",
    expectedRevision: null,
  });
  await f.client.memorySheets.write({
    path: first.path,
    content: "# Changed",
    expectedRevision: first.revision,
  });
  expect(f.saved).toHaveLength(2);
  for (const receipt of f.saved)
    expect(receipt).toMatchObject({
      spaceId: "space-a",
      path: "notes/fact.md",
      userId: "user-a",
      userName: "Invented Person",
      botId: null,
      botName: null,
      runId: null,
      sourceThreadId: null,
      sourceMessageId: null,
      originType: "user",
      toolName: "write",
    });
  await expect(
    f.client.memorySheets.write({
      path: first.path,
      content: "# Conflict",
      expectedRevision: first.revision,
    }),
  ).rejects.toMatchObject({ code: "CONFLICT" });
  expect(f.saved).toHaveLength(2);
});
