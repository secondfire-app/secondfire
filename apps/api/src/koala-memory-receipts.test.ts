import { createRouterClient } from "@orpc/server";
import { expect, it, vi } from "vitest";
import type { RouterDeps } from "./router.js";
import { createRouter } from "./router.js";

// Actual receipt reads, chat visibility and human saves are covered by the PostgreSQL suite.
function fixture(
  options: {
    disabled?: boolean;
    spaceId?: string;
    session?: boolean;
    consultant?: boolean;
    member?: boolean;
    guest?: boolean;
  } = {},
) {
  const query = vi.fn(async () => []);
  const member = vi.fn(async () =>
    options.member === false
      ? null
      : { role: options.guest ? "guest" : "member", member: { role: "member" } },
  );
  const deps = {
    prisma: {
      consultantAccount: {
        findUnique: async () => (options.consultant ? { userId: "user-a" } : null),
      },
      spaceMember: { findUnique: member },
      $queryRaw: query,
    },
    env: options.disabled
      ? {}
      : { memorySheets: { directory: "/invented-unused-directory", spaceId: "space-a" } },
  } as unknown as RouterDeps;
  const client = createRouterClient(createRouter(deps), {
    context: {
      actor: {
        userId: "user-a",
        spaceId: options.spaceId ?? "space-a",
        email: "invented@example.test",
        isDeploymentOwner: false,
      },
      sessionId: options.session === false ? undefined : "session",
    },
  });
  return { client, query, member };
}
it.each([
  [{ disabled: true }, "NOT_FOUND"],
  [{ spaceId: "space-b" }, "FORBIDDEN"],
  [{ session: false }, "UNAUTHORIZED"],
  [{ consultant: true }, "FORBIDDEN"],
  [{ member: false }, "FORBIDDEN"],
  [{ guest: true }, "FORBIDDEN"],
] as const)(
  "rejects unavailable or unauthorized receipt access before queries: %j",
  async (options, code) => {
    const f = fixture(options);
    await expect(f.client.memoryReceipts.list({ path: "notes/fact.md" })).rejects.toMatchObject({
      code,
    });
    expect(f.query).not.toHaveBeenCalled();
  },
);
it("does not query membership or receipts when memory is unconfigured", async () => {
  const f = fixture({ disabled: true });
  await expect(f.client.memoryReceipts.list({ path: "notes/fact.md" })).rejects.toMatchObject({
    code: "NOT_FOUND",
  });
  expect(f.member).not.toHaveBeenCalled();
  expect(f.query).not.toHaveBeenCalled();
});
