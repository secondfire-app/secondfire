import { beforeEach, describe, expect, it, vi } from "vitest";

const db = vi.hoisted(() => ({
  pending: {
    id: "kp_00000000000000000000000000000001",
    spaceId: "space-1",
    runId: "run-helper",
    effectId: "effect-1",
    threadId: "thread-helper",
    messageId: "message-card",
    askedUserId: "owner-1",
    kind: "web_fetch",
    status: "waiting",
    expired: false,
    shortCode: null,
    runUserId: "owner-1",
  },
}));
vi.mock("@rakazo/db", async (original) => ({
  ...(await original<typeof import("@rakazo/db")>()),
  findKoalaPendingApproval: vi.fn(async () => db.pending),
  runAsTenant: vi.fn(async (_scope: unknown, fn: () => unknown) => fn()),
  runAsSystem: vi.fn(async (_reason: string, fn: () => unknown) => fn()),
}));

const { koalaAnswerPendingApproval } = await import("./koala-approval-channels.js");

/**
 * Koala fork, revisione della chat del Coordinatore (21/11/2026): «Review before web_fetch → x.ai»
 * stayed in Approvazioni after the owner pressed Approva. The request was a helper's: its card is
 * in the chat it helps, and the answer looked for the card in the helper's own thread. Invented data.
 */
function deps(answered: boolean) {
  const queries: string[] = [];
  const prisma = {
    $queryRaw: vi.fn(async (strings: TemplateStringsArray) => {
      const sql = strings.join("?");
      queries.push(sql);
      if (sql.includes('SELECT "threadId" FROM messages')) return [{ threadId: "chat-1" }];
      return [];
    }),
  };
  const answerRunInput = vi.fn(async () => answered);
  const enqueue = vi.fn(async () => {});
  return {
    queries,
    answerRunInput,
    deps: { prisma: prisma as never, events: { answerRunInput }, jobs: { enqueue } as never },
  };
}

describe("answering a helper's request from Approvazioni", () => {
  beforeEach(() => {
    db.pending.status = "waiting";
  });

  it("answers the card in the chat where it was posted", async () => {
    const { deps: d, answerRunInput } = deps(true);
    await expect(
      koalaAnswerPendingApproval(d, {
        pendingId: db.pending.id,
        userId: "owner-1",
        decision: "allow",
        channel: "app",
      }),
    ).resolves.toEqual({ ok: true, runId: "run-helper" });
    expect(answerRunInput).toHaveBeenCalledWith(
      expect.objectContaining({ threadId: "chat-1", messageId: "message-card", answer: "allow" }),
    );
  });

  it("closes a request whose turn no longer waits, so it leaves the list", async () => {
    const { deps: d, queries } = deps(false);
    await koalaAnswerPendingApproval(d, {
      pendingId: db.pending.id,
      userId: "owner-1",
      decision: "allow",
      channel: "app",
    });
    expect(queries.some((sql) => sql.includes("koala_pending_approval_expire"))).toBe(true);
  });
});
