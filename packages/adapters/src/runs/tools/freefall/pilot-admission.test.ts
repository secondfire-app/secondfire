import { afterEach, describe, expect, it, vi } from "vitest";
import { provisionComputer } from "../../../computers/computer-lifecycle.js";

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("starting a computer while a Stop waits for its proof", () => {
  it("turns away every start, such as the computer's own wake, before the computer starts", async () => {
    vi.stubEnv("SECONDFIRE_PILOT", "1");
    const burned = {
      computerId: "computer-1",
      boot: "start-1",
      spaceId: "space-1",
      botId: "bot-1",
      userId: "user-1",
      computer: { id: "container-1", kind: "docker" },
    };
    const prisma = {
      $queryRaw: vi.fn(async (strings: TemplateStringsArray) =>
        strings.join("").includes("count(*)") ? [{ count: 1 }] : [burned],
      ),
      bot: { findFirst: vi.fn(async () => ({ userId: "user-1" })) },
      computer: { findUnique: vi.fn(async () => null), findUniqueOrThrow: vi.fn() },
    };
    const sandbox = { provision: vi.fn(), pageBrowser: vi.fn(async () => ({ ok: false })) };
    const context = {
      operationId: "wake",
      traceId: "wake",
      spaceId: "space-1",
      userId: "user-1",
      botId: "bot-1",
      signal: new AbortController().signal,
    };
    await expect(
      provisionComputer({ prisma, sandbox } as never, "computer-1", context),
    ).rejects.toThrow("has not confirmed an earlier Stop");
    // The computer is only asked about that start, and nothing starts.
    expect(sandbox.pageBrowser).toHaveBeenCalledWith(
      burned.computer,
      { command: "freefall_stop", boot: "start-1", check: true },
      expect.anything(),
    );
    expect(prisma.computer.findUniqueOrThrow).not.toHaveBeenCalled();
    expect(sandbox.provision).not.toHaveBeenCalled();
  });
});
