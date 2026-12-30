export type { PilotComputerReply, PilotFile } from "@secondfire/contracts"; // SECONDFIRE: freefall-engine

import type { RoutineWatch, SecondfireFreefallActionKind } from "@secondfire/contracts";

export {
  FreefallBootCommandSchema,
  FreefallBootReplySchema,
  FreefallBrowserCommandSchema,
  FreefallStopCommandSchema,
  FreefallStopReplySchema,
  PILOT_FILE_MAX,
  PILOT_FILES_FOLDER,
  PILOT_FILES_MAX,
  PILOT_KNOWS,
  PILOT_TURN_MS,
  PilotComputerCommandSchema,
  PilotFilesSchema,
  PilotPageCommandSchema,
} from "@secondfire/contracts"; // SECONDFIRE: freefall-engine

import {
  PilotPlanSchema,
  PilotWorkSchema,
  pilotCard,
  RoutineWatchSchema,
} from "@secondfire/contracts";
import { isSecondfirePilot, readSecondfireEnv } from "../deployment/secondfire-env.js";
import { redactSecrets } from "../messages/events.js";
import { isRecord } from "../primitives/records.js";
import { sliceWellFormed } from "../primitives/slice-well-formed.js";
import { isDelicateName } from "./secondfire-delicate-names.js";
import {
  SECONDFIRE_FREEFALL_EXPIRED_ERROR,
  SECONDFIRE_FREEFALL_STOPPED_ERROR,
  SECONDFIRE_FREEFALL_UNSHOWABLE_ERROR,
} from "./secondfire-freefall.prompt.js";

export {
  SECONDFIRE_FREEFALL_EXPIRED_ERROR,
  SECONDFIRE_FREEFALL_STOPPED_ERROR,
  SECONDFIRE_FREEFALL_UNSHOWABLE_ERROR,
};

/** Tools on the bot's computer that always mutate state or drive input and must propose first in Freefall. */
export const SECONDFIRE_FREEFALL_PROPOSED_TOOLS: ReadonlySet<string> = new Set([
  "computer_act",
  "open_path",
  "launch_app",
  "shell",
  "browser_navigate",
  "browser_act",
  "write_file",
  "pilot_work",
]);

/** Read-only computer tools that stay free even when Freefall is enabled. */
export const SECONDFIRE_FREEFALL_READ_ONLY_TOOLS: ReadonlySet<string> = new Set([
  "computer_observe",
  "browser_snapshot",
  "list_files",
  "read_file",
]);

/** Freefall proposals expire automatically after 10 minutes if nobody answers. */
export const SECONDFIRE_FREEFALL_EXPIRY_MS = 10 * 60 * 1000;

/**
 * Maximum length of a proposal's full detail payload. Actions larger than this are refused
 * instead of truncated, so the user never confirms hidden content.
 */
export const SECONDFIRE_FREEFALL_MAX_DETAIL_CHARS = 32_000;

const MAX_TITLE_CHARS = 500;
const SHORT_PREVIEW_CHARS = 40;
const SHORT_CMD_CHARS = 60;

export function isFreefallEnabled(env?: NodeJS.ProcessEnv): boolean {
  return isSecondfirePilot(env) && readSecondfireEnv("COMPUTER_LAB", env) === "1";
}

// These actions require fresh consent throughout the installation, even on ordinary bots.
export function freefallOnceOnly(name: string): boolean {
  // A reply reaches someone outside, so with Pilot it asks every time, also without the lab.
  if (name === "reply_business_chat") return isSecondfirePilot();
  return (
    isFreefallEnabled() &&
    [
      "send_email",
      "send_mac_message",
      "paid_request",
      "secret_request",
      "forget_secret",
      "delete_email",
      "delete_shared_memory",
      "forget_memory",
      "skill_delete",
      "remove_mcp_server",
    ].includes(name)
  );
}

