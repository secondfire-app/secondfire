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

export const FreefallPlanSchema = FreefallTargetSchema.extend({
  ...FreefallProposalSchema.shape,
  expiresAt: z.number().int().positive(),
  computerId: z.string().min(1),
  binding: z.string().regex(/^[0-9a-f]{64}$/),
});
export type FreefallPlan = z.infer<typeof FreefallPlanSchema>;

export function freefallPlanDetail(plan: FreefallPlan) {
  // Each validated field is single-line. Store the values independently of UI language.
  return [plan.company, plan.record, plan.site, plan.label].join("\n");
}

export function matchesFreefallCard(
  plan: FreefallPlan,
  card: {
    engineExpiresAt?: number;
    detail?: string;
    site?: string;
    temporaryTarget?: string;
    allowAlways?: boolean;
  },
) {
  return (
    card.engineExpiresAt === plan.expiresAt &&
    card.detail === freefallPlanDetail(plan) &&
    (!card.site || card.site === plan.site) &&
    (!card.temporaryTarget || card.temporaryTarget === plan.site) &&
    (!card.allowAlways || Boolean(card.site)) &&
    (plan.verdict === "allow" || (!card.allowAlways && !card.temporaryTarget))
  );
}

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

// The installed personal app is confined to these two offline examples. Device requests
// cannot supply a URL, a script, a document, an authorization or a command to execute.
export const FREEFALL_DESKTOP_APP = "Secondfire Demo";
export const FREEFALL_DESKTOP_SITE = "https://records.example.test";
export const FreefallDesktopCompany = z.enum(["Officina Luna", "Officina Sole"]);
export const FreefallDesktopRequest = z.strictObject({
  method: z.literal("screenFreefall"),
  intent: z.enum(["guide", "open"]),
  botId: z.string().min(1).max(256),
  botName: displayName,
  runId: z.string().min(1).max(256),
  spaceId: z.string().min(1).max(256),
  userId: z.string().min(1).max(256),
  deviceId: z.string().min(1).max(64),
  company: FreefallDesktopCompany,
  site: z.literal(FREEFALL_DESKTOP_SITE),
});

export function pairedFreefallRequest(
  request: { method: string; userId?: string; deviceId?: string },
  userId: string,
  deviceId: string,
) {
  return (
    request.method === "screenFreefall" &&
    request.userId === userId &&
    request.deviceId === deviceId
  );
}

export function freefallDesktopTarget(company: z.infer<typeof FreefallDesktopCompany>) {
  const record = company === "Officina Luna" ? "D14" : "D32";
  return { record, label: `Apri scheda ${record}` };
}

export type FreefallDesktopRequest = z.infer<typeof FreefallDesktopRequest>;
export const FreefallDesktopReply = z.strictObject({
  status: z.enum(["guided", "verified", "stopped", "uncertain"]),
});
export type FreefallDesktopReply = z.infer<typeof FreefallDesktopReply>;
export type FreefallDesktopHandler = (
  request: FreefallDesktopRequest,
  signal: AbortSignal,
) => Promise<FreefallDesktopReply>;
