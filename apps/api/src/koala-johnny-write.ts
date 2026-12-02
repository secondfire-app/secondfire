import { ORPCError } from "@orpc/server";
import {
  companyModelForChoice,
  ORGANIZATION_MODEL_CONNECTION_PREFIX,
  wakeRun,
} from "@rakazo/adapters";
import type { Actor } from "@rakazo/contracts";
import { MODEL_REQUIRED_SEND_ERROR } from "@rakazo/core";
import {
  IsolationError,
  isUniqueViolation,
  koalaJohnnyAnswerThroughCase,
  koalaJohnnyCaseChatOwner,
  koalaJohnnyPostQuietMessage,
  koalaRequireWritableThread,
  runAsTenant,
  THREAD_LOCK_TRANSACTION_OPTIONS,
  withKoalaAccessSubject,
} from "@rakazo/db";
import type { RouterDeps } from "./router.js";
import { botsRunOwnModels, modelSetup } from "./routes/shared.js";
import type { ThreadTarget } from "./threads/thread-target.js";
import {
  resolveThreadTarget,
  sendTargetBotIds,
  sendThreadMessage,
} from "./threads/thread-target.js";

/**
 * Koala fork, Johnny (20/11/2026), third step (owner): what Johnny writes in a chat, an answer to
 * a case or a message without one, wakes the chat's agent like any person's message. The agent
 * reads it, answers if needed and keeps what it learned in its memory. Only when no turn can start
 * (no model for Johnny's account) the words stay in the chat without waking anyone.
 */
export type KoalaJohnnyWritten = { messageId: string; woke: boolean };

/** The chat behind an id Johnny was given: an agent's main chat, a group, or a chat's own id. */
export async function koalaJohnnyChatTarget(
  deps: Pick<RouterDeps, "prisma">,
  actor: Actor,
  chatId: string,
): Promise<ThreadTarget> {
  const bot = await deps.prisma.bot.findFirst({
    where: { id: chatId, spaceId: actor.spaceId },
    select: { id: true },
  });
  if (bot) return resolveThreadTarget(deps.prisma, actor, { botId: bot.id });
  const group = await deps.prisma.chatGroup.findFirst({
    where: { id: chatId, spaceId: actor.spaceId },
    select: { id: true },
  });
  if (group) return resolveThreadTarget(deps.prisma, actor, { groupId: group.id });
  const thread = await deps.prisma.thread.findFirst({
    where: { id: chatId, spaceId: actor.spaceId },
    select: { id: true, botId: true, groupId: true },
  });
  if (thread?.groupId) return resolveThreadTarget(deps.prisma, actor, { groupId: thread.groupId });
  if (thread?.botId)
    return resolveThreadTarget(deps.prisma, actor, { botId: thread.botId, threadId: thread.id });
  throw new IsolationError();
}

/** The chat of a case, as Johnny addresses it. */
export function koalaJohnnyCaseTarget(
  deps: Pick<RouterDeps, "prisma">,
  actor: Actor,
  chat: { chatThreadId: string; chatBotId: string | null; chatGroupId: string | null },
): Promise<ThreadTarget> {
  if (chat.chatGroupId)
    return resolveThreadTarget(deps.prisma, actor, { groupId: chat.chatGroupId });
  if (chat.chatBotId)
    return resolveThreadTarget(deps.prisma, actor, {
      botId: chat.chatBotId,
      threadId: chat.chatThreadId,
    });
  throw new IsolationError();
}

/**
 * Johnny has no model of his own (decision of the owner): a turn his message wakes runs on the
 * models of each agent's owner. Whether every agent's owner can start one, read as that owner.
 */
export async function koalaJohnnyOwnersCanRun(
  deps: RouterDeps,
  actor: Actor,
  botIds: readonly string[],
): Promise<boolean> {
  if (!botIds.length) return false;
  const bots = await deps.prisma.bot.findMany({
    where: { id: { in: [...botIds] }, spaceId: actor.spaceId },
    select: { id: true, userId: true, modelProvider: true, modelId: true },
  });
  if (bots.length !== new Set(botIds).size) return false;
  for (const bot of bots) {
    const owner = { ...actor, userId: bot.userId };
    const payer = await withKoalaAccessSubject(owner, () =>
      runAsTenant(owner, async () => {
        const main = (await modelSetup(deps, owner)).main;
        const provider = bot.modelProvider ?? main?.provider;
        const modelId = bot.modelId ?? main?.modelId;
        if (!provider || !modelId) return null;
        const selected =
          main?.provider === provider && main.modelId === modelId && main.organizationConnectionId
            ? ORGANIZATION_MODEL_CONNECTION_PREFIX + main.organizationConnectionId
            : undefined;
        const id = await companyModelForChoice(deps.prisma, owner, provider, modelId, selected);
        return id ? { id, provider, modelId } : null;
      }),
    );
    if (
      !payer ||
      !(await withKoalaAccessSubject({ ...actor, botId: bot.id }, () =>
        companyModelForChoice(deps.prisma, actor, payer.provider, payer.modelId, payer.id),
      ))
    )
      return false;
  }
  return true;
}

