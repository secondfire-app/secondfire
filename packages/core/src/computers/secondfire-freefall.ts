import { isSecondfirePilot, readSecondfireEnv } from "../deployment/secondfire-env.js";
import { redactSecrets } from "../messages/events.js";
import { sliceWellFormed } from "../primitives/slice-well-formed.js";

/** Tools on the bot's remote computer that mutate state or drive input and must propose first in Freefall. */
export const SECONDFIRE_FREEFALL_PROPOSED_TOOLS: ReadonlySet<string> = new Set([
  "computer_act",
  "open_path",
  "launch_app",
  "shell",
  "browser_navigate",
  "browser_act",
  "write_file",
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

/** Returned to the bot when the user clicks Stop on a Freefall computer proposal. */
export const SECONDFIRE_FREEFALL_STOPPED_ERROR =
  "The user stopped this action (l'utente ha fermato questa azione). Do not retry it on your own; tell the user and ask how they want to proceed.";

/** Returned to the bot when nobody answers a Freefall computer proposal within 10 minutes. */
export const SECONDFIRE_FREEFALL_EXPIRED_ERROR =
  "Nobody answered within 10 minutes, so this action was stopped (nessuna risposta entro 10 minuti, azione annullata). Do not retry it on your own; tell the user in chat.";

export function isFreefallEnabled(env: NodeJS.ProcessEnv = process.env): boolean {
  return isSecondfirePilot(env) && readSecondfireEnv("COMPUTER_LAB", env) === "1";
}

export function isFreefallProposedTool(toolName: string): boolean {
  return SECONDFIRE_FREEFALL_PROPOSED_TOOLS.has(toolName);
}

interface FreefallProposalDescription {
  title: string;
  detail?: string;
  detailFormat?: "text" | "code";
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

function cleanSingleLine(value: unknown, secrets: readonly string[], maxLength: number): string {
  if (typeof value !== "string") return "";
  const collapsed = redactSecrets(value, secrets).replace(/\s+/g, " ").trim();
  return collapsed ? truncateText(collapsed, maxLength) : "";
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
    (keyRaw.length === 1 ? keyRaw.toUpperCase() : cleanSingleLine(keyRaw, secrets, 24));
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

function describeBrowserStep(
  raw: unknown,
  secrets: readonly string[],
  elementLabels?: ReadonlyMap<string, string>,
): string {
  const step = raw && typeof raw === "object" ? (raw as Record<string, unknown>) : {};
  const label = labelForRef(step.ref, elementLabels, secrets);
  switch (step.kind) {
    case "click":
      return label ? `Clicca su ${label}` : "Clicca nella pagina";
    case "fill":
    case "type": {
      const preview = cleanSingleLine(step.text, secrets, 40);
      if (label && preview) return `Scrivi «${preview}» in ${label}`;
      if (label) return `Scrivi in ${label}`;
      if (preview) return `Scrivi «${preview}» nella pagina`;
      return "Scrivi nella pagina";
    }
    case "upload": {
      const paths = Array.isArray(step.paths)
        ? step.paths.map((item) => baseNameFromPath(item, secrets)).filter(Boolean)
        : [];
      if (paths.length === 1) return `Carica il file ${paths[0]}`;
      if (paths.length > 1) return `Carica ${paths.length} file nella pagina`;
      return "Carica file nella pagina";
    }
    case "fill_secret":
      return label ? `Inserisci l'accesso salvato in ${label}` : "Inserisci l'accesso salvato";
    case "fill_card":
      return "Inserisci i dati della carta";
    case "fill_pay_token":
      return "Usa il pagamento approvato";
    case "fill_code":
      return label ? `Inserisci il codice in ${label}` : "Inserisci il codice di verifica";
    default:
      return "Esegui un'azione nella pagina";
  }
}

function describeDesktopStep(raw: unknown, secrets: readonly string[]): string {
  const step = raw && typeof raw === "object" ? (raw as Record<string, unknown>) : {};
  switch (step.kind) {
    case "click":
      if (step.double === true) return "Doppio clic sullo schermo";
      if (step.button === "right") return "Clic destro sullo schermo";
      return "Clicca sullo schermo";
    case "type": {
      const preview = cleanSingleLine(step.text, secrets, 40);
      return preview ? `Scrivi «${preview}»` : "Scrivi sullo schermo";
    }
    case "key": {
      const combo = formatKeyCombo(step.key, step.modifiers, secrets);
      return combo ? `Premi ${combo}` : "Premi un tasto";
    }
    case "scroll":
      if (step.direction === "down") return "Scorri verso il basso";
      if (step.direction === "up") return "Scorri verso l'alto";
      if (step.direction === "left") return "Scorri a sinistra";
      if (step.direction === "right") return "Scorri a destra";
      return "Scorri lo schermo";
    case "focus": {
      const app = cleanSingleLine(step.application, secrets, 50);
      const uriHost = hostFromUrl(step.uri, secrets);
      const uriFallback = uriHost || cleanSingleLine(step.uri, secrets, 60);
      if (app && uriFallback) return `Apri ${uriFallback} in ${app}`;
      if (app) return `Apri l'app ${app}`;
      return "Apri un'app";
    }
    case "move":
      return "Muovi il puntatore";
    case "down":
    case "up":
      return "Trascina sullo schermo";
    case "wait":
      return "Attendi sullo schermo";
    default:
      return "Esegui un'azione sullo schermo";
  }
}

function summarizeSteps(steps: string[], fallback: string): FreefallProposalDescription {
  if (steps.length === 0) return { title: fallback };
  if (steps.length === 1) return { title: steps[0]! };
  const remaining = steps.length - 1;
  return {
    title: `${steps[0]} (+${remaining} ${remaining === 1 ? "altra azione" : "altre azioni"})`,
    detail: steps.join("\n"),
    detailFormat: "text",
  };
}

/**
 * Formats a bot computer tool call into a plain-Italian Freefall proposal title and optional detail.
 * Redacts run secrets and avoids exposing raw internal element refs or tool identifiers.
 */
export function describeFreefallAction(
  toolName: string,
  args: Record<string, unknown>,
  secrets: readonly string[] = [],
  options?: { elementLabels?: ReadonlyMap<string, string> },
): FreefallProposalDescription {
  switch (toolName) {
    case "browser_navigate": {
      const host = hostFromUrl(args.url, secrets);
      const title = host ? `Apri la pagina ${host}` : "Apri una pagina nel browser";
      const detail = hasExtraUrlPath(args.url)
        ? cleanSingleLine(args.url, secrets, 300)
        : undefined;
      return detail ? { title, detail, detailFormat: "text" } : { title };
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
    case "open_path": {
      const raw = typeof args.path === "string" ? args.path.trim() : "";
      if (/^https?:\/\//i.test(raw)) {
        const host = hostFromUrl(raw, secrets);
        const title = host ? `Apri la pagina ${host}` : "Apri una pagina";
        const detail = hasExtraUrlPath(raw) ? cleanSingleLine(raw, secrets, 300) : undefined;
        return detail ? { title, detail, detailFormat: "text" } : { title };
      }
      const base = baseNameFromPath(raw, secrets);
      const title = base ? `Apri il file ${base}` : "Apri un file";
      const full = cleanSingleLine(raw, secrets, 300);
      return full && base && full !== base
        ? { title, detail: full, detailFormat: "text" }
        : { title };
    }
    case "launch_app": {
      const app = cleanSingleLine(args.application, secrets, 60);
      const uriHost = hostFromUrl(args.uri, secrets);
      const uriTarget = uriHost || cleanSingleLine(args.uri, secrets, 60);
      const title =
        app && uriTarget
          ? `Apri ${uriTarget} in ${app}`
          : app
            ? `Apri l'app ${app}`
            : "Apri un'app";
      return { title };
    }
    case "shell": {
      const rawCommand = String(args.command ?? args.cmd ?? "");
      const shortCmd = cleanSingleLine(rawCommand, secrets, 60);
      const fullCmd = truncateText(redactSecrets(rawCommand.trim(), secrets), 800);
      const cwd = cleanSingleLine(args.cwd, secrets, 120);
      const title = shortCmd ? `Esegui il comando: ${shortCmd}` : "Esegui un comando sul computer";
      const detail =
        cwd || (fullCmd && fullCmd !== shortCmd)
          ? `${cwd ? `cd ${cwd}\n` : ""}${fullCmd}`
          : undefined;
      return detail ? { title, detail, detailFormat: "code" } : { title };
    }
    case "write_file": {
      const raw = typeof args.path === "string" ? args.path.trim() : "";
      const base = baseNameFromPath(raw, secrets);
      const title = base ? `Salva il file ${base}` : "Salva un file";
      const full = cleanSingleLine(raw, secrets, 300);
      return full && base && full !== base
        ? { title, detail: full, detailFormat: "text" }
        : { title };
    }
    default:
      return { title: "Esegui un'azione sul computer" };
  }
}
