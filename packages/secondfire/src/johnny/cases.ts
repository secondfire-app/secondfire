import { randomUUID } from "node:crypto";
import { redactSecrets } from "@secondfire/core";
import type { Prisma, PrismaClient, ThreadEvents } from "@secondfire/db";
import {
  appendEventInTransaction,
  createThreadMessageInTransaction,
  loadMessageAuthor,
  recordAuditEvent,
  runAsTenant,
  spaceTakesWork,
  withTransactionRetry,
} from "@secondfire/db";
import { chatContent } from "../chat/content.js";
import type { ChatActor } from "../chat/http.js";
import { found } from "../chat/http.js";
import type { PilotActor } from "../data-levels.js";
import { PilotPermissionError } from "../data-levels.js";
import { pilotEnabled } from "../runtime.js";
import { johnnyEnabled, johnnyReviewer, mentionsJohnny } from "./protocol.js";
import { requestReview } from "./review.js";
import { stageJohnnyTurn } from "./wake.js";

type Db = Pick<PrismaClient, "$queryRaw" | "$executeRaw">;
export type JohnnyEvents = Pick<
  ThreadEvents,
  "notify" | "publishSpaceChange" | "followSpaceChanges"
>;
export type JohnnyChat = { id: string; kind: "room" | "native" };
export type JohnnyCase = {
  id: string;
  kind: "mention" | "follow" | "agent" | "handoff";
  spaceId: string;
  roomId: string | null;
  threadId: string | null;
  requesterId: string;
  requesterName: string;
  body: string;
  callerBotId: string | null;
  createdAt: Date;
  deliveredAt: Date | null;
  note: string | null;
  noteAt: Date | null;
  closedAt: Date | null;
  answerId: string | null;
  teaching: string | null;
  needsApproval: boolean;
};

export function changed(events: JohnnyEvents, actor: PilotActor) {
  return events.publishSpaceChange?.(actor.spaceId, "johnny");
}

export function targetOf(row: JohnnyCase): JohnnyChat {
  return row.roomId ? { kind: "room", id: row.roomId } : { kind: "native", id: row.threadId! };
}

export function caseRequesterCanRead(prisma: PrismaClient, actor: PilotActor, row: JohnnyCase) {
  return runAsTenant({ ...actor, userId: row.requesterId }, () =>
    chatReadable(prisma, targetOf(row)),
  );
}

export async function chatReadable(db: Db, chat: JohnnyChat) {
  const [row] = await db.$queryRaw<{ allowed: boolean }[]>`
    SELECT secondfire_johnny_chat_reader(${chat.kind}, ${chat.id}) AS allowed
  `;
  return row?.allowed === true;
}

export async function followState(db: Db, chat: JohnnyChat) {
  const [row] = await db.$queryRaw<{ table: boolean; acknowledged: boolean }[]>`
    SELECT f.table_room AS "table", EXISTS (
      SELECT 1 FROM secondfire_johnny_acknowledgements a WHERE a.room_id = f.room_id
    ) AS acknowledged FROM secondfire_johnny_followed f
    WHERE CASE WHEN ${chat.kind} = 'room' THEN f.room_id::text ELSE f.thread_id END = ${chat.id}
  `;
  return row;
}

export async function openCase(
  db: Db,
  prisma: PrismaClient,
  actor: ChatActor,
  chat: JohnnyChat,
  input: {
    kind: JohnnyCase["kind"];
    text: string;
    source: string;
    botId?: string;
    needsApproval?: boolean;
  },
) {
  const id = randomUUID();
  const body = await chatContent(prisma, actor).seal(
    "koala_johnny_cases",
    id,
    actor.spaceId,
    redactSecrets(input.text.slice(0, 600), []),
  );
  const [row] = await db.$queryRaw<{ id: string }[]>`
    INSERT INTO secondfire_johnny_cases
      (id, space_id, room_id, thread_id, requester_id, requester_name, kind, source_key, body,
        caller_bot_id, needs_approval)
    VALUES (${id}::uuid, ${actor.spaceId},
      ${chat.kind === "room" ? chat.id : null}::uuid,
      ${chat.kind === "native" ? chat.id : null},
      ${actor.userId}, ${actor.name}, ${input.kind}, ${input.source}, ${body},
      ${input.botId ?? null}, ${input.needsApproval ?? false})
    ON CONFLICT (space_id, requester_id, source_key) DO NOTHING RETURNING id
  `;
  if (
    row &&
    input.kind === "mention" &&
    /^@johnny[, ]+controlla le chat[.! ]*$/iu.test(input.text.trim())
  )
    await requestReview(db, actor, "mention");
  return row?.id;
}

