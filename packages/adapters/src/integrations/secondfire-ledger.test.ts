import type { AdapterContext, ConnectorCall } from "@secondfire/adapter-kit";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { InstalledConnectorProvider, prepareApiInstall } from "./installed-connectors.js";
import { bindLedger } from "./secondfire-ledger.js";

const owner = { spaceId: "space", userId: "owner" };
const context: AdapterContext = {
  ...owner,
  botId: "bot",
  threadId: "private",
  runId: "run",
  operationId: "operation",
  traceId: "trace",
  signal: new AbortController().signal,
};
const source = "https://localhost/books";
const ledger = {
  consent: "read-only-ledger-v1",
  company: "DEMO",
  revision: "one",
  operations: ["due", "journal"],
  botId: "bot",
};
const identity = { company: "DEMO", revision: "one", scope: "read-only" };
const dates = { from: "2026-01-01", to: "2026-01-31" };
const row = { reference: "line-1", date: dates.from, amountMinor: 100, currency: "EUR" };
const data = { ...identity, operation: "due", rows: [row], complete: true };

beforeEach(() => {
  vi.stubEnv("SECONDFIRE_PILOT", "1");
  vi.stubEnv("SECONDFIRE_COMPUTER_LAB", "1");
  vi.stubEnv("SECONDFIRE_FREEFALL_BOTS", JSON.stringify([{ spaceId: "space", botId: "bot" }]));
});
afterEach(() => {
  vi.unstubAllEnvs();
});

function fixture(operations = ledger.operations) {
  const config = { ledger: { ...ledger, operations } };
  const install = {
    ...owner,
    id: "install",
    name: "Books",
    kind: "api",
    source,
    secretId: "secret",
    config: bindLedger(owner, source, "secret", config),
  };
  const policy = { allowCustomApis: true, allowPermanentApprovals: true, allowPersonalMcp: true };
  const run = {
    trigger: "user",
    sourceMessage: { role: "user", authorUserId: "owner" },
    thread: { groupId: null as string | null, externalConversationId: null as string | null },
  };
  const db = {
    spacePolicy: { findUnique: async () => null },
    space: { findUniqueOrThrow: async () => ({ organization: policy }) },
    bot: { findFirst: async () => ({ id: "bot" }) },
    capabilityInstall: {
      findMany: async () => [install],
      findFirst: vi.fn(async (): Promise<typeof install | null> => install),
    },
    secret: { findFirst: vi.fn(async () => ({ id: "secret", ciphertext: "sealed" })) },
    run: { findFirst: vi.fn(async () => run) },
    message: { findFirst: vi.fn(async (): Promise<{ id: string } | null> => null) },
  };
  const fetch = vi.fn(async (_url: URL, _init?: RequestInit) => Response.json(data));
  const remote = { fetch: fetch as unknown as typeof globalThis.fetch };
  const provider = new InstalledConnectorProvider(
    db as never,
    { load: async () => "fixture-only" } as never,
    remote,
    true,
  );
  const setup = {
    source,
    credential: "fixture-only",
    config,
    remote,
    allowPrivateEndpoint: true,
    ledgerOwner: { actor: owner, prisma: db as never },
  };
  async function execute(
    args: Record<string, unknown>,
    op = "due",
    ctx = context,
    overrides: Partial<ConnectorCall> = {},
  ) {
    const route = {
      connectorId: "installed",
      resourceId: "install",
      resourceRevision: install.config.grant,
      toolName: op,
    };
    const events = provider.execute(
      { tool: "ledger_read_due", args, route, executionId: "execution", ...overrides },
      ctx,
    );
    return (await events[Symbol.asyncIterator]().next()).value;
  }
  return { execute, db, install, run, policy, fetch, provider, setup };
}

it("checks read-only rights at installation and exposes only the granted operations", async () => {
  const { fetch, setup, provider, execute } = fixture(["due"]);
  fetch.mockResolvedValueOnce(Response.json({ ...identity, operations: ["due"] }));
  expect(await prepareApiInstall(setup)).toMatchObject({ operationCount: 1, config: setup.config });
  const tools = await provider.discoverTools(context);
  expect(tools).toMatchObject([{ name: "ledger_read_due", readOnly: true }]);
  expect(await execute(dates, "due", context, { route: tools[0]?.route })).toEqual({
    type: "result",
    data: { rows: [row] },
  });
  expect(await execute({ ...dates, expected: [] }, "journal")).toMatchObject({ type: "error" });
  expect(fetch).toHaveBeenCalledTimes(2);
  expect(fetch.mock.calls[0]?.[0].searchParams.get("operation")).toBe("describe");
});

it("refuses unverified consent, missing credentials, writes, company mismatch and unsupported operations", async () => {
  const { fetch, setup } = fixture();
  for (const bad of [
    { credential: "" },
    { ledgerOwner: undefined },
    { source: "http://localhost/books" },
    { config: { ledger: { ...ledger, consent: "older" } } },
    { config: { ledger, operations: [] } },
  ]) {
    await expect(prepareApiInstall({ ...setup, ...bad })).rejects.toThrow();
  }
  expect(fetch).not.toHaveBeenCalled();
  for (const bad of [
    { scope: "write" },
    { company: "OTHER" },
    { operations: ["due"] },
    { revision: "two" },
  ]) {
    fetch.mockResolvedValueOnce(
      Response.json({ ...identity, operations: ledger.operations, ...bad }),
    );
    await expect(prepareApiInstall(setup)).rejects.toThrow();
  }
});

