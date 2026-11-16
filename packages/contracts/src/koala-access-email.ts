import * as z from "zod";

const Header = z
  .string()
  .trim()
  .min(1)
  .max(998)
  .regex(/^[^\r\n]+$/);
export const KOALA_ACCESS_DRAFT_TOOL_NAMES = ["koala_prepare_email"] as const;
export const KoalaEmailDraftInputSchema = z.strictObject({
  to: z.array(z.email().max(320)).max(20).default([]),
  subject: Header,
  body: z.string().min(1).max(20_000),
});
/** Optional text-block metadata: older clients keep rendering the complete text fallback. */
export const KoalaEmailDraftSchema = z.object({
  to: z
    .array(
      z
        .string()
        .max(320)
        .regex(/^[^\r\n]*$/),
    )
    .max(20),
  subject: Header,
  body: z.string().max(20_000),
  botName: z.string().max(200),
});
export type KoalaEmailDraft = z.infer<typeof KoalaEmailDraftSchema>;
