import type { NotificationMessage } from "@secondfire/adapter-kit";
import type { PrismaClient } from "@secondfire/db";
import { expect, it, vi } from "vitest";
import { secondfireChatNotice } from "./secondfire-chat-notice.js";

it("replaces the full preview on restricted chats, including later runs", async () => {
  vi.stubEnv("KOALA_PILOT", "1");
  try {
    const query = vi.fn(async () => [] as { level: string }[]);
    const prisma = {
      message: { findMany: async () => [] },
      user: { findMany: async () => [{ id: "ada", locale: "it" }] },
      $queryRaw: query,
    } as unknown as PrismaClient;
    const notice = {
      kind: "completion",
      botId: "fixture-bot",
      threadId: "fixture-chat",
      title: "First task finished",
      body: "A fixture preview.",
    } satisfies NotificationMessage;
    expect((await secondfireChatNotice(prisma, notice, ["ada", "nora"]))("nora")).toBe(notice);
    query.mockResolvedValue([{ level: "riservato" }]);
    for (const runId of ["first-run", "later-run"]) {
      const noticeFor = await secondfireChatNotice(prisma, { ...notice, runId }, ["ada", "nora"]);
      expect(noticeFor("nora")).toEqual({
        ...notice,
        runId,
        title: "Chat update",
        body: "Open the chat to see the update.",
      });
      expect(noticeFor("ada").body).toBe("Apri la chat per vedere l’aggiornamento.");
    }
  } finally {
    vi.unstubAllEnvs();
  }
});
