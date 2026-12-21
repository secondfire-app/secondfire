import * as z from "zod";
import { BotSecretName } from "../bots/bot-secrets.js";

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

const section = z.strictObject({
  id: z.string().regex(/^[A-Za-z][A-Za-z0-9_-]{0,47}$/),
  label: displayName,
});
// One exact document. No URL parameters, fragments, encoded separators or traversal.
const documentPath = z
  .string()
  .max(512)
  .regex(/^\/(?:[A-Za-z0-9_-][A-Za-z0-9._-]*\/)*(?:[A-Za-z0-9_-][A-Za-z0-9._-]*)?$/);
export const FreefallNavigationSettings = z.strictObject({
  path: documentPath.default("/"),
  continuous: z.boolean().default(false),
  sections: z
    .array(section)
    .min(1)
    .max(8)
    .refine(
      (rows) =>
        new Set(rows.map((row) => row.id)).size === rows.length &&
        new Set(rows.map((row) => row.label)).size === rows.length,
    ),
});
const navigation = z.strictObject({
  session: z.uuid(),
  path: documentPath.optional(),
  sections: z
    .array(section.extend({ ref: FreefallTargetSchema.shape.ref }))
    .min(1)
    .max(8),
  index: z.number().int().min(0).max(7).optional(),
  start: z.literal(true).optional(),
});
export type FreefallNavigation = z.infer<typeof navigation>;

export const FreefallProposalSchema = z.strictObject({
  path: z
    .string()
    .max(256)
    .regex(/^\/(?!\/)[A-Za-z0-9._~/-]*$/)
    .optional(),
  record: z.string().regex(/^[A-Za-z0-9][A-Za-z0-9._/-]{0,47}$/),
  fingerprint: z.string().regex(/^[0-9a-f]{64}$/),
  verdict: z.enum(["allow", "confirm"]),
});

const loginStep = z.enum(["username", "password", "submit"]);
const login = z.strictObject({
  step: loginStep,
  name: BotSecretName,
  title: z
    .string()
    .min(1)
    .max(128)
    .regex(/^[^\p{C}\p{Zl}\p{Zp}]+$/u),
  credentialId: z.string().min(1),
  savedAt: z.iso.datetime(),
});
export type FreefallLogin = z.infer<typeof login>;

export const FreefallPlanSchema = FreefallTargetSchema.extend({
  login: login.optional(),
  navigation: navigation.optional(),
  ...FreefallProposalSchema.shape,
  expiresAt: z.number().int().positive(),
  computerId: z.string().min(1),
  binding: z.string().regex(/^[0-9a-f]{64}$/),
}).refine(
  (plan) =>
    (!plan.navigation ||
      (!plan.login &&
        !plan.navigation.start &&
        plan.navigation.index !== undefined &&
        plan.navigation.sections[plan.navigation.index]?.ref === plan.ref &&
        plan.navigation.sections[plan.navigation.index]?.id === plan.record &&
        plan.navigation.sections[plan.navigation.index]?.label === plan.label)) &&
    (plan.path !== undefined) === (plan.login?.step === "submit") &&
    (!plan.login ||
      (plan.verdict === "confirm" &&
        plan.record === plan.login.step &&
        plan.site.startsWith("https://"))),
);
export type FreefallPlan = z.infer<typeof FreefallPlanSchema>;

export const freefallLoginTitles = {
  username: "Allow the saved username?",
  password: "Allow the saved password?",
  submit: "Fill both fields and sign in?",
} as const;

export function freefallPlanDetail(plan: FreefallPlan) {
  // Each validated field is single-line. Store the values independently of UI language.
  // Older clients interpret every four-line detail as a document opening.
  if (plan.login)
    return [
      `${plan.company} (${plan.login.title})`,
      plan.site + (plan.path ?? ""),
      plan.label,
    ].join("\n");
  return [plan.company, plan.record, plan.site, plan.label].join("\n");
}

export function matchesFreefallCard(
  plan: FreefallPlan,
  card: {
    text?: string;
    engineExpiresAt?: number;
    detail?: string;
    site?: string;
    temporaryTarget?: string;
    allowAlways?: boolean;
  },
) {
  return (
    (!plan.login || card.text === freefallLoginTitles[plan.login.step]) &&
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
  navigation: navigation.optional(),
  login: z
    .strictObject({
      step: loginStep,
      session: z.string().regex(/^[0-9a-f]{64}$/),
      values: z
        .strictObject({ username: z.string().min(1), password: z.string().min(1) })
        .optional(),
    })
    .optional(),
  permission: z.enum(["preview", "once", "grant"]),
  proposal: FreefallProposalSchema.extend({ expiresAt: z.number().int().positive() }).optional(),
})
  .refine(
    ({ navigation, login, permission }) =>
      !navigation ||
      (!login && (navigation.index !== undefined ? !navigation.start : permission === "preview")),
  )
  .refine(
    ({ login, proposal }) =>
      !proposal || (proposal.path !== undefined) === (login?.step === "submit"),
  )
  .refine(
    ({ login, site, permission, proposal }) =>
      !login ||
      (site.startsWith("https://") &&
        permission !== "grant" &&
        Boolean(login.values) === (permission === "once" && login.step === "submit") &&
        (!proposal || (proposal.verdict === "confirm" && proposal.record === login.step))),
  )
  .refine((input) =>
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
