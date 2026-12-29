import { oc } from "@orpc/contract";
import * as z from "zod";
import { Id } from "../ids.js";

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

const Mail = z.object({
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

/** Read-only. This preview never becomes an editable draft or an answer to a card. */
export const homeMail = oc.input(Request).output(Mail.nullable());
