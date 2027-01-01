import type { AdapterContext, ArtifactStore, MessagingSurface } from "@secondfire/adapter-kit";
import type { OutgoingDraftFile } from "@secondfire/contracts";
import { parseOutgoingDraftFiles, sameOutgoingDraftFiles } from "@secondfire/contracts";
import { asRecord } from "@secondfire/core";
import { sha256Hex } from "@secondfire/core/node/opaque-token";
import type { PrismaClient } from "@secondfire/db";
import { bestEffort } from "@secondfire/logging";
import { RESERVED_DOCUMENT_ERROR, reservedChatFileError } from "@secondfire/secondfire/data-levels";
import { outgoingDraftForApproval } from "../../approvals/approval-ask.js";
import type { RunContext } from "../../runs/assembly/run-context.js";
import { refusal } from "../../runs/turn/tool-refusal.js";
import { protectedOutboundSource } from "../secondfire-outbound-source.js";
import { BUSINESS_DRAFT_UNREADABLE } from "./secondfire-business-files.prompt.js";
import { businessChatRecipient, isTelegramBusinessConversation } from "./team-chat-messaging.js";
import { REPLY_BUSINESS_CHAT, replyBusinessChatArgs } from "./team-chat-tools.tool-definition.js";

const NOT_THE_FILE = "That file is no longer the one that was confirmed.";
const CANCELLED = "The run was cancelled.";

type ApprovedBusinessFile = { file: OutgoingDraftFile; data: Uint8Array };
type BusinessFileSource = { spaceId: string; threadId: string; sourceMessageId: string };

export async function prepareBusinessReply(
  ctx: RunContext,
  input: Record<string, unknown>,
  replay: boolean,
) {
  const { prisma } = ctx.deps;
  const conversation = ctx.thread.externalConversationId
    ? await prisma.externalConversation?.findFirst({
        where: {
          id: ctx.thread.externalConversationId,
          spaceId: ctx.run.spaceId,
          botId: ctx.bot.id,
        },
        select: { externalKey: true, displayName: true, conversationId: true },
      })
    : null;
  if (!conversation) {
    return {
      result: refusal(
        "business_chat_required",
        "Only a Telegram Business conversation can be answered here.",
      ),
    };
  }
  const { businessFileApproval: _, ...args } = input;
  const files = parseOutgoingDraftFiles(args.files);
  if (!files) {
    return {
      result: refusal("business_files_invalid", "Each file needs its name, type, and size."),
    };
  }
  if (files.length === 0 || !replay) args.to = businessChatRecipient(conversation);
  if (files.length === 0) return { args, effectRequest: args, hasFiles: false };
  args.files = files;
  const parsed = replyBusinessChatArgs.safeParse(args);
  if (!parsed.success) return { result: refusal("business_files_invalid", NOT_THE_FILE) };
  args.message = parsed.data.message ?? "";
  if (replay) return { args, effectRequest: args, hasFiles: true };
  if (!outgoingDraftForApproval(REPLY_BUSINESS_CHAT, {}, args, ctx.secrets)) {
    return { result: refusal("business_draft_unreadable", BUSINESS_DRAFT_UNREADABLE) };
  }
  const { spaceId, sourceMessageId } = ctx.run;
  if (!sourceMessageId)
    return {
      result: refusal("business_source_unavailable", "This run has no message to reply to."),
    };
  if (await protectedOutboundSource(prisma, sourceMessageId))
    return { result: refusal("business_source_reserved", RESERVED_DOCUMENT_ERROR) };
  const hashes: string[] = [];
  for (const file of files) {
    const restricted = await reservedChatFileError(prisma, spaceId, file.id);
    if (restricted) return { result: refusal("business_file_reserved", restricted) };
    const row = await businessFileRow(prisma, spaceId, file);
    if (!row?.hash) return { result: refusal("business_file_unavailable", NOT_THE_FILE) };
    hashes.push(row.hash);
  }
  return {
    args,
    effectRequest: {
      ...args,
      businessFileApproval: { threadId: conversation.conversationId, hashes },
    },
    hasFiles: true,
  };
}

async function businessFileRow(prisma: PrismaClient, spaceId: string, file: OutgoingDraftFile) {
  const row = await prisma.artifact.findFirst({
    where: { id: file.id, spaceId },
    select: { name: true, mimeType: true, size: true, hash: true, storageKey: true, userId: true },
  });
  if (row && row.name === file.name && row.mimeType === file.type && row.size === file.size)
    return row;
  return null;
}

/**
 * Reads each file the person confirmed and refuses the whole set when any byte, name, type, or
 * size differs. Nothing is sent from here.
 */
