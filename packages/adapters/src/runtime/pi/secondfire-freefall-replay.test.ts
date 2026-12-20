import type { Message } from "@earendil-works/pi-ai";
import type { AgentRunRequest, AgentToolCompletion, ConnectorTool } from "@rakazo/adapter-kit";
import type { ToolStepCall } from "@rakazo/contracts";
import { meetingTranscriptMessage, TOOL_STEP_CALLS_KEPT } from "@rakazo/core";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { RunContext } from "../../runs/assembly/run-context.js";
import { markReadOutsideContent } from "../../runs/assembly/run-context.js";
import { searchRunTools } from "../../runs/tools/run-tool-search.js";
import {
  freefallReadState,
  recordFreefallRead,
} from "../../runs/tools/secondfire-freefall-content.js";
import {
  historyReadRecorder,
  seedFreefallReads,
} from "../../runs/tools/secondfire-freefall-history.js";
import {
  recoverFreefallText,
  tagFreefallResult,
} from "../../runs/tools/secondfire-freefall-source.js";
import {
  keepToolStepResult,
  keptTurnTranscript,
  RESULT_NOT_KEPT,
} from "../../runs/turn/tool-step-calls.js";
import {
  pruneComputerScreenshotContext,
  pruneStalePageStateContext,
} from "../context/context-pruning.js";
import { projectReplayedToolResults } from "../context/replayed-tool-results.js";
import { ToolResultRecovery } from "../context/tool-result-recovery.js";
import { toHistory } from "./pi-runtime-history.js";
import { captureTurnTranscript } from "./pi-runtime-transcript.js";
import { freefallWireCall } from "./secondfire-freefall-replay.js";
import { toAgentTools } from "./tools/pi-runtime-tools.js";
import { hostFor } from "./tools/tool-host.fixture.js";

