import { createHash, randomUUID } from "node:crypto";
import type {
  Actor,
  ChatQueueAction,
  ChatQueueActionOutput,
  ChatQueueCard,
  ChatQueueSubmitInput,
  ChatQueueSubmitOutput,
  ChatQueueView,
} from "@secondfire/contracts";
import {
  CHAT_QUEUE_BUSY_ERROR_CODE,
  CHAT_QUEUE_FILE_UNAVAILABLE_ERROR_CODE,
  CHAT_QUEUE_INVALID_ERROR_CODE,
  messageTextFits,
  QUESTION_WAITING_ERROR_CODE,
} from "@secondfire/contracts";
import {
  AttachmentValidationError,
  ClientError,
  errorCode,
  isImageInputConfirmation,
  MODEL_IMAGE_INPUT_ERROR,
  selectedPeopleAfterEdit,
  selectedPeopleMovedBy,
} from "@secondfire/core";
import type { Prisma, PrismaClient } from "@secondfire/db";
import {
  ciphertextKeyId,
  contentEncryptionOf,
  decryptText,
  encryptText,
  IsolationError,
  THREAD_LOCK_TRANSACTION_OPTIONS,
  withTransactionRetry,
} from "@secondfire/db";
import { bestEffort } from "@secondfire/logging";
import { resolveGroupSendAttachments, resolveSendAttachments } from "../content/artifacts.js";
import { assertShownThread } from "./chat-moved.js";
import {
  markResumed,
  QuestionWaitingError,
  QueuedCardGoneError,
  sendQueuedCards,
} from "./secondfire-chat-send-queue.js";
import { groupMentionPeople, resolveThreadTarget, sendTargetBotIds } from "./thread-target.js";

type Tx = Prisma.TransactionClient;
type Mentions = ChatQueueSubmitInput["mentions"];

/** The chat a queue belongs to: its thread and its bot or group. */
export type ChatQueueTarget = { threadId: string } & ({ botId: string } | { groupId: string });

/** A send the queue makes for its person, through the same path as the composer's. */
export type ChatQueueSendInput = {
  botId?: string;
  groupId?: string;
  text?: string;
  mentions?: Mentions;
  artifactIds?: string[];
  clientNonce: string;
  expectedThreadId: string;
  imageHandling: "confirm" | "file";
  /** Absent only for the person's own new message, which answers a waiting question. */
  queued?: { questionsOnScreen: string[] };
};
type ChatQueueSent = Extract<ChatQueueSubmitOutput, { queued: false }>["sent"];

export type ChatQueueDeps = {
  prisma: PrismaClient;
  send: (actor: Actor, input: ChatQueueSendInput) => Promise<ChatQueueSent>;
  /** Tells the person's clients their queue changed. */
  changed?: (actor: Actor) => Promise<void>;
  /** The deployment's files-per-message limit, the one its direct sends apply. */
  maxAttachmentsPerMessage?: number;
};

/** What a drain found: a card went, the queue is empty, a turn works, or the person must act. */
type DrainOutcome = "sent" | "empty" | "busy" | "person";

const EDIT_LEASE_MS = 10 * 60_000;
const HOLD_MESSAGE_MAX = 500;
const HOLD_CODE_MAX = 100;

type Row = {
  id: string;
  client_nonce: string;
  body: string;
  artifact_ids: string[];
  state: ChatQueueCard["state"];
  hold_reason: "picture" | "refused" | null;
  hold_message: string | null;
  hold_code: string | null;
  editing: boolean;
  created_at: Date;
};
type Body = { text: string; mentions?: Mentions };
type Card = Row & Body;

const location = (actor: Actor, id: string) => ({
  table: "koala_chat_send_queue",
  rowId: id,
  owner: actor.userId,
  column: "body",
});

async function seal(prisma: PrismaClient, actor: Actor, id: string, body: Body) {
  const json = JSON.stringify(body);
  const ring = contentEncryptionOf(prisma)?.ring;
  if (!ring?.encryptWrites) return json;
  return encryptText(await ring.current(actor.spaceId), location(actor, id), json);
}

