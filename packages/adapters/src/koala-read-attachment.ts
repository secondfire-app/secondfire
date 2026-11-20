import type { AgentToolExecutionResult } from "@rakazo/adapter-kit";
import {
  ATTACHMENT_MAX_BYTES,
  KOALA_READ_ATTACHMENT_TOOL,
  KOALA_SEARCH_ATTACHMENT_TOOL,
} from "@rakazo/contracts";
import { koalaReadAttachment, koalaSearchAttachment, redactSecrets } from "@rakazo/core";
import type { PrismaClient } from "@rakazo/db";
import { koalaRaiseRunLevel } from "@rakazo/db";
import { KOALA_PDF_MIME_TYPE, koalaProviderReadsPdf } from "./koala-documents-payload.js";
import {
  koalaReadAttachmentArgs,
  koalaSearchAttachmentArgs,
} from "./koala-read-attachment-definition.js";
import { koalaUseAttachmentIds } from "./koala-use-attachments.js";
import type { RunContext } from "./runs/assembly/run-context.js";
import type { ToolCall } from "./runs/tools/run-tool-gate.js";
import { argsError } from "./runs/turn/tool-args.js";

/**
 * Koala fork, 20/11/2026: read_attachment. The agent reads a file attached to its own chat with
 * no computer: the run's chat binds its attachments (koala_chats_artifacts), so a file of another
 * chat, or of another space, is never found. Reading raises the run's level to the file's level,
 * so the model call that carries it goes through Koala Gateway at that level and is recorded.
 * Nothing is copied or moved: a file of a practice's chat stays where it is.
 */
export type KoalaChatAttachment = {
  id: string;
  name: string;
  mimeType: string;
  size: number;
  storageKey: string;
};

/** How many of a chat's attachments a name is matched against, newest first. */
const CHAT_ATTACHMENTS_SCANNED = 500;

export async function koalaChatAttachment(
  db: PrismaClient,
  scope: { spaceId: string; threadId: string },
  context: RunContext["context"],
  file: string,
): Promise<KoalaChatAttachment | undefined> {
  const rows = await db.$queryRaw<Array<KoalaChatAttachment>>`
    SELECT a.id, a.name, a."mimeType", a.size, a."storageKey"
    FROM koala_chats_artifacts c JOIN artifacts a ON a.id = c."artifactId"
    WHERE c."threadId" = ${scope.threadId} AND a."spaceId" = ${scope.spaceId}
    ORDER BY c."createdAt" DESC, a."createdAt" DESC
    LIMIT ${CHAT_ATTACHMENTS_SCANNED}`;
  // A private compartment's file stays out of a reader who may not open it.
  const visible = new Set(
    await koalaUseAttachmentIds(
      db,
      context,
      rows.map((row) => row.id),
    ),
  );
  const readable = rows.filter((row) => visible.has(row.id));
  const wanted = file.trim();
  const folded = wanted.toLocaleLowerCase();
  return (
    readable.find((row) => row.id === wanted) ??
    readable.find((row) => row.name === wanted) ??
    readable.find((row) => row.name.toLocaleLowerCase() === folded)
  );
}

/** The same answer for a file of another chat, of another space, or of nobody. */
export function koalaAttachmentNotFound(file: string) {
  return {
    error: `No attachment ${JSON.stringify(file)} in this chat. Only files attached to this chat can be read; check the name as the chat shows it.`,
  };
}

/** The attachment named by a call, its bytes, and the run raised to its level; or the refusal. */
async function loadChatAttachment(ctx: RunContext, file: string) {
  const { deps, run } = ctx;
  if (!deps.artifacts) return { refusal: { error: "The file store is not available." } };
  const threadId = ctx.source.conversationThreadId ?? run.threadId;
  const found = await koalaChatAttachment(
    deps.prisma,
    { spaceId: run.spaceId, threadId },
    ctx.context,
    file,
  );
  if (!found) return { refusal: koalaAttachmentNotFound(file) };
  const ceiling = deps.maxUploadSizeBytes ?? ATTACHMENT_MAX_BYTES;
  if (found.size > ceiling)
    return { refusal: { error: `Attachment ${JSON.stringify(found.name)} is too large to read.` } };
  const bytes = await deps.artifacts.get(found.storageKey, ctx.context);
  // The file's level is the run's from now on, before any of its content reaches a model.
  await koalaRaiseRunLevel(deps.prisma, run, { artifactIds: [found.id] });
  return { found, bytes };
}

export async function koalaReadAttachmentTool(ctx: RunContext, call: ToolCall) {
  const parsed = koalaReadAttachmentArgs.safeParse(call.args);
  if (!parsed.success) return call.finish({ error: argsError(parsed.error) });
  const { file, from_page, to_page, part, as_text } = parsed.data;
  const loaded = await loadChatAttachment(ctx, file);
  if ("refusal" in loaded) return call.finish(loaded.refusal);
  const { found, bytes } = loaded;
  const reading = koalaReadAttachment({
    bytes,
    mimeType: found.mimeType,
    name: found.name,
    fromPage: from_page,
    toPage: to_page,
    part,
    asText: as_text,
    readsPdf: koalaProviderReadsPdf(ctx.run.modelProvider) && ctx.computer.acceptsImages,
    seesImages: ctx.computer.acceptsImages,
  });
  const content: Array<
    { type: "text"; text: string } | { type: "image"; data: string; mimeType: string }
  > = [{ type: "text", text: redactSecrets(reading.text, ctx.secrets) }];
  if (reading.route === "document")
    content.push({
      type: "image",
      data: Buffer.from(reading.pdf).toString("base64"),
      mimeType: KOALA_PDF_MIME_TYPE,
    });
  if (reading.route === "image")
    content.push({
      type: "image",
      data: Buffer.from(bytes).toString("base64"),
      mimeType: found.mimeType,
    });
  const result = {
    kind: "agent_tool_result",
    content: content as AgentToolExecutionResult["content"],
    details: {
      tool: KOALA_READ_ATTACHMENT_TOOL,
      file: found.name,
      route: reading.route,
      ...(reading.route === "document" ? { pages: reading.pages } : {}),
      ...(reading.route === "text" && reading.scanned ? { scanned: true } : {}),
    },
  } satisfies AgentToolExecutionResult;
  return call.finish(result);
}

export async function koalaSearchAttachmentTool(ctx: RunContext, call: ToolCall) {
  const parsed = koalaSearchAttachmentArgs.safeParse(call.args);
  if (!parsed.success) return call.finish({ error: argsError(parsed.error) });
  const { file, query, limit } = parsed.data;
  const loaded = await loadChatAttachment(ctx, file);
  if ("refusal" in loaded) return call.finish(loaded.refusal);
  const { found, bytes } = loaded;
  const search = koalaSearchAttachment({
    bytes,
    mimeType: found.mimeType,
    name: found.name,
    query,
    limit,
  });
  return call.finish({
    kind: "agent_tool_result",
    content: [{ type: "text", text: redactSecrets(search.text, ctx.secrets) }],
    details: { tool: KOALA_SEARCH_ATTACHMENT_TOOL, file: found.name, found: search.found },
  } satisfies AgentToolExecutionResult);
}
