import * as z from "zod";
import { Id } from "../ids.js";
import { THREAD_MESSAGE_TEXT_MAX_LENGTH } from "./thread.js";
import { sendHasContent, threadSendInput, threadSendOutput, threadTarget } from "./thread-send.js";

/** The queue's HTTP routes: `GET` reads one chat's queue, `POST /submit` and `POST /action` change it. */
export const CHAT_QUEUE_PATH = "/api/secondfire/chat-queue";

/** The code of Send all refused because the bot is working. */
export const CHAT_QUEUE_BUSY_ERROR_CODE = "CHAT_QUEUE_BUSY";
/** The code of an edit refused because the card was sent, deleted or taken by another edit. */
export const CHAT_QUEUE_GONE_ERROR_CODE = "CHAT_QUEUE_GONE";
/** The code of a queue request the server could not read, or a card left with nothing to send. */
export const CHAT_QUEUE_INVALID_ERROR_CODE = "CHAT_QUEUE_INVALID";
/** The code of a queue request for a chat the person cannot see, or that is gone. */
export const CHAT_QUEUE_NO_CHAT_ERROR_CODE = "CHAT_QUEUE_NO_CHAT";
/** The code of a queued file that is gone, or that this chat's sends may not carry. */
export const CHAT_QUEUE_FILE_UNAVAILABLE_ERROR_CODE = "CHAT_QUEUE_FILE_UNAVAILABLE";

const send = threadSendInput.shape;

/** A plain composer send, its files already uploaded: the server sends it at once or queues it. */
export const ChatQueueSubmitInput = threadTarget
  .safeExtend({
    text: send.text,
    mentions: send.mentions,
    artifactIds: send.artifactIds,
    clientNonce: z.string().min(1).max(200),
    /** The chat the client shows; the send is refused when the bot's chat for this person moved. */
    expectedThreadId: Id.optional(),
  })
  .refine(sendHasContent, { message: "Provide text or at least one attachment", path: ["text"] });
export type ChatQueueSubmitInput = z.infer<typeof ChatQueueSubmitInput>;

const card = Id;
const lease = z.string().min(1).max(100);

/**
 * A change to one chat's queue; the body also names the chat (`botId` or `groupId`), and the
 * thread the client shows: the change is refused when the bot's chat for this person moved.
 */
export const ChatQueueAction = z
  .discriminatedUnion("action", [
    /** Send the first card if the bot is idle: a client asks when the chat it shows becomes idle. */
    z.object({ action: z.literal("drain") }),
    /** Clear a pause left by Stop or a failed turn. */
    z.object({ action: z.literal("resume") }),
    z.object({ action: z.literal("clear") }),
    /** Every card as one message, only while the bot is idle; `ids`, the cards on screen, in order. */
    z.object({ action: z.literal("send-all"), ids: z.array(card).min(1).max(500) }),
    /** Into the running turn, or at once when idle; refused while a question waits. */
    z.object({ action: z.literal("send-now"), id: card }),
    /** A card held because the model cannot see its pictures: send them as files. */
    z.object({ action: z.literal("send-as-file"), id: card }),
    z.object({ action: z.literal("delete"), id: card }),
    /** Put the card before another, or last with `before: null`. */
    z.object({ action: z.literal("move"), id: card, before: card.nullable() }),
    /** Holds automatic sending at this card until the edit ends; answers with the lease. */
    z.object({ action: z.literal("edit-start"), id: card }),
    /** Empty words are kept only on a card with files. */
    z.object({
      action: z.literal("edit-save"),
      id: card,
      lease,
      text: z.string().max(THREAD_MESSAGE_TEXT_MAX_LENGTH),
    }),
    z.object({ action: z.literal("edit-cancel"), id: card, lease }),
  ])
  .and(z.object({ expectedThreadId: Id.optional() }));
export type ChatQueueAction = z.infer<typeof ChatQueueAction>;

export const ChatQueueCard = z.object({
  id: Id,
  text: z.string(),
  mentions: send.mentions,
  files: z.array(z.object({ id: Id, name: z.string() })),
  state: z.enum(["waiting", "sending", "held"]),
  /** Why a held card did not go: `picture`, the model cannot see its pictures or, with the server's words, could not be checked; `refused`, with the server's words. */
  hold: z
    .object({
      reason: z.enum(["picture", "refused"]),
      message: z.string().optional(),
      /** The refusal's stable code, for the client's own words. */
      code: z.string().optional(),
    })
    .optional(),
  /** Someone is editing it, here or on another device: it does not go on its own meanwhile. */
  editing: z.boolean(),
});
export type ChatQueueCard = z.infer<typeof ChatQueueCard>;

export const ChatQueueView = z.object({
  threadId: Id,
  cards: z.array(ChatQueueCard),
  /** Stop or a failed turn paused the queue until Resume or a new send. */
  paused: z.enum(["stopped", "failed"]).nullable(),
  /** A turn is working in the chat. */
  busy: z.boolean(),
  /** The bot waits on the person (a question, an approval, a takeover): nothing goes on its own. */
  asking: z.boolean(),
});
export type ChatQueueView = z.infer<typeof ChatQueueView>;

export const ChatQueueSubmitOutput = z.union([
  z.object({ queued: z.literal(true), queue: ChatQueueView }),
  z.object({ queued: z.literal(false), sent: threadSendOutput }),
]);
export type ChatQueueSubmitOutput = z.infer<typeof ChatQueueSubmitOutput>;

export const ChatQueueActionOutput = z.object({ queue: ChatQueueView, lease: lease.optional() });
export type ChatQueueActionOutput = z.infer<typeof ChatQueueActionOutput>;

/** A refused queue request: the message, its stable code, and what the client acts on. */
export type ChatQueueErrorBody = {
  error: string;
  code?: string;
  status: number;
  data?: unknown;
};
