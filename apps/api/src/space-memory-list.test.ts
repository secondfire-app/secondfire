import { createRouterClient } from "@orpc/server";
import { afterEach, expect, it } from "vitest";
import { SpaceMemoryConnector } from "../../../packages/adapters/src/space-memory-connector.js";
import {
  MEMORY_CONFIG,
  MEMORY_URL,
  memoryPrisma,
  memoryServer,
} from "../../../packages/adapters/src/space-memory-test-support.js";
import type { RouterDeps } from "./router.js";
import { createRouter } from "./router.js";

const providers: SpaceMemoryConnector[] = [];
afterEach(async () => {
  await Promise.all(providers.splice(0).map((p) => p.close()));
});
function client(spaceId: string, enabled = true, member = true) {
  const fake = memoryServer();
  const prisma = {
    ...memoryPrisma(),
    space: { findUnique: async () => null },
    deploymentSettings: { findUnique: async () => null },
    spaceMember: {
      findUnique: async () =>
        member ? { userId: "member", role: "member", member: { role: "member" } } : null,
    },
  };
  const spaceMemory = enabled
    ? new SpaceMemoryConnector(MEMORY_CONFIG, prisma as never, { network: fake.network })
    : undefined;
  if (spaceMemory) providers.push(spaceMemory);
  const api = createRouterClient(
    createRouter({ env: {}, prisma, spaceMemory } as unknown as RouterDeps),
    {
      context: {
        actor: member
          ? { spaceId, userId: "member", email: "invented@example.test", isDeploymentOwner: false }
          : null,
        sessionId: "session",
      },
    },
  );
  return { ...fake, api };
}
it("lists installation memory for a new member without exposing its endpoint", async () => {
  const { api } = client("space-a");
  const rows = await api.mcp.servers.list();
  expect(rows).toHaveLength(1);
  expect(rows[0]).toMatchObject({
    managedBy: "installation",
    name: "memoria-koala",
    endpoint: null,
    hasSecret: false,
    health: { status: "ok", toolCount: 2 },
  });
  expect(JSON.stringify(rows)).not.toContain(MEMORY_URL);
});
it.each([
  ["space-b", true],
  ["space-a", false],
] as const)("keeps the list unchanged outside its scope (%s, %s)", async (spaceId, enabled) => {
  const { api, requests } = client(spaceId, enabled);
  expect(await api.mcp.servers.list()).toEqual([]);
  expect(requests).toEqual([]);
});
it("requires authentication before probing the installation endpoint", async () => {
  const { api, requests } = client("space-a", true, false);
  await expect(api.mcp.servers.list()).rejects.toThrow();
  expect(requests).toEqual([]);
});