type JohnnySend = {
  text?: string;
  clientNonce?: string;
  replyToMessageId?: string;
};

export async function johnnyMessageKind(
  db: Db,
  actor: PilotActor,
  chat: JohnnyChat,
  input: JohnnySend,
) {
  if (
    !pilotEnabled() ||
    !johnnyEnabled() ||
    actor.userId === johnnyReviewer() ||
    !input.text?.trim() ||
    input.clientNonce?.startsWith("koala-program:") ||
    !(await chatReadable(db, chat))
  )
    return;
  const follow = await followState(db, chat);
  if (follow?.table && !follow.acknowledged)
    throw new PilotPermissionError(
      "FORBIDDEN",
      "Conferma «Ho capito» prima di scrivere al tavolo.",
    );
  if (mentionsJohnny(input.text)) return "mention" as const;
  if (follow) return "follow" as const;
}

export function prepareNativeCase(
  prisma: PrismaClient,
  actor: PilotActor,
  chat: JohnnyChat,
  input: JohnnySend,
  kind: "mention" | "follow",
) {
  const source = `native:${chat.id}:${input.clientNonce ?? randomUUID()}`;
  return async (tx: Prisma.TransactionClient) => {
    const currentKind = await johnnyMessageKind(tx, actor, chat, input);
    if (currentKind !== kind) return;
    const author = found((await loadMessageAuthor(tx, actor.userId)) ?? undefined);
    await openCase(tx, prisma, { ...actor, name: author.name }, chat, {
      kind,
      text: input.text!,
      source,
    });
  };
}

export async function postNative(
  tx: Prisma.TransactionClient,
  actor: PilotActor,
  input: {
    threadId: string;
    text: string;
    author: { id: string; name: string };
    nonce?: string;
    replyTo?: string;
    stage?: (messageId: string) => Promise<string | undefined>;
  },
) {
  const { threadId, author } = input;
  const blocks = [{ kind: "text" as const, text: input.text }];
  const message = await createThreadMessageInTransaction(tx, {
    threadId,
    role: "user",
    authorUserId: author.id,
    blocks,
    clientNonce: input.nonce,
    replyToMessageId: input.replyTo,
  });
  const thread = await tx.thread.findUniqueOrThrow({
    where: { id: threadId },
    select: { botId: true, groupId: true },
  });
  const runId = await input.stage?.(message.id);
  const event = await appendEventInTransaction(tx, {
    spaceId: actor.spaceId,
    threadId,
    botId: thread.botId ?? thread.groupId ?? threadId,
    type: "thread.message.created",
    runId,
    payload: {
      messageId: message.id,
      seq: message.seq,
      role: "user",
      blocks,
      author,
      replyToMessageId: input.replyTo,
      runIds: runId ? [runId] : [],
    },
  });
  return { message, eventSeq: event.seq, runId };
}

export async function keepNativeJohnnyMessage(
  { prisma, events }: { prisma: PrismaClient; events: JohnnyEvents },
  actor: PilotActor,
  chat: JohnnyChat,
  input: JohnnySend,
  kind: "mention" | "follow",
  // Runs under the thread's lock, in the transaction that stores the message (the chat send
  // queue removes the cards this message carries there).
  whileLocked?: (tx: Prisma.TransactionClient) => Promise<void>,
) {
  // A conflict PostgreSQL reports (a deadlock with a queue change) stores the message again.
  const posted = await withTransactionRetry(() =>
    prisma.$transaction(async (tx) => {
      if (!(await spaceTakesWork(tx, actor.spaceId)) || !(await chatReadable(tx, chat)))
        found(undefined);
      await tx.$queryRaw`SELECT id FROM threads WHERE id = ${chat.id} FOR UPDATE`;
      const earlier = input.clientNonce
        ? await tx.message.findFirst({
            where: {
              threadId: chat.id,
              clientNonce: input.clientNonce,
              authorUserId: actor.userId,
            },
          })
        : undefined;
      if (earlier) return { message: earlier, eventSeq: undefined };
      await whileLocked?.(tx);
      const author = found((await loadMessageAuthor(tx, actor.userId)) ?? undefined);
      const parent =
        input.replyToMessageId &&
        (await tx.message.findFirst({
          where: { id: input.replyToMessageId, threadId: chat.id },
          select: { id: true },
        }));
      const result = await postNative(tx, actor, {
        threadId: chat.id,
        text: input.text!,
        author,
        nonce: input.clientNonce,
        replyTo: parent ? parent.id : undefined,
      });
      await openCase(tx, prisma, { ...actor, name: author.name }, chat, {
        kind,
        text: input.text!,
        source: `message:${result.message.id}`,
      });
      return result;
    }),
  );
  if (posted.eventSeq !== undefined) await events.notify(chat.id, posted.eventSeq);
  await changed(events, actor);
  return {
    seq: posted.message.seq,
    taskId: "",
    runId: "",
    runIds: [],
    personCallOnly: true as const,
  };
}