/**
 * Koala fork, Johnny (21/11/2026), decision of the direction: a message in a group wakes every
 * agent of the group, so an answer to a case there cost one turn per agent on the owner's
 * subscriptions. In a group the answer stays quiet like the notices; the agents read it in the
 * history on their next turn. Only a case an agent opened wakes the chat: that agent waits for it.
 */
export function koalaJohnnyAnswerIsQuiet(chat: {
  kind?: string;
  chatGroupId: string | null;
  callerBotId: string | null;
}): boolean {
  // Koala fork, «Johnny segue questa chat» (22/11/2026): the answer to a message of a followed
  // chat wakes no agent, in a group or in an agent's chat.
  if (chat.kind === "follow") return true;
  return Boolean(chat.chatGroupId) && !chat.callerBotId;
}

async function canStartTurn(deps: RouterDeps, actor: Actor, target: ThreadTarget, text: string) {
  const setup = await modelSetup(deps, actor);
  if (!setup.needsModel) return true;
  const botIds = sendTargetBotIds(target, { text });
  if (!botIds.length) return false;
  return (
    (await botsRunOwnModels(deps, actor, botIds)) || koalaJohnnyOwnersCanRun(deps, actor, botIds)
  );
}

function isModelRequired(error: unknown) {
  return error instanceof ORPCError && error.message === MODEL_REQUIRED_SEND_ERROR;
}

async function writeQuietly(
  deps: RouterDeps,
  actor: Actor,
  target: ThreadTarget,
  text: string,
  clientNonce: string,
): Promise<KoalaJohnnyWritten> {
  const chat = {
    threadId: target.threadId,
    botId: target.kind === "bot" ? target.botId : null,
    groupId: target.kind === "group" ? target.groupId : null,
  };
  try {
    const posted = await deps.prisma.$transaction(async (tx) => {
      await koalaRequireWritableThread(tx, actor, target.threadId);
      return koalaJohnnyPostQuietMessage(tx, actor, chat, [{ kind: "text", text }], clientNonce);
    }, THREAD_LOCK_TRANSACTION_OPTIONS);
    await deps.events.notify(target.threadId, posted.eventSeq).catch(() => undefined);
    return { messageId: posted.message.id, woke: false };
  } catch (error) {
    // A retried write finds the words it already left.
    if (!isUniqueViolation(error)) throw error;
    const kept = await sentMessage(deps, target, clientNonce);
    if (!kept) throw error;
    return { messageId: kept.id, woke: false };
  }
}

function sentMessage(deps: Pick<RouterDeps, "prisma">, target: ThreadTarget, clientNonce: string) {
  return deps.prisma.message.findFirst({
    where: { threadId: target.threadId, clientNonce },
    select: { id: true, runId: true },
  });
}

/** Johnny's words in the chat, waking its agent when a turn can start. Idempotent per nonce. */
export async function koalaJohnnyWrite(
  deps: RouterDeps,
  actor: Actor,
  target: ThreadTarget,
  text: string,
  clientNonce: string,
  options: { quiet?: boolean } = {},
): Promise<KoalaJohnnyWritten> {
  const earlier = await sentMessage(deps, target, clientNonce);
  if (earlier) return { messageId: earlier.id, woke: Boolean(earlier.runId) };
  // Koala fork, avvisi: a notice for the whole team wakes nobody (decision of the owner).
  if (!options.quiet && (await canStartTurn(deps, actor, target, text))) {
    try {
      const sent = await sendThreadMessage(
        { ...deps, maxAttachmentsPerMessage: deps.env.maxAttachmentsPerMessage },
        actor,
        target,
        { text, clientNonce },
      );
      const message = await sentMessage(deps, target, clientNonce);
      if (message) return { messageId: message.id, woke: sent.runIds.length > 0 };
    } catch (error) {
      if (!isModelRequired(error)) throw error;
    }
  }
  return writeQuietly(deps, actor, target, text, clientNonce);
}

/**
 * Koala fork, collaudo 21/11/2026, decision of the direction: a case from a chat Johnny cannot
 * open (a person's private chat) is answered through the case, never by opening the chat to him.
 * His words enter that chat only, while the case is open, as his message; the agent wakes in the
 * turn of the person whose chat it is, when that person can start one. Johnny reads nothing back.
 */
export async function koalaJohnnyAnswerThroughItsCase(
  deps: RouterDeps,
  actor: Actor,
  id: string,
  text: string,
): Promise<KoalaJohnnyWritten> {
  const chat = await koalaJohnnyCaseChatOwner(deps.prisma, actor, id);
  const owner = chat ? { ...actor, userId: chat.userId } : null;
  const wake =
    chat && owner
      ? await runAsTenant(owner, async () => {
          const setup = await modelSetup(deps, owner);
          return !setup.needsModel || botsRunOwnModels(deps, owner, [chat.botId]);
        })
      : false;
  const answered = await koalaJohnnyAnswerThroughCase(deps.prisma, actor, {
    id,
    text,
    clientNonce: `koala-johnny-answer:${id}`,
    wake,
  });
  if (answered.eventSeq !== null)
    await deps.events.notify(answered.threadId, answered.eventSeq).catch(() => undefined);
  if (answered.runId) await wakeRun(deps.jobs, answered.runId);
  return { messageId: answered.messageId, woke: Boolean(answered.runId) };
}
