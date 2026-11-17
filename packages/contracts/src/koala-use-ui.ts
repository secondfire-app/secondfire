import { z } from "zod";

/** Omitted in a one-person company; chat names are returned only to full readers. */
export const KoalaUseOriginLabelSchema = z.discriminatedUnion("scope", [
  z.object({ scope: z.literal("common") }),
  z.object({ scope: z.literal("chat"), chatTitle: z.string() }),
]);
export type KoalaUseOriginLabel = z.infer<typeof KoalaUseOriginLabelSchema>;

/** Trusted, redacted preview facts; wording is translated by the client. */
export const KoalaUseConsentSchema = z.object({
  operation: z.enum(["publish", "edit", "delete"]),
  subject: z.enum(["memory", "sheet", "file", "item", "ticket_comment"]),
  audience: z.discriminatedUnion("kind", [
    z.object({ kind: z.literal("company") }),
    z.object({ kind: z.literal("agents"), names: z.array(z.string()) }),
    z.object({ kind: z.literal("chat"), name: z.string() }),
  ]),
  preview: z.array(z.string()),
});
export type KoalaUseConsent = z.infer<typeof KoalaUseConsentSchema>;
