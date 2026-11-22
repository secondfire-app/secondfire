import type { Actor, MessageBlock } from "@rakazo/contracts";
import type { Prisma, PrismaClient } from "@rakazo/db";
import {
  appendEventInTransaction,
  createThreadMessageInTransaction,
  isUniqueViolation,
  KoalaJohnnyLimitError,
  koalaJohnnyPassCase,
  koalaJohnnyPostQuietMessage,
  koalaRequireWritableThread,
  THREAD_LOCK_TRANSACTION_OPTIONS,
} from "@rakazo/db";
import { getLogger } from "@rakazo/logging";
import { koalaJohnnyStatusChanged } from "./koala-johnny-status.js";
import type { ThreadTarget } from "./threads/thread-target.js";

/**
 * Koala fork, Johnny (20/11/2026), second design: Johnny is one person, the direction of the
 * project. «@Johnny» written by anyone of the company in any chat becomes a case for the
 * direction: who wrote it, the words, the chat and its last failed turn. The direction answers in
 * the same chat, as Johnny. Third step (owner, 20/11): the words also wake the chat's agent, as
 * any message does; only without a model to start a turn they stay in the chat quietly.
 */
const TEXT_MENTION = /(^|[^\p{L}\p{N}_@])@johnny(?![\p{L}\p{N}_])/iu;
const JOHNNY_LABEL = /^@?johnny$/iu;

type CallInput = { text?: string; artifactIds?: string[]; clientNonce?: string };
type MentionInput = { kind?: string; ranges?: Array<{ start: number; end: number }> } | string;

/** Whether this message calls Johnny. A message with files stays a normal message. */
export function koalaJohnnyCalled(input: CallInput): boolean {
  const text = input.text?.trim() ?? "";
  return Boolean(text) && !input.artifactIds?.length && TEXT_MENTION.test(text);
}

/**
 * Johnny picked from the people menu is a person call, which in a group holds the agents back.
 * The case already calls him, so his own mention leaves the message: the agent wakes as usual.
 */
export function koalaJohnnyWithoutPersonMention<
  T extends { text?: string; mentions?: MentionInput[] },
>(input: T): T {
  if (!input.mentions?.length) return input;
  const text = input.text ?? "";
  const mentions = input.mentions.filter(
    (mention) =>
      typeof mention === "string" ||
      mention.kind !== "user" ||
      !mention.ranges?.length ||
      !mention.ranges.every((range) => JOHNNY_LABEL.test(text.slice(range.start, range.end))),
  );
  return mentions.length === input.mentions.length ? input : { ...input, mentions };
}

/**
 * Koala fork, lo stato di Johnny si vede (22/11/2026), ritocco chiesto dalla regia: the fixed note
 * «Johnny ha ricevuto il messaggio: risponde qui.» is no longer written under a call. The state
 * line says the same, takes one row, and leaves with the answer; the note took two rows on a
 * phone and stayed in the history for good. Notes already in a chat are left as they are. What
 * the note told the chat's agent on its later turns (Johnny has the message) now comes from the
 * open case itself (koala-johnny-call.prompt.ts, `koalaJohnnyOpenCaseInstruction`).
 * A note is still written when the caller has one of its own to say (a check of the chats).
 */
async function postNote(
  tx: Prisma.TransactionClient,
  actor: Actor,
  chat: { threadId: string; botId: string | null },
  text: string,
) {
  const blocks: MessageBlock[] = [{ kind: "meta", text }];
  const message = await createThreadMessageInTransaction(tx, {
    threadId: chat.threadId,
    role: "system",
    blocks,
    ...(chat.botId ? { botId: chat.botId } : {}),
  });
  const event = await appendEventInTransaction(tx, {
    spaceId: actor.spaceId,
    threadId: chat.threadId,
    botId: chat.botId ?? chat.threadId,
    type: "thread.message.created",
    payload: { messageId: message.id, seq: message.seq, role: "system", blocks },
  });
  return event.seq;
}

/**
 * After the person's words went out as a normal message: the case, and the chat hears that its
 * state line has something to say. Never fails the send; the words are already in the chat.
 */
