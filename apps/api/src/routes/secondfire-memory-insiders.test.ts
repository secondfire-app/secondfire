import { createRouterClient, implement } from "@orpc/server";
import type { Actor } from "@secondfire/contracts";
import { appContract } from "@secondfire/contracts/app-contract";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { RouterContext } from "./context.js";
import { memoryRoutes } from "./memory.js";
import { memoryInsiderOverrides } from "./secondfire-memory-insiders.js";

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
  const ctx = {
    deps: { prisma: { $queryRaw: query } },
    authed: implement(appContract).$context<{ actor: Actor }>(),
    repos: { getBot: async () => ({}) },
    taughtSkills: { remove, list },
    agentSkills: {},
  } as unknown as RouterContext;
  const routes = memoryRoutes(ctx);
  return {
    ctx,
    routes,
    client: createRouterClient(routes, { context: { actor } }),
    query,
    remove,
    list,
  };
}

const protectedByRowSecurity = {
  memory: ["update", "remove", "reviewSuggestion"],
  scratchpad: ["update", "remove"],
  skills: [],
  agentSkills: [],
};

const guestAccess = {
  memory: {
    list: "Row policies filter shared memory and only insiders can initialize private memory.",
    budget: "Reports the prompt budget for a visible bot using memory the actor can read.",
    suggestions: "Returns suggestions visible under the actor's row policies.",
    exportMarkdown: "Exports only memory visible under the actor's row policies.",
    providerConfig: "Guests see the Space provider and default scope with no settings or label.",
    providers: "Lists public provider descriptors.",
    connectProvider:
      "Guests can change their own account connection. Space changes require ownership.",
    updateProvider:
      "Guests can change their own account connection. Space changes require ownership.",
    setDefaultScope:
      "Guests can change their own account defaults. Space changes require ownership.",
    disconnectProvider:
      "Guests can remove their own account connection. Space changes require ownership.",
  },
  scratchpad: { list: "Lists items visible under the actor's row policies." },
  skills: {
    list: "Guests can discover taught skills shared with the bot without seeing the recording.",
    get: "Guests can read a shared skill's playbook. Only its teacher gets the recording.",
  },
  agentSkills: {
    list: "Lists the skills available to the actor.",
    get: "Reads a visible skill or a built-in skill.",
  },
};

afterEach(() => vi.unstubAllEnvs());

describe("Koala memory route permissions", () => {
  it.each(["memory", "scratchpad", "skills", "agentSkills"] as const)(
    "classifies every %s procedure in the API contract",
    (group) => {
      const { ctx, routes } = setup(false);
      const overrides = memoryInsiderOverrides(ctx.deps.prisma, routes);
      const classified = [
        ...Object.keys(group === "memory" ? {} : overrides[group]),
        ...protectedByRowSecurity[group],
        ...Object.keys(guestAccess[group]),
      ];
      expect(classified.sort()).toEqual(Object.keys(appContract[group]).sort());
    },
  );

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
        client.agentSkills.create({ name: "Sample checklist", description: "A sample skill." }),
        client.agentSkills.update({ skillId, description: "Edited description." }),
        client.agentSkills.remove({ skillId }),
      ].map((result) =>
        expect(result).rejects.toMatchObject({
          code: "FORBIDDEN",
          message: "Only internal Space members can edit skills.",
        }),
      ),
    );
    expect(query).toHaveBeenCalledTimes(12);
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
