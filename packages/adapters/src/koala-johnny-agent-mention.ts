import type { MessageBlock } from "@rakazo/contracts";
import {
  appendEventInTransaction,
  createThreadMessageInTransaction,
  KoalaJohnnyChatWaitError,
  KoalaJohnnyLimitError,
  KoalaJohnnyLoopError,
  koalaJohnnyPassCase,
  koalaJohnnyWrote,
} from "@rakazo/db";
import { getLogger } from "@rakazo/logging";
import { koalaOutsideThisTurn } from "./koala-outside-this-turn.js";
import type { RunContext } from "./runs/assembly/run-context.js";

/**
 * Koala fork, revisione della chat del Coordinatore (21/11/2026): the owner wants an agent to call
 * Johnny also by writing «@Johnny» in its message, as people do («Per taggare Johnny … devi usare
 * @+nome»). Such a reply counts as call_johnny, with the same limits: once every 10 minutes per
 * chat (the database), never in answer to Johnny, never after outside content of the turn. There
 * is no card to ask on, so in those cases nothing is called. The note in the chat says Johnny has
 * the message, as for a person.
 */
// An agent often explains how people tag Johnny («scrivere @Johnny vale per le persone»): only a
// line that starts with «@Johnny» (after bold, a bullet or a quote mark) calls him.
const TEXT_MENTION = /^[\s>*_\-•]*@johnny(?![\p{L}\p{N}_])/imu;
export const KOALA_JOHNNY_AGENT_NOTE = "Johnny ha ricevuto il messaggio: risponde qui.";
const SUMMARY_MAX = 600;

type MentionContext = Pick<
  RunContext,
  "deps" | "run" | "runId" | "source" | "state" | "trust" | "thread" | "bot"
>;

/** The paragraph that names Johnny, or the start of the message, within the case's limit. */
function summaryOf(text: string) {
  const paragraphs = text.split(/\n\s*\n/u);
  const named = paragraphs.filter((paragraph) => TEXT_MENTION.test(paragraph)).join("\n\n");
  const chosen = (named || text).replace(/\s+/gu, " ").trim();
  return chosen.length > SUMMARY_MAX ? `${chosen.slice(0, SUMMARY_MAX - 1)}…` : chosen;
}

export type KoalaJohnnyAgentMention =
  | "none"
  | "called"
  | "already"
  | "answers_johnny"
  | "outside"
  | "chat_wait"
  | "limit";

/** After the agent's reply went out: a case for the direction when the reply names Johnny. */
export async function koalaJohnnyAgentMention(
  ctx: MentionContext,
  text: string,
): Promise<KoalaJohnnyAgentMention> {
  if (ctx.deps.koalaJohnnyEnabled !== true || !TEXT_MENTION.test(text)) return "none";
  const { prisma } = ctx.deps;
  const sourceMessageId = ctx.run.sourceMessageId ?? null;
  if (sourceMessageId && (await koalaJohnnyWrote(prisma, sourceMessageId))) return "answers_johnny";
  if (await koalaOutsideThisTurn(ctx)) return "outside";
  const turn = await prisma.run.findFirst({
    where: { threadId: ctx.run.threadId, status: "failed" },
    orderBy: { createdAt: "desc" },
    select: { id: true, createdAt: true, error: true },
  });
  let passed: { id: string; already?: boolean };
  try {
    passed = await koalaJohnnyPassCase(prisma, ctx.run, {
      kind: "agent",
      callerBotId: ctx.bot.id,
      chatThreadId: ctx.run.threadId,
      chatBotId: ctx.thread.botId,
      chatGroupId: ctx.thread.groupId,
      sourceRunRef: ctx.run.id,
      sourceMessageRef: sourceMessageId,
      summary: summaryOf(text),
      checked: `${ctx.thread.groupId ? "un gruppo" : `chat di ${ctx.bot.name}`} · «@Johnny» scritto dall'agente`,
      turnRunRef: turn?.id ?? null,
      turnAt: turn?.createdAt ?? null,
      turnError: turn?.error ?? null,
    });
  } catch (error) {
    if (error instanceof KoalaJohnnyLoopError) return "answers_johnny";
    if (error instanceof KoalaJohnnyChatWaitError) return "chat_wait";
    if (error instanceof KoalaJohnnyLimitError) return "limit";
    throw error;
  }
  if (passed.already) return "already";
  const blocks: MessageBlock[] = [{ kind: "meta", text: KOALA_JOHNNY_AGENT_NOTE }];
  const eventSeq = await prisma.$transaction(async (tx) => {
    const message = await createThreadMessageInTransaction(tx, {
      threadId: ctx.run.threadId,
      role: "system",
      blocks,
      botId: ctx.bot.id,
    });
    const event = await appendEventInTransaction(tx, {
      spaceId: ctx.run.spaceId,
      threadId: ctx.run.threadId,
      botId: ctx.bot.id,
      type: "thread.message.created",
      payload: { messageId: message.id, seq: message.seq, role: "system", blocks },
    });
    return event.seq;
  });
  await ctx.deps.events.notify(ctx.run.threadId, eventSeq).catch(() => undefined);
  return "called";
}

/** Never fatal: the run is already completed when the reply is read for Johnny. */
export async function koalaJohnnyAfterAgentReply(ctx: MentionContext, text: string) {
  try {
    const outcome = await koalaJohnnyAgentMention(ctx, text);
    if (outcome !== "none" && outcome !== "called")
      getLogger().info("koala johnny agent mention not passed", {
        "run.id": ctx.runId,
        outcome,
      });
  } catch (error) {
    getLogger().error("koala johnny agent mention", error);
  }
}
