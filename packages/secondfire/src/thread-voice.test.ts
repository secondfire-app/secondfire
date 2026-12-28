import type { PrismaClient } from "@secondfire/db";
import { afterEach, expect, it, vi } from "vitest";
import { pilotThreadVoiceFields } from "./data-levels.js";

afterEach(() => vi.unstubAllEnvs());

it.each([
  { pilot: "0", restricted: false, expected: {} },
  { pilot: "1", restricted: false, expected: { voiceLocalOnly: false } },
  { pilot: "1", restricted: true, expected: { voiceLocalOnly: true } },
])(
  "checks the memory marker without fetching message blocks (pilot $pilot, restricted $restricted)",
  async ({ pilot, restricted, expected }) => {
    vi.stubEnv("KOALA_PILOT", pilot);
    const $queryRaw = vi.fn(async (sql: TemplateStringsArray) =>
      sql.join("").includes("AS restricted") ? [{ restricted }] : [],
    );
    const findMany = vi.fn();
    const prisma = { message: { findMany }, $queryRaw } as unknown as PrismaClient;
    expect(await pilotThreadVoiceFields(prisma, "thread")).toEqual(expected);
    if (pilot === "0") expect($queryRaw).not.toHaveBeenCalled();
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
  const $queryRaw = vi.fn(async (sql: TemplateStringsArray, filter: unknown) => {
    if (sql.join("").includes("AS restricted")) return [{ restricted: false }];
    return filter === "thread" ? [{ id: "candidate" }] : [{ level }];
  });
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
  const artifactFilters = $queryRaw.mock.calls.map(([, filter]) => filter).filter(Array.isArray);
  expect(artifactFilters).toEqual([["attachment"], ["attachment"]]);
});