export async function koalaJohnnyAfterSend(
  deps: {
    prisma: PrismaClient;
    events: { notify(threadId: string, seq: number): Promise<unknown> };
  },
  actor: Actor,
  target: ThreadTarget,
  input: CallInput,
  sentSeq: number,
) {
  try {
    const message = await deps.prisma.message.findFirst({
      where: { threadId: target.threadId, seq: sentSeq, authorUserId: actor.userId },
      select: { id: true },
    });
    // A retried send finds its case already passed: nothing new to tell the chat.
    const passed = await koalaJohnnyNoteCall(deps.prisma, actor, target, input, message?.id);
    if (passed?.already) return;
    // Koala fork, lo stato di Johnny si vede (22/11/2026): the chat shows the case arrived.
    await koalaJohnnyStatusChanged(deps, actor.spaceId, passed?.id);
  } catch (error) {
    getLogger().error("koala johnny call after send", error);
  }
}

/**
 * The person's words in the chat, without waking its agent. That Johnny has them is said by the
 * state line of the case, not by a note.
 * Koala fork, Johnny revisore: a check of the chats asked from the chat brings its own note.
 */
export async function koalaJohnnyKeepInChat(
  prisma: PrismaClient,
  actor: Actor,
  target: ThreadTarget,
  input: CallInput,
  note?: string,
): Promise<{ seq: number; messageId?: string; eventSeq?: number }> {
  const clientNonce = input.clientNonce ? `koala-johnny-call:${input.clientNonce}` : undefined;
  const chat = {
    threadId: target.threadId,
    botId: target.kind === "bot" ? target.botId : null,
    groupId: target.kind === "group" ? target.groupId : null,
  };
  try {
    return await prisma.$transaction(async (tx) => {
      await koalaRequireWritableThread(tx, actor, target.threadId);
      const posted = await koalaJohnnyPostQuietMessage(
        tx,
        actor,
        chat,
        [{ kind: "text", text: input.text?.trim() ?? "" }],
        clientNonce,
      );
      // The last event written: the note's when there is one, the words' own otherwise.
      const eventSeq = note ? await postNote(tx, actor, chat, note) : posted.eventSeq;
      return { seq: posted.message.seq, messageId: posted.message.id, eventSeq };
    }, THREAD_LOCK_TRANSACTION_OPTIONS);
  } catch (error) {
    // A retried send finds the words it already kept.
    if (!clientNonce || !isUniqueViolation(error)) throw error;
    const kept = await prisma.message.findFirst({
      where: { threadId: target.threadId, clientNonce },
      select: { seq: true },
    });
    if (!kept) throw error;
    return { seq: kept.seq };
  }
}

/** The case for the direction. Past the hour's limit the words still stay in the chat. */
export async function koalaJohnnyNoteCall(
  prisma: PrismaClient,
  actor: Actor,
  target: ThreadTarget,
  input: CallInput,
  messageId: string | undefined,
) {
  try {
    // The chat's last failed turn, as the person who wrote sees it.
    const turn = await prisma.run.findFirst({
      where: { threadId: target.threadId, status: "failed" },
      orderBy: { createdAt: "desc" },
      select: { id: true, createdAt: true, error: true },
    });
    return await koalaJohnnyPassCase(prisma, actor, {
      kind: "mention",
      chatThreadId: target.threadId,
      chatBotId: target.kind === "bot" ? target.botId : null,
      chatGroupId: target.kind === "group" ? target.groupId : null,
      sourceMessageRef: messageId ?? null,
      summary: input.text?.trim() ?? "",
      checked:
        target.kind === "bot" ? `chat di ${target.bot.name}` : `gruppo «${target.groupName}»`,
      turnRunRef: turn?.id ?? null,
      turnAt: turn?.createdAt ?? null,
      turnError: turn?.error ?? null,
    });
  } catch (error) {
    if (error instanceof KoalaJohnnyLimitError)
      getLogger().warn("koala johnny call over the hour's limit", { "space.id": actor.spaceId });
    else getLogger().error("koala johnny call not passed to the direction", error);
    return undefined;
  }
}
