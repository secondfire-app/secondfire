import { RESERVED_REPLY_PAGE_ERROR_CODE } from "@secondfire/contracts";
import type { PrismaClient, ThreadEvents } from "@secondfire/db";
import { afterEach, expect, it, vi } from "vitest";
import { createReplyPage } from "./reply-page.js";

afterEach(() => vi.unstubAllEnvs());

function fixture(level: "privato" | "riservato") {
  const reply = {
    id: "fixture-reply",
    runId: null,
    role: "bot",
    blocks: [{ kind: "text", text: "The garden is watered" }],
  };
  const create = vi.fn(async () => ({ id: "fixture-page" }));
  const prisma = {
    message: {
      findFirst: async () => reply,
      findMany: async () => [{ ...reply, replyToMessageId: null, replyQuotes: null }],
    },
    page: { create },
    $queryRaw: async () => (level === "riservato" ? [{ level }] : []),
  } as unknown as PrismaClient;
  const events = { publishSpaceChange: vi.fn(async () => undefined) } as unknown as ThreadEvents;
  return { prisma, events, create };
}

const member = { spaceId: "fixture-space", userId: "fixture-member" };

it.each([
  ["riservato", 0],
  ["privato", 1],
] as const)("makes a page from a %s chat reply only outside Reserved", async (level, pages) => {
  vi.stubEnv("KOALA_PILOT", "1");
  const { prisma, events, create } = fixture(level);
  const result = createReplyPage({ prisma, events }, member, "fixture-thread", "fixture-reply");

  if (level === "riservato")
    await expect(result).rejects.toMatchObject({
      kind: "FORBIDDEN",
      code: RESERVED_REPLY_PAGE_ERROR_CODE,
    });
  else await expect(result).resolves.toEqual({ pageId: "fixture-page" });
  expect(create).toHaveBeenCalledTimes(pages);
});
