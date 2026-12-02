import { oc } from "@orpc/contract";
import * as z from "zod";
import { Id, IsoDate } from "./ids.js";
import { KoalaDataLevelSchema } from "./koala-data-levels.js";
import {
  KOALA_SOURCE_MAX_BYTES,
  KoalaSourceSchema,
  KoalaSourceVersionSchema,
} from "./koala-practice-memory.js";
import { ModelOAuthBeginSchema } from "./models/model-connections.js";

/**
 * Koala fork, chat di pratica (20/11/2026): the dedicated chat of a practice between the company
 * and the consultant invited to it. The same procedures serve both sides. A company person
 * always works in their own space; a consultant names the company (`spaceId`) and the database
 * checks the invitation before reading anything. Who sees what is decided there, never here.
 */
export const KOALA_PRACTICE_CHAT_TEXT_MAX = 4_000;
export const KOALA_PRACTICE_REQUEST_TITLE_MAX = 300;
export const KoalaChatSideSchema = z.enum(["company", "consultant"]);
export type KoalaChatSideName = z.infer<typeof KoalaChatSideSchema>;
export const KoalaRequestStatusSchema = z.enum(["open", "waiting", "done"]);
export type KoalaRequestStatusName = z.infer<typeof KoalaRequestStatusSchema>;

export const KoalaPracticeChatSchema = z.object({
  practiceId: Id,
  spaceId: Id,
  title: z.string(),
  clientName: z.string(),
  status: z.enum(["open", "archived"]),
  side: KoalaChatSideSchema,
  people: z.array(z.object({ userId: Id, name: z.string(), side: KoalaChatSideSchema })),
  openRequests: z.number().int().nonnegative(),
  lastMessageAt: IsoDate.nullable(),
  /** The person may put an agent in the chat and invite the consultant. */
  canManage: z.boolean(),
  /** The practice's agent, when the company put one in the chat. */
  agent: z
    .object({ name: z.string(), color: z.string().nullable(), koalaAppearance: z.unknown() })
    .nullable(),
});
export type KoalaPracticeChatDto = z.infer<typeof KoalaPracticeChatSchema>;

export const KoalaPracticeMessageSchema = z.object({
  id: Id,
  kind: z.enum(["person", "agent"]),
  side: KoalaChatSideSchema,
  authorUserId: Id.nullable(),
  authorName: z.string(),
  agentName: z.string().nullable(),
  text: z.string(),
  replyToId: Id.nullable(),
  citations: z.array(Id),
  document: z
    .object({
      sourceId: Id,
      versionId: Id,
      fileName: z.string(),
      version: z.number().int(),
      /** Livelli: the level of that file; none chosen is Privato. */
      level: KoalaDataLevelSchema,
    })
    .nullable(),
  createdAt: IsoDate,
  mine: z.boolean(),
});
export type KoalaPracticeMessageDto = z.infer<typeof KoalaPracticeMessageSchema>;

export const KoalaPracticeRequestSchema = z.object({
  id: Id,
  title: z.string(),
  side: KoalaChatSideSchema,
  status: KoalaRequestStatusSchema,
  createdByName: z.string(),
  createdAt: IsoDate,
  updatedAt: IsoDate,
  updatedByName: z.string().nullable(),
});
export type KoalaPracticeRequestDto = z.infer<typeof KoalaPracticeRequestSchema>;

export const KoalaPracticeActivitySchema = z.object({
  id: z.string(),
  kind: z.enum([
    "document",
    "request.opened",
    "request.open",
    "request.waiting",
    "request.done",
    "person.joined",
    "person.left",
    "agent.answered",
    "episode",
  ]),
  at: IsoDate,
  who: z.string().nullable(),
  label: z.string(),
  side: KoalaChatSideSchema.nullable(),
});
export type KoalaPracticeActivityDto = z.infer<typeof KoalaPracticeActivitySchema>;

