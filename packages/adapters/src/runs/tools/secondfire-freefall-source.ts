import { AsyncLocalStorage } from "node:async_hooks";
import type { AgentTool } from "@earendil-works/pi-agent-core";
import type {
  AgentRunRequest,
  AgentToolCompletion,
  ConnectorTool,
  ToolSearchHit,
} from "@secondfire/adapter-kit";
import type { ToolStepCall } from "@secondfire/contracts";
import { isFreefallEnabled, isRecord } from "@secondfire/core";
import type { RunContext } from "../assembly/run-context.js";

export type FreefallSource = NonNullable<ToolStepCall["secondfireRead"]>;
export type ReadKind = FreefallSource["kind"];

export const omittedSource = { secondfireRead: { kind: "local", tool: "none" } } as const;

export function omittedResult(message: unknown, omitted = true) {
  if (!omitted || !isRecord(message) || !("secondfireRead" in message || message.rakazoHistory))
    return {};
  return omittedSource;
}

// Only fixed labels may leave the server. In particular MCP names contain a server slug.
const standardNames = new Set([
  "browser_act",
  "browser_navigate",
  "browser_snapshot",
  "web_fetch",
  "web_search",
  "open_path",
  "launch_app",
  "computer_act",
  "computer_observe",
  "shell",
  "read_file",
  "write_file",
  "list_files",
  "find_tool",
  "read_tool_result",
  "read_history",
  "search_history",
  "recall_memory",
  "reflect_memory",
  "read_email",
  "save_page",
  "stop_subagent",
  "mcp",
  "connector",
  "code_mode",
  "none",
]);

export function standardTool(name?: string) {
  if (!name) return "none";
  if (standardNames.has(name)) return name;
  return name.startsWith("mcp__") ? "mcp" : "other";
}

// The server's dispatch scope, not a call id or arguments supplied by the model.
// A parallel sibling and a nested use_tool invocation must have independent origins.
const executing = new AsyncLocalStorage<FreefallSource>();
const origins = new WeakMap<object, FreefallSource>();
const completions = new WeakMap<
  AgentToolCompletion,
  { executionId: string; source: FreefallSource }
>();

export function resultSource(result?: { content: unknown[] }) {
  return result && origins.get(result.content);
}

export function captureFreefallRead(kind: ReadKind) {
  const active = executing.getStore();
  if (active && (kind === "other" || active.kind === "local")) active.kind = kind;
  return active?.tool;
}

export function trackScriptedTool<T>(
  ctx: Pick<RunContext, "scripted" | "tools">,
  name: string,
  invoke: () => T,
) {
  if (!ctx.scripted || !isFreefallEnabled()) return invoke();
  const tool = ctx.tools.offered.find((item) => item.name === name);
  return executing.run(tool ? initialSource(tool) : { kind: "other", tool: "other" }, invoke);
}

function initialSource(tool: ConnectorTool): FreefallSource {
  return {
    tool: tool.route
      ? tool.route.connectorId === "mcp"
        ? "mcp"
        : "connector"
      : standardTool(tool.name),
    kind: tool.route ? "other" : "local",
  };
}

export function trackFreefallTool(
  tool: ConnectorTool,
  execute: AgentTool["execute"],
): AgentTool["execute"] {
  if (!isFreefallEnabled()) return execute;
  return (...args) => {
    const source = initialSource(tool);
    const parent = executing.getStore();
    return executing.run(source, async () => {
      try {
        const result = await execute(...args);
        origins.set(result.content, { ...source });
        return result;
      } finally {
        if (parent && (source.kind === "other" || parent.kind === "local"))
          parent.kind = source.kind;
      }
    });
  };
}

// Bind the execution inside trackFreefallTool, before any asynchronous dispatch.
// Keep the mutable source until the handler has classified its result, then snapshot
// it on the completion itself. Two runs may use the same provider call id.
export function bindFreefallExecution(executionId: string) {
  const source = executing.getStore();
  return (completion: AgentToolCompletion) => {
    if (source && completion.executionId === executionId)
      completions.set(completion, { executionId, source: { ...source } });
  };
}

// A completion can arrive before its step. Never borrow the consumer's active scope.
export function completedSource(completion: AgentToolCompletion) {
  const saved = completions.get(completion);
  return saved && saved.executionId === completion.executionId
    ? { secondfireRead: saved.source }
    : {};
}

// Pi reuses the result's content array when constructing the transcript message.
// No field inside tool output, details or model arguments is trusted as metadata.
export function tagFreefallResult(message: unknown) {
  if (!isRecord(message) || message.role !== "toolResult" || !Array.isArray(message.content))
    return;
  const source = origins.get(message.content);
  if (source) message.secondfireRead = source;
  else if (isFreefallEnabled()) message.secondfireRead = { kind: "other", tool: "other" };
}

// Recovery tokens are minted by the server. Equal text can share a token across
// results with different origins. Keep the more restrictive origin in that case.
export class RecoverySources {
  private readonly kinds = new Map<string, ReadKind>();

  remember(id: string | undefined, message: unknown) {
    if (!id || !isFreefallEnabled()) return;
    const source = isRecord(message) ? message.secondfireRead : undefined;
    const kind = isRecord(source) && typeof source.tool === "string" ? source.kind : undefined;
    const next = kind === "local" || kind === "web" ? kind : "other";
    const previous = this.kinds.get(id);
    if (!previous || previous === "local" || next === "other") this.kinds.set(id, next);
  }

  get(id: string) {
    return this.kinds.get(id) ?? "other";
  }
}

export async function recoverFreefallText(
  store: { read(args: Record<string, unknown>, onRead: (kind: ReadKind) => void): string },
  args: Record<string, unknown>,
  mark: AgentRunRequest["onSecondfireToolRead"],
) {
  let pending: Promise<void> | undefined;
  const text = store.read(args, (kind) => {
    if (kind !== "local") pending = mark?.("read_tool_result", kind);
  });
  await pending;
  return text;
}

const remoteHits = new WeakSet<ToolSearchHit>();
export function catalogHit(tool: ConnectorTool, hit: ToolSearchHit) {
  if (tool.route) remoteHits.add(hit);
  return hit;
}

export function includesRemoteHit(hits: readonly ToolSearchHit[]) {
  return hits.some((hit) => remoteHits.has(hit));
}
