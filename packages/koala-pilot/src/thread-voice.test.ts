import type { PrismaClient } from "@rakazo/db";
import { afterEach, expect, it, vi } from "vitest";
import { pilotThreadVoiceFields } from "./data-levels.js";

afterEach(() => vi.unstubAllEnvs());

it.each(["0", "1"])(
  "does not fetch message blocks without candidates (pilot %s)",
  async (pilot) => {
    vi.stubEnv("KOALA_PILOT", pilot);
    const $queryRaw = vi.fn(async () => []);
    const findMany = vi.fn();
    const prisma = { message: { findMany }, $queryRaw } as unknown as PrismaClient;
    expect(await pilotThreadVoiceFields(prisma, "thread")).toEqual(
      pilot === "0" ? {} : { voiceLocalOnly: false },
    );
    expect($queryRaw).toHaveBeenCalledTimes(pilot === "0" ? 0 : 1);
    expect(findMany).not.toHaveBeenCalled();
  },
);

it("checks only candidate messages and their quotes, with fresh document levels", async () => {
  vi.stubEnv("KOALA_PILOT", "1");
  const findMany = vi.fn(async ({ where }) =>
    where.threadId
      ? [{ id: "candidate", blocks: [], replyQuotes: [{ messageId: "quoted", quote: "example" }] }]
      : [{ id: "quoted", blocks: [{ kind: "file", artifactId: "attachment" }] }],
  );
  let level = "privato";
  const $queryRaw = vi.fn(async (_sql: TemplateStringsArray, filter: unknown) =>
    filter === "thread" ? [{ id: "candidate" }] : [{ level }],
  );
  const prisma = { message: { findMany }, $queryRaw } as unknown as PrismaClient;
  expect(await pilotThreadVoiceFields(prisma, "thread")).toEqual({ voiceLocalOnly: false });
  level = "riservato";
  expect(await pilotThreadVoiceFields(prisma, "thread")).toEqual({ voiceLocalOnly: true });

  expect(findMany.mock.calls.map(([{ where }]) => where)).toEqual([
    { threadId: "thread", id: { in: ["candidate"] } },
    { id: { in: ["quoted"] } },
    { threadId: "thread", id: { in: ["candidate"] } },
    { id: { in: ["quoted"] } },
  ]);
  expect($queryRaw.mock.calls[3]?.[1]).toEqual(["attachment"]);
});
