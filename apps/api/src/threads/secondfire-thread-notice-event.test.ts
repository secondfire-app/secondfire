import type { ProductEvent } from "@secondfire/contracts";
import type { PrismaClient } from "@secondfire/db";
import { expect, it, vi } from "vitest";
import { secondfireThreadNoticeEvent } from "./secondfire-thread-notice-event.js";

it("flags protected message notices while preserving the original in-chat payload", async () => {
  vi.stubEnv("KOALA_PILOT", "1");
  const query = vi.fn(async (_query: TemplateStringsArray, ids: string[]) =>
    ids.includes("marked") ? [{ id: "marked" }] : [],
  );
  const prisma = { $queryRaw: query } as unknown as PrismaClient;
  const event: ProductEvent = {
    id: "event",
    seq: 1,
    spaceId: "space",
    botId: "bot",
    threadId: "marked",
    type: "thread.message.created",
    createdAt: "2026-01-01T00:00:00Z",
    payload: { role: "bot", blocks: [{ kind: "text", text: "Reviewing the fixture" }] },
  };
  await expect(secondfireThreadNoticeEvent(prisma, event)).resolves.toEqual({
    ...event,
    payload: { ...event.payload, koalaGenericNotice: true },
  });
  const ordinary = { ...event, threadId: "ordinary" };
  await expect(secondfireThreadNoticeEvent(prisma, ordinary)).resolves.toBe(ordinary);
  const progress = { ...event, type: "thread.progress" } as const;
  await expect(secondfireThreadNoticeEvent(prisma, progress)).resolves.toBe(progress);
  expect(query).toHaveBeenCalledTimes(2);
});
