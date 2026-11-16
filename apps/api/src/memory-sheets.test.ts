import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createRouterClient } from "@orpc/server";
import { GUEST_ROLE } from "@rakazo/db";
import { withKoalaFullAccessFixture } from "@rakazo/db/koala-access-test-support";
import { getLogger } from "@rakazo/logging";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { loadEnv } from "./env.js";
import type { RouterDeps } from "./router.js";
import { createRouter } from "./router.js";
import { meDto } from "./routes/shared.js";

vi.mock("@rakazo/adapters", async () => ({
  ...(await vi.importActual<typeof import("@rakazo/adapters")>("@rakazo/adapters")),
  resolveMemberMainModel: vi.fn(async () => null),
}));
let root: string;
beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), "koala-memory-api-"));
});
afterEach(async () => {
  vi.restoreAllMocks();
  await rm(root, { recursive: true, force: true });
});
const actor = {
  userId: "person",
  spaceId: "space",
  email: "person@example.test",
  isDeploymentOwner: false,
};
function client(
  options: {
    configured?: boolean;
    member?: boolean;
    role?: string;
    organizationRole?: string;
    sessionId?: string | null;
    spaceId?: string;
    anonymous?: boolean;
  } = {},
) {
  const member = vi.fn(async () =>
    options.member === false
      ? null
      : {
          userId: "person",
          role: options.role ?? "member",
          member: { role: options.organizationRole ?? "member" },
        },
  );
  const bots = vi.fn(async () => [{ id: "legal", name: "LEGALE", color: "#2A92FE" }]);
  const deps = {
    env:
      options.configured === false ? {} : { memorySheets: { directory: root, spaceId: "space" } },
    prisma: {
      deploymentSettings: { findUnique: vi.fn(async () => null) },
      spaceMember: { findUnique: member },
      bot: { findMany: bots },
      user: {
        findUnique: async () => ({ id: "person", name: "Marta Bianchi" }),
        findUniqueOrThrow: async () => ({ name: "Marta Bianchi" }),
      },
      memoryReceipt: { createMany: async () => ({ count: 1 }) },
    },
  } as unknown as RouterDeps;
  withKoalaFullAccessFixture(deps.prisma);
  return {
    deps,
    member,
    bots,
    api: createRouterClient(createRouter(deps), {
      context: {
        actor: options.anonymous ? null : { ...actor, spaceId: options.spaceId ?? "space" },
        sessionId: options.sessionId === null ? undefined : "session",
      },
    }).memorySheets,
  };
}
it("disables the feature when either environment variable is absent", () => {
  const base = { DATABASE_URL: "postgres://test:test@localhost/test", NODE_ENV: "test" };
  for (const extra of [{}, { KOALA_MEMORY_DIR: root }, { KOALA_MEMORY_SPACE_ID: "space" }])
    expect(loadEnv({ ...base, ...extra }).memorySheets).toBeUndefined();
  expect(
    loadEnv({ ...base, KOALA_MEMORY_DIR: root, KOALA_MEMORY_SPACE_ID: "space" }).memorySheets,
  ).toEqual({ directory: root, spaceId: "space" });
  expect(() =>
    loadEnv({ ...base, KOALA_MEMORY_DIR: "relative", KOALA_MEMORY_SPACE_ID: "space" }),
  ).toThrow("KOALA_MEMORY_DIR");
  expect(() =>
    loadEnv({ ...base, KOALA_MEMORY_DIR: root, KOALA_MEMORY_SPACE_ID: "bad space" }),
  ).toThrow("KOALA_MEMORY_SPACE_ID");
});
it("returns not found on every disabled operation, before session checks", async () => {
  const { api, member } = client({ configured: false, anonymous: true });
  for (const request of [
    () => api.status(),
    () => api.list({}),
    () => api.read({ path: "a.md" }),
    () => api.write({ path: "a.md", content: "x", expectedRevision: null }),
  ])
    await expect(request()).rejects.toMatchObject({ code: "NOT_FOUND" });
  expect(member).not.toHaveBeenCalled();
});
it.each([{ anonymous: true }, { sessionId: null }])(
  "requires a human session, including for agent-like contexts: %j",
  async (options) => {
    const { api, member } = client(options);
    await expect(api.list({})).rejects.toMatchObject({ code: "UNAUTHORIZED" });
    expect(member).not.toHaveBeenCalled();
  },
);
it.each([{ member: false }, { spaceId: "other" }])(
  "rejects nonmembers on every operation: %j",
  async (options) => {
    const { api } = client(options);
    for (const request of [
      () => api.status(),
      () => api.list({}),
      () => api.read({ path: "a.md" }),
      () => api.write({ path: "a.md", content: "x", expectedRevision: null }),
    ])
      await expect(request()).rejects.toMatchObject({ code: "FORBIDDEN" });
  },
);
it("uses only the current space's agent colors and adds the person's provenance on create", async () => {
  const { api, bots, member } = client();
  await expect(api.status()).resolves.toEqual({ enabled: true });
  const sheet = await api.write({
    path: "legale/primo.md",
    content: "# Primo\n\nDescrizione",
    expectedRevision: null,
  });
  expect(sheet).toMatchObject({
    color: "#2A92FE",
    saidBy: "Marta Bianchi",
    saidAt: new Date().toISOString().slice(0, 10),
  });
  expect(sheet.content).toMatch(/^Detto da: Marta Bianchi\nQuando: \d{4}-\d{2}-\d{2}\n/);
  const other = await api.write({
    path: "ignoto/note.md",
    content: "# Note",
    expectedRevision: null,
  });
  expect(other.color).toBe("#8A8A8A");
  expect(bots).toHaveBeenCalledWith(expect.objectContaining({ where: { spaceId: "space" } }));
  expect(member).toHaveBeenCalledWith({
    where: { spaceId_userId: { spaceId: "space", userId: "person" } },
    select: { role: true, member: { select: { role: true } } },
  });
});