/**
 * What happened to a question for the agent: answered; no agent in the chat; the writer has no
 * model connected (the consultant is shown how to connect theirs, nobody else's is used); failed.
 */
export const KoalaPracticeAgentStatusSchema = z.enum([
  "answered",
  "no_agent",
  "no_model",
  "failed",
]);
export type KoalaPracticeAgentStatus = z.infer<typeof KoalaPracticeAgentStatusSchema>;

/** A document of the practice as the chat shows it: each version with its level. */
export const KoalaPracticeDocumentSchema = KoalaSourceSchema.extend({
  versions: z.array(KoalaSourceVersionSchema.extend({ level: KoalaDataLevelSchema })),
});
export type KoalaPracticeDocumentDto = z.infer<typeof KoalaPracticeDocumentSchema>;

export const KoalaPracticeChatModelSchema = z.object({
  provider: z.string(),
  modelId: z.string(),
  label: z.string(),
  /** Koala fork: false when Koala Gateway no longer admits this saved model. */
  available: z.boolean().optional(),
});

/** Which chat: the practice, and for a consultant the company it belongs to. */
const Where = { spaceId: Id.optional(), practiceId: Id };

export const practiceChatContract = {
  list: oc.input(z.object({}).optional()).output(
    z.object({
      side: KoalaChatSideSchema,
      companies: z.array(
        z.object({ spaceId: Id, name: z.string(), chats: z.array(KoalaPracticeChatSchema) }),
      ),
    }),
  ),
  messages: oc.input(z.object({ ...Where, after: IsoDate.optional() })).output(
    z.object({
      chat: KoalaPracticeChatSchema,
      messages: z.array(KoalaPracticeMessageSchema).max(200),
    }),
  ),
  send: oc
    .input(
      z.object({
        ...Where,
        text: z.string().trim().min(1).max(KOALA_PRACTICE_CHAT_TEXT_MAX),
        /** Ask the practice's agent: it answers in the chat with the writer's own model. */
        askAgent: z.boolean().optional(),
      }),
    )
    .output(
      z.object({
        message: KoalaPracticeMessageSchema,
        reply: KoalaPracticeMessageSchema.nullable(),
        agent: z
          .object({ status: KoalaPracticeAgentStatusSchema, detail: z.string().nullable() })
          .nullable(),
      }),
    ),
  /**
   * The writer's own model for the chat's agent. For a consultant: the model of their own
   * account, and the models they may connect with a key of their own (Koala Gateway admits).
   */
  model: oc
    .input(z.object({ spaceId: Id.optional(), practiceId: Id.optional() }).optional())
    .output(
      z.object({
        side: KoalaChatSideSchema,
        model: KoalaPracticeChatModelSchema.nullable(),
        choices: z.array(z.object({ provider: z.string(), models: z.array(z.string()) })),
        /** Subscriptions the consultant may sign in to (Claude, ChatGPT, Grok…), as admitted. */
        subscriptions: z.array(
          z.object({ provider: z.string(), label: z.string(), models: z.array(z.string()) }),
        ),
      }),
    ),
  /**
   * Consultant side: sign in to a subscription of their own (OAuth), as company people do in
   * Settings. The connection is saved in their account; the company's are never used.
   */
  beginOAuth: oc
    .input(
      z.object({
        provider: z.string().trim().min(1).max(100),
        modelId: z.string().trim().min(1).max(200),
        /** No loopback listener: the provider shows a code to paste. */
        codePage: z.boolean().optional(),
      }),
    )
    .output(ModelOAuthBeginSchema),
  submitOAuthCode: oc
    .input(z.object({ loginId: z.string(), code: z.string().trim().min(1).max(8_192) }))
    .output(z.object({ ok: z.literal(true) })),
  completeOAuth: oc
    .input(z.object({ loginId: z.string() }))
    .output(
      z.discriminatedUnion("status", [
        z.object({ status: z.literal("pending") }),
        z.object({ status: z.literal("ready") }),
        z.object({ status: z.literal("error"), error: z.string() }),
      ]),
    ),
  finishOAuth: oc
    .input(z.object({ loginId: z.string() }))
    .output(z.object({ model: KoalaPracticeChatModelSchema })),
  cancelOAuth: oc
    .input(z.object({ loginId: z.string() }))
    .output(z.object({ ok: z.literal(true) })),
  /** Consultant side: connect a model of their own account with their own key. */
  connectModel: oc
    .input(
      z.object({
        provider: z.string().trim().min(1).max(100),
        modelId: z.string().trim().min(1).max(200),
        apiKey: z.string().trim().min(1).max(8_000),
      }),
    )
    .output(z.object({ model: KoalaPracticeChatModelSchema })),
  /**
   * Company side, «Invita il commercialista»: a consultant of the company with that email joins
   * the practice at once; anyone else gets the company's consultant invitation (the owner's, as
   * today) and joins this practice, and only it, when they accept.
   */
  inviteConsultant: oc
    .input(z.object({ practiceId: Id, email: z.string().trim().min(3).max(320) }))
    .output(
      z.object({
        status: z.enum(["added", "invited"]),
        /** The link to send, for a new consultant. */
        url: z.string().nullable(),
        expiresAt: IsoDate.nullable(),
      }),
    ),
  invites: oc.input(z.object({ practiceId: Id })).output(
    z.object({
      invites: z.array(
        z.object({
          id: Id,
          email: z.string(),
          createdAt: IsoDate,
          expiresAt: IsoDate,
          invitedByName: z.string().nullable(),
        }),
      ),
    }),
  ),
  cancelInvite: oc
    .input(z.object({ practiceId: Id, inviteId: Id }))
    .output(z.object({ ok: z.literal(true) })),
  /** Company side: the agents a practice manager may put in the chat. */
  agentChoices: oc
    .input(z.object({ practiceId: Id }))
    .output(z.object({ agents: z.array(z.object({ botId: Id, name: z.string() })) })),
  /** Company side: put an agent in the chat, or take it out with null. */
  setAgent: oc
    .input(z.object({ practiceId: Id, botId: Id.nullable() }))
    .output(z.object({ chat: KoalaPracticeChatSchema })),
  documents: oc
    .input(z.object(Where))
    .output(z.object({ documents: z.array(KoalaPracticeDocumentSchema) })),
  upload: oc
    .input(
      z.object({
        ...Where,
        fileName: z.string().trim().min(1).max(255),
        mimeType: z.string().trim().min(1).max(255),
        contentBase64: z
          .string()
          .min(1)
          .max(Math.ceil(KOALA_SOURCE_MAX_BYTES / 3) * 4),
        text: z.string().trim().max(KOALA_PRACTICE_CHAT_TEXT_MAX).optional(),
        /** Livelli: chosen by whoever uploads, company or consultant; absent means Privato. */
        level: KoalaDataLevelSchema.optional(),
      }),
    )
    .output(z.object({ message: KoalaPracticeMessageSchema })),
  download: oc
    .input(z.object({ ...Where, versionId: Id }))
    .output(z.object({ fileName: z.string(), mimeType: z.string(), contentBase64: z.string() })),
  requests: oc
    .input(z.object(Where))
    .output(z.object({ requests: z.array(KoalaPracticeRequestSchema) })),
  openRequest: oc
    .input(
      z.object({
        ...Where,
        title: z.string().trim().min(1).max(KOALA_PRACTICE_REQUEST_TITLE_MAX),
      }),
    )
    .output(z.object({ request: KoalaPracticeRequestSchema })),
  setRequest: oc
    .input(z.object({ ...Where, requestId: Id, status: KoalaRequestStatusSchema }))
    .output(z.object({ request: KoalaPracticeRequestSchema })),
  activity: oc
    .input(z.object(Where))
    .output(z.object({ activity: z.array(KoalaPracticeActivitySchema) })),
};
