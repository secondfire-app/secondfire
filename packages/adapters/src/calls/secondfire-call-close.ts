import type { Actor } from "@rakazo/contracts";
import { CALL_CLIENT_NONCE_PREFIX } from "@rakazo/core";
import type { PrismaClient, ThreadEvents } from "@rakazo/db";
import {
  appendEventInTransaction,
  createThreadMessageInTransaction,
  isUniqueViolation,
  runAsTenant,
} from "@rakazo/db";

export function callMarkerClientNonce(callId: string) {
  return `${CALL_CLIENT_NONCE_PREFIX}${callId}:marker`;
}

/** The device's reconnect window expired. Close only the original, still authorized chat. */
export function lostCallCloser(
  deps: Parameters<typeof closeVoiceCard>[0],
  actor: Actor,
  target: { threadId: string; botId: string; callId: string },
  refusal: () => Promise<string | undefined>,
) {
  const started = Date.now();
  return async () => {
    if (await refusal()) return;
    const durationSeconds = Math.max(0, Math.floor((Date.now() - started) / 1000));
    await runAsTenant(actor, () => closeVoiceCard(deps, actor, { ...target, durationSeconds }));
  };
}

/** The original send owns any unfinished work. Closing a card must never enqueue or replay it. */
export async function closeVoiceCard(
  deps: { prisma: PrismaClient; events: Pick<ThreadEvents, "notify"> },
  actor: Actor,
  {
    threadId,
    botId,
    callId,
    durationSeconds,
  }: {
    threadId: string;
    botId: string;
    callId: string;
    durationSeconds?: number;
  },
) {
  const ended = await deps.prisma
    .$transaction(async (tx) => {
      const spoke = await tx.message.findFirst({
        where: {
          threadId,
          role: "user",
          authorUserId: actor.userId,
          clientNonce: { startsWith: `${CALL_CLIENT_NONCE_PREFIX}${callId}:` },
        },
        select: { id: true },
      });
      if (!spoke) return null;
      const user = await tx.user.findUnique({
        where: { id: actor.userId },
        select: { locale: true },
      });
      const title = user?.locale === "it" ? "Chiamata" : "Call";
      const blocks = [
        {
          kind: "voice_call" as const,
          callId,
          title,
          farewell: "",
          ...(durationSeconds === undefined ? {} : { durationSeconds }),
        },
      ];
      const message = await createThreadMessageInTransaction(tx, {
        threadId,
        role: "bot",
        botId,
        blocks,
        clientNonce: callMarkerClientNonce(callId),
      });
      const scope = { spaceId: actor.spaceId, threadId, botId };
      const marker = { messageId: message.id, callId };
      await appendEventInTransaction(tx, {
        ...scope,
        type: "thread.message.created",
        payload: { ...marker, role: "bot", blocks },
      });
      return appendEventInTransaction(tx, {
        ...scope,
        type: "thread.call.ended",
        payload: { ...marker, botId, threadId, title, farewell: "" },
      });
    })
    .catch((error) => {
      // A concurrent hang-up or the bot's own end_call already committed this marker.
      if (!isUniqueViolation(error)) throw error;
      return null;
    });
  if (ended) await deps.events.notify(threadId, ended.seq);
}
