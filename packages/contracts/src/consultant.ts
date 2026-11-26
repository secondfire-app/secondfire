import { oc } from "@orpc/contract";
import * as z from "zod";
import { SharedPageSchema } from "./artifacts/pages.js";
import { Id, IsoDate } from "./ids.js";
import { KoalaAppearanceSchema } from "./koala-appearance.js";

/** Koala fork. No upstream resource DTO may cross the consultant boundary. */
export const ConsultantCommentText = z.string().trim().min(1).max(4000);
export const ConsultantToken = z.string().regex(/^[A-Za-z0-9_-]{43}$/);
export const ConsultantEmail = z
  .email()
  .max(254)
  .transform((value) => value.trim().toLowerCase());
export const ConsultantDocumentRef = z.object({ spaceId: Id, pageId: Id });
export const ConsultantConversationRef = z.object({ pageId: Id, consultantId: Id });
const readInput = { through: IsoDate, version: z.number().int().positive() };
export const ConsultantAuthorSchema = z.strictObject({
  name: z.string(),
  color: z.string().nullable(),
  koalaAppearance: KoalaAppearanceSchema.nullable(),
});
export const ConsultantDocumentSchema = z.strictObject({
  pageId: Id,
  title: z.string(),
  author: ConsultantAuthorSchema,
  sharedBy: z.string(),
  updatedAt: IsoDate,
  occurredAt: IsoDate,
  newComments: z.number().int().nonnegative(),
  changed: z.boolean(),
});
export type ConsultantDocument = z.infer<typeof ConsultantDocumentSchema>;
export const ConsultantCommentSchema = z.strictObject({
  id: Id,
  name: z.string(),
  affiliation: z.string(),
  text: ConsultantCommentText,
  createdAt: IsoDate,
  mine: z.boolean(),
  unread: z.boolean(),
});
export type ConsultantComment = z.infer<typeof ConsultantCommentSchema>;
export const ConsultantCommentsSchema = z.strictObject({
  comments: z.array(ConsultantCommentSchema),
  through: IsoDate,
  version: z.number().int().positive(),
});
export type ConsultantComments = z.infer<typeof ConsultantCommentsSchema>;
export const ConsultantPersonSchema = z.strictObject({
  consultantId: Id,
  name: z.string(),
  email: z.string(),
  firm: z.string(),
  profession: z.string(),
  shared: z.boolean(),
  documents: z.number().int().nonnegative(),
});
export type ConsultantPerson = z.infer<typeof ConsultantPersonSchema>;
export const ConsultantPageRecipientSchema = ConsultantPersonSchema.omit({ email: true }).extend({
  email: z.string().optional(),
  unread: z.boolean(),
});
export type ConsultantPageRecipient = z.infer<typeof ConsultantPageRecipientSchema>;
const done = z.object({ ok: z.literal(true) });
const tokenInput = z.object({ token: ConsultantToken });
export const consultantContract = {
  status: oc.output(z.object({ consultant: z.boolean() })),
  profile: oc.output(
    z.strictObject({
      name: z.string(),
      email: z.string(),
      firm: z.string(),
      profession: z.string(),
    }),
  ),
  companies: oc.output(z.array(z.strictObject({ spaceId: Id, name: z.string() }))),
  documents: oc.input(z.object({ spaceId: Id })).output(z.array(ConsultantDocumentSchema)),
  // The consultant keeps the existing compiled-document contract; page image identifiers stay private.
  document: oc.input(ConsultantDocumentRef).output(SharedPageSchema.omit({ images: true })),
  comments: oc.input(ConsultantDocumentRef).output(ConsultantCommentsSchema),
  comment: oc.input(ConsultantDocumentRef.extend({ text: ConsultantCommentText })).output(done),
  removeComment: oc.input(ConsultantDocumentRef.extend({ commentId: Id })).output(done),
  markRead: oc.input(ConsultantDocumentRef.extend(readInput)).output(done),
  previewInvite: oc.input(tokenInput).output(z.strictObject({ name: z.string() })),
  acceptInvite: oc.input(tokenInput).output(done),
};
export const consultantAdminContract = {
  list: oc.output(z.array(ConsultantPersonSchema)),
  invite: oc
    .input(z.object({ email: ConsultantEmail }))
    .output(z.object({ token: ConsultantToken, url: z.string(), expiresAt: IsoDate })),
  cancelInvites: oc.output(done),
  remove: oc.input(z.object({ consultantId: Id })).output(done),
};
export const consultantSharesContract = {
  summary: oc.output(
    z.object({
      consultants: z.number().int().nonnegative(),
      unread: z.boolean(),
      canInvite: z.boolean(),
    }),
  ),
  forPage: oc.input(z.object({ pageId: Id })).output(z.array(ConsultantPageRecipientSchema)),
  set: oc.input(ConsultantConversationRef.extend({ shared: z.boolean() })).output(done),
  list: oc.output(
    z.array(ConsultantDocumentSchema.extend({ consultantId: Id, consultantName: z.string() })),
  ),
  comments: oc.input(ConsultantConversationRef).output(ConsultantCommentsSchema),
  comment: oc.input(ConsultantConversationRef.extend({ text: ConsultantCommentText })).output(done),
  removeComment: oc.input(ConsultantConversationRef.extend({ commentId: Id })).output(done),
  markRead: oc.input(ConsultantConversationRef.extend(readInput)).output(done),
};

export const ConsultantRegistrationSchema = z.object({
  token: ConsultantToken,
  email: z.email().max(254),
  name: z.string().trim().min(1).max(100),
  password: z.string().min(8).max(128),
  firm: z.string().trim().max(100).default(""),
  profession: z.string().trim().max(100).default(""),
});
