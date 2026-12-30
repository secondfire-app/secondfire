import { oc } from "@orpc/contract";
import * as z from "zod";
import { Id, IsoDate } from "../ids.js";

/** Only a particular pending request. A file name or an artifact ID never selects the document. */
const Request = z.object({
  botId: Id,
  threadId: Id,
  messageId: Id,
  blockIndex: z.number().int().nonnegative(),
  runId: Id,
  approvalEffectId: Id,
  /** Small cards need the names only. Read at most one file, in the order of the saved proposal. */
  preview: z.number().int().nonnegative().optional(),
});
export type HomeMailRequest = z.infer<typeof Request>;

const Attachment = z.object({
  name: z.string(),
  mimeType: z.string().optional(),
  pages: z.number().int().positive().optional(),
  previewable: z.literal(true).optional(),
  preview: z
    .object({
      type: z.enum(["application/pdf", "image/png", "image/jpeg"]),
      base64: z.string(),
    })
    .optional(),
});

const version = z.string().regex(/^[a-f0-9]{64}$/);
const Receipt = z.object({
  version,
  state: z.enum(["held", "cancelled", "authorized", "invalid"]),
  releaseAt: IsoDate,
  serverTime: IsoDate,
});
export type HomeSendReceipt = z.infer<typeof Receipt>;
const Target = Request.omit({ preview: true });
export type HomeSendTarget = z.infer<typeof Target>;
const SendInput = Target.extend({
  version,
  action: z.enum(["reserve", "cancel", "status"]),
}).strict();
export type HomeSendInput = z.infer<typeof SendInput>;
export const homeSend = oc.input(SendInput).output(Receipt.nullable());

const Revision = Target.extend({
  version,
  /** A file stays bound to its original recipient. */
  address: z.email().max(254).optional(),
  subject: z
    .string()
    .min(1)
    .max(500)
    .regex(/^[^\r\n]+$/)
    .refine((value) => !value.includes("\0")),
  body: z
    .string()
    .min(1)
    .max(20_000)
    .refine((value) => !value.includes("\0")),
}).strict();
export type HomeMailRevision = z.infer<typeof Revision>;
export const reviseHomeMail = oc.input(Revision).output(Target.nullable());

const Mail = z.object({
  account: z.string().optional(),
  deadline: IsoDate.optional(),
  review: z
    .object({
      version,
      held: Receipt.optional(),
      editable: z.literal(true).optional(),
      original: z.object({ to: z.string(), subject: z.string(), body: z.string() }).optional(),
    })
    .optional(),
  to: z.string(),
  cc: z.string(),
  bcc: z.string(),
  subject: z.string(),
  body: z.string(),
  html: z.boolean(),
  reply: z.boolean(),
  attachments: z.array(Attachment),
});
export type HomeMail = z.infer<typeof Mail>;

/** This read cannot authorize or change a proposal. */
export const homeMail = oc.input(Request).output(Mail.nullable());
