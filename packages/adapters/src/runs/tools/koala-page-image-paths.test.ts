import { afterEach, expect, it, vi } from "vitest";
import { chatOrComputerFile } from "./run-tools-page-images.js";

afterEach(() => vi.unstubAllEnvs());

function imageContext(mode: "team" | "dedicated", hit: boolean) {
  const readFile = vi.fn(async () => new Uint8Array([1, 2, 3]));
  const ctx = {
    deps: {
      prisma: {
        artifact: { findFirst: async () => null },
        $queryRaw: async () => [{ hit }],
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
      mode,
      get: async () => ({ kind: "host", id: "computer-1" }),
    },
    tools: { offered: [{ name: "read_file" }] },
  };
  return { ctx, readFile };
}

it.each([
  ["team", "attachments/art-1.png"],
  ["team", "attachments/./art-1.png"],
  ["team", "attachments/art-1"],
  ["team", "attachments/sub/../art-1.png"],
  ["dedicated", "attachments/./art-1.png"],
  ["dedicated", "attachments/art-1"],
  ["dedicated", "attachments/sub/../art-1.png"],
] as const)("refuses a Reserved chat attachment at %s %s", async (mode, source) => {
  vi.stubEnv("KOALA_PILOT", "1");
  const { ctx, readFile } = imageContext(mode, true);
  await expect(
    chatOrComputerFile(ctx as never, { name: "generate_image" } as never, source),
  ).resolves.toBe("Un documento riservato resta nell’azienda.");
  expect(readFile).not.toHaveBeenCalled();
});

it("reads the resolved team path when the attachment is not Reserved", async () => {
  vi.stubEnv("KOALA_PILOT", "1");
  const { ctx, readFile } = imageContext("team", false);
  await expect(
    chatOrComputerFile(
      ctx as never,
      { name: "generate_image" } as never,
      "attachments/./art-1.png",
    ),
  ).resolves.toMatchObject({ mimeType: null });
  expect(readFile).toHaveBeenCalledWith(
    expect.anything(),
    "bots/bot-1/attachments/art-1.png",
    expect.anything(),
    expect.anything(),
  );
});
