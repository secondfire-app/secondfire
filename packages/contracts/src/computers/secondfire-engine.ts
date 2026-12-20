import * as z from "zod";

// Private, server-to-computer contract. No raw image, code, coordinates or selectors.
const displayName = z
  .string()
  .trim()
  .min(1)
  .max(80)
  .regex(/^[\p{L}\p{N} ._()&/+-]+$/u);

export const FreefallTargetSchema = z.strictObject({
  site: z
    .string()
    .max(512)
    .refine((value) => {
      const url = URL.parse(value);
      return (
        url?.origin === value &&
        (url.protocol === "https:" || (url.protocol === "http:" && url.hostname === "localhost"))
      );
    }),
  company: displayName,
  label: displayName,
  ref: z.string().regex(/^e\d{1,10}$/),
});

export const FreefallProposalSchema = z.strictObject({
  record: z.string().regex(/^[A-Za-z0-9][A-Za-z0-9._/-]{0,47}$/),
  fingerprint: z.string().regex(/^[0-9a-f]{64}$/),
  verdict: z.enum(["allow", "confirm"]),
});

export const FreefallBrowserCommandSchema = FreefallTargetSchema.extend({
  command: z.literal("freefall"),
  permission: z.enum(["preview", "once", "grant"]),
  proposal: FreefallProposalSchema.extend({ expiresAt: z.number().int().positive() }).optional(),
}).refine((input) =>
  input.permission === "preview"
    ? input.proposal === undefined
    : Boolean(
        input.proposal && (input.permission === "once" || input.proposal.verdict === "allow"),
      ),
);

export type FreefallBrowserCommand = z.infer<typeof FreefallBrowserCommandSchema>;
export type FreefallProposal = z.infer<typeof FreefallProposalSchema>;
