import { createRouterClient, implement } from "@orpc/server";
import type { Actor } from "@rakazo/contracts";
import { appContract } from "@rakazo/contracts";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { RouterContext } from "./context.js";
import { memoryRoutes } from "./memory.js";

const actor: Actor = {
  userId: "user-1",
  spaceId: "space-1",
  email: "member@example.test",
  isDeploymentOwner: false,
};
const botId = "bot-1";
const skillId = "skill-1";

function setup(allowed: boolean) {
  const query = vi.fn(async () => [{ allowed }]);
  const remove = vi.fn(async () => ({ ok: true as const }));
  const list = vi.fn(async () => []);
  const routes = memoryRoutes({
    deps: { prisma: { $queryRaw: query } },
    authed: implement(appContract).$context<{ actor: Actor }>(),
    repos: { getBot: async () => ({}) },
    taughtSkills: { remove, list },
    agentSkills: {},
  } as unknown as RouterContext);
  return { client: createRouterClient(routes, { context: { actor } }), query, remove, list };
}

afterEach(() => vi.unstubAllEnvs());

describe("Koala memory route permissions", () => {
  it("denies the guarded scratchpad and skill actions for guests", async () => {
    vi.stubEnv("KOALA_PILOT", "1");
    const { client, query, remove } = setup(false);
    await expect(client.scratchpad.create({ botId, title: "Test item" })).rejects.toMatchObject({
      code: "FORBIDDEN",
      message: "Only internal Space members can edit the scratchpad.",
    });

    await Promise.all(
      [
        client.skills.start({ botId, goal: "Test skill" }),
        client.skills.appendEvent({ skillId, event: { at: "0", kind: "snapshot" } }),
        client.skills.snapshot({ skillId }),
        client.skills.stop({ skillId }),
        client.skills.updateDraft({
          skillId,
          playbook: {
            whenToUse: "",
            inputs: [],
            steps: [],
            howToCheck: "",
            whatToReturn: "",
            approvalBoundaries: "",
            failureHandling: "",
          },
        }),
        client.skills.save({ skillId }),
        client.skills.testRun({ skillId }),
        client.skills.remove({ skillId }),
      ].map((result) =>
        expect(result).rejects.toMatchObject({
          code: "FORBIDDEN",
          message: "Only internal Space members can edit skills.",
        }),
      ),
    );
    expect(query).toHaveBeenCalledTimes(9);
    expect(remove).not.toHaveBeenCalled();
  });

  it("keeps input validation ahead of the guard and leaves skill reads available", async () => {
    vi.stubEnv("KOALA_PILOT", "1");
    const { client, query, list } = setup(false);
    await expect(client.skills.remove({ skillId: "" })).rejects.toMatchObject({
      code: "BAD_REQUEST",
    });
    await expect(client.skills.list({ botId })).resolves.toEqual([]);
    expect(list).toHaveBeenCalledWith(actor, botId);
    expect(query).not.toHaveBeenCalled();
  });

  it.each(["1", "0"])("runs the skill handler for members with KOALA_PILOT=%s", async (pilot) => {
    vi.stubEnv("KOALA_PILOT", pilot);
    const { client, query, remove } = setup(true);
    await expect(client.skills.remove({ skillId })).resolves.toEqual({ ok: true });
    expect(remove).toHaveBeenCalledWith(actor, skillId);
    expect(query).toHaveBeenCalledTimes(pilot === "1" ? 1 : 0);
  });
});
