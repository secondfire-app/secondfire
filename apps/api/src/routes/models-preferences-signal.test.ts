import { createRouterClient } from "@orpc/server";
import type { Actor } from "@rakazo/contracts";
import { describe, expect, it, vi } from "vitest";
import type { RouterDeps } from "../router.js";
import { createRouter } from "../router.js";

const actor: Actor = {
  spaceId: "space-1",
  userId: "user-1",
  email: "user@rakazo.test",
  isDeploymentOwner: true,
};

function company() {
  const publishOrganizationChange = vi.fn(async () => {});
  const connection = {
    findFirst: vi.fn(async () => ({ id: "cred-1" })),
    update: vi.fn(async () => ({})),
    deleteMany: vi.fn(async () => ({ count: 1 })),
  };
  const tx = {
    space: { findUnique: async () => ({ organizationId: "org-1" }) },
    member: { findFirst: async () => ({ role: "owner", spaceMemberships: [] }) },
    organizationModelConnection: connection,
    $queryRaw: vi.fn(async () => []),
    $executeRaw: vi.fn(async () => 0),
  };
  const client = createRouterClient(
    createRouter({
      prisma: {
        ...tx,
        $transaction: async (work: (client: typeof tx) => Promise<unknown>) => work(tx),
      },
      events: { publishOrganizationChange },
    } as unknown as RouterDeps),
    { context: { actor } },
  );
  return { client, connection, publishOrganizationChange };
}

describe("model change signals", () => {
  it("signals the company after renaming its model connection", async () => {
    const { client, connection, publishOrganizationChange } = company();
    await client.models.rename({ credentialId: "organization:cred-1", label: "Work OpenAI" });
    expect(connection.update).toHaveBeenCalledWith({
      where: { id: "cred-1", organizationId: "org-1" },
      data: { label: "Work OpenAI" },
    });
    expect(publishOrganizationChange).toHaveBeenCalledExactlyOnceWith("org-1");
  });

  it("signals the company after disconnecting its model connection", async () => {
    const { client, connection, publishOrganizationChange } = company();
    await client.models.disconnect({ provider: "openai", credentialId: "organization:cred-1" });
    expect(connection.deleteMany).toHaveBeenCalledWith({
      where: { id: "cred-1", organizationId: "org-1" },
    });
    expect(publishOrganizationChange).toHaveBeenCalledExactlyOnceWith("org-1");
  });
});