it.each([{ role: GUEST_ROLE }, { organizationRole: GUEST_ROLE }])(
  "rejects guests on every memory operation: %j",
  async (options) => {
    const { api } = client(options);
    for (const request of [
      () => api.status(),
      () => api.list({}),
      () => api.read({ path: "a.md" }),
      () => api.write({ path: "a.md", content: "x", expectedRevision: null }),
    ])
      await expect(request()).rejects.toMatchObject({ code: "FORBIDDEN" });
  },
);
it.each([
  [{}, true],
  [{ role: GUEST_ROLE }, undefined],
  [{ organizationRole: GUEST_ROLE }, undefined],
  [{ member: false }, undefined],
  [{ configured: false }, undefined],
] as const)(
  "exposes memory in bootstrap only to eligible members: %j",
  async (options, enabled) => {
    const { deps, member } = client(options);
    const me = await meDto(deps, actor);
    expect(me.memorySheetsEnabled).toBe(enabled);
    if ("configured" in options && !options.configured) expect(member).not.toHaveBeenCalled();
  },
);
it("validates the root at startup and warns about incomplete configuration", async () => {
  const base = {
    DATABASE_URL: "postgres://test:test@localhost/test",
    NODE_ENV: "test",
    KOALA_MEMORY_SPACE_ID: "space",
  };
  await writeFile(join(root, "file"), "inventato");
  for (const directory of [join(root, "missing"), join(root, "file"), join(root, "file/child")])
    expect(() => loadEnv({ ...base, KOALA_MEMORY_DIR: directory })).toThrow(
      /KOALA_MEMORY_DIR.*directory/,
    );
  const warn = vi.spyOn(getLogger(), "warn").mockImplementation(() => {});
  loadEnv(base);
  loadEnv({ ...base, KOALA_MEMORY_SPACE_ID: undefined, KOALA_MEMORY_DIR: root });
  expect(warn).toHaveBeenCalledTimes(2);
  expect(warn.mock.calls.flat().join(" ")).toContain("KOALA_MEMORY");
});

it("returns the matching agent name and capitalizes unmatched folders on write, read and list", async () => {
  const { api, bots } = client();
  bots.mockResolvedValue([{ id: "admin-agent", name: "Amministrazione", color: "#00C972" }]);
  for (const [path, agentName] of [
    ["amministrazione/lezioni.md", "Amministrazione"],
    ["archivio/note.md", "Archivio"],
    ["radice.md", ""],
  ]) {
    const created = await api.write({
      path: path!,
      content: "# Inventato",
      expectedRevision: null,
    });
    expect(created).toMatchObject({ agentName });
    expect(await api.read({ path: path! })).toMatchObject({ agentName });
    expect((await api.list({})).sheets.find((sheet) => sheet.path === path)).toMatchObject({
      agentName,
    });
  }
});