export async function readCases(db: Db, actor: PilotActor, id?: string, lock = false) {
  if (lock)
    await db.$queryRaw`SELECT id FROM secondfire_johnny_cases
      WHERE space_id = ${actor.spaceId} AND id = ${id}::uuid FOR UPDATE`;
  return db.$queryRaw<JohnnyCase[]>`
    SELECT id, kind, space_id AS "spaceId", room_id AS "roomId", thread_id AS "threadId",
      requester_id AS "requesterId", requester_name AS "requesterName", body,
      caller_bot_id AS "callerBotId", created_at AS "createdAt", delivered_at AS "deliveredAt",
      note, note_at AS "noteAt", closed_at AS "closedAt", answer_id AS "answerId",
      teaching, needs_approval AS "needsApproval"
    FROM secondfire_johnny_cases WHERE space_id = ${actor.spaceId}
      AND (${id ?? null}::uuid IS NOT NULL AND id = ${id ?? null}::uuid OR
        ${id ?? null}::uuid IS NULL AND closed_at IS NULL)
    ORDER BY created_at, id
  `;
}

export async function answerCase(
  {
    prisma,
    events,
    wakeJohnnyRun,
  }: { prisma: PrismaClient; events: JohnnyEvents; wakeJohnnyRun: (id: string) => Promise<void> },
  actor: PilotActor,
  id: string,
  text: string,
) {
  const response = await prisma.$transaction(async (tx) => {
    const row = found((await readCases(tx, actor, id, true))[0]);
    if (!(await caseRequesterCanRead(prisma, actor, row))) found(undefined);
    if (row.answerId) {
      const earlier = row.threadId
        ? await tx.message.findUnique({
            where: { id: row.answerId },
            select: { runId: true },
          })
        : undefined;
      return { messageId: row.answerId, runId: earlier?.runId ?? undefined };
    }
    if (row.closedAt) found(undefined);
    const target = targetOf(row);
    const body = redactSecrets(text, []);
    let messageId: string;
    let eventSeq: number | undefined;
    let runId: string | undefined;
    if (row.roomId) {
      messageId = randomUUID();
      const sealed = await chatContent(prisma, actor).seal(
        "koala_pilot_chat_messages",
        messageId,
        row.roomId,
        body,
      );
      await tx.$executeRaw`
        INSERT INTO secondfire_pilot_chat_messages (id, chat_id, author_id, author_name, body)
        VALUES (${messageId}::uuid, ${row.roomId}::uuid, ${actor.userId}, 'Johnny', ${sealed})
      `;
    } else {
      const posted = await postNative(tx, actor, {
        threadId: target.id,
        text: body,
        author: { id: actor.userId, name: "Johnny" },
        nonce: `koala-johnny-answer:${id}`,
        stage:
          row.kind === "follow"
            ? undefined
            : (messageId) =>
                stageJohnnyTurn(tx, prisma, {
                  spaceId: actor.spaceId,
                  threadId: target.id,
                  text: body,
                  messageId,
                  botId: row.callerBotId ?? undefined,
                }),
      });
      messageId = posted.message.id;
      eventSeq = posted.eventSeq;
      runId = posted.runId;
    }
    const teaching =
      row.kind === "agent"
        ? await chatContent(prisma, actor).seal("koala_johnny_teaching", id, actor.spaceId, body)
        : null;
    await tx.$executeRaw`
      UPDATE secondfire_johnny_cases SET closed_at = statement_timestamp(), answer_id = ${messageId},
        teaching = ${teaching}, approved_at =
          CASE WHEN ${teaching}::text IS NOT NULL AND NOT needs_approval THEN statement_timestamp() END
      WHERE space_id = ${actor.spaceId} AND id = ${id}::uuid
    `;
    return { messageId, runId, eventSeq, threadId: row.threadId };
  });
  if (response.threadId && response.eventSeq !== undefined)
    await events.notify(response.threadId, response.eventSeq);
  if (response.runId) await wakeJohnnyRun(response.runId);
  await changed(events, actor);
  await recordAuditEvent({
    action: "secondfire.johnny.answer",
    actor: { type: "user", id: actor.userId },
    spaceId: actor.spaceId,
    target: { type: "johnny_case", id },
    outcome: "success",
  });
  return { ok: true as const, messageId: response.messageId, woke: Boolean(response.runId) };
}