export async function readApprovedBusinessFiles(
  deps: { prisma: PrismaClient; artifacts?: Pick<ArtifactStore, "get"> },
  input: BusinessFileSource & {
    files: readonly OutgoingDraftFile[];
    context: AdapterContext;
    approvedRequest: unknown;
  },
): Promise<{ ok: true; ready: ApprovedBusinessFile[] } | { ok: false; error: string }> {
  if (input.files.length === 0) return { ok: true, ready: [] };
  const request = asRecord(input.approvedRequest);
  const proof = asRecord(request?.businessFileApproval);
  const hashes = proof?.hashes;
  if (
    !deps.artifacts ||
    proof?.threadId !== input.threadId ||
    !Array.isArray(hashes) ||
    hashes.length !== input.files.length ||
    !sameOutgoingDraftFiles(parseOutgoingDraftFiles(request?.files), input.files)
  ) {
    return { ok: false, error: NOT_THE_FILE };
  }
  if (await protectedOutboundSource(deps.prisma, input.sourceMessageId))
    return { ok: false, error: RESERVED_DOCUMENT_ERROR };
  const ready: ApprovedBusinessFile[] = [];
  for (const [index, file] of input.files.entries()) {
    const restricted = await reservedChatFileError(deps.prisma, input.spaceId, file.id);
    if (restricted) return { ok: false, error: restricted };
    const row = await businessFileRow(deps.prisma, input.spaceId, file);
    if (!row || row.hash !== hashes[index]) return { ok: false, error: NOT_THE_FILE };
    let data: Uint8Array | null = null;
    try {
      data = await deps.artifacts.get(row.storageKey, {
        ...input.context,
        spaceId: input.spaceId,
        userId: row.userId,
      });
    } catch {
      return { ok: false, error: NOT_THE_FILE };
    }
    if (!data || data.byteLength !== file.size || sha256Hex(data) !== row.hash)
      return { ok: false, error: NOT_THE_FILE };
    ready.push({ file, data });
  }
  return { ok: true, ready };
}

type SentFile = { id: string | null };

/**
 * Sends the confirmed files on the same call as the text. A file already recorded as sent is not
 * sent again. A failure stops the rest.
 */
export async function sendApprovedBusinessFiles(input: {
  prisma: PrismaClient;
  surface: MessagingSurface;
  context: AdapterContext;
  signal: AbortSignal;
  threadId: string;
  botName: string;
  sourceMessageId: string;
  key: string;
  ready: readonly ApprovedBusinessFile[];
}): Promise<
  | { ok: true; first: SentFile | undefined }
  | { ok: false; error: string; uncertain?: true; first: SentFile | undefined }
> {
  const keys = input.ready.map(({ file }) => `${input.key}#file:${file.id}`);
  const sent = new Map(
    keys.length === 0
      ? []
      : (
          await input.prisma.messagingOutbound.findMany({
            where: { idempotencyKey: { in: keys }, status: "sent", providerHandle: { not: null } },
            select: { id: true, idempotencyKey: true },
          })
        ).map((row) => [row.idempotencyKey, row]),
  );
  let first: SentFile | undefined;
  for (const [index, ready] of input.ready.entries()) {
    const idempotencyKey = keys[index]!;
    const prior = sent.get(idempotencyKey);
    if (prior) {
      first ??= { id: prior.id };
      continue;
    }
    if (input.signal.aborted) return { ok: false, error: CANCELLED, first };
    if (await protectedOutboundSource(input.prisma, input.sourceMessageId))
      return { ok: false, error: RESERVED_DOCUMENT_ERROR, first };
    const restricted = await reservedChatFileError(
      input.prisma,
      input.context.spaceId,
      ready.file.id,
    );
    if (restricted) return { ok: false, error: restricted, first };
    let handle: string;
    try {
      const result = await input.surface.sendToThread(
        {
          threadId: input.threadId,
          body: "",
          idempotencyKey,
          attachment: { name: ready.file.name, mimeType: ready.file.type, data: ready.data },
          botName: input.botName,
        },
        input.context,
      );
      handle = result.handle;
    } catch {
      return {
        ok: false,
        error: "Could not confirm whether the file was sent. Check the chat before trying again.",
        uncertain: true,
        first,
      };
    }
    const row = await bestEffort(
      "business chat file record",
      input.prisma.messagingOutbound.upsert({
        where: { idempotencyKey },
        create: {
          idempotencyKey,
          kind: "team",
          threadId: input.threadId,
          body: "",
          status: "sent",
          providerHandle: handle,
          sourceMessageId: input.sourceMessageId,
        },
        update: { status: "sent", providerHandle: handle },
        select: { id: true },
      }),
    );
    first ??= { id: row?.id ?? null };
  }
  return { ok: true, first };
}

/** A queued file for a Telegram Business thread must not leave on a later pass of the queue. */
export function businessQueueHoldsFile(threadId: string): boolean {
  return isTelegramBusinessConversation(threadId);
}