// A button label or a key cannot prove that the gesture only reads data.
// Only the server's managed document or section plan can make a click reusable, because only
// there the visible text is compared with the accessible name, and only for a harmless name.
export function freefallSingleUseInput(name: string, request: unknown) {
  if (name !== "browser_act" && name !== "computer_act") return false;
  if (!isRecord(request)) return true;
  if (request.purchaseApproval || request.cardApproval) return true;
  if (name === "browser_act") {
    const plan = request.freefallEngine;
    return !isRecord(plan) || plan.verdict !== "allow" || isDelicateName(plan.label, plan.record);
  }
  const actions = request.actions;
  return (
    !Array.isArray(actions) ||
    !actions.length ||
    actions.some((action) => action?.kind !== "scroll")
  );
}

function parseWatchInput(value: unknown): RoutineWatch | undefined {
  let raw = value;
  if (typeof raw === "string") {
    try {
      raw = JSON.parse(raw);
    } catch {
      return undefined;
    }
  }
  const parsed = RoutineWatchSchema.safeParse(raw);
  return parsed.success ? parsed.data : undefined;
}

function isCommandWatchArgs(args: Record<string, unknown> | undefined): boolean {
  return parseWatchInput(args?.watch)?.kind === "command";
}

function isRenderPlotWriteArgs(args: Record<string, unknown> | undefined): boolean {
  if (!args) return false;
  if (args.charts !== undefined || args.help === true) return false;
  return Boolean(args.spec && typeof args.spec === "object");
}

/**
 * Returns true when a tool call with `args` mutates or schedules execution on the bot's computer
 * and therefore requires an explicit Freefall proposal.
 */
export function isFreefallProposedAction(
  toolName: string,
  args?: Record<string, unknown>,
): boolean {
  if (SECONDFIRE_FREEFALL_PROPOSED_TOOLS.has(toolName)) return true;
  if (toolName === "render_plot") return isRenderPlotWriteArgs(args);
  if (toolName === "schedule_create" || toolName === "schedule_update") {
    return isCommandWatchArgs(args);
  }
  return false;
}

// Shared by JavaScript and xdotool (POSIX ERE). Match a class or name component,
// so e.g. "arc" does not match "archive" and "firefox-esr" still matches.
export const FREEFALL_BROWSER_PATTERN =
  "(^|[^a-z0-9])(browser|chrome|chromium|firefox|brave|safari|edge|msedge|vivaldi|opera|arc|zen|epiphany|falkon|midori|konqueror|librewolf|waterfox)([^a-z0-9]|$)";

/** A routine also needs the database ownership and trigger checks in freefallStandingRun. */
export function freefallUserRun(
  trigger: string,
  fromUser: boolean,
  thread: { groupId: string | null; externalConversationId?: string | null },
  channelId?: string,
  routineId?: string | null,
) {
  return (
    !thread.groupId &&
    !thread.externalConversationId &&
    !channelId &&
    (trigger === "user" ||
      (trigger === "follow_up" && fromUser) ||
      (trigger === "routine" && Boolean(routineId)))
  );
}

/** Only HTTP origins known to the browser can scope a standing rule. */
export function freefallOrigin(value: unknown): string | undefined {
  const url = typeof value === "string" ? URL.parse(value) : null;
  if (!url || url.username || url.password || !["http:", "https:"].includes(url.protocol)) return;
  return url.origin;
}

/** Storage only. An origin never has a fragment, so a plain web permission (including
 * on older workers) cannot match a company-bound one in either direction. */
export function freefallRuleSite(site: string, company?: string): string {
  return company ? `${site}#company=${encodeURIComponent(company)}` : site;
}

export function freefallCompany(request: unknown): string | undefined {
  const engine = isRecord(request) && request.freefallEngine;
  return isRecord(engine) && typeof engine.company === "string" ? engine.company : undefined;
}

export function freefallBrowserAction(kind: string): boolean {
  return kind === "browser_act" || kind === "browser_navigate";
}

/**
 * Returns the standing-approval action kind for a Freefall tool call, or `null` when the action
 * cannot be always allowed (such as recurring `command` watches or non-Freefall tools).
 */
