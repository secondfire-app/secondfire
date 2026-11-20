import { oc } from "@orpc/contract";
import * as z from "zod";
import { Id, IsoDate } from "./ids.js";
import { KOALA_SOURCE_MAX_BYTES, KoalaSourceSchema } from "./koala-practice-memory.js";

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
    .object({ sourceId: Id, versionId: Id, fileName: z.string(), version: z.number().int() })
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
    .input(z.object({ ...Where, text: z.string().trim().min(1).max(KOALA_PRACTICE_CHAT_TEXT_MAX) }))
    .output(z.object({ message: KoalaPracticeMessageSchema })),
  documents: oc.input(z.object(Where)).output(z.object({ documents: z.array(KoalaSourceSchema) })),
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
