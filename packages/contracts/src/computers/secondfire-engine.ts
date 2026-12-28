import * as z from "zod";
import { BotSecretName } from "../bots/bot-secrets.js";

// Private server-to-computer contract. Only the screen session accepts canvas coordinates.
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
  ref: z.string().regex(/^(?:e\d{1,10}|login)$/),
});

// The operator certifies the account rights in the remote application.
const titles = z
  .array(displayName)
  .min(2)
  .max(16)
  .refine((rows) => new Set(rows).size === rows.length);
const maxSeconds = z.number().int().min(1).max(90);
const forbiddenKeys = z
  .array(
    z
      .string()
      .toLowerCase()
      .regex(/^[a-z0-9+_-]{1,32}$/)
      .transform((key) =>
        key === "escape" ? "esc" : key.replace(/^arrow(?=left$|right$|up$|down$)/, ""),
      ),
  )
  .max(64);
// Native canvas pixels. Only this reviewed interior is exposed to the planner.
const edge = z.number().int().min(0).max(4096);
const size = edge.min(32);
const viewport = z
  .strictObject({
    canvasWidth: size,
    canvasHeight: size,
    x: edge,
    y: edge,
    width: size,
    height: size,
  })
  .refine(
    (v) =>
      v.x + v.width <= v.canvasWidth &&
      v.y + v.height <= v.canvasHeight &&
      v.canvasWidth * v.canvasHeight <= 8_388_608,
  );
const reviewedView = z
  .strictObject({
    titles,
    viewport,
    fingerprints: z.array(z.string().regex(/^[a-f0-9]{64}$/)).max(16),
  })
  .refine(
    (view) =>
      view.titles.length === view.fingerprints.length &&
      new Set(view.fingerprints).size === view.titles.length,
  );
export const FreefallScreenSettings = reviewedView.safeExtend({
  readOnlyLogin: z.strictObject({
    name: BotSecretName,
    credentialId: z.string().min(1).max(256),
    savedAt: z.iso.datetime(),
  }),
  maxSeconds: maxSeconds.default(60),
  forbiddenKeys: forbiddenKeys.default([]),
});
export type FreefallScreen = z.infer<typeof FreefallScreenSettings>;
const screenSession = z.string().regex(/^[a-f0-9]{64}$/);
export const FreefallScreenGesture = z.discriminatedUnion("kind", [
  z.strictObject({
    kind: z.literal("click"),
    x: z.number().int().min(0).max(1279),
    y: z.number().int().min(0).max(1279),
  }),
  z.strictObject({
    kind: z.literal("press"),
    key: z.enum(["left", "right", "up", "down", "home", "end", "pageup", "pagedown", "tab", "esc"]),
  }),
]);
const screenPlan = reviewedView.safeExtend({ session: screenSession, maxSeconds, forbiddenKeys });
const screenCommand = screenPlan.safeExtend({
  gesture: FreefallScreenGesture.optional(),
  revision: z.number().int().nonnegative().optional(),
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
    .array(section.extend({ ref: z.string().regex(/^e\d{1,10}$/) }))
    .min(1)
    .max(8),
  index: z.number().int().min(0).max(7).optional(),
  start: z.literal(true).optional(),
});
export type FreefallNavigation = z.infer<typeof navigation>;

export const FreefallProposalSchema = z.strictObject({
  button: displayName.optional(),
  opens: z.boolean().optional(),
  path: z
    .string()
    .max(256)
    .regex(/^\/(?!\/)[A-Za-z0-9._~/-]*$/)
    .optional(),
  record: z.string().regex(/^[A-Za-z0-9][A-Za-z0-9._/-]{0,47}$/),
  fingerprint: z.string().regex(/^[0-9a-f]{64}$/),
  verdict: z.enum(["allow", "confirm"]),
});

const entry = z
  .string()
  .max(768)
  .refine((value) => {
    const url = URL.parse(value);
    return (
      url?.protocol === "https:" &&
      value === url.origin + url.pathname &&
      /^\/(?!\/)[A-Za-z0-9._~/-]*$/.test(url.pathname)
    );
  });