export function freefallStandingActionKind(
  toolName: string,
  args?: Record<string, unknown>,
): SecondfireFreefallActionKind | null {
  if (args?.purchaseApproval || args?.cardApproval || args?.loginApproval) return null;
  // A job of Pilot has its own permission, which lasts ten minutes and is never saved.
  if (toolName === "pilot_work") return null;
  if (toolName === "browser_act") {
    // A click can navigate away. A later step would no longer be bound to the approved origin.
    const steps = args?.actions;
    if (!Array.isArray(steps) || steps.length !== 1 || steps[0]?.kind !== "click") return null;
  }
  if (SECONDFIRE_FREEFALL_PROPOSED_TOOLS.has(toolName)) {
    return toolName as SecondfireFreefallActionKind;
  }
  if (toolName === "render_plot" && isRenderPlotWriteArgs(args)) {
    return "render_plot";
  }
  return null;
}

interface FreefallProposalDescription {
  title: string;
  detail?: string;
  detailFormat?: "text" | "code";
  /** True when the full action cannot be displayed completely; Freefall stops instead of proposing. */
  unshowable?: true;
}

const KEY_LABELS: Record<string, string> = {
  return: "Invio",
  enter: "Invio",
  kp_enter: "Invio",
  escape: "Esc",
  esc: "Esc",
  backspace: "Cancella",
  delete: "Canc",
  tab: "Tab",
  space: "Spazio",
  " ": "Spazio",
  up: "Freccia su",
  down: "Freccia giù",
  left: "Freccia sinistra",
  right: "Freccia destra",
  page_up: "Pagina su",
  pageup: "Pagina su",
  page_down: "Pagina giù",
  pagedown: "Pagina giù",
  home: "Inizio",
  end: "Fine",
};

const MODIFIER_LABELS: Record<string, string> = {
  ctrl: "Ctrl",
  control: "Ctrl",
  cmd: "Cmd",
  super: "Cmd",
  meta: "Cmd",
  alt: "Alt",
  option: "Alt",
  shift: "Maiusc",
};

function truncateText(value: string, maxLength: number): string {
  return value.length > maxLength ? `${sliceWellFormed(value, maxLength)}…` : value;
}

function isInvisibleOrControlCodePoint(cp: number): boolean {
  return (
    (cp >= 0x00 && cp <= 0x08) ||
    cp === 0x0b ||
    cp === 0x0c ||
    (cp >= 0x0e && cp <= 0x1f) ||
    (cp >= 0x7f && cp <= 0x9f) ||
    cp === 0xad ||
    cp === 0x061c ||
    (cp >= 0x200b && cp <= 0x200f) ||
    (cp >= 0x202a && cp <= 0x202e) ||
    (cp >= 0x2060 && cp <= 0x2069) ||
    cp === 0xfeff
  );
}

function escapeInvisibleChars(value: string): string {
  let out = "";
  let changed = false;
  for (const char of value) {
    const cp = char.codePointAt(0)!;
    if (isInvisibleOrControlCodePoint(cp)) {
      out += `[U+${cp.toString(16).toUpperCase().padStart(4, "0")}]`;
      changed = true;
    } else {
      out += char;
    }
  }
  return changed ? out : value;
}

function redactAndShowInvisible(value: string, secrets: readonly string[]): string {
  return escapeInvisibleChars(redactSecrets(value, secrets));
}

function cleanSingleLine(value: unknown, secrets: readonly string[], maxLength: number): string {
  if (typeof value !== "string") return "";
  const collapsed = redactAndShowInvisible(value, secrets).replace(/\s+/g, " ").trim();
  return collapsed ? truncateText(collapsed, maxLength) : "";
}

function formatVisibleInline(value: string, secrets: readonly string[]): string {
  return redactAndShowInvisible(value, secrets)
    .replace(/\r\n|\r|\n/g, "↵")
    .replace(/\t/g, "⇥");
}

function formatVisibleMultiline(value: string, secrets: readonly string[]): string {
  return redactAndShowInvisible(value, secrets)
    .replace(/\r\n|\r|\n/g, "↵\n")
    .replace(/\t/g, "⇥");
}

