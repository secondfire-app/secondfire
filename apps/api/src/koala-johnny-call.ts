import type { Actor } from "@rakazo/contracts";
import type { PrismaClient } from "@rakazo/db";
import {
  isUniqueViolation,
  koalaJohnnyAgents,
  koalaJohnnyPostQuietMessage,
  koalaRequireWritableThread,
  THREAD_LOCK_TRANSACTION_OPTIONS,
} from "@rakazo/db";
import type { ThreadTarget } from "./threads/thread-target.js";

/**
 * Koala fork, Johnny (20/11/2026). «@Johnny» written by the owner or an administrator in a chat
 * where Johnny is not (the chat of another agent, or a group without him) calls Johnny: the words
 * stay in that chat without waking its agent, and Johnny gets them in his own chat, with the name
 * and id of the chat they came from, and answers there with the model of who wrote. In his own
 * chat and in a group with him, the normal mechanism of Koala applies.
 */
const TEXT_MENTION = /(^|[^\p{L}\p{N}_@])@johnny(?![\p{L}\p{N}_])/iu;

type CallInput = {
  text?: string;
  artifactIds?: string[];
  mentions?: Array<string | { kind: string; id: string }>;
  clientNonce?: string;
};

/** The Johnny agent this message calls, when it calls one from a chat he is not in. */
export async function koalaJohnnyCalled(
  prisma: Pick<PrismaClient, "$queryRaw">,
  target: ThreadTarget,
  input: CallInput,
): Promise<string | undefined> {
  const text = input.text?.trim() ?? "";
  // A message with files stays a normal message: they are never copied to another chat.
  if (!text || input.artifactIds?.length) return undefined;
  const chips = (input.mentions ?? []).flatMap((mention) =>
    typeof mention === "string" ? [mention] : mention.kind === "bot" ? [mention.id] : [],
  );
  if (!chips.length && !TEXT_MENTION.test(text)) return undefined;
  // Empty for anyone who is not owner or administrator: for them Johnny does not exist.
  const agents = await koalaJohnnyAgents(prisma);
  const johnny =
    agents.find((id) => chips.includes(id)) ?? (TEXT_MENTION.test(text) ? agents[0] : undefined);
  if (!johnny) return undefined;
  if (target.kind === "bot" && target.botId === johnny) return undefined;
  if (target.kind === "group" && target.memberBotIds.includes(johnny)) return undefined;
  return johnny;
}

export function koalaJohnnyForwardText(target: ThreadTarget, text: string) {
  const chat =
    target.kind === "bot" ? `chat di ${target.bot.name}` : `gruppo «${target.groupName}»`;
  return `${text}\n\n(Scritto nella ${chat}, id chat ${target.threadId}.)`;
}

/** The person's words in the chat they wrote in, without waking its agent. */
export async function koalaJohnnyKeepInChat(
  prisma: PrismaClient,
  actor: Actor,
  target: ThreadTarget,
  input: CallInput,
) {
  const clientNonce = input.clientNonce ? `koala-johnny-call:${input.clientNonce}` : undefined;
  try {
    const posted = await prisma.$transaction(async (tx) => {
      await koalaRequireWritableThread(tx, actor, target.threadId);
      return koalaJohnnyPostQuietMessage(
        tx,
        actor,
        {
          threadId: target.threadId,
          botId: target.kind === "bot" ? target.botId : null,
          groupId: target.kind === "group" ? target.groupId : null,
        },
        [{ kind: "text", text: input.text?.trim() ?? "" }],
        clientNonce,
      );
    }, THREAD_LOCK_TRANSACTION_OPTIONS);
    return { seq: posted.message.seq, eventSeq: posted.eventSeq };
  } catch (error) {
    // A retried send finds the words it already kept.
    if (!clientNonce || !isUniqueViolation(error)) throw error;
    const kept = await prisma.message.findFirst({
      where: { threadId: target.threadId, clientNonce },
      select: { seq: true },
    });
    if (!kept) throw error;
    return { seq: kept.seq, eventSeq: undefined };
  }
}