async function open(prisma: PrismaClient, actor: Actor, row: Row): Promise<Card> {
  const keyId = ciphertextKeyId(row.body);
  let json = row.body;
  if (keyId) {
    const ring = contentEncryptionOf(prisma)?.ring;
    if (!ring) throw new Error("A queued chat message needs the space encryption key");
    json = decryptText(await ring.byId(keyId), location(actor, row.id), row.body);
  }
  return { ...row, ...(JSON.parse(json) as Body) };
}

/**
 * One change at a time per queue: sends, edits and moves take turns. Then the thread, before any
 * card or Resume row: the order a send takes them in, so a change never holds a row a send
 * waits for while it waits for the send's thread.
 */
async function lock(tx: Tx, actor: Actor, target: ChatQueueTarget) {
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`secondfire-chat-queue:${target.threadId}:${actor.userId}`}, 0))`;
  await tx.$queryRaw`SELECT id FROM threads WHERE id = ${target.threadId} FOR KEY SHARE`;
  // A send claimed by a server that stopped mid-send goes again. Dropping its claim token keeps
  // the old send, should it still arrive, from taking or changing the card.
  await tx.$executeRaw`
    UPDATE secondfire_chat_send_queue SET state = 'waiting', sending_since = NULL, claim = NULL
    WHERE thread_id = ${target.threadId} AND user_id = ${actor.userId}
      AND state = 'sending' AND sending_since < statement_timestamp() - interval '2 minutes'`;
}

/**
 * A change to the queue under its lock. It waits for the thread as a send does, so it has the
 * same time budget. A conflict PostgreSQL reports (a deadlock, a failed serialization) runs the
 * change again.
 */
function inQueue<T>(
  prisma: PrismaClient,
  actor: Actor,
  target: ChatQueueTarget,
  fn: (tx: Tx) => Promise<T>,
) {
  return withTransactionRetry(() =>
    prisma.$transaction(async (tx) => {
      await lock(tx, actor, target);
      return fn(tx);
    }, THREAD_LOCK_TRANSACTION_OPTIONS),
  );
}

async function rows(db: Tx | PrismaClient, actor: Actor, target: ChatQueueTarget) {
  return db.$queryRaw<Row[]>`
    SELECT id::text, client_nonce, body, artifact_ids, state, hold_reason, hold_message, hold_code,
      (edit_lease IS NOT NULL AND edit_lease_until > statement_timestamp()) AS editing, created_at
    FROM secondfire_chat_send_queue
    WHERE thread_id = ${target.threadId} AND user_id = ${actor.userId}
    ORDER BY position, id`;
}

/** Whether a turn works, the bot waits on this person, and a stopped or failed turn paused the queue. */
async function chatState(
  db: Tx | PrismaClient,
  actor: Actor,
  target: ChatQueueTarget,
  oldest?: Date,
) {
  const [state] = await db.$queryRaw<
    {
      busy: boolean;
      asking: boolean;
      ended: string | null;
      ended_at: Date | null;
      resumed_at: Date | null;
    }[]
  >`
    SELECT
      EXISTS (SELECT 1 FROM runs WHERE "threadId" = ${target.threadId}
        AND status IN ('queued', 'leased', 'running')) AS busy,
      EXISTS (SELECT 1 FROM runs WHERE "threadId" = ${target.threadId} AND "userId" = ${actor.userId}
        AND status IN ('waiting_input', 'waiting_takeover')) AS asking,
      last.status AS ended, last.at AS ended_at,
      (SELECT resumed_at FROM secondfire_chat_send_queue_marks
        WHERE thread_id = ${target.threadId} AND user_id = ${actor.userId}) AS resumed_at
    FROM (SELECT 1) AS one
    LEFT JOIN LATERAL (
      SELECT status, COALESCE("completedAt", "updatedAt") AS at FROM runs
      WHERE "threadId" = ${target.threadId}
        AND status IN ('completed', 'failed', 'cancelled')
        -- A stopped Pilot turn pauses everyone's queue, whoever started it.
        AND ("userId" = ${actor.userId} OR status = 'cancelled' AND EXISTS (
          SELECT 1 FROM secondfire_pilot_runs p WHERE p.run_id = runs.id))
      ORDER BY COALESCE("completedAt", "updatedAt") DESC, "createdAt" DESC LIMIT 1
    ) AS last ON true`;
  const endedAt = state?.ended_at;
  // Only a turn that ended after the first card was queued, and after the last Resume, pauses.
  const paused =
    oldest &&
    endedAt &&
    endedAt > oldest &&
    (!state.resumed_at || endedAt > state.resumed_at) &&
    (state.ended === "cancelled" || state.ended === "failed")
      ? state.ended === "cancelled"
        ? ("stopped" as const)
        : ("failed" as const)
      : null;
  return { busy: Boolean(state?.busy), asking: Boolean(state?.asking), paused };
}

function oldestOf(list: readonly Row[]) {
  return list.reduce<Date | undefined>(
    (oldest, row) => (!oldest || row.created_at < oldest ? row.created_at : oldest),
    undefined,
  );
}

/** The queue as the person's clients show it. */
export async function readChatQueue(
  deps: Pick<ChatQueueDeps, "prisma">,
  actor: Actor,
  target: ChatQueueTarget,
): Promise<ChatQueueView> {
  const { prisma } = deps;
  const list = await rows(prisma, actor, target);
  const state = await chatState(prisma, actor, target, oldestOf(list));
  const cards = await Promise.all(list.map((row) => open(prisma, actor, row)));
  const ids = [...new Set(cards.flatMap((card) => card.artifact_ids))];
  const names = new Map(
    (ids.length
      ? await prisma.artifact.findMany({
          where: { id: { in: ids } },
          select: { id: true, name: true },
        })
      : []
    ).map((artifact) => [artifact.id, artifact.name]),
  );
  return {
    threadId: target.threadId,
    ...state,
    cards: cards.map((card) => ({
      id: card.id,
      text: card.text,
      ...(card.mentions?.length ? { mentions: card.mentions } : {}),
      files: card.artifact_ids.map((id) => ({ id, name: names.get(id) ?? "" })),
      state: card.state,
      ...(card.hold_reason
        ? {
            hold: {
              reason: card.hold_reason,
              ...(card.hold_message ? { message: card.hold_message } : {}),
              ...(card.hold_code ? { code: card.hold_code } : {}),
            },
          }
        : {}),
      editing: card.editing,
    })),
  };
}

function sendInput(
  target: ChatQueueTarget,
  card: Pick<Card, "text" | "mentions" | "artifact_ids" | "client_nonce">,
  imageHandling: "confirm" | "file",
): ChatQueueSendInput {
  return {
    ...("botId" in target ? { botId: target.botId } : { groupId: target.groupId }),
    ...(card.text.trim() ? { text: card.text } : {}),
    ...(card.mentions?.length ? { mentions: card.mentions } : {}),
    ...(card.artifact_ids.length ? { artifactIds: card.artifact_ids } : {}),
    clientNonce: card.client_nonce,
    expectedThreadId: target.threadId,
    imageHandling,
    // Nothing the queue sends answers a question: one that waits refuses the send instead.
    queued: { questionsOnScreen: [] },
  };
}

/** The refusal's words when the server turned a send down for a reason the person can act on. */
function refusal(error: unknown): string | undefined {
  if (error instanceof ClientError) return error.message;
  const status = (error as { status?: unknown } | null)?.status;
  if (typeof status === "number" && status >= 400 && status < 500)
    return (error as { message?: string }).message || "Not sent";
  return undefined;
}

/**
 * Sends cards already claimed (`sending`, under the claim's token) as one message and settles
 * them: the send removes them in the transaction that stores the message, and refuses when one
 * was cleared, deleted, edited or claimed again since. A card refused alone is held; otherwise (a
 * question came first, the server failed, or a joined message was refused) each card goes back
 * to how it was before the claim. Every write here names the token, so none reaches a later claim.
 */
async function deliver(
  deps: ChatQueueDeps,
  actor: Actor,
  target: ChatQueueTarget,
  sending: { cards: readonly Card[]; claim: string; resume?: boolean },
  input: ChatQueueSendInput,
) {
  const { cards, claim: token } = sending;
  const ids = cards.map((card) => card.id);
  try {
    await sendQueuedCards(
      { threadId: target.threadId, claim: token, ids, resume: sending.resume ?? false },
      () => deps.send(actor, input),
    );
  } catch (refused) {
    // A file deleted while its card waited is said as such, not as a bare "not found".
    const error =
      errorCode(refused) === QUESTION_WAITING_ERROR_CODE
        ? refused
        : ((await fileGone(deps, actor, target, cards)) ?? refused);
    const picture = isImageInputConfirmation(error);
    // The picture hold itself says that the model cannot see; any other reason needs its words.
    const said = refusal(error);
    const words = picture && said === MODEL_IMAGE_INPUT_ERROR ? undefined : said;
    const held = errorCode(error) !== QUESTION_WAITING_ERROR_CODE && (picture || words);
    await inQueue(deps.prisma, actor, target, async (tx) => {
      if (held && cards.length === 1) {
        const raw = errorCode(error);
        const code = !picture && typeof raw === "string" ? raw.slice(0, HOLD_CODE_MAX) : null;
        await tx.$executeRaw`
          UPDATE secondfire_chat_send_queue SET state = 'held', sending_since = NULL, claim = NULL,
            hold_reason = ${picture ? "picture" : "refused"},
            hold_message = ${words ? words.slice(0, HOLD_MESSAGE_MAX) : null},
            hold_code = ${code}
          WHERE id = ANY(${ids}::uuid[]) AND claim = ${token}::uuid`;
      } else await release(tx, cards, token);
    });
    throw error;
  }
  // A replay of a message already stored under the cards' nonce returns before the transaction
  // that removes them, so the cards still under this claim go here.
  await deps.prisma.$executeRaw`
    DELETE FROM secondfire_chat_send_queue WHERE id = ANY(${ids}::uuid[]) AND claim = ${token}::uuid`;
}

/** Puts cards claimed under `token` back as they were before the claim. */
function release(tx: Tx, cards: readonly Card[], token: string) {
  return tx.$executeRaw`
    UPDATE secondfire_chat_send_queue AS q
    SET state = was.state, sending_since = NULL, claim = NULL,
      hold_reason = was.hold_reason, hold_message = was.hold_message, hold_code = was.hold_code
    FROM unnest(
      ${cards.map((card) => card.id)}::uuid[], ${cards.map((card) => card.state)}::text[],
      ${cards.map((card) => card.hold_reason)}::text[],
      ${cards.map((card) => card.hold_message)}::text[],
      ${cards.map((card) => card.hold_code)}::text[]
    ) AS was(id, state, hold_reason, hold_message, hold_code)
    WHERE q.id = was.id AND q.claim = ${token}::uuid`;
}

/** The refusal for a card's file that is no longer there, if one is gone. */
async function fileGone(
  deps: ChatQueueDeps,
  actor: Actor,
  target: ChatQueueTarget,
  cards: readonly Card[],
) {
  const files = [...new Set(cards.flatMap((card) => card.artifact_ids))];
  if (!files.length) return undefined;
  try {
    await deps.prisma.$transaction((tx) => assertQueueFiles(tx, deps, actor, target, files));
    return undefined;
  } catch (error) {
    // Any other answer about the files leaves the send's own refusal to settle the cards.
    return errorCode(error) === CHAT_QUEUE_FILE_UNAVAILABLE_ERROR_CODE ? error : undefined;
  }
}

/** Marks the cards `sending` under a new token: only the send holding it may settle them. */
async function claim(tx: Tx, ids: readonly string[]) {
  const token = randomUUID();
  await tx.$executeRaw`
    UPDATE secondfire_chat_send_queue
    SET state = 'sending', sending_since = statement_timestamp(), claim = ${token}::uuid,
      hold_reason = NULL, hold_message = NULL, hold_code = NULL
    WHERE id = ANY(${ids}::uuid[])`;
  return token;
}

/**
 * Sends the first card when the chat is idle: no turn works, the bot does not wait on the
 * person, Stop or a failed turn did not pause the queue, and no edit holds the card. Each send
 * starts a turn, so the next card waits for that turn's end and its own drain.
 */
export async function drainChatQueue(
  deps: ChatQueueDeps,
  actor: Actor,
  target: ChatQueueTarget,
): Promise<DrainOutcome> {
  for (;;) {
    const next = await inQueue(deps.prisma, actor, target, async (tx) => {
      const list = await rows(tx, actor, target);
      if (!list.length) return "empty" as const;
      if (list.some((row) => row.state === "sending")) return "busy" as const;
      const head = list[0]!;
      const state = await chatState(tx, actor, target, oldestOf(list));
      // A card that names only people starts no turn, so no turn, question or pause holds it.
      const free =
        (state.busy || state.asking || state.paused) &&
        head.state !== "held" &&
        !head.editing &&
        (await namesOnlyPeople(deps.prisma, actor, target, await open(deps.prisma, actor, head)));
      if (!free) {
        if (state.busy) return "busy" as const;
        if (state.asking || state.paused || head.state === "held" || head.editing)
          return "person" as const;
      }
      return { head, claim: await claim(tx, [head.id]) };
    });
    if (typeof next === "string") return next;
    const card = await open(deps.prisma, actor, next.head);
    try {
      await deliver(
        deps,
        actor,
        target,
        { cards: [card], claim: next.claim },
        sendInput(target, card, "confirm"),
      );
    } catch {
      // The card stays in the queue, held with its reason or waiting for the next turn's end.
      await deps.changed?.(actor);
      return "person";
    }
    await deps.changed?.(actor);
    // A send that started no turn (a stop word, a message only for people) lets the next card go.
  }
}

async function cardFor(tx: Tx, actor: Actor, target: ChatQueueTarget, id: string) {
  const card = (await rows(tx, actor, target)).find((row) => row.id === id);
  if (!card) throw gone();
  return card;
}

/** Send now (or Send as file): into the running turn, or at once when idle; never as an answer. */
async function sendNow(
  deps: ChatQueueDeps,
  actor: Actor,
  target: ChatQueueTarget,
  id: string,
  imageHandling: "confirm" | "file",
) {
  const claimed = await inQueue(deps.prisma, actor, target, async (tx) => {
    const found = await cardFor(tx, actor, target, id);
    if (found.state === "sending") return null;
    if ((await chatState(tx, actor, target)).asking) throw new QuestionWaitingError();
    return { row: found, claim: await claim(tx, [found.id]) };
  });
  if (!claimed) return;
  const card = await open(deps.prisma, actor, claimed.row);
  try {
    await deliver(
      deps,
      actor,
      target,
      { cards: [card], claim: claimed.claim },
      sendInput(target, card, imageHandling),
    );
  } catch (error) {
    // Held or waiting again: the card shows why. Only a question is said in the composer.
    if (errorCode(error) === QUESTION_WAITING_ERROR_CODE) throw error;
  }
}

/**
 * Every card as one message, in order, only while the bot is idle, and only the cards the person
 * sees (`shown`): a card queued, sent or opened for editing elsewhere meanwhile refuses it.
 */
async function sendAll(
  deps: ChatQueueDeps,
  actor: Actor,
  target: ChatQueueTarget,
  shown: readonly string[],
) {
  const claimed = await inQueue(deps.prisma, actor, target, async (tx) => {
    const state = await chatState(tx, actor, target);
    if (state.busy || state.asking)
      throw new ClientError(
        "CONFLICT",
        "Send all works only while the bot is idle.",
        CHAT_QUEUE_BUSY_ERROR_CODE,
      );
    const cards = await rows(tx, actor, target);
    if (
      cards.length !== shown.length ||
      cards.some((row, index) => row.id !== shown[index] || row.state === "sending" || row.editing)
    )
      throw gone();
    return {
      list: cards,
      claim: await claim(
        tx,
        cards.map((row) => row.id),
      ),
    };
  });
  if (!claimed.list.length) return;
  const cards = await Promise.all(claimed.list.map((row) => open(deps.prisma, actor, row)));
  // A card only for people never joins a request to the bot, which would then stay asleep.
  const forPeople = await Promise.all(
    cards.map((card) => namesOnlyPeople(deps.prisma, actor, target, card)),
  );
  const rest = cards.filter((_, index) => !forPeople[index]);
  const parts = rest.length
    ? [...cards.filter((_, index) => forPeople[index]).map((card) => [card]), rest]
    : [cards];
  for (const [index, part] of parts.entries()) {
    try {
      // Send all clears a pause in the transaction that stores the joined message.
      await deliver(
        deps,
        actor,
        target,
        { cards: part, claim: claimed.claim, resume: true },
        sendInput(target, joinedCards(part), "confirm"),
      );
    } catch (error) {
      const unsent = parts.slice(index + 1).flat();
      if (unsent.length)
        await inQueue(deps.prisma, actor, target, (tx) => release(tx, unsent, claimed.claim));
      throw error;
    }
  }
}

/** Cards as one message, in order, with each picked person where their name moved to. */
function joinedCards(cards: readonly Card[]) {
  const mentions = new Map<string, NonNullable<Mentions>[number]>();
  let text = "";
  for (const card of cards) {
    const words = card.text.trim();
    if (text && words) text += "\n\n";
    const moved = text.length - (card.text.length - card.text.trimStart().length);
    text += words;
    for (const mention of selectedPeopleMovedBy(card.mentions ?? [], moved))
      mentions.set(JSON.stringify(mention), mention);
  }
  return {
    text,
    mentions: [...mentions.values()],
    artifact_ids: [...new Set(cards.flatMap((card) => card.artifact_ids))],
    // The same cards joined again are the same message: a retry never stores it twice.
    client_nonce: `queue-all:${createHash("sha256")
      .update(cards.map((card) => card.client_nonce).join("\n"))
      .digest("base64url")}`,
  };
}

/** A message that names only people starts no turn, so it has no turn to wait for. */
async function namesOnlyPeople(
  prisma: PrismaClient,
  actor: Actor,
  target: ChatQueueTarget,
  input: { text?: string; mentions?: Mentions },
) {
  // With one bot, only a teammate picked from the list keeps the bot asleep.
  if ("botId" in target)
    return !sendTargetBotIds({ kind: "bot", botId: target.botId }, input).length;
  const people = await groupMentionPeople(prisma, actor, input);
  if (!people.length) return false;
  const group = await resolveThreadTarget(prisma, actor, { groupId: target.groupId });
  return !sendTargetBotIds(group, input, undefined, people).length;
}

/**
 * A plain composer send. It goes at once when the bot is idle and the queue is empty or stopped
 * (Stop, a failed turn, a held or edited first card), when the bot waits on the person, as
 * their answer, or when it names only people; a new send also clears a pause. Otherwise it waits
 * at the end of the queue.
 */
export async function submitToChatQueue(
  deps: ChatQueueDeps,
  actor: Actor,
  target: ChatQueueTarget,
  input: ChatQueueSubmitInput,
): Promise<ChatQueueSubmitOutput> {
  // Words written for one chat never go to another: the bot may have moved between chats.
  assertShownThread(target, input.expectedThreadId);
  const id = randomUUID();
  const body = await seal(deps.prisma, actor, id, {
    text: input.text ?? "",
    ...(input.mentions?.length ? { mentions: input.mentions } : {}),
  });
  const forPeople = await namesOnlyPeople(deps.prisma, actor, target, input);
  const decision = await inQueue(deps.prisma, actor, target, async (tx) => {
    const list = await rows(tx, actor, target);
    const state = await chatState(tx, actor, target, oldestOf(list));
    const head = list[0];
    const stopped = !head || Boolean(state.paused || head.state === "held" || head.editing);
    if (forPeople || state.asking || (!state.busy && stopped)) return { waiting: list.length > 0 };
    await assertQueueFiles(tx, deps, actor, target, input.artifactIds);
    await tx.$executeRaw`
      INSERT INTO secondfire_chat_send_queue
        (id, space_id, thread_id, user_id, bot_id, group_id, client_nonce, position, body, artifact_ids)
      SELECT ${id}::uuid, ${actor.spaceId}, ${target.threadId}, ${actor.userId},
        ${"botId" in target ? target.botId : null}, ${"groupId" in target ? target.groupId : null},
        ${input.clientNonce},
        COALESCE((SELECT MAX(position) FROM secondfire_chat_send_queue
          WHERE thread_id = ${target.threadId} AND user_id = ${actor.userId}), 0) + 1,
        ${body}, ${input.artifactIds ?? []}::text[]
      ON CONFLICT (thread_id, user_id, client_nonce) DO NOTHING`;
    return "queue" as const;
  });
  if (decision !== "queue") {
    const { queued: _asAnswer, ...own } = sendInput(
      target,
      {
        text: input.text ?? "",
        mentions: input.mentions,
        artifact_ids: input.artifactIds ?? [],
        client_nonce: input.clientNonce,
      },
      "confirm",
    );
    // The message clears a pause where it is stored (`settleQueuedSend`): a refused one keeps it,
    // and a turn it starts that stops or fails pauses the queue again.
    const sent = await deps.send(actor, own);
    // A message that starts no turn (Johnny follows the chat) has no turn end to drain after.
    // The message is stored: a failure here leaves the cards to the next trigger.
    if (decision.waiting)
      await bestEffort(
        "let the chat queue go on after a direct send",
        (async () => {
          await deps.changed?.(actor);
          await drainChatQueue(deps, actor, target);
        })(),
      );
    return { queued: false, sent };
  }
  await deps.changed?.(actor);
  await drainChatQueue(deps, actor, target);
  return { queued: true, queue: await readChatQueue(deps, actor, target) };
}

/** One change to a queue; answers with the queue as it stands, and an edit's lease. */
export async function changeChatQueue(
  deps: ChatQueueDeps,
  actor: Actor,
  target: ChatQueueTarget,
  change: ChatQueueAction,
): Promise<ChatQueueActionOutput> {
  // A change meant for the queue on screen never reaches another chat the bot moved to. Ending
  // an edit is the exception: its lease names the card, wherever the bot's chat is now.
  if (change.action !== "edit-cancel") assertShownThread(target, change.expectedThreadId);
  const { prisma } = deps;
  const inLock = <T>(fn: (tx: Tx) => Promise<T>) => inQueue(prisma, actor, target, fn);
  let lease: string | undefined;
  switch (change.action) {
    case "drain":
      break;
    case "resume":
      await inLock((tx) => markResumed(tx, actor, target.threadId));
      break;
    case "clear":
      await inLock(
        (tx) => tx.$executeRaw`
          DELETE FROM secondfire_chat_send_queue
          WHERE thread_id = ${target.threadId} AND user_id = ${actor.userId} AND state <> 'sending'`,
      );
      break;
    case "delete":
      await inLock(
        (tx) => tx.$executeRaw`
          DELETE FROM secondfire_chat_send_queue
          WHERE id = ${change.id}::uuid AND thread_id = ${target.threadId}
            AND user_id = ${actor.userId} AND state <> 'sending'`,
      );
      break;
    case "move":
      await inLock(async (tx) => {
        const order = (await rows(tx, actor, target)).map((row) => row.id);
        if (!order.includes(change.id) || change.before === change.id) return;
        const rest = order.filter((id) => id !== change.id);
        const at = change.before === null ? rest.length : rest.indexOf(change.before);
        if (at < 0) return;
        rest.splice(at, 0, change.id);
        await tx.$executeRaw`
          UPDATE secondfire_chat_send_queue AS q SET position = moved.position
          FROM unnest(${rest}::uuid[]) WITH ORDINALITY AS moved(id, position)
          WHERE q.id = moved.id`;
      });
      break;
    case "edit-start": {
      const held = randomUUID();
      await inLock(async (tx) => {
        const row = await cardFor(tx, actor, target, change.id);
        if (row.state === "sending") throw gone();
        // The last device to start an edit holds it; an earlier one's save is refused.
        await tx.$executeRaw`
          UPDATE secondfire_chat_send_queue SET edit_lease = ${held},
            edit_lease_until = statement_timestamp() + ${`${EDIT_LEASE_MS} milliseconds`}::interval
          WHERE id = ${row.id}::uuid`;
      });
      lease = held;
      break;
    }
    case "edit-save": {
      const row = await inLock((tx) => cardFor(tx, actor, target, change.id));
      // A card with files may lose its caption; one without needs words, as any send does.
      if (!messageTextFits(change.text) || (!change.text.trim() && !row.artifact_ids.length))
        throw new ClientError(
          "BAD_REQUEST",
          "A queued message needs words or a file, within the message length.",
          CHAT_QUEUE_INVALID_ERROR_CODE,
        );
      const card = await open(prisma, actor, row);
      const body = await seal(prisma, actor, change.id, {
        text: change.text,
        ...(card.mentions?.length
          ? { mentions: selectedPeopleAfterEdit(card.mentions, card.text, change.text) }
          : {}),
      });
      await inLock(async (tx) => {
        // An edit can fix what the server refused, so a refused card waits again. New words are
        // a new send: a nonce an earlier send already used would replay the old words instead.
        const saved = await tx.$executeRaw`
          UPDATE secondfire_chat_send_queue
          SET body = ${body}, edit_lease = NULL, edit_lease_until = NULL,
            client_nonce = ${`queue-edit:${randomUUID()}`},
            state = CASE WHEN hold_reason = 'refused' THEN 'waiting' ELSE state END,
            hold_message = CASE WHEN hold_reason = 'refused' THEN NULL ELSE hold_message END,
            hold_code = CASE WHEN hold_reason = 'refused' THEN NULL ELSE hold_code END,
            hold_reason = CASE WHEN hold_reason = 'refused' THEN NULL ELSE hold_reason END
          WHERE id = ${change.id}::uuid AND thread_id = ${target.threadId}
            AND edit_lease = ${change.lease} AND state <> 'sending'`;
        if (!saved) throw gone();
      });
      break;
    }
    case "edit-cancel":
      await inLock(
        (tx) => tx.$executeRaw`
          UPDATE secondfire_chat_send_queue SET edit_lease = NULL, edit_lease_until = NULL
          WHERE id = ${change.id}::uuid AND user_id = ${actor.userId} AND edit_lease = ${change.lease}`,
      );
      break;
    case "send-now":
    case "send-as-file":
      await sendNow(
        deps,
        actor,
        target,
        change.id,
        change.action === "send-as-file" ? "file" : "confirm",
      );
      break;
    case "send-all":
      await sendAll(deps, actor, target, change.ids);
      break;
  }
  await deps.changed?.(actor);
  if (change.action !== "edit-start") await drainChatQueue(deps, actor, target);
  return { queue: await readChatQueue(deps, actor, target), ...(lease ? { lease } : {}) };
}

/** Queued files pass the checks the chat's own send makes: this chat's, and not another's private ones. */
async function assertQueueFiles(
  tx: Tx,
  deps: Pick<ChatQueueDeps, "maxAttachmentsPerMessage">,
  actor: Actor,
  target: ChatQueueTarget,
  artifactIds: string[] | undefined,
) {
  if (!artifactIds?.length) return;
  try {
    if ("botId" in target) {
      const thread = await tx.thread.findUnique({
        where: { id: target.threadId },
        select: { memberUserId: true },
      });
      await resolveSendAttachments(
        { prisma: tx, maxAttachmentsPerMessage: deps.maxAttachmentsPerMessage },
        actor,
        target.botId,
        artifactIds,
        thread?.memberUserId ?? null,
      );
    } else {
      const members = await tx.chatGroupMember.findMany({
        where: { groupId: target.groupId },
        select: { botId: true },
      });
      await resolveGroupSendAttachments(
        { prisma: tx, maxAttachmentsPerMessage: deps.maxAttachmentsPerMessage },
        actor,
        target.groupId,
        members.map((member) => member.botId),
        artifactIds,
      );
    }
  } catch (error) {
    if (error instanceof AttachmentValidationError)
      throw new ClientError("BAD_REQUEST", error.message);
    if (!(error instanceof IsolationError)) throw error;
    throw new ClientError(
      "NOT_FOUND",
      "A file in this message is not available in this chat.",
      CHAT_QUEUE_FILE_UNAVAILABLE_ERROR_CODE,
    );
  }
}

function gone() {
  return new QueuedCardGoneError();
}