function hasSpecialVisibleChars(value: string): boolean {
  if (/\r|\n|\t/.test(value)) return true;
  for (const char of value) {
    if (isInvisibleOrControlCodePoint(char.codePointAt(0)!)) return true;
  }
  return false;
}

function formatCoords(x: unknown, y: unknown): string {
  if (typeof x === "number" && Number.isFinite(x) && typeof y === "number" && Number.isFinite(y)) {
    return ` a (${x}, ${y})`;
  }
  return "";
}

function hostFromUrl(raw: unknown, secrets: readonly string[]): string {
  if (typeof raw !== "string") return "";
  const trimmed = raw.trim();
  if (!trimmed) return "";
  const parsed = URL.parse(trimmed);
  if (!parsed || (parsed.protocol !== "http:" && parsed.protocol !== "https:")) return "";
  const host = parsed.hostname.replace(/^www\./i, "");
  return cleanSingleLine(host, secrets, 80);
}

function hasExtraUrlPath(raw: unknown): boolean {
  if (typeof raw !== "string") return false;
  const parsed = URL.parse(raw.trim());
  if (!parsed) return false;
  return (
    (parsed.pathname && parsed.pathname !== "/") || Boolean(parsed.search) || Boolean(parsed.hash)
  );
}

function baseNameFromPath(raw: unknown, secrets: readonly string[]): string {
  if (typeof raw !== "string") return "";
  const normalized = raw.trim().replace(/[\\/]+$/, "");
  if (!normalized) return "";
  const parts = normalized.split(/[\\/]/).filter(Boolean);
  const last = parts.at(-1) ?? "";
  return cleanSingleLine(last, secrets, 80);
}

function labelForRef(
  ref: unknown,
  elementLabels: ReadonlyMap<string, string> | undefined,
  secrets: readonly string[],
): string {
  if (typeof ref !== "string" || !ref.trim() || !elementLabels) return "";
  const raw = elementLabels.get(ref.trim());
  return raw ? cleanSingleLine(raw, secrets, 60) : "";
}

function formatKeyCombo(key: unknown, modifiers: unknown, secrets: readonly string[]): string {
  const keyRaw = typeof key === "string" ? key.trim() : "";
  const keyLower = keyRaw.toLowerCase();
  const keyLabel =
    KEY_LABELS[keyLower] ??
    (keyRaw.length === 1 ? keyRaw.toUpperCase() : redactAndShowInvisible(keyRaw, secrets));
  const mods = Array.isArray(modifiers)
    ? modifiers
        .map((mod) => {
          const text = typeof mod === "string" ? mod.trim() : "";
          return MODIFIER_LABELS[text.toLowerCase()] ?? cleanSingleLine(text, secrets, 16);
        })
        .filter(Boolean)
    : [];
  if (!keyLabel) return "";
  return mods.length > 0 ? `${mods.join("+")}+${keyLabel}` : keyLabel;
}

interface DescribedStep {
  title: string;
  full: string;
  needsDetail: boolean;
}

