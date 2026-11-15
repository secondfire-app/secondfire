import { createRouterClient } from "@orpc/server";
import { expect, it, vi } from "vitest";
import type { RouterDeps } from "./router.js";
import { createRouter } from "./router.js";

const actor = {
  userId: "alice",
  spaceId: "one",
  email: "alice@example.test",
  isDeploymentOwner: false,
};
function client(options: { anonymous?: boolean; session?: boolean; member?: boolean } = {}) {
  const read = vi.fn(async () => []);
  const member = vi.fn(async () => (options.member === false ? null : { userId: actor.userId }));
  const deps = {
    env: {},
    prisma: { spaceMember: { findUnique: member }, $queryRaw: read },
  } as unknown as RouterDeps;
  return {
    read,
    member,
    api: createRouterClient(createRouter(deps), {
      context: {
        actor: options.anonymous ? null : actor,
        sessionId: options.session === false ? undefined : "human-session",
      },
    }).awaySummary,
  };
}
it.each([{ anonymous: true }, { session: false }])(
  "requires a human session for both operations: %j",
  async (options) => {
    const { api, read, member } = client(options);
    await expect(api.get()).rejects.toMatchObject({ code: "UNAUTHORIZED" });
    await expect(api.acknowledge({ asOf: "2026-11-15T10:00:00Z" })).rejects.toMatchObject({
      code: "UNAUTHORIZED",
    });
    expect(read).not.toHaveBeenCalled();
    expect(member).not.toHaveBeenCalled();
  },
);
it("rejects a person outside the selected space before reading or writing", async () => {
  const { api, read } = client({ member: false });
  await expect(api.get()).rejects.toMatchObject({ code: "FORBIDDEN" });
  await expect(api.acknowledge({ asOf: "2026-11-15T10:00:00Z" })).rejects.toMatchObject({
    code: "FORBIDDEN",
  });
  expect(read).not.toHaveBeenCalled();
});
it("returns an empty personal summary to an authenticated member", async () => {
  const { api, member } = client();
  await expect(api.get()).resolves.toMatchObject({ rows: [] });
  await expect(api.acknowledge({ asOf: "2026-11-15T10:00:00Z" })).resolves.toMatchObject({
    rows: [],
  });
  expect(member).toHaveBeenCalledWith({
    where: { spaceId_userId: { spaceId: "one", userId: "alice" } },
    select: { userId: true },
  });
});

it("clamps an old first acknowledgement to the seven-day read window", async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-11-15T12:00:00Z"));
  try {
    const { api, read } = client();
    await api.acknowledge({ asOf: "2020-01-01T10:00:00Z" });
    const values = (read.mock.calls[0] as unknown as [{ values: unknown[] }])[0].values;
    expect(values).toContainEqual(new Date("2026-11-08T12:00:00Z"));
  } finally {
    vi.useRealTimers();
  }
});
