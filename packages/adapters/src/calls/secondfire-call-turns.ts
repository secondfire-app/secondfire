import { createHash } from "node:crypto";
import {
  callIdFromClientNonce,
  heardReplyOf,
  isCallClientNonce,
  isLiveCallClientNonce,
  speechFromBlocks,
  toUtterances,
  wordsHeard,
} from "@rakazo/core";
import type { ClaimedCallTurn, PrismaClient } from "@rakazo/db";
import { storedMessageBlocks } from "@rakazo/db";
import { getLogger, withoutLogContext } from "@rakazo/logging";
import { interruptedReplyNote } from "./secondfire-call-turns.prompt.js";

/** Enough of its end for the bot to find where it was cut off. */
const HEARD_MAX = 300;

export type CallTurnMessage = Omit<ClaimedCallTurn, "claimedBefore">;

/**
 * What the bot is told when this turn cut off its last spoken reply. The app names the reply and
 * how far it was heard; the words come from the saved reply, which must have been written for the
 * same person, in the same chat, since the call's first turn.
 */
export async function interruptedReply(
  prisma: PrismaClient,
  turn: Omit<CallTurnMessage, "createdAt"> | null | undefined,
): Promise<string | undefined> {
  const heard = heardReplyOf(turn?.clientNonce);
  const callId = callIdFromClientNonce(turn?.clientNonce);
  if (!turn?.authorUserId || !heard || !callId) return undefined;
  const { threadId, authorUserId } = turn;
  const first = await prisma.message.findFirst({
    where: { threadId, authorUserId, clientNonce: { startsWith: `call:${callId}:` } },
    orderBy: { seq: "asc" },
    select: { seq: true },
  });
  if (!first) return undefined;
  const reply = await prisma.message.findFirst({
    where: {
      id: heard.messageId,
      threadId,
      role: "bot",
      seq: { gt: first.seq, lt: turn.seq },
    },
    select: { id: true, blocks: true, runId: true },
  });
  if (!reply?.runId) return undefined;
  const run = await prisma.run.findFirst({
    where: { id: reply.runId, userId: authorUserId },
    select: { id: true },
  });
  const said = run && toUtterances(speechFromBlocks(storedMessageBlocks(reply))).join(" ");
  if (!said) return undefined;
  return interruptedReplyNote(wordsHeard(said, heard.chars).slice(-HEARD_MAX));
}

/** What both logs of one turn share: it leads back to nobody without the message itself. */
export function callTurnKey(clientNonce: string): string {
  return createHash("sha256").update(clientNonce).digest("hex").slice(0, 32);
}

/** How long the server took for one turn, from its arrival. */
export function logCallTurn(
  turn: Pick<CallTurnMessage, "clientNonce" | "createdAt"> | null | undefined,
  run: {
    /** Absent for a turn that joined work already under way. */
    startedAt?: number;
    /** Offsets from the start, as response timing collects them. */
    fields?: Record<string, number>;
    endedAt: number;
  },
): void {
  if (!turn?.clientNonce || !isCallClientNonce(turn.clientNonce)) return;
  // A live call has no turns to wait for: its voice answers by itself.
  if (isLiveCallClientNonce(turn.clientNonce)) return;
  const { clientNonce, createdAt } = turn;
  const after = (at: number) => Math.max(0, at - createdAt.getTime());
  const { startedAt, fields = {} } = run;
  const stage = (name: string) => {
    const offset = fields[`run.${name}_ms`];
    return offset === undefined || startedAt === undefined ? undefined : after(startedAt + offset);
  };
  withoutLogContext(() =>
    getLogger().info("voice.turn", {
      key: callTurnKey(clientNonce),
      startMs: startedAt === undefined ? undefined : after(startedAt),
      modelRequestMs: stage("model_request"),
      firstTextMs: stage("first_text"),
      endMs: after(run.endedAt),
      modelCalls: fields["run.model_calls"],
    }),
  );
}