function describeBrowserStep(
  raw: unknown,
  secrets: readonly string[],
  elementLabels?: ReadonlyMap<string, string>,
): DescribedStep {
  const step = raw && typeof raw === "object" ? (raw as Record<string, unknown>) : {};
  const label = labelForRef(step.ref, elementLabels, secrets);
  const quotedLabel = label ? `“${label}”` : "";
  switch (step.kind) {
    case "click": {
      const text = quotedLabel ? `Clicca su ${quotedLabel}` : "Clicca nella pagina";
      return { title: text, full: text, needsDetail: false };
    }
    case "fill":
    case "type": {
      const rawText = typeof step.text === "string" ? step.text : "";
      const redacted = redactSecrets(rawText, secrets);
      const visibleInline = formatVisibleInline(rawText, secrets);
      const preview = visibleInline ? truncateText(visibleInline, SHORT_PREVIEW_CHARS) : "";
      const needsDetail = redacted.length > SHORT_PREVIEW_CHARS || hasSpecialVisibleChars(redacted);
      const title =
        quotedLabel && preview
          ? `Scrivi «${preview}» in ${quotedLabel}`
          : quotedLabel
            ? `Scrivi in ${quotedLabel}`
            : preview
              ? `Scrivi «${preview}» nella pagina`
              : "Scrivi nella pagina";
      const full = needsDetail
        ? `${quotedLabel ? `Scrivi in ${quotedLabel}` : "Scrivi nella pagina"}:\n${formatVisibleMultiline(rawText, secrets)}`
        : title;
      return { title, full, needsDetail };
    }
    case "upload": {
      const rawPaths = Array.isArray(step.paths)
        ? step.paths
            .filter((item): item is string => typeof item === "string" && item.trim().length > 0)
            .map((item) => redactSecrets(item.trim(), secrets))
        : [];
      const baseNames = rawPaths.map((item) => baseNameFromPath(item, secrets)).filter(Boolean);
      const title =
        baseNames.length === 1
          ? `Carica il file ${baseNames[0]}`
          : baseNames.length > 1
            ? `Carica ${baseNames.length} file nella pagina`
            : "Carica file nella pagina";
      const needsDetail =
        rawPaths.length > 1 || rawPaths.some((item, index) => item !== baseNames[index]);
      const full = needsDetail ? `Carica nella pagina:\n${rawPaths.join("\n")}` : title;
      return { title, full, needsDetail };
    }
    case "fill_secret": {
      const text = quotedLabel
        ? `Inserisci l'accesso salvato in ${quotedLabel}`
        : "Inserisci l'accesso salvato";
      return { title: text, full: text, needsDetail: false };
    }
    case "fill_card":
      return {
        title: "Inserisci i dati della carta",
        full: "Inserisci i dati della carta",
        needsDetail: false,
      };
    case "fill_pay_token":
      return {
        title: "Usa il pagamento approvato",
        full: "Usa il pagamento approvato",
        needsDetail: false,
      };
    case "fill_code": {
      const text = quotedLabel
        ? `Inserisci il codice in ${quotedLabel}`
        : "Inserisci il codice di verifica";
      return { title: text, full: text, needsDetail: false };
    }
    default:
      return {
        title: "Esegui un'azione nella pagina",
        full: "Esegui un'azione nella pagina",
        needsDetail: false,
      };
  }
}

