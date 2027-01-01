import { createRouterClient, implement } from "@orpc/server";
import type { Actor } from "@secondfire/contracts";
import { appContract } from "@secondfire/contracts/app-contract";
import { afterEach, describe, expect, it, vi } from "vitest";
import { botTemplateRoutes } from "./bot-templates.js";
import type { RouterContext } from "./context.js";

const actor: Actor = {
  userId: "user-1",
  spaceId: "space-1",
  email: "guest@example.test",
  isDeploymentOwner: false,
};

afterEach(() => vi.unstubAllEnvs());

describe("Koala bot template sharing", () => {
  it("refuses a guest before anything is read or listed", async () => {
    vi.stubEnv("KOALA_PILOT", "1");
    const query = vi.fn(async () => [{ allowed: false }]);
    const publish = vi.fn();
    const ctx = {
      deps: { prisma: { $queryRaw: query }, env: {}, events: { publishSpaceChange: publish } },
      authed: implement(appContract).$context<{ actor: Actor }>(),
      agentImportServices: {},
    } as unknown as RouterContext;
    const client = createRouterClient({ bots: botTemplateRoutes(ctx) }, { context: { actor } });
    await expect(
      client.bots.shareTemplate({
        botId: "bot-1",
        fingerprint: "fingerprint",
        summary: "Sample summary",
      }),
    ).rejects.toMatchObject({
      code: "FORBIDDEN",
      message: "Only internal Space members can share a bot.",
    });
    expect(query).toHaveBeenCalledTimes(1);
    expect(publish).not.toHaveBeenCalled();
  });
});
