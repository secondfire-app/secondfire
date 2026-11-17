import type { Actor, MessageAuthor, ReplyPreview } from "@rakazo/contracts";
import {
  callIdFromClientNonce,
  mentionedGroupBotIds,
  onlyPersonMentions,
  resolveGroupTargetBotIds,
  withoutPersonMentionText,
} from "@rakazo/core";
import type {
  createThreadMessageInTransaction,
  PersonCallMentionInput,
  Prisma,
  PrismaClient,
} from "@rakazo/db";
import {
  appendEventInTransaction,
  koalaRequireChatCallReaders,
  savePersonCalls,
  THREAD_LOCK_TRANSACTION_OPTIONS,
  touchGroupUpdatedAt,
  validatePersonCallInput,
} from "@rakazo/db";

export function personCallReceipt(message: { seq: number }, marker: unknown) {
  if (
    !marker ||
    typeof marker !== "object" ||
    !("personCallOnly" in marker) ||
    marker.personCallOnly !== true
  )
    return null;
  return {
    personCallOnly: true as const,
    taskId: "" as const,
    runId: "" as const,
    seq: message.seq,
    runIds: [] as [],
  };
}

/** A group-only event has no agent or run; the thread id is the existing neutral group event identity. */
export async function commitPersonCallOnly(
  tx: Prisma.TransactionClient,
  actor: Actor,
  target: { groupId: string; threadId: string },
  message: Awaited<ReturnType<typeof createThreadMessageInTransaction>>,
  payload: { author?: MessageAuthor; replyPreview?: ReplyPreview | null },
) {
  await touchGroupUpdatedAt(tx, target.groupId);
  const event = await appendEventInTransaction(tx, {
    spaceId: actor.spaceId,
    threadId: target.threadId,
    botId: target.threadId,
    type: "thread.message.created",
    payload: {
      ...payload,
      blocks: message.blocks,
      callId: callIdFromClientNonce(message.clientNonce),
      replyToMessageId: message.replyToMessageId ?? undefined,
      replyQuote: message.replyQuote ?? undefined,
      messageId: message.id,
      seq: message.seq,
      role: "user",
      runIds: [],
      personCallOnly: true,
    },
  });
  return {
    message,
    runs: [] as Array<{
      id: string;
      taskId: string;
      botId: string;
      userId: string;
      status: string;
    }>,
    routineRuns: [],
    eventSeq: event.seq,
    personCallOnly: true as const,
  };
}

/** Membership, routing, message and saved occurrences share one transaction. */
export function commitWithPersonCalls<
  T extends { text?: string; mentions?: PersonCallMentionInput[] },
  R extends { message: { id: string; threadId: string } },
>(
  prisma: PrismaClient,
  actor: Actor,
  input: T,
  work: (tx: Prisma.TransactionClient, input: T) => Promise<R>,
) {
  return prisma.$transaction(async (tx) => {
    const { input: verified, people } = await validatePersonCallInput(tx, actor, input);
    const result = await work(tx, verified);
    await koalaRequireChatCallReaders(
      tx,
      actor,
      result.message.threadId,
      people.map((person) => person.id),
    );
    const calledUserIds = await savePersonCalls(
      tx,
      actor,
      result.message,
      input.text ?? "",
      people,
    );
    return { ...result, calledUserIds };
  }, THREAD_LOCK_TRANSACTION_OPTIONS);
}

export function personAwareGroupTargets(
  members: Array<{ botId: string; name: string }>,
  input: {
    text?: string;
    mentions?: import("@rakazo/core").ThreadMentionPayload[];
    routineIds?: string[];
  },
  replied: string | undefined,
  explicitMentions: string[],
) {
  const targeting = {
    text: withoutPersonMentionText(input.text ?? "", input.mentions),
    members: members.map((member) => ({ id: member.botId, name: member.name })),
    explicitMentions,
  };
  const named = mentionedGroupBotIds(targeting).length > 0;
  const personCallOnly = onlyPersonMentions(input, named, replied);
  if (personCallOnly) return { botIds: [], namesNobody: false, personCallOnly };
  if (!named && replied && members.some((member) => member.botId === replied))
    return { botIds: [replied], namesNobody: false, personCallOnly };
  return { botIds: resolveGroupTargetBotIds(targeting), namesNobody: !named, personCallOnly };
}

/** All database and secret reads finish before the message transaction starts. Values mean no model. */
export async function personCallModelVerdicts(
  botIds: readonly string[],
  runnable: (botId: string) => Promise<boolean>,
): Promise<Readonly<Record<string, boolean>>> {
  return Object.fromEntries(
    await Promise.all(botIds.map(async (id) => [id, !(await runnable(id))])),
  );
}

export function personCallNeedsModel(
  verdicts: Readonly<Record<string, boolean>> | undefined,
  botIds: readonly string[],
) {
  return Boolean(verdicts && botIds.some((id) => verdicts[id] !== false));
}
