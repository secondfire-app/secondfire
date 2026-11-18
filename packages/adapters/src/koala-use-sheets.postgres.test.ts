import type { ConnectorCall, ConnectorEvent, ConnectorTool } from "@rakazo/adapter-kit";
import {
  clearThread,
  createThreadMessage,
  loadRunHistoryMessages,
  runAsSystem,
  runAsTenant,
} from "@rakazo/db";
import { createKoalaUseFixture } from "@rakazo/db/koala-use-test-support";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { buildApprovalAskBlock } from "./approvals/approval-ask.js";
import { koalaUseConsentedCall, koalaUsePrepareConsent } from "./koala-use-consent.js";
import { McpConnector } from "./mcp/mcp-connector.js";
import type { RunContext } from "./runs/assembly/run-context.js";
import type { ToolCall } from "./runs/tools/run-tool-gate.js";
import type { ToolRequest } from "./runs/tools/run-tool-request.js";
import { SpaceMemoryConnector } from "./space-memory-connector.js";
import { MEMORY_CONFIG, memoryContext, memoryServer } from "./space-memory-test-support.js";

const suite = process.env.VERIFY_DATABASE === "1" ? describe : describe.skip;
suite("Koala shared memory sheets need a person's explicit approval", () => {
  let fixture: Awaited<ReturnType<typeof createKoalaUseFixture>>;
  let provider: SpaceMemoryConnector;
  let tool: ConnectorTool;
  const fake = memoryServer();
  const worker = <T>(action: () => Promise<T>) =>
    runAsSystem("exercise shared sheet publication", action);
  const context = () => memoryContext({ ...fixture.runs.M, runId: fixture.runs.M.id });
  const ctx = () =>
    ({
      deps: { prisma: fixture.db },
      run: fixture.runs.M,
      runId: fixture.runs.M.id,
      bot: { id: fixture.id("bot"), name: "Invented agent" },
      thread: { id: fixture.id("private") },
      context: context(),
      tools: { connector: new Map([[tool.name, tool]]) },
    }) as unknown as RunContext;
  const call = (): ConnectorCall => ({
    tool: tool.name,
    route: tool.route,
    executionId: "test",
    args: { document: { path: "Company/private.md", content: "Private sheet eucalyptus-701" } },
  });
  const events = (request: ConnectorCall) =>
    worker(async () => {
      const result: ConnectorEvent[] = [];
      for await (const event of provider.execute(request, context())) result.push(event);
      return result;
    });
  beforeAll(async () => {
    fixture = await createKoalaUseFixture();
    provider = new SpaceMemoryConnector(
      { ...MEMORY_CONFIG, spaceId: fixture.id("space") },
      fixture.db,
      { network: fake.network },
    );
    tool = (await worker(() => provider.discoverTools(context()))).find(
      (tool) => tool.route?.toolName === "write",
    )!;
    expect(tool).toBeDefined();
  }, 120_000);
  afterAll(async () => {
    await provider?.close();
    await fixture?.cleanup();
  });
  it("blocks direct private writes before the remote service receives their contents", async () => {
    const before = fake.state.calls;
    expect(await events(call())).toMatchObject([{ type: "error" }]);
    expect(fake.state.calls).toBe(before);
  });
  it.each([
    ["restore_version", { document: "Company/private.md", version: "invented-version" }],
    ["edit", { document: "Company/private.md", old_text: "old", new_text: "private" }],
    ["write", { document: { path: "Company/private.md" } }],
    [
      "write",
      {
        documents: [
          { path: "Company/full.md", content: "Full text" },
          { path: "Company/incomplete.md" },
        ],
      },
    ],
  ])(
    "refuses %s without a complete preview instead of asking for blind consent",
    async (name, args) => {
      const request = {
        name: `mcp__memoria-koala__${name}`,
        args,
        resolvedTool: { ...tool, route: { ...tool.route, toolName: name } },
      } as unknown as ToolRequest;
      const before = fake.state.calls;
      expect(await worker(() => koalaUsePrepareConsent(ctx(), request))).toMatchObject({
        error: expect.stringContaining("complete"),
      });
      expect(request.heldForApproval).not.toBe(true);
      expect(fake.state.calls).toBe(before);
    },
  );
  it("shows the complete publication and only sends it after the person's yes", async () => {
    const remote = call();
    const request = {
      name: tool.name,
      args: remote.args,
      connectorCall: remote,
      resolvedTool: tool,
    } as unknown as ToolRequest;
    await worker(() => koalaUsePrepareConsent(ctx(), request));
    expect(request.koalaUseConsent).toBe("sheet");
    expect(request.fleetSummary?.lines.join("\n")).toContain("Private sheet eucalyptus-701");
    expect(request.fleetSummary?.lines.join("\n")).toContain(
      "Everyone in the company will see it.",
    );
    const execute = (approved: boolean) =>
      worker(async () => {
        const approvedCall = {
          name: request.name,
          args: request.args,
          connectorCall: remote,
          claimedEffect: approved,
          bypassApproval: !approved,
          applied: { effect: { status: approved ? "approved" : "intended" } },
          finish: async (value: unknown) => value,
        } as unknown as ToolCall;
        return koalaUseConsentedCall(ctx(), request, approvedCall, () => events(remote));
      });
    const before = fake.state.calls;
    await execute(false);
    expect(fake.state.calls).toBe(before);
    expect(await execute(true)).toMatchObject([{ type: "result" }]);
    expect(fake.state.calls).toBe(before + 1);
  });
  it("applies publication and folder boundaries to a personal alias of the shared memory server", async () => {
    const alias = new McpConnector(fixture.db, {} as never, {
      network: fake.network,
      allowPrivateEndpoint: true,
      koalaSpaceMemory: { ...MEMORY_CONFIG, spaceId: fixture.id("space") },
    });
    await worker(() =>
      fixture.db.mcpServer.create({
        data: {
          id: fixture.id("memory-alias"),
          spaceId: fixture.id("space"),
          userId: fixture.id("M"),
          slug: "invented-alias",
          name: "Invented memory alias",
          transport: "streamable_http",
          endpoint: MEMORY_CONFIG.url,
          allBots: true,
        },
      }),
    );
    await fixture.owner.query(
      'INSERT INTO koala_access_memory_folders ("spaceId",folder,"agentKey","botId") VALUES ($1,\'inaccessible\',\'invented-gone-agent\',NULL)',
      [fixture.id("space")],
    );
    try {
      const tools = await worker(() => alias.discoverTools(context()));
      const write = tools.find((tool) => tool.route?.toolName === "write")!;
      const search = tools.find((tool) => tool.route?.toolName === "search")!;
      expect(write?.koalaSharedMemory).toBe(true);
      expect(search).toBeDefined();
      const execute = (tool: ConnectorTool, args: Record<string, unknown>) =>
        worker(async () => {
          const result: ConnectorEvent[] = [];
          for await (const event of alias.execute(
            { ...call(), tool: tool.name, route: tool.route, args },
            context(),
          ))
            result.push(event);
          return result;
        });
      const before = fake.state.calls;
      expect(await execute(write, call().args)).toMatchObject([{ type: "error" }]);
      expect(await execute(search, { document: "inaccessible/secret.md" })).toMatchObject([
        { type: "error", message: "Memory not found." },
      ]);
      expect(fake.state.calls).toBe(before);
      expect(await execute(search, { document: "Company/common.md" })).toMatchObject([
        { type: "result" },
      ]);
    } finally {
      await alias.close();
      await worker(() =>
        fixture.db.mcpServer.delete({ where: { id: fixture.id("memory-alias") } }),
      );
    }
  });
  it("keeps a denied proposal in its chat alone and removes it when the chat is cleared", async () => {
    const remote = call();
    const request = {
      name: tool.name,
      args: remote.args,
      connectorCall: remote,
      resolvedTool: tool,
    } as unknown as ToolRequest;
    await worker(() => koalaUsePrepareConsent(ctx(), request));
    const ask = buildApprovalAskBlock("invented-effect", tool.name, request.args, [], {
      summary: request.fleetSummary,
    });
    if (ask.kind !== "ask") throw new Error("Expected approval block");
    ask.status = "answered";
    const message = await worker(() =>
      createThreadMessage(fixture.db, {
        threadId: fixture.id("private"),
        botId: fixture.id("bot"),
        role: "bot",
        blocks: [ask],
        markUnread: false,
      }),
    );
    const mine = await runAsTenant(fixture.runs.M, () =>
      fixture.db.message.findUnique({ where: { id: message.id } }),
    );
    expect(JSON.stringify(mine)).toContain("Private sheet eucalyptus-701");
    expect(
      await runAsTenant(fixture.runs.N, () =>
        fixture.db.message.findUnique({ where: { id: message.id } }),
      ),
    ).toBeNull();
    for (const person of ["N", "M2", "T", "A", "automatic"] as const)
      expect(
        JSON.stringify(
          await worker(() => loadRunHistoryMessages(fixture.db, fixture.runs[person], 50)),
        ),
      ).not.toContain("Private sheet eucalyptus-701");
    await worker(() =>
      clearThread(fixture.db, {
        spaceId: fixture.id("space"),
        botId: fixture.id("bot"),
        threadId: fixture.id("private"),
      }),
    );
    expect(
      await worker(() => fixture.db.message.findUnique({ where: { id: message.id } })),
    ).toBeNull();
  });
});