const login = z.strictObject({
  entry,
  accountFingerprint: z.string().regex(/^[0-9a-f]{64}$/),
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

function validProposal(proposal: z.infer<typeof FreefallProposalSchema>, managed: boolean) {
  if (!managed) return !proposal.path && !proposal.button && proposal.opens === undefined;
  return Boolean(
    proposal.path &&
      proposal.button &&
      proposal.opens !== undefined &&
      proposal.verdict === "confirm" &&
      proposal.record === "login",
  );
}

export const FreefallPlanSchema = FreefallTargetSchema.extend({
  login: login.optional(),
  screen: screenPlan.optional(),
  navigation: navigation.optional(),
  ...FreefallProposalSchema.shape,
  expiresAt: z.number().int().positive(),
  computerId: z.string().min(1),
  binding: z.string().regex(/^[0-9a-f]{64}$/),
}).refine(
  (plan) =>
    (!plan.screen ||
      (!plan.navigation &&
        !plan.login &&
        plan.verdict === "confirm" &&
        plan.record === "canvas" &&
        plan.screen.titles[Number(plan.ref.slice(1)) - 1] === plan.label)) &&
    (!plan.navigation ||
      (!plan.login &&
        !plan.navigation.start &&
        plan.navigation.index !== undefined &&
        plan.navigation.sections[plan.navigation.index]?.ref === plan.ref &&
        plan.navigation.sections[plan.navigation.index]?.id === plan.record &&
        plan.navigation.sections[plan.navigation.index]?.label === plan.label)) &&
    (plan.ref === "login") === Boolean(plan.login) &&
    validProposal(plan, Boolean(plan.login)) &&
    (!plan.login || URL.parse(plan.login.entry)?.origin === plan.site),
);
export type FreefallPlan = z.infer<typeof FreefallPlanSchema>;

export const freefallLoginTitles = {
  open: "Open the site and sign in?",
  signIn: "Sign in to the site?",
} as const;

export function freefallPlanTitle(plan: FreefallPlan) {
  if (plan.screen) return "Allow a screen navigation session?";
  if (!plan.login) return "Open this document?";
  return plan.opens ? freefallLoginTitles.open : freefallLoginTitles.signIn;
}

export function freefallPlanDetail(plan: FreefallPlan) {
  if (plan.screen)
    return [
      plan.company,
      plan.site,
      `Destination: ${plan.label}`,
      `Clicks and navigation keys for up to ${plan.screen.maxSeconds} seconds`,
      `Allowed screens: ${plan.screen.titles.join(" / ")}`,
    ].join("\n");
  // Keep the summary readable on older clients that treat four lines as a document.
  if (plan.login)
    return [
      plan.site + plan.path,
      plan.login.title,
      "••••",
      plan.button,
      plan.company,
      ...(plan.opens ? [plan.login.entry] : []),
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
    (!(plan.login || plan.screen) || card.text === freefallPlanTitle(plan)) &&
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
  screen: screenCommand.optional(),
  navigation: navigation.optional(),
  login: z
    .strictObject({
      entry,
      screen: screenPlan.optional(),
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
    ({ screen, login, navigation, permission, proposal, label, ref }) =>
      !screen ||
      (!login &&
        !navigation &&
        screen.titles[Number(ref.slice(1)) - 1] === label &&
        (permission === "preview"
          ? !screen.gesture && screen.revision === undefined
          : permission === "once" &&
            proposal?.verdict === "confirm" &&
            proposal.record === "canvas" &&
            Boolean(screen.gesture) === (screen.revision !== undefined))),
  )
  .refine(
    ({ navigation, login, permission }) =>
      !navigation ||
      (!login && (navigation.index !== undefined ? !navigation.start : permission === "preview")),
  )
  .refine(
    ({ login, site, permission, proposal, ref }) =>
      (ref === "login") === Boolean(login) &&
      (!proposal || validProposal(proposal, Boolean(login))) &&
      (!login ||
        (URL.parse(login.entry)?.origin === site &&
          permission !== "grant" &&
          Boolean(login.values) === (permission === "once"))),
  )
  .refine((input) =>
    input.permission === "preview"
      ? input.proposal === undefined
      : Boolean(
          input.proposal && (input.permission === "once" || input.proposal.verdict === "allow"),
        ),
  );

// Neither names a target: Stop must reach the computer even after the enrollment changed.
// `boot`: when the computer started, as Docker reports it. A Pilot run keeps the start it
// began on, and Stop turns off the computer only while it still runs that start.
export const FreefallBootCommandSchema = z.strictObject({ command: z.literal("freefall_boot") });
export const FreefallBootReplySchema = z.strictObject({
  ok: z.literal(true),
  boot: z.string().min(1),
});
// `check`: only says whether that start ended, and turns nothing off. `force`: Docker turns
// the computer off from outside, for one too full to run its own shutdown.
export const FreefallStopCommandSchema = z.strictObject({
  command: z.literal("freefall_stop"),
  boot: z.string().min(1).max(64),
  check: z.literal(true).optional(),
  force: z.literal(true).optional(),
});
// Docker shows that start is no longer running: the computer was off, or has started again since.
export const FreefallStopReplySchema = z.strictObject({
  ok: z.literal(true),
  stopped: z.literal(true),
});
// The computer of Pilot alone, beside the bot's: one job has it, and it goes with the job.
const PilotComputerJob = z.strictObject({
  command: z.literal("freefall_computer"),
  /** The one it is for. Asked again for the same job and start, the answer is the same computer. */
  job: z.string().min(1).max(200),
});
export const PilotComputerCommandSchema = z.union([
  PilotComputerJob.extend({
    /** This very start, named before anybody asks for it: the end of one never reaches the next of the same job. */
    start: z.uuid(),
    /** Whose job it is: nobody has every place there is. */
    person: z.string().min(1).max(200),
  }),
  /** Turns off the one this start may have got, or this job when no start is named, when nobody heard which it is. */
  PilotComputerJob.extend({ start: z.uuid().optional(), off: z.literal(true) }),
]);
/**
 * What a supervisor knows beside the pages of a job. It is only told, or asked for, what it said it knows. `fresh`:
 * it turns on only a computer whose browser sends what got a yes over a new connection. Without that word no job starts.
 * That makes it rare that the browser sends a request again by itself, not impossible: the guide says what is left.
 */
export const PILOT_KNOWS = ["sign-ins", "files", "person", "slow", "wrong", "fresh"];
/** Where a job's requests go. `botId`: the name this computer is known by, which is no bot's. */
export const PilotComputerSchema = z.strictObject({
  id: z.string().min(1).max(64),
  botId: z.string().min(1).max(200),
  boot: z.string().min(1).max(64),
  /** A later version may know more than this one. */
  knows: z.array(z.string().max(40)).max(20).optional(),
});
export type PilotComputer = z.infer<typeof PilotComputerSchema>;
/** `full`: as many are on as this installation allows. `yours`: this person has as many on as one person may. `off`: it did not start, and nothing is on. */
export const PilotComputerReplySchema = z.union([
  z.strictObject({ ok: z.literal(true), computer: PilotComputerSchema }),
  z.strictObject({ ok: z.literal(false), error: z.enum(["full", "yours", "off"]) }),
]);
export type PilotComputerReply = z.infer<typeof PilotComputerReplySchema>;
// `nothing`: no Pilot run had a computer to stop.
export const PilotStopSchema = z.strictObject({
  state: z.enum(["stopped", "unconfirmed", "nothing"]),
  commandStarted: z.boolean(),
});
export type PilotStop = z.infer<typeof PilotStopSchema>;

export type FreefallBrowserCommand = z.infer<typeof FreefallBrowserCommandSchema>;
export type FreefallStopCommand = z.infer<typeof FreefallStopCommandSchema>;
export type PilotComputerCommand = z.infer<typeof PilotComputerCommandSchema>;
export type FreefallBootCommand = z.infer<typeof FreefallBootCommandSchema>;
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
