import { oc } from "@orpc/contract";
import * as z from "zod";
import { Id, IsoDate } from "./ids.js";
import { KoalaEffectiveAccessSchema, KoalaPrivateChatPolicySchema } from "./koala-access.js";

export const KoalaChatRecipientSchema = z.strictObject({
  kind: z.enum(["team", "user", "everyone"]),
  id: Id,
});
export type KoalaChatRecipient = z.infer<typeof KoalaChatRecipientSchema>;
export const KoalaChatFeatureSchema = z.enum([
  "actions",
  "email",
  "files",
  "computer",
  "instructions",
  "memory",
  "activity",
]);
export type KoalaChatFeature = z.infer<typeof KoalaChatFeatureSchema>;
export const KoalaChatSummarySchema = z.object({
  threadId: Id,
  botId: Id,
  ownerUserId: Id,
  ownerName: z.string(),
  title: z.string(),
  kind: z.enum(["personal", "primary"]),
  isLegacy: z.boolean(),
  owned: z.boolean(),
  shared: z.boolean(),
  oversight: z.boolean(),
  readOnly: z.boolean(),
  unread: z.boolean(),
  hasPrivateData: z.boolean().optional(),
  version: z.number().int().nonnegative(),
  updatedAt: IsoDate,
  /** When the chat was opened: a chat without a title is named by this day. */
  createdAt: IsoDate.optional(),
  /** Koala fork, team: the team this chat belongs to; its leader is the chat's agent. */
  team: z.object({ id: Id, name: z.string() }).nullable().optional(),
  /**
   * Koala fork, chat nella barra (21/11/2026): where this person keeps the chat in their sidebar.
   * Pinned chats lead their agent's list and the pinned row at the top; an archived chat is in
   * «Archiviato» only; a chat moved into a section is listed there.
   */
  pinnedAt: IsoDate.nullable().optional(),
  archived: z.boolean().optional(),
  sectionId: Id.nullable().optional(),
  /**
   * Koala fork, Officina (23/11/2026): Johnny follows this chat, so it is a «tavolo». The
   * sidebar lists it in «Officina» only, not under its agent nor among the shared chats.
   */
  table: z.boolean().optional(),
  /** Messages this person has not read yet (at most 99), for the number beside the title. */
  unreadCount: z.number().int().nonnegative().optional(),
  /** The person opened it or administers the company: «Elimina» deletes it for everyone. */
  canDelete: z.boolean().optional(),
});
export type KoalaChatSummary = z.infer<typeof KoalaChatSummarySchema>;
export const KoalaChatCandidateSchema = KoalaChatRecipientSchema.extend({
  name: z.string(),
  people: z.number().int().nonnegative(),
  eligible: z.boolean(),
  leftAt: IsoDate.nullable(),
});
export type KoalaChatCandidate = z.infer<typeof KoalaChatCandidateSchema>;
const Privacy = z.object({ policy: KoalaPrivateChatPolicySchema, readers: z.array(z.string()) });
export const KoalaChatSharingSchema = z.object({
  chat: KoalaChatSummarySchema,
  recipients: z.array(KoalaChatCandidateSchema),
  candidates: z.array(KoalaChatCandidateSchema),
  departed: z.array(KoalaChatCandidateSchema),
  multiPerson: z.boolean(),
  access: KoalaEffectiveAccessSchema,
  privacy: Privacy,
  /** Koala fork, agenti nella chat: agents added to this chat besides its own. */
  agents: z.array(z.object({ id: Id, name: z.string() })).default([]),
  /** For the chat's owner: the other agents they can use, which they may add. */
  agentChoices: z.array(z.object({ id: Id, name: z.string() })).default([]),
  /** Koala fork, team: teams in this chat, and for its owner the teams they may add. */
  teams: z.array(z.object({ id: Id, name: z.string() })).default([]),
  teamChoices: z.array(z.object({ id: Id, name: z.string() })).default([]),
});
export type KoalaChatSharing = z.infer<typeof KoalaChatSharingSchema>;
export const KoalaChatShareInputSchema = z.strictObject({
  threadId: Id,
  version: z.number().int().nonnegative(),
  recipients: z.array(KoalaChatRecipientSchema).max(300),
  readdUserIds: z.array(Id).max(300).default([]),
  preview: z.boolean().default(false),
  warningToken: z.string().max(128).optional(),
});
export type KoalaChatShareInput = z.infer<typeof KoalaChatShareInputSchema>;
export const KoalaChatShareResultSchema = z.object({
  saved: z.boolean(),
  version: z.number().int().nonnegative(),
  warnings: z.array(
    z.object({ feature: KoalaChatFeatureSchema, responses: z.number().int().positive() }),
  ),
  warningToken: z.string().nullable(),
  provenance: z.enum(["recorded", "recorded_zero", "unrecorded"]),
});
export type KoalaChatShareResult = z.infer<typeof KoalaChatShareResultSchema>;
const Thread = z.object({ threadId: Id });
/** Koala fork, chat nella barra: a chat in «Eliminati di recente», until it is removed. */
export const KoalaDeletedChatSchema = z.object({
  threadId: Id,
  botId: Id,
  title: z.string(),
  team: z.object({ id: Id, name: z.string() }).nullable(),
  deletedAt: IsoDate,
  deletedByName: z.string(),
  /** When it is removed for good: 30 days after it was deleted. */
  purgeAt: IsoDate,
});
export type KoalaDeletedChat = z.infer<typeof KoalaDeletedChatSchema>;
export const KOALA_CHAT_TRASH_DAYS = 30;
export const KoalaChatPlaceInputSchema = Thread.extend({
  pinned: z.boolean().optional(),
  archived: z.boolean().optional(),
  /** A section of this person's sidebar; null brings the chat back under its agent. */
  sectionId: Id.nullable().optional(),
});
export type KoalaChatPlaceInput = z.infer<typeof KoalaChatPlaceInputSchema>;
export const KoalaGuestNoticeSchema = z.object({
  threadId: Id,
  userId: Id,
  name: z.string(),
  title: z.string(),
  createdAt: IsoDate,
});
export type KoalaGuestNotice = z.infer<typeof KoalaGuestNoticeSchema>;
export const koalaChatsContract = {
  guestNotices: oc.input(z.strictObject({})).output(z.array(KoalaGuestNoticeSchema)),
  reinviteGuest: oc
    .input(
      z.strictObject({ threadId: Id, userId: Id, warningToken: z.string().max(128).optional() }),
    )
    .output(KoalaChatShareResultSchema),
  list: oc.input(z.object({ botId: Id.optional(), teamId: Id.optional() })).output(
    z.object({
      chats: z.array(KoalaChatSummarySchema),
      agents: z.array(z.object({ id: Id, name: z.string(), canCreate: z.boolean() })),
      multiPerson: z.boolean(),
      company: z.object({ name: z.string(), managers: z.array(z.string()) }),
      privacy: Privacy,
    }),
  ),
  create: oc
    .input(z.strictObject({ botId: Id, clientNonce: z.string().min(1).max(200) }))
    .output(Thread),
  rename: oc
    .input(Thread.extend({ title: z.string().trim().min(1).max(160) }))
    .output(z.object({ ok: z.literal(true) })),
  open: oc.input(Thread).output(KoalaChatSummarySchema),
  sharing: oc.input(Thread).output(KoalaChatSharingSchema),
  setSharing: oc.input(KoalaChatShareInputSchema).output(KoalaChatShareResultSchema),
  leave: oc.input(Thread).output(z.object({ ok: z.literal(true) })),
  /** Koala fork, agenti nella chat: the owner adds or removes another agent by hand. */
  addAgent: oc
    .input(Thread.extend({ botId: Id }))
    .output(z.object({ added: z.boolean(), name: z.string() })),
  removeAgent: oc.input(Thread.extend({ botId: Id })).output(z.object({ removed: z.boolean() })),
  /** Koala fork, team: a new chat with a team, and a whole team joining or leaving a chat. */
  createTeamChat: oc
    .input(z.strictObject({ teamId: Id, clientNonce: z.string().min(1).max(200) }))
    .output(z.object({ threadId: Id, botId: Id })),
  addTeam: oc
    .input(Thread.extend({ teamId: Id }))
    .output(z.object({ added: z.boolean(), name: z.string() })),
  removeTeam: oc.input(Thread.extend({ teamId: Id })).output(z.object({ removed: z.boolean() })),
  /** Koala fork, chat nella barra: pin, archive or move a chat in this person's sidebar. */
  place: oc.input(KoalaChatPlaceInputSchema).output(z.object({ ok: z.literal(true) })),
  /**
   * «Elimina»: whoever opened the chat, or a company administrator, deletes it for everyone (30
   * days in «Eliminati di recente»); for anyone else it is only archived for them.
   */
  remove: oc.input(Thread).output(z.object({ outcome: z.enum(["deleted", "hidden"]) })),
  restore: oc.input(Thread).output(z.object({ ok: z.literal(true) })),
  deleted: oc.input(z.object({})).output(z.object({ chats: z.array(KoalaDeletedChatSchema) })),
  traces: oc.input(Thread).output(
    z.object({
      reads: z.array(
        z.object({
          readerUserId: Id,
          readerName: z.string(),
          readerRole: z.enum(["owner", "companyAdmin"]),
          firstOpenedAt: IsoDate,
        }),
      ),
      changes: z.array(
        z.object({
          id: Id,
          actorName: z.string(),
          kind: z.enum(["created", "renamed", "shared", "left"]),
          createdAt: IsoDate,
        }),
      ),
    }),
  ),
};