function describeDesktopStep(raw: unknown, secrets: readonly string[]): DescribedStep {
  const step = raw && typeof raw === "object" ? (raw as Record<string, unknown>) : {};
  const coords = formatCoords(step.x, step.y);
  switch (step.kind) {
    case "click": {
      const base =
        step.double === true
          ? "Doppio clic sullo schermo"
          : step.button === "right"
            ? "Clic destro sullo schermo"
            : "Clicca sullo schermo";
      const text = `${base}${coords}`;
      return { title: text, full: text, needsDetail: false };
    }
    case "type": {
      const rawText = typeof step.text === "string" ? step.text : "";
      const redacted = redactSecrets(rawText, secrets);
      const visibleInline = formatVisibleInline(rawText, secrets);
      const preview = visibleInline ? truncateText(visibleInline, SHORT_PREVIEW_CHARS) : "";
      const needsDetail = redacted.length > SHORT_PREVIEW_CHARS || hasSpecialVisibleChars(redacted);
      const title = preview ? `Scrivi «${preview}»` : "Scrivi sullo schermo";
      const full = needsDetail
        ? `Scrivi sullo schermo:\n${formatVisibleMultiline(rawText, secrets)}`
        : title;
      return { title, full, needsDetail };
    }
    case "key": {
      const combo = formatKeyCombo(step.key, step.modifiers, secrets);
      const text = combo ? `Premi ${combo}` : "Premi un tasto";
      return { title: text, full: text, needsDetail: false };
    }
    case "scroll": {
      const base =
        step.direction === "down"
          ? "Scorri verso il basso"
          : step.direction === "up"
            ? "Scorri verso l'alto"
            : step.direction === "left"
              ? "Scorri a sinistra"
              : step.direction === "right"
                ? "Scorri a destra"
                : "Scorri lo schermo";
      const amount =
        typeof step.amount === "number" && Number.isFinite(step.amount) ? ` (${step.amount})` : "";
      const text = `${base}${coords}${amount}`;
      return { title: text, full: text, needsDetail: false };
    }
    case "focus": {
      const rawApp =
        typeof step.application === "string" ? redactSecrets(step.application.trim(), secrets) : "";
      const app = cleanSingleLine(step.application, secrets, 50);
      const rawUri = typeof step.uri === "string" ? redactSecrets(step.uri.trim(), secrets) : "";
      const uriHost = hostFromUrl(step.uri, secrets);
      const uriFallback = uriHost || cleanSingleLine(step.uri, secrets, 60);
      const title =
        app && uriFallback
          ? `Apri ${uriFallback} in ${app}`
          : app
            ? `Apri l'app ${app}`
            : "Apri un'app";
      const needsDetail = Boolean((rawUri && rawUri !== uriFallback) || (rawApp && rawApp !== app));
      const full = needsDetail
        ? `${rawApp ? `Apri l'app ${rawApp}` : "Apri un'app"}${rawUri ? `\n${rawUri}` : ""}`
        : title;
      return { title, full, needsDetail };
    }
    case "move": {
      const text = `Muovi il puntatore${coords}`;
      return { title: text, full: text, needsDetail: false };
    }
    case "down": {
      const text = `Tieni premuto sullo schermo${coords}`;
      return { title: text, full: text, needsDetail: false };
    }
    case "up": {
      const text = `Rilascia sullo schermo${coords}`;
      return { title: text, full: text, needsDetail: false };
    }
    case "wait": {
      const text =
        typeof step.ms === "number" && Number.isFinite(step.ms)
          ? `Attendi ${step.ms} ms`
          : "Attendi sullo schermo";
      return { title: text, full: text, needsDetail: false };
    }
    default:
      return {
        title: "Esegui un'azione sullo schermo",
        full: "Esegui un'azione sullo schermo",
        needsDetail: false,
      };
  }
}

function summarizeSteps(
  steps: readonly DescribedStep[],
  fallback: string,
): FreefallProposalDescription {
  if (steps.length === 0) return { title: fallback };
  if (steps.length === 1) {
    const only = steps[0]!;
    return only.needsDetail
      ? { title: only.title, detail: only.full, detailFormat: "text" }
      : { title: only.title };
  }
  const remaining = steps.length - 1;
  return {
    title: `${steps[0]!.title} (+${remaining} ${remaining === 1 ? "altra azione" : "altre azioni"})`,
    detail: steps.map((step, index) => `${index + 1}. ${step.full}`).join("\n"),
    detailFormat: "text",
  };
}

function safeJson(value: unknown, secrets: readonly string[]): string | null {
  try {
    const json = JSON.stringify(value, null, 2);
    return json === undefined ? null : redactSecrets(json, secrets);
  } catch {
    return null;
  }
}

function enforceFullDisclosure(
  description: FreefallProposalDescription,
): FreefallProposalDescription {
  if (description.unshowable) {
    return { title: truncateText(description.title, MAX_TITLE_CHARS), unshowable: true };
  }
  if (
    description.title.length > MAX_TITLE_CHARS ||
    (description.detail?.length ?? 0) > SECONDFIRE_FREEFALL_MAX_DETAIL_CHARS
  ) {
    return { title: truncateText(description.title, MAX_TITLE_CHARS), unshowable: true };
  }
  return description;
}

/**
 * Formats a bot computer tool call into a plain-Italian Freefall proposal title and full detail.
 * Redacts run secrets, avoids exposing raw internal element refs, never silently truncates
 * executed content, and marks oversized payloads `unshowable` so the gate stops them.
 */
