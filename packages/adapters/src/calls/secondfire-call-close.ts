import type { Actor } from "@secondfire/contracts";
import { CALL_CLIENT_NONCE_PREFIX } from "@secondfire/core";
import type { PrismaClient, ThreadEvents } from "@secondfire/db";
import {
  appendEventInTransaction,
  createThreadMessageInTransaction,
  isUniqueViolation,
  runAsTenant,
} from "@secondfire/db";
import { bestEffort } from "@secondfire/logging";

export function callMarkerClientNonce(callId: string) {
  return `${CALL_CLIENT_NONCE_PREFIX}${callId}:marker`;
}

/** Closes the card of a call whose device never came back, in the original chat if still allowed. */
export class LostCall {
  disconnected = false;
  private closeCard?: () => Promise<void>;

  constructor(
    private readonly deps: Parameters<typeof closeVoiceCard>[0],
    private readonly actor: Actor,
    private readonly callId: string,
  ) {}

  started(threadId: string, botId: string, refusal: () => Promise<string | undefined>) {
    const { deps, actor, callId } = this;
    const started = Date.now();
    this.closeCard = async () => {
      if (await refusal()) return;
      const durationSeconds = Math.max(0, Math.floor((Date.now() - started) / 1000));
      const card = { threadId, botId, callId, durationSeconds };
      await runAsTenant(actor, () => closeVoiceCard(deps, actor, card));
    };
  }

  async close() {
    if (this.disconnected && this.closeCard)
      await bestEffort("voice.close-lost-call", this.closeCard());
  }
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
      // The apps then show the first sentence of the bot's first answer.
      const title = "";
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