it("sends a bounded GET and compares locally without sending expected entries or returning matches", async () => {
  const { execute, fetch } = fixture();
  const changed = { ...row, reference: "line-2" };
  const missing = { ...row, reference: "line-3" };
  fetch.mockResolvedValueOnce(
    Response.json({ ...data, operation: "journal", rows: [row, changed] }),
  );
  const wanted = { ...changed, amountMinor: -10 };
  const result = await execute({ ...dates, expected: [row, wanted, missing] }, "journal");
  expect(result).toEqual({
    type: "result",
    data: {
      checked: 2,
      differences: [
        { reference: changed.reference, actual: changed, expected: wanted },
        { reference: missing.reference, actual: null, expected: missing },
      ],
    },
  });
  const [url, init] = fetch.mock.calls[0]!;
  expect(Object.fromEntries(url.searchParams)).toEqual({
    ...dates,
    company: "DEMO",
    revision: "one",
    operation: "journal",
    limit: "100",
  });
  expect(init?.method).toBe("GET");
  expect(init?.body).toBeUndefined();
});

it("rejects malformed or oversized inputs and attempts to choose a target or extra fields", async () => {
  const { execute, fetch, db } = fixture();
  for (const bad of [
    { to: "2026-02-01" },
    { from: "2026-02-30" },
    { from: "2026-02-01" },
    { company: "OTHER" },
    { method: "POST" },
    { url: source },
    { fields: ["notes"] },
    { limit: 101 },
    { credential: "value" },
  ]) {
    expect(await execute({ ...dates, ...bad })).toMatchObject({ type: "error" });
  }
  for (const expected of [
    [row, row],
    [{ ...row, date: "2025-12-31" }],
    Array.from({ length: 101 }, (_, i) => ({ ...row, reference: String(i) })),
  ]) {
    expect(await execute({ ...dates, expected }, "journal")).toMatchObject({ type: "error" });
  }
  expect(await execute(dates, "write")).toMatchObject({ type: "error" });
  expect(fetch).not.toHaveBeenCalled();
  expect(db.secret.findFirst).not.toHaveBeenCalled();
});

it("accepts exactly 100 rows and fails closed on partial, stale, unselected or ambiguous data", async () => {
  const { execute, fetch } = fixture();
  const rows = Array.from({ length: 100 }, (_, i) => ({ ...row, reference: String(i) }));
  fetch.mockResolvedValueOnce(Response.json({ ...data, rows }));
  expect((await execute(dates)).data.rows).toHaveLength(100);
  for (const bad of [
    { rows: [...rows, row] },
    { rows: [{ ...row, date: "2025-12-31" }] },
    { rows: [row, row] },
    { rows: [{ ...row, note: "private" }] },
    { complete: false },
    { company: "OTHER" },
    { scope: "write" },
    { operation: "journal" },
    { revision: "two" },
  ]) {
    fetch.mockResolvedValueOnce(Response.json({ ...data, ...bad }));
    expect(await execute(dates)).toMatchObject({ type: "error" });
  }
  fetch.mockResolvedValueOnce(new Response("private", { status: 403 }));
  const failure = await execute(dates);
  expect(failure.type).toBe("error");
  expect(failure.message).not.toContain("private");
  fetch.mockResolvedValueOnce(Response.redirect("https://example.invalid"));
  expect(await execute(dates)).toMatchObject({ type: "error" });
  expect(fetch).toHaveBeenCalledTimes(12);
});

it("rechecks the initiating person, job, private thread, organization and revocation before loading credentials", async () => {
  const { execute, db, run, policy, fetch } = fixture();
  async function denied(ctx = context) {
    expect(await execute(dates, "due", ctx)).toMatchObject({ type: "error" });
  }
  for (const wrong of [
    { userId: "other" },
    { botId: "other" },
    { spaceId: "other" },
    { privateMemberUserId: "other" },
    { runId: undefined },
  ])
    await denied({ ...context, ...wrong });
  for (const trigger of ["routine", "call_end", "watch"]) {
    run.trigger = trigger;
    await denied();
  }
  run.trigger = "follow_up";
  run.sourceMessage.authorUserId = "other";
  await denied();
  run.sourceMessage.authorUserId = "owner";
  run.thread.groupId = "group";
  await denied();
  run.thread.groupId = null;
  run.thread.externalConversationId = "channel";
  await denied();
  run.thread.externalConversationId = null;
  db.message.findFirst.mockResolvedValueOnce({ id: "channel" });
  await denied();
  policy.allowPermanentApprovals = false;
  await denied();
  policy.allowPermanentApprovals = true;
  db.capabilityInstall.findFirst.mockResolvedValueOnce(null);
  await denied();
  expect(fetch).not.toHaveBeenCalled();
  expect(db.secret.findFirst).not.toHaveBeenCalled();
  expect((await execute(dates)).type).toBe("result");
});

it("requires fresh consent when the endpoint, credential, definition or routed connection changes", async () => {
  const { execute, install, fetch, provider } = fixture();
  const [tool] = await provider.discoverTools(context);
  for (const change of [
    { source: `${source}/changed` },
    { secretId: "changed" },
    { config: { ...install.config, ledger: { ...ledger, revision: "two" } } },
  ]) {
    const before = { ...install };
    Object.assign(install, change);
    expect(await execute(dates)).toMatchObject({ type: "error" });
    Object.assign(install, before);
  }
  install.secretId = "new";
  install.config = bindLedger(owner, source, "new", { ledger });
  expect(await execute(dates, "due", context, { route: tool?.route })).toMatchObject({
    type: "error",
  });
  expect(await execute(dates, "due", context, { connectionId: "other" })).toMatchObject({
    type: "error",
  });
  expect(fetch).not.toHaveBeenCalled();
});
