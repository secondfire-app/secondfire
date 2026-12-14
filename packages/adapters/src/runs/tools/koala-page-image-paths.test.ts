import { afterEach, expect, it, vi } from "vitest";
import { chatOrComputerFile } from "./run-tools-page-images.js";

afterEach(() => vi.unstubAllEnvs());

it("refuses a computer path that names a Reserved chat attachment", async () => {
  vi.stubEnv("KOALA_PILOT", "1");
  const readFile = vi.fn();
  const ctx = {
    deps: {
      prisma: {
        artifact: { findFirst: async () => null },
        $queryRaw: async () => [{ hit: true }],
      },
      sandbox: { readFile },
    },
    bot: { id: "bot-1" },
    context: {},
    run: { spaceId: "space-1", userId: "user-1" },
    thread: { groupId: null },
    fleetRun: null,
    privateMemberUserId: null,
    computer: {
      available: true,
      mode: "team",
      get: async () => ({ kind: "host", id: "computer-1" }),
    },
    tools: { offered: [{ name: "read_file" }] },
  };
  await expect(
    chatOrComputerFile(ctx as never, { name: "generate_image" } as never, "attachments/art-1.png"),
  ).resolves.toBe("Un documento riservato resta nell’azienda.");
  expect(readFile).not.toHaveBeenCalled();
});
