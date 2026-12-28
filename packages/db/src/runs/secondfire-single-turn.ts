import type { MessageBlock } from "@secondfire/contracts";
import { blocksToAgentHistoryText } from "@secondfire/core";
import type { Prisma } from "../database/client.js";
import { HOLDS_CHAT } from "./chat-holding-runs.js";

/** Maximum time a fresh waiting_input card holds queued work or pending steering in private chat. */
const PRIVATE_WAITING_INPUT_HOLD_MS = 5 * 60_000;

/** A bot's direct chat (shared or per-member private thread), never a group, helper or team chat. */
export function privateBotThreadFor(botId: string): Prisma.ThreadWhereInput {
  return {
    groupId: null,
    helperBotId: null,
    externalConversationId: null,
    OR: [{ botId }, { memberBotId: botId }],
  };
}

/** Matches an open in-chat waiting_input run in this bot's private chat. */
export function privateWaitingInputBlocker(
  botId: string,
  userId?: string,
  options?: { since?: Date },
): Prisma.RunWhereInput {
  return {
    botId,
    status: { in: ["waiting_input"] },
    ...(userId ? { userId } : {}),
    ...(options?.since ? { updatedAt: { gt: options.since } } : {}),
    ...HOLDS_CHAT,
    thread: privateBotThreadFor(botId),
  };
}

/**
 * Whether a fresh in-chat run in a private bot chat is currently waiting on user input, so pending
 * steering (such as a message sent while a bot_message run was working) waits for that turn
 * instead of spawning a parallel follow_up run alongside the open card, without stranding steering
 * forever behind an unanswered days-old card.
 */
export async function hasPrivateWaitingInput(
  tx: Prisma.TransactionClient,
  input: { threadId: string; botId: string },
  userId?: string,
  now = new Date(),
): Promise<boolean> {
  const waiting = await tx.run.findFirst({
    where: {
      threadId: input.threadId,
      ...privateWaitingInputBlocker(input.botId, userId, {
        since: new Date(now.getTime() - PRIVATE_WAITING_INPUT_HOLD_MS),
      }),
    },
    select: { id: true },
  });
  return waiting !== null;
}

/**
 * A hidden peer bot message queued behind an open question has not started its own turn and is
 * not shown in the direct chat transcript, so the person's typed answer still targets the open
 * question right above their composer.
 */
export async function isQueuedPeerMessage(
  tx: Prisma.TransactionClient,
  message: { role: string; runId: string | null },
  blocks: readonly MessageBlock[],
): Promise<boolean> {
  if (message.role !== "user" || !message.runId) return false;
  const peer = blocks.find((block) => block.kind === "bot_message_received");
  if (!peer || peer.markUnread) return false;
  const run = await tx.run.findFirst({
    where: {
      id: message.runId,
      trigger: "bot_message",
      status: "queued",
      startedAt: null,
    },
    select: { id: true },
  });
  return run !== null;
}

/**
 * Fallback answer text for a private-chat message carrying attachments/sources with no typed
 * words, so sending a file or screenshot answers or closes an open question instead of leaving
 * the card open and launching a parallel run.
 */
export function attachmentOnlyAnswerText(
  text: string | undefined,
  blocks: readonly MessageBlock[],
): string {
  if (text?.trim()) return text;
  return blocksToAgentHistoryText([...blocks]).trim();
}
