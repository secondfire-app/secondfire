import { AsyncLocalStorage } from "node:async_hooks";
import { createHash } from "node:crypto";
import type { AdapterContext, ConnectorCall, ConnectorTool } from "@rakazo/adapter-kit";
import type { PrismaClient } from "@rakazo/db";
import {
  koalaMemoryWriterEnabled,
  koalaUseNarrowAudience,
  koalaUseOrigin,
  MEMORY_RECEIPT_WRITE_TOOLS,
} from "@rakazo/db";
import type { RunContext } from "./runs/assembly/run-context.js";
import type { ToolCall } from "./runs/tools/run-tool-gate.js";
import type { ToolRequest } from "./runs/tools/run-tool-request.js";
import type { SpaceMemoryConfig } from "./space-memory-config.js";
import { normalizeMemoryEndpoint } from "./space-memory-config.js";

const approval = new AsyncLocalStorage<{ runId: string; digest: string }>();
const READ_TOOLS = new Set([
  "read",
  "search",
  "list",
  "list_documents",
  "list_versions",
  "get_version",
  "backlinks",
]);
const PREVIEW_REQUIRED =
  "A complete preview is required before publishing from this chat. Read the sheet or version, then propose write with each document's path and complete content. Nothing changed.";
/** Only the known complete-document write contract provides a verifiable publication preview. */
function publicationDocuments(name: string, args: Record<string, unknown>) {
  if (name !== "write" || Object.keys(args).some((key) => !["document", "documents"].includes(key)))
    return undefined;
  const values = args.document !== undefined ? [args.document] : args.documents;
  if (args.document !== undefined && args.documents !== undefined) return undefined;
  if (!Array.isArray(values) || !values.length) return undefined;
  const documents: Array<{ path: string; content: string }> = [];
  for (const value of values) {
    if (!value || typeof value !== "object" || Array.isArray(value)) return undefined;
    const row = value as Record<string, unknown>;
    if (
      Object.keys(row).some((key) => !["path", "content"].includes(key)) ||
      typeof row.path !== "string" ||
      !row.path.trim() ||
      typeof row.content !== "string"
    )
      return undefined;
    documents.push({ path: row.path, content: row.content });
  }
  return documents;
}
export function koalaUseSheetMutation(name: string, readOnly?: boolean) {
  return MEMORY_RECEIPT_WRITE_TOOLS.has(name) || (!READ_TOOLS.has(name) && readOnly !== true);
}
/** A personally configured connection to the installation's same endpoint is the same shared store. */
export function koalaUseSharedMemoryServer(
  config: SpaceMemoryConfig | undefined,
  server: { endpoint: string | null },
  spaceId: string,
) {
  if (!config || config.spaceId !== spaceId || !server.endpoint) return false;
  try {
    return normalizeMemoryEndpoint(config.url) === normalizeMemoryEndpoint(server.endpoint);
  } catch {
    return false;
  }
}
function digest(call: ConnectorCall) {
  return createHash("sha256")
    .update(JSON.stringify({ route: call.route, args: call.args }))
    .digest("hex");
}
/** Low-level connector guard, repeated after approval and immediately before the remote request. */
export async function koalaUseSheetWriteAllowed(
  db: PrismaClient,
  context: AdapterContext,
  call: ConnectorCall,
  readOnly?: boolean,
) {
  if (!context.runId || !koalaUseSheetMutation(call.route?.toolName ?? call.tool, readOnly))
    return true;
  // Koala fork, memoria: lo scrittore unico (24/11/2026): where the memory has its writer no
  // agent writes a sheet, whatever was approved and whoever asks.
  if (await koalaMemoryWriterEnabled(db, context.spaceId)) return false;
  const origin = await koalaUseOrigin(db, context, true);
  if (!origin?.chatScoped && !(origin && (await koalaUseNarrowAudience(db, context)))) return true;
  if (!publicationDocuments(call.route?.toolName ?? call.tool, call.args)) return false;
  const grant = approval.getStore();
  return grant?.runId === context.runId && grant.digest === digest(call);
}
export async function koalaUsePrepareSheet(ctx: RunContext, request: ToolRequest) {
  const tool: ConnectorTool | undefined =
    request.resolvedTool ?? ctx.tools?.connector?.get(request.name);
  if (
    !tool?.koalaSharedMemory ||
    !koalaUseSheetMutation(tool.route?.toolName ?? tool.name, tool.readOnly)
  )
    return undefined;
  const origin = await koalaUseOrigin(ctx.deps.prisma, ctx.context);
  // Koala fork, attività riservata (24/11/2026): a chat some member of the space cannot read,
  // such as the activity chat of an agent few see, publishes a sheet like a private chat does.
  if (
    !origin?.chatScoped &&
    !(origin && (await koalaUseNarrowAudience(ctx.deps.prisma, ctx.context)))
  )
    return undefined;
  const documents = publicationDocuments(tool.route?.toolName ?? tool.name, request.args);
  if (!documents) return { error: PREVIEW_REQUIRED };
  request.heldForApproval = true;
  request.koalaUseConsent = "sheet";
  // The existing private Ask block persists this exact proposal; no shared sheet changes before yes.
  request.fleetSummary = {
    useConsent: {
      operation: "publish",
      subject: "sheet",
      audience: { kind: "company" },
      preview: documents.flatMap((document) => [document.path, document.content]),
    },
    title: "Make this memory sheet common?",
    lines: [
      "Everyone in the company will see it.",
      ...documents.flatMap((document) => [document.path, document.content]),
    ],
    completeDetail: true,
    onceOnly: true,
  };
  return undefined;
}
export function koalaUseApplySheet(
  ctx: RunContext,
  _request: ToolRequest,
  call: ToolCall,
  execute: () => Promise<unknown>,
) {
  if (call.bypassApproval || !call.claimedEffect || call.applied?.effect.status !== "approved")
    return call.finish({ error: "This publication needs the person's approval. Nothing changed." });
  return approval.run({ runId: ctx.runId, digest: digest(call.connectorCall) }, execute);
}
