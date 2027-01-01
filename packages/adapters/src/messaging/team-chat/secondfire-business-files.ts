import type { AdapterContext, ArtifactStore, MessagingSurface } from "@secondfire/adapter-kit";
import type { OutgoingDraftFile } from "@secondfire/contracts";
import type { PrismaClient } from "@secondfire/db";
import { bestEffort } from "@secondfire/logging";
import { isTelegramBusinessConversation } from "./team-chat-messaging.js";

const NOT_THE_FILE = "That file is no longer the one that was confirmed.";
const CANCELLED = "The run was cancelled.";

export type ApprovedBusinessFile = { file: OutgoingDraftFile; data: Uint8Array };

/**
 * Reads each file the person confirmed and refuses the whole set when any byte, name, type, or
 * size differs. Nothing is sent from here.
 */
export async function readApprovedBusinessFiles(
  deps: { prisma: PrismaClient; artifacts?: Pick<ArtifactStore, "get"> },
  input: { spaceId: string; files: readonly OutgoingDraftFile[]; context: AdapterContext },
): Promise<{ ok: true; ready: ApprovedBusinessFile[] } | { ok: false; error: string }> {
  if (input.files.length === 0) return { ok: true, ready: [] };
  if (!deps.artifacts) return { ok: false, error: NOT_THE_FILE };
  const ready: ApprovedBusinessFile[] = [];
  for (const file of input.files) {
    const row = await deps.prisma.artifact.findFirst({
      where: { id: file.id, spaceId: input.spaceId },
      select: { name: true, mimeType: true, size: true, storageKey: true, userId: true },
    });
    if (!row || row.name !== file.name || row.mimeType !== file.type || row.size !== file.size) {
      return { ok: false, error: NOT_THE_FILE };
    }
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
    if (!data || data.byteLength !== file.size) return { ok: false, error: NOT_THE_FILE };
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