export function describeFreefallAction(
  toolName: string,
  args: Record<string, unknown>,
  secrets: readonly string[] = [],
  options?: { elementLabels?: ReadonlyMap<string, string> },
): FreefallProposalDescription {
  const described = describeFreefallActionUnbounded(toolName, args, secrets, options);
  return enforceFullDisclosure(described);
}

function describeFreefallActionUnbounded(
  toolName: string,
  args: Record<string, unknown>,
  secrets: readonly string[],
  options?: { elementLabels?: ReadonlyMap<string, string> },
): FreefallProposalDescription {
  switch (toolName) {
    case "browser_navigate": {
      const rawUrl = typeof args.url === "string" ? redactSecrets(args.url.trim(), secrets) : "";
      const host = hostFromUrl(args.url, secrets);
      const title = host ? `Apri la pagina ${host}` : "Apri una pagina nel browser";
      const showFullUrl = Boolean(
        rawUrl && (hasExtraUrlPath(args.url) || rawUrl !== `https://${host}`),
      );
      return showFullUrl ? { title, detail: rawUrl, detailFormat: "text" } : { title };
    }
    case "browser_act": {
      const actions = Array.isArray(args.actions) ? args.actions : [];
      const steps = actions.map((step) =>
        describeBrowserStep(step, secrets, options?.elementLabels),
      );
      return summarizeSteps(steps, "Esegui un'azione nella pagina");
    }
    case "computer_act": {
      const actions = Array.isArray(args.actions) ? args.actions : [];
      const steps = actions.map((step) => describeDesktopStep(step, secrets));
      return summarizeSteps(steps, "Esegui un'azione sullo schermo");
    }
    case "pilot_work": {
      const { pilot, ...given } = args;
      const work = PilotWorkSchema.safeParse(given);
      const plan = PilotPlanSchema.safeParse(pilot);
      if (!work.success || !plan.success) return { title: "Pilot", unshowable: true };
      const { title, detail } = pilotCard(work.data, plan.data);
      return { title, detail: redactAndShowInvisible(detail, secrets), detailFormat: "text" };
    }
    case "open_path": {
      const raw = typeof args.path === "string" ? args.path.trim() : "";
      const redacted = redactSecrets(raw, secrets);
      if (/^https?:\/\//i.test(raw)) {
        const host = hostFromUrl(raw, secrets);
        const title = host ? `Apri la pagina ${host}` : "Apri una pagina";
        const showFullUrl = Boolean(
          redacted && (hasExtraUrlPath(raw) || redacted !== `https://${host}`),
        );
        return showFullUrl ? { title, detail: redacted, detailFormat: "text" } : { title };
      }
      const base = baseNameFromPath(raw, secrets);
      const title = base ? `Apri il file ${base}` : "Apri un file";
      return redacted && (!base || redacted !== base)
        ? { title, detail: redacted, detailFormat: "text" }
        : { title };
    }
    case "launch_app": {
      const rawApp =
        typeof args.application === "string" ? redactSecrets(args.application.trim(), secrets) : "";
      const app = cleanSingleLine(args.application, secrets, 60);
      const rawUri = typeof args.uri === "string" ? redactSecrets(args.uri.trim(), secrets) : "";
      const uriHost = hostFromUrl(args.uri, secrets);
      const uriTarget = uriHost || cleanSingleLine(args.uri, secrets, 60);
      const title =
        app && uriTarget
          ? `Apri ${uriTarget} in ${app}`
          : app
            ? `Apri l'app ${app}`
            : "Apri un'app";
      const detailLines: string[] = [];
      if (rawApp && rawApp !== app) detailLines.push(`App: ${rawApp}`);
      if (rawUri && rawUri !== uriTarget) detailLines.push(rawUri);
      return detailLines.length > 0
        ? { title, detail: detailLines.join("\n"), detailFormat: "text" }
        : { title };
    }
    case "shell": {
      const rawCommand =
        typeof args.command === "string"
          ? args.command
          : typeof args.cmd === "string"
            ? args.cmd
            : "";
      const redactedCmd = redactAndShowInvisible(rawCommand, secrets);
      const trimmedCmd = redactedCmd.trim();
      const visibleInline = formatVisibleInline(rawCommand, secrets).trim();
      const shortCmd = truncateText(visibleInline, SHORT_CMD_CHARS);
      const cwd =
        typeof args.cwd === "string" ? redactAndShowInvisible(args.cwd.trim(), secrets) : "";
      const title = shortCmd ? `Esegui il comando: ${shortCmd}` : "Esegui un comando sul computer";
      const needsDetail =
        Boolean(cwd) ||
        (Boolean(trimmedCmd) && (trimmedCmd !== shortCmd || hasSpecialVisibleChars(rawCommand)));
      const detail = needsDetail ? `${cwd ? `cd ${cwd}\n` : ""}${redactedCmd}` : undefined;
      return detail ? { title, detail, detailFormat: "code" } : { title };
    }
    case "write_file": {
      const rawPath =
        typeof args.path === "string" ? redactAndShowInvisible(args.path.trim(), secrets) : "";
      const base = baseNameFromPath(args.path, secrets);
      const title = base ? `Salva il file ${base}` : "Salva un file";
      let content: string;
      if (args.content === undefined || args.content === null) {
        content = "";
      } else if (typeof args.content === "string") {
        content = redactAndShowInvisible(args.content, secrets);
      } else {
        const serialized = safeJson(args.content, secrets);
        if (serialized === null) return { title, unshowable: true };
        content = escapeInvisibleChars(serialized);
      }
      const target = rawPath || "notes/result.txt";
      const body = content.length > 0 ? content : "(file vuoto)";
      return {
        title,
        detail: `Percorso: ${target}\n\n${body}`,
        detailFormat: "code",
      };
    }
    case "render_plot": {
      const rawPath =
        typeof args.path === "string" && args.path.trim()
          ? redactSecrets(args.path.trim(), secrets)
          : "";
      const base = baseNameFromPath(args.path, secrets);
      const title = base ? `Salva il grafico ${base}` : "Salva un grafico sul computer";
      const specJson = safeJson(args.spec, secrets);
      if (specJson === null) return { title, unshowable: true };
      const lines = [`Percorso: ${rawPath || "charts/plot-<timestamp>.png"}`];
      if (typeof args.data_path === "string" && args.data_path.trim()) {
        lines.push(`Dati: ${redactSecrets(args.data_path.trim(), secrets)}`);
      }
      lines.push("", "Specifica:", specJson);
      if (args.data !== undefined) {
        const dataJson = safeJson(args.data, secrets);
        if (dataJson === null) return { title, unshowable: true };
        lines.push("", "Dati inclusi:", dataJson);
      }
      return {
        title,
        detail: lines.join("\n"),
        detailFormat: "code",
      };
    }
    case "schedule_create":
    case "schedule_update": {
      const watch = parseWatchInput(args.watch);
      const rawCmd = watch?.kind === "command" ? (watch.command ?? "") : "";
      const redactedCmd = redactAndShowInvisible(rawCmd, secrets);
      const shortCmd = truncateText(formatVisibleInline(rawCmd, secrets).trim(), SHORT_CMD_CHARS);
      const verb =
        toolName === "schedule_update"
          ? "Aggiorna il comando automatico"
          : "Programma il comando automatico";
      const title = shortCmd ? `${verb}: ${shortCmd}` : verb;
      const everyMinutes = watch?.everyMinutes ?? 15;
      const lines: string[] = [];
      if (typeof args.name === "string" && args.name.trim()) {
        lines.push(`Routine: ${redactAndShowInvisible(args.name.trim(), secrets)}`);
      }
      lines.push(`Frequenza: ogni ${everyMinutes} minuti`);
      lines.push(`Comando:\n${redactedCmd}`);
      if (typeof args.prompt === "string" && args.prompt.trim()) {
        lines.push(`Istruzioni:\n${redactAndShowInvisible(args.prompt, secrets)}`);
      }
      return {
        title,
        detail: lines.join("\n\n"),
        detailFormat: "code",
      };
    }
    default:
      return { title: "Esegui un'azione sul computer" };
  }
}