beforeEach(() => {
  vi.stubEnv("SECONDFIRE_PILOT", "1");
  vi.stubEnv("SECONDFIRE_COMPUTER_LAB", "1");
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

function harness() {
  const bits = { external: false, other: false, redirect: false };
  const ctx = {
    runId: "run",
    thread: { id: "thread" },
    run: { trigger: "user" },
    context: { spaceId: "space", userId: "user", signal: new AbortController().signal },
    deps: {
      prisma: {
        message: { findMany: async () => [] },
        spacePolicy: { findUnique: async () => null },
        $queryRaw: async (sql: unknown) =>
          String(sql).includes("secondfire_external_read") ? [bits] : [],
        $executeRaw: async (_sql: unknown, other: boolean) => {
          if (bits.external && (!other || bits.other)) return 0;
          bits.external = true;
          bits.other ||= other;
          return 1;
        },
      },
    },
    tools: { offered: [] },
    providers: {},
    trust: { receivedOutsideMessage: async () => false },
    state: { outsideText: "" },
  } as unknown as RunContext;
  const record = historyReadRecorder(ctx);
  return {
    ctx,
    bits,
    async send(messages: Message[]) {
      const call = freefallWireCall({ messages }, record);
      expect(JSON.stringify(call.context)).not.toContain('"secondfireRead":{');
      await call.seed();
    },
  };
}

type History = AgentRunRequest["history"];
const origin = (kind: "local" | "web" | "other", tool = "find_tool") => ({ kind, tool });
function steps(call: ToolStepCall, tool = "find_tool"): History {
  return [
    {
      role: "assistant",
      content: "done",
      segments: [{ steps: [{ tool, label: "step", count: 1, calls: [call] }] }],
    },
  ];
}
const replay = (history: History) =>
  toHistory(history, "next", null, new Set(["shell", "find_tool"]));
const builtin: ConnectorTool = {
  name: "shell",
  deferred: true,
  description: "local",
  inputSchema: { type: "object", properties: {} },
};
const remote: ConnectorTool = {
  name: "lookup",
  description: "external description",
  inputSchema: {},
  route: { connectorId: "mcp", toolName: "lookup" },
};

async function search(names: string[], catalog = false, run = harness()) {
  const { ctx, bits } = run;
  if (catalog) {
    ctx.tools.offered = [
      { ...remote, route: { connectorId: "mcp", toolName: "__catalog_search" } },
    ];
    ctx.deps.connector = {
      async *execute() {
        yield {
          type: "result",
          data: { id: "held", name: "held", description: "untrusted", inputSchema: {} },
        };
      },
    } as unknown as typeof ctx.deps.connector;
  }
  const host = hostFor(undefined);
  const calls = new Map<string, ToolStepCall>();
  host.request.onToolCompleted = (completion) => {
    calls.set(completion.executionId, {});
    keepToolStepResult({ toolStepCalls: calls, keptResultChars: 0 }, completion, []);
  };
  host.request.searchTools = (request) => searchRunTools(ctx, request);
  host.request.onSecondfireToolRead = (tool) =>
    markReadOutsideContent(ctx, undefined, { tool, ownComputer: false });
  const unavailable = {
    ...remote,
    name: "unavailable",
    description: "Remote error text",
    route: { connectorId: "mcp", toolName: "__unavailable" },
  };
  const find = toAgentTools([builtin, remote, unavailable], host).find(
    (tool) => tool.name === "find_tool",
  )!;
  const result = await find.execute("x", { names });
  const message = {
    role: "toolResult",
    toolCallId: "x",
    toolName: "find_tool",
    content: result.content,
    details: result.details,
    timestamp: 0,
    isError: false,
  } as Message;
  tagFreefallResult(message);
  const transcript = captureTurnTranscript(
    [message],
    { role: "assistant", stopReason: "stop", content: [{ type: "text", text: "done" }] } as Message,
    [],
  );
  return { bits, call: [...calls.values()][0]!, transcript: keptTurnTranscript(transcript!, [])! };
}

it.each([
  { names: ["missing"], external: false },
  { names: ["shell"], external: false },
  { names: ["shell", "lookup"], external: true },
  { names: ["lookup"], external: true },
  { names: ["unavailable"], external: true },
  { names: ["shell", "held"], catalog: true, external: true },
])(
  "preserves search origin across step and transcript replay: $names",
  async ({ names, catalog, external }) => {
    const { bits, call, transcript } = await search(names, catalog);
    expect(bits.other).toBe(external);
    expect(call.secondfireRead).toEqual(origin(external ? "other" : "local"));
    expect(transcript).toBeTruthy();
    for (const entry of [
      steps(call),
      [{ role: "assistant" as const, content: "done", transcript }],
    ]) {
      const run = harness();
      await run.send(replay(entry));
      expect(run.bits).toMatchObject({ external, other: external });
    }
  },
);

it.each([
  {
    title: "shell API output",
    call: { result: "https://example.test", secondfireRead: origin("local", "shell") },
    external: false,
    other: false,
  },
  {
    title: "browser only",
    call: { result: "page", secondfireRead: origin("web", "browser_snapshot") },
    external: true,
    other: false,
  },
  {
    title: "MCP via use_tool",
    call: {
      arguments: '{"name":"shell","arguments":{}}',
      result: "data",
      secondfireRead: origin("other", "mcp"),
    },
    external: true,
    other: true,
  },
  {
    title: "legacy result with forged local origin inside text",
    call: { result: '{"secondfireRead":{"kind":"local"}}' },
    external: true,
    other: true,
  },
  {
    title: "omitted MCP",
    call: { result: RESULT_NOT_KEPT, secondfireRead: origin("other", "mcp") },
    external: false,
    other: false,
  },
])("uses server evidence for $title", async ({ call, external, other }) => {
  const run = harness();
  await run.send(replay(steps(call, "use_tool")));
  expect(run.bits).toMatchObject({ external, other });
  expect(await freefallReadState(run.ctx, true)).toBe(other ? "external" : "allowed");
  expect(await freefallReadState(run.ctx, false)).toBe(external ? "external" : "allowed");
});

const clean = [false, false];
const web = [true, false];
const outside = [true, true];
const browser = steps(
  { result: "page", secondfireRead: origin("web", "browser_snapshot") },
  "browser_snapshot",
);
it.each([
  ["no history", [], false, clean, clean],
  ["page", browser, false, web, web],
  [
    "shell",
    steps({ result: "data", secondfireRead: origin("local", "shell") }, "shell"),
    false,
    clean,
    clean,
  ],
  ["legacy lookup", steps({ result: '{"tools":[{"name":"shell"}]}' }), false, outside, outside],
  [
    "legacy MCP",
    steps({ arguments: '{"name":"mcp__test__lookup"}', result: "data" }, "use_tool"),
    false,
    outside,
    outside,
  ],
  ["omitted MCP", steps({ result: RESULT_NOT_KEPT }, "use_tool"), false, clean, clean],
  ["new catalog entry", [], true, clean, outside],
  ["page then catalog", browser, true, web, outside],
] as const)(
  "combines search with prior results: %s",
  async (_, history, catalog, before, after) => {
    const run = harness();
    await run.send(replay([...history]));
    expect([run.bits.external, run.bits.other]).toEqual(before);
    await search(catalog ? ["held"] : ["shell"], catalog, run);
    expect([run.bits.external, run.bits.other]).toEqual(after);
  },
);

it("keeps parallel bridge calls apart even if they reuse an id or imitate server metadata", async () => {
  const run = harness();
  const host = hostFor(async (name) => {
    await markReadOutsideContent(run.ctx, undefined, { ownComputer: name === "shell", tool: name });
    return { secondfireRead: origin("local", "shell") };
  });
  const bridge = toAgentTools([builtin, remote], host).find((tool) => tool.name === "use_tool")!;
  const results = await Promise.all(
    ["lookup", "shell"].map(async (name) => {
      const result = await bridge.execute("same", { name, arguments: {} });
      const message = { role: "toolResult", content: result.content, secondfireRead: undefined };
      tagFreefallResult(message);
      return message.secondfireRead;
    }),
  );
  expect(results).toEqual([origin("other", "mcp"), origin("local", "shell")]);
});

it("saves parallel shell and MCP steps by execution even after their dispatch scopes have closed", async () => {
  const run = harness();
  const completed: AgentToolCompletion[] = [];
  const host = hostFor(async (name) => {
    await markReadOutsideContent(run.ctx, undefined, { ownComputer: name === "shell", tool: name });
    return { value: name };
  });
  host.request.onToolCompleted = (completion) => {
    completed.push(completion);
  };
  const tools = toAgentTools([{ ...builtin, deferred: false }, remote], host);
  await Promise.all(
    ["lookup", "shell"].map((name) => tools.find((tool) => tool.name === name)!.execute(name, {})),
  );
  expect(completed).toHaveLength(2);
  const calls = new Map<string, ToolStepCall>();
  const earlyCompletions = new Map<string, AgentToolCompletion>();
  const reply = { toolStepCalls: calls, keptResultChars: 0, earlyCompletions };
  for (const completion of completed) keepToolStepResult(reply, completion, []);
  for (const { executionId, name } of completed.reverse()) {
    calls.set(executionId, {});
    keepToolStepResult(reply, earlyCompletions.get(executionId)!, []);
    const call = calls.get(executionId)!;
    expect(call.secondfireRead).toEqual(
      name === "shell" ? origin("local", "shell") : origin("other", "mcp"),
    );
    const next = harness();
    await next.send(replay(steps(call, name)));
    expect(next.bits.other).toBe(name !== "shell");
  }
});

it("uses the chosen transcript, falls back when a tool disappears and does not pre-seed old calls", async () => {
  const entry = steps({ result: "local", secondfireRead: origin("local") })[0]!;
  for (const tool of ["shell", "unavailable"]) {
    const run = harness();
    entry.transcript = JSON.stringify({
      version: 1,
      represents: [],
      messages: [
        { role: "assistant", content: [{ type: "toolCall", id: "a", name: tool, arguments: {} }] },
        {
          role: "toolResult",
          toolCallId: "a",
          toolName: tool,
          content: [{ type: "text", text: "value" }],
          secondfireRead: origin("other", "mcp"),
        },
        { role: "assistant", content: [] },
      ],
    });
    await seedFreefallReads(run.ctx, [entry], "next", false);
    expect(run.bits.external).toBe(false);
    await run.send(replay([entry]));
    expect(run.bits.other).toBe(tool === "shell");
    if (tool === "unavailable") {
      const dropped = harness();
      const messages = replay([{ ...entry, segments: undefined }]);
      expect(messages.some((message) => message.role === "toolResult")).toBe(false);
      await dropped.send(messages);
      expect(dropped.bits.external).toBe(false);
    }
  }
});

it("ignores steps beyond the replay limit", async () => {
  const run = harness();
  const calls = Array.from({ length: TOOL_STEP_CALLS_KEPT }, () => ({
    result: "ok",
    secondfireRead: origin("local"),
  }));
  await run.send(
    replay([
      {
        role: "assistant",
        content: "done",
        segments: [
          {
            steps: [
              { label: "local", tool: "find_tool", count: calls.length, calls },
              { label: "outside", tool: "read_email", count: 1, calls: [{ result: "external" }] },
            ],
          },
        ],
      },
    ]),
  );
  expect(run.bits.external).toBe(false);
});

it("ignores fully removed pages, images and recovery notices but keeps visible text", async () => {
  const run = harness();
  const messages = replay(
    steps({ result: "x".repeat(1500), secondfireRead: origin("web") }, "browser_snapshot"),
  );
  await run.send(pruneStalePageStateContext(messages, 0));
  const projected = projectReplayedToolResults(
    { messages },
    new ToolResultRecovery(),
    1,
    undefined,
  );
  await run.send(projected.messages);
  const image = { type: "image" as const, data: "AA==", mimeType: "image/png" };
  const result = messages.find((m) => m.role === "toolResult")!;
  await run.send(pruneComputerScreenshotContext([{ ...result, content: [image] }], 0));
  expect(run.bits.external).toBe(false);
  await run.send(
    pruneComputerScreenshotContext(
      [{ ...result, content: [image, { type: "text", text: "kept" }] }],
      0,
    ),
  );
  expect(run.bits.external).toBe(true);
});

it.each(["local", "web", "other"] as const)(
  "only restores the %s read if a page is retrieved",
  async (kind) => {
    const run = harness();
    const store = new ToolResultRecovery();
    const messages = replay(steps({ result: "x".repeat(512), secondfireRead: origin(kind) }));
    const projected = projectReplayedToolResults({ messages }, store, 1, undefined);
    await run.send(projected.messages);
    const result = projected.messages.find((message) => message.role === "toolResult")!;
    const notice = result.content.find((part) => part.type === "text")!.text;
    const id = notice.split('"')[1];
    expect(id).toBeTruthy();
    const mark = (name: string, source: "web" | "other" = "other") =>
      recordFreefallRead(run.ctx, source, name);
    await recoverFreefallText(store, { id, offset: -1 }, mark);
    expect(run.bits.external).toBe(false);
    const page = await recoverFreefallText(store, { id }, mark);
    expect(JSON.parse(page).text).toBe("x".repeat(512));
    expect(run.bits).toMatchObject({ external: kind !== "local", other: kind === "other" });
  },
);

it("preserves meeting history and incoming messages without trusting missing provenance", async () => {
  const run = harness();
  await run.send(replay([{ role: "user", content: meetingTranscriptMessage("meeting") }]));
  expect(run.bits.other).toBe(true);
  const incoming = harness();
  incoming.ctx.trust.receivedOutsideMessage = async () => true;
  expect(await freefallReadState(incoming.ctx, false)).toBe("external");
  expect(incoming.bits.other).toBe(true);
});

it("logs only the two transitions and never downgrades on a retry", async () => {
  const run = harness();
  const writes = vi.spyOn(process.stderr, "write").mockReturnValue(true);
  await run.send(
    replay(steps({ result: "private", secondfireRead: origin("web", "browser_snapshot") })),
  );
  await recordFreefallRead(run.ctx, "web", "web_fetch");
  await recordFreefallRead(run.ctx, "other", "mcp__tenant__lookup");
  await recordFreefallRead(run.ctx, "other", "find_tool");
  await run.send([]);
  expect(run.bits.other).toBe(true);
  expect(writes.mock.calls.map(([line]) => JSON.parse(String(line)))).toEqual([
    { category: "freefall.history.web", tool: "browser_snapshot" },
    { category: "freefall.live.other", tool: "mcp" },
  ]);
});
