import type { PrismaClient } from "@rakazo/db";
import { expect, it, vi } from "vitest";
import { pilotThreadVoiceFields } from "./data-levels.js";

it.each([
  { pilot: "0", restricted: true, expected: {} },
  { pilot: "1", restricted: true, expected: { voiceLocalOnly: true } },
  { pilot: "1", restricted: false, expected: { voiceLocalOnly: false } },
])(
  "only exposes the classification bit with the pilot on (%j)",
  async ({ pilot, restricted, expected }) => {
    vi.stubEnv("KOALA_PILOT", pilot);
    const findMany = vi.fn(async () => [
      { id: "message", blocks: [{ kind: "file", artifactId: "attachment" }], replyQuotes: [] },
    ]);
    const $queryRaw = vi.fn(async (_sql: TemplateStringsArray, ..._values: unknown[]) => [
      { level: restricted ? "riservato" : "privato" },
    ]);
    const prisma = { message: { findMany }, $queryRaw } as unknown as PrismaClient;

    expect(await pilotThreadVoiceFields(prisma, "thread")).toEqual(expected);
    if (pilot === "0") expect(findMany).not.toHaveBeenCalled();
    else expect($queryRaw.mock.calls[0]?.[1]).toEqual(["attachment"]);
  },
);
