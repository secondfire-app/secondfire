import { createRouterClient } from "@orpc/server";
import { homeCallScope } from "@secondfire/adapters";
import type { Actor } from "@secondfire/contracts";
import { recordProgressScope } from "@secondfire/db";
import { expect, it } from "vitest";
import type { RouterDeps } from "../router.js";
import { createRouter } from "../router.js";

const actor: Actor = {
  userId: "reader",
  spaceId: "office",
  email: "reader@example.test",
  isDeploymentOwner: false,
};

it("only follows this caller's Space signal on a stream that asked for it", async () => {
  async function listen(enabled: boolean, progress = false) {
    const controller = new AbortController();
    const sources: string[] = [];
    const streams = {
      async *followChatAlerts() {
        yield* [];
      },
      async *followSpaceChanges(scope: string) {
        sources.push(scope);
        yield "homeCalls";
        yield "homeProgress";
        if (scope === actor.spaceId) yield "runs";
      },
    };
    const router = createRouter({
      prisma: { space: { findUnique: async () => null } },
      events: streams,
    } as unknown as RouterDeps);
    const client = createRouterClient(router, { context: { actor, signal: controller.signal } });
    const types = [];
    try {
      const feed = await client.notifications.subscribe(
        enabled ? { homeCalls: true } : progress ? { homeProgress: true } : undefined,
      );
      for await (const event of feed) types.push(event.type);
      return { sources, types: types.sort() };
    } finally {
      controller.abort();
    }
  }
  const ordinary = await listen(false);
  const scope = homeCallScope(actor.spaceId, actor.userId);
  expect(ordinary.sources).not.toContain(scope);
  expect(ordinary.types).toEqual(["runs"]);
  const current = await listen(true);
  expect(new Set(current.sources)).toEqual(new Set([...ordinary.sources, scope]));
  expect(current.types).toEqual(["homeCalls", "runs"]);
  const batches = await listen(false, true);
  expect(new Set(batches.sources)).toEqual(
    new Set([...ordinary.sources, recordProgressScope(actor)]),
  );
  expect(batches.types).toEqual(["homeProgress", "runs"]);
});
