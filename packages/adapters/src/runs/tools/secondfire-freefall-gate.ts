import type { BrowserActRequest, BrowserActResult, ComputerRef } from "@rakazo/adapter-kit";
import type { FreefallPlan, MessageBlock } from "@rakazo/contracts";
import { freefallPlanDetail, freefallPlanTitle } from "@rakazo/contracts";
import type { ActionApprovalResolved } from "@rakazo/core";
import {
  containsSecret,
  describeFreefallAction,
  freefallBrowserAction,
  freefallCompany,
  freefallOrigin,
  freefallSingleUseInput,
  freefallStandingActionKind,
  freefallUserRun,
  isFreefallEnabled,
  isFreefallProposedAction,
  isRecord,
  redactSecrets,
  SECONDFIRE_FREEFALL_EXPIRED_ERROR,
  SECONDFIRE_FREEFALL_EXPIRY_MS,
  SECONDFIRE_FREEFALL_STOPPED_ERROR,
  SECONDFIRE_FREEFALL_UNSHOWABLE_ERROR,
} from "@rakazo/core";
import {
  freefallAccess,
  freefallAccountRuleApplies,
  freefallChannelThread,
  freefallRuleDecision,
  freefallStandingRun,
  temporaryGrantDeadline,
  temporaryTarget,
} from "@rakazo/db";
import { DENIED_ACTION_ERROR } from "../../approvals/approval-effect.js";
import { sandboxKindCapabilities } from "../../computers/sandbox/sandbox-kind-capabilities.js";
import type { RunContext } from "../assembly/run-context.js";
import { refusal } from "../turn/tool-refusal.js";
import { navigationSnapshot } from "./freefall/computer-access.js";
import type { EngineRequest } from "./freefall/secondfire-engine.js";
import { executeEngine, stopped, trustedPlan } from "./freefall/secondfire-engine.js";
import { CLICK_RENAMED } from "./freefall/secondfire-engine.prompt.js";
import type { ToolCall } from "./run-tool-gate.js";
import {
  freefallRedirectPending,
  recordIncomingFreefallRead,
  setFreefallRedirect,
} from "./secondfire-freefall-content.js";

export { SECONDFIRE_FREEFALL_EXPIRY_MS, SECONDFIRE_FREEFALL_STOPPED_ERROR };

const MAX_REMEMBERED_ELEMENTS = 500;

/**
 * Returns true when Freefall requires this tool call to become an explicit Confirm/Stop proposal
 * before executing on the bot's computer (including `desktop` bot computers, while read-only
 * tools and the user's own local-machine `user_computer_*` tools stay free).
 */
function isFreefallComputerAction(
  ctx: Pick<RunContext, "run" | "computer">,
  toolName: string,
  args?: Record<string, unknown>,
  env: NodeJS.ProcessEnv = process.env,
): boolean {
  if (!isFreefallProposedAction(toolName, args) || !freefallAccess.knownUnderPilot(ctx.run, env))
    return false;
  if (!ctx.computer || ctx.computer.available === false) return false;
  const kind = ctx.computer.kind ?? ctx.computer.stored?.kind;
  if (!kind) return false;
  const capabilities = sandboxKindCapabilities(kind);
  return !capabilities.unavailable;
}

/**
 * Evaluates whether Freefall gates this call:
 * - `false` when Freefall does not apply;
 * - a refusal payload when the action cannot be displayed in full (stops without proposing);
 * - `true` when the action must pause as a Confirm/Stop proposal.
 */
function checkFreefallAction(
  ctx: Pick<RunContext, "run" | "computer" | "secrets" | "state">,
  toolName: string,
  args: Record<string, unknown>,
  env: NodeJS.ProcessEnv = process.env,
): boolean | ReturnType<typeof refusal> {
  if (!isFreefallComputerAction(ctx, toolName, args, env)) return false;
  const described = describeFreefallAction(toolName, args, ctx.secrets, {
    elementLabels: ctx.state.pageElementLabels,
  });
  if (described.unshowable) {
    return refusal("freefall_action_too_large", SECONDFIRE_FREEFALL_UNSHOWABLE_ERROR);
  }
  return true;
}

export type FreefallCard = {
  site?: string;
  temporaryTarget?: string;
  engine?: FreefallPlan;
  /** When a card of a Pilot job stops being worth an answer. */
  expiresAt?: number;
};
type FreefallGateResolution =
  | { active: false; matched?: true; site?: string; engine?: FreefallPlan; deadline?: number }
  | ({ active: true; allowAlways: boolean } & FreefallCard)
  | { refusal: ReturnType<typeof refusal> };

export async function forRequest(
  ctx: RunContext,
  request: EngineRequest,
  mandatory: boolean,
  account: ActionApprovalResolved,
): Promise<FreefallGateResolution> {
  const { name, args, heldForApproval, ignoresAllowRules } = request;
  const engine = request[trustedPlan];
  const result = await resolveFreefallGate(
    ctx,
    name,
    engine ? { ...args, freefallEngine: engine } : args,
    mandatory || heldForApproval || ignoresAllowRules || engine?.verdict === "confirm",
  );
  if ("refusal" in result) return result;
  if (result.active && name === "pilot_work" && isRecord(args.pilot))
    return { ...result, expiresAt: Number(args.pilot.expiresAt) };
  // A tool-wide rule cannot express the exact site or company on a browser card.
  if (
    !engine &&
    result.active &&
    result.allowAlways &&
    !result.site &&
    account.decision === "allow" &&
    account.source === "always_allow" &&
    (await freefallAccountRuleApplies(ctx.deps.prisma, ctx.run, name, account.matchingRules))
  )
    return { active: false, matched: true };
  if (!engine) return result;
  if (!result.active && !result.matched)
    return { refusal: refusal("freefall_stopped", SECONDFIRE_FREEFALL_STOPPED_ERROR) };
  // The effect already contains the full plan. Skip the site's legacy rewrite.
  return { ...result, site: undefined, engine };
}

export function runManagedClick(ctx: RunContext, call: ToolCall, computer: ComputerRef) {
  return executeEngine(ctx, call, computer, async () => {
    const saved = call.applied?.effect.request;
    if (!isRecord(saved)) return 0;
    const policy = await resolveFreefallGate(ctx, call.name, saved, false);
    if (
      !("matched" in policy) ||
      !policy.matched ||
      policy.site !== freefallOrigin(ctx.state.pageUrl)
    )
      return 0;
    return policy.deadline ?? Number.MAX_SAFE_INTEGER;
  });
}

/** Apply a standing rule only in owner runs, within the scope shown on the card. */
export async function resolveFreefallGate(
  ctx: RunContext,
  toolName: string,
  args: Record<string, unknown>,
  onceOnly: boolean,
  env: NodeJS.ProcessEnv = process.env,
): Promise<FreefallGateResolution> {
  const result = await permanentGate(ctx, toolName, args, onceOnly, env);
  if ("refusal" in result || !result.active || !result.allowAlways) return result;
  const target = temporaryTarget(toolName, args, result.site);
  if (!target) return result;
  const { spaceId, userId, botId } = ctx.run;
  const deadline = await temporaryGrantDeadline(
    ctx.deps.prisma,
    { spaceId, userId, botId, runId: ctx.runId },
    target,
  );
  if (deadline)
    return {
      active: false,
      matched: true,
      site: result.site,
      deadline,
    };
  return { ...result, temporaryTarget: result.site };
}

async function permanentGate(
  ctx: RunContext,
  toolName: string,
  args: Record<string, unknown>,
  onceOnly: boolean,
  env: NodeJS.ProcessEnv,
): Promise<FreefallGateResolution> {
  const checked = checkFreefallAction(ctx, toolName, args, env);
  if (checked === false) return { active: false };
  if (typeof checked === "object") return { refusal: checked };

  const actionKind = freefallStandingActionKind(toolName, args);
  const once = { active: true, allowAlways: false } as const;
  if (
    onceOnly ||
    !actionKind ||
    !ctx.source.ownerStartedRun ||
    ctx.run.threadId !== ctx.thread.id ||
    ctx.source.messagingChannelRun ||
    !freefallUserRun(
      ctx.run.trigger,
      ctx.source.ownerStartedRun,
      ctx.thread,
      ctx.source.channelId,
      ctx.run.routineId,
    ) ||
    containsSecret(args, ctx.secrets)
  )
    return once;
  const browser = freefallBrowserAction(actionKind);

  let site: string | undefined;
  if (browser) {
    if (actionKind === "browser_act" && !ctx.state.freefallTopLevelRefs?.has(clickRef(args)))
      return once;
    site = freefallOrigin(
      actionKind === "browser_navigate"
        ? args.url
        : ctx.state.pageUrlUncertain
          ? undefined
          : ctx.state.pageUrl,
    );
    if (!site || containsSecret(site, ctx.secrets)) return once;
  }
  if (freefallSingleUseInput(toolName, args)) return { ...once, site };
  const [owner, channel, redirect] = await Promise.all([
    freefallStandingRun(ctx.deps.prisma, ctx.run),
    freefallChannelThread(ctx.deps.prisma, ctx.thread.id),
    freefallRedirectPending(ctx),
    recordIncomingFreefallRead(ctx),
  ]);
  if (!owner || channel || redirect) return once;
  const decision = await freefallRuleDecision(ctx.deps.prisma, {
    spaceId: ctx.run.spaceId,
    userId: ctx.run.userId,
    botId: ctx.run.botId,
    actionKind,
    site,
    company: freefallCompany(args),
  });
  if (decision === "disabled") return once;
  return decision === "allow"
    ? { active: false, matched: true, site }
    : { active: true, allowAlways: true, site };
}

type ClickNames = Record<string, string>;

// What only Python takes for space, beside all that JavaScript does.
const PYTHON_SPACE = "\u001c\u001d\u001e\u001f\u0085";

/** A control's name without the space around it, exactly as `without_edges` in the page helper. */
export function controlName(name: string): string {
  const edge = (at: number) => !name[at]!.trim() || PYTHON_SPACE.includes(name[at]!);
  let start = 0;
  let end = name.length;
  while (start < end && edge(start)) start += 1;
  while (end > start && edge(end - 1)) end -= 1;
  return name.slice(start, end);
}

/** The name of each button this call clicks, as the card shows it: empty when the card has none. */
function seenClickNames(ctx: RunContext, args: Record<string, unknown>): ClickNames {
  const names: ClickNames = {};
  for (const step of Array.isArray(args.actions) ? args.actions : []) {
    if (!isRecord(step) || step.kind !== "click" || typeof step.ref !== "string") continue;
    names[step.ref] = redactSecrets(ctx.state.pageElementLabels?.get(step.ref) ?? "", ctx.secrets);
  }
  return names;
}

/** What the effect records beside the call: the site and the button names the person is shown. */
export function freefallEffectRequest(
  ctx: RunContext,
  name: string,
  args: Record<string, unknown>,
  state: Exclude<FreefallGateResolution, { refusal: unknown }>,
  effectRequest: unknown,
) {
  const judged = name === "browser_act" && (state.active || state.matched) && !state.engine;
  const names = judged ? seenClickNames(ctx, args) : {};
  const click = Object.keys(names).length > 0;
  if (!click && !(state.site && (name === "browser_act" || !state.active))) return effectRequest;
  return {
    ...args,
    ...(state.site && { freefallSite: state.site }),
    ...(click && { freefallNames: names }),
  };
}

function approvedNames(call: ToolCall): ClickNames | undefined {
  const request = call.applied?.effect.request;
  return isRecord(request) && isRecord(request.freefallNames)
    ? (request.freefallNames as ClickNames)
    : undefined;
}

/** Sends each approved name with its click: the computer compares it again as it presses. */
function withApprovedNames(
  ctx: RunContext,
  call: ToolCall,
  request: BrowserActRequest,
): BrowserActRequest {
  const names = approvedNames(call);
  if (!names) return request;
  return {
    ...request,
    actions: request.actions.map((step) => {
      if (step.kind !== "click") return step;
      const approved = names[step.ref] ?? "";
      // The saved copy hides secrets, which the page does not.
      const shown = ctx.state.pageElementLabels?.get(step.ref) ?? "";
      const same = redactSecrets(shown, ctx.secrets) === approved;
      return { ...step, named: same ? shown : approved };
    }),
  };
}

/** Runs the call with its approved names, and keeps the name of a click the computer refused. */
export async function actWithApprovedNames(
  ctx: RunContext,
  call: ToolCall,
  request: BrowserActRequest,
  act: (request: BrowserActRequest) => Promise<BrowserActResult>,
): Promise<BrowserActResult> {
  const sent = withApprovedNames(ctx, call, request);
  const result = await act(sent);
  const step = sent.actions[result.completed];
  if (result.ok || result.uncertain !== false || step?.kind !== "click") return result;
  const name = controlName(result.elements?.find((node) => node.ref === step.ref)?.name ?? "");
  if (!name) return result;
  // A long page may not list this button at all, and the next card needs its name.
  ctx.state.freefallRefusedClicks ??= new Map();
  ctx.state.freefallRefusedClicks.set(step.ref, { name, url: result.url || ctx.state.pageUrl });
  // The approved name differs only by the secret the saved copy hides: that is the same button.
  const same = step.named !== name && step.named === redactSecrets(name, ctx.secrets);
  if (!same || result.completed > 0) return result;
  const [, ...rest] = sent.actions;
  return act({ ...sent, actions: [{ ...step, named: name }, ...rest] });
}

function clicks(args: Record<string, unknown>, ref: string): boolean {
  return (
    Array.isArray(args.actions) &&
    args.actions.some((step) => step?.kind === "click" && step.ref === ref)
  );
}

function clickRef(args: Record<string, unknown>): string {
  const first = Array.isArray(args.actions) ? args.actions[0] : undefined;
  return typeof first?.ref === "string" ? first.ref : "";
}

export async function checkFreefallDestination(ctx: RunContext, call: ToolCall, url: string) {
  // A navigation effect carries a server-pinned site only when it used a standing rule.
  const request = call.applied?.effect.request;
  if (isRecord(request) && request.freefallSite && freefallOrigin(url) !== request.freefallSite) {
    await setFreefallRedirect(ctx, true);
  }
}

export { setFreefallRedirect };

// An approval pause can outlive the page. Bind the click to the origin and the button names
// recorded by the server on the effect, even when resuming on a worker with no cached page.
export async function freefallClickRefusal(ctx: RunContext, call: ToolCall, computer: ComputerRef) {
  const request = call.applied?.effect.request;
  if (call.name !== "browser_act" || !isFreefallEnabled() || !isRecord(request)) return;
  const names = approvedNames(call);
  const { freefallSite: site, freefallEngine: engine } = request;
  if (!site && !names) return;
  // The login host owns the form check, including a site not yet open.
  if (isRecord(engine) && engine.login) return;
  try {
    const read = (query?: string) =>
      navigationSnapshot(ctx, () =>
        ctx.providers.browser.snapshot(
          computer,
          { signal: ctx.context.signal, ...(query && { query }) },
          ctx.context,
        ),
      );
    const ref = clickRef(call.args);
    let page = await read();
    // A long page lists only some of its controls: this one is then looked for by its name.
    if (
      site &&
      names?.[ref] &&
      !page.error &&
      freefallOrigin(page.url) === site &&
      !page.elements.some((node) => node.ref === ref)
    )
      page = await read(names[ref]);
    const known =
      !page.error &&
      !page.loading &&
      freefallOrigin(page.url) === site &&
      page.elements.some(
        (node) =>
          node.ref === ref &&
          node.topLevel === true &&
          // The name on the page now must be the one the server judged.
          (!isRecord(engine) || controlName(node.name) === engine.label),
      );
    if (names && !page.error && (known || !site)) {
      const renamed = page.elements.some(
        (node) =>
          clicks(call.args, node.ref) &&
          redactSecrets(controlName(node.name), ctx.secrets) !== (names[node.ref] ?? ""),
      );
      // The next card shows the names of this page, even on a worker that never read it.
      rememberBrowserElementLabels(ctx, page);
      if (renamed) {
        if (known) {
          ctx.state.pageUrl = page.url;
          ctx.state.pageUrlUncertain = false;
        }
        return { ok: false, completed: 0, uncertain: false, error: CLICK_RENAMED };
      }
    }
    // Without a site to hold, the computer itself still compares the name as it presses.
    if (known || !site) return;
  } catch {
    ctx.context.signal.throwIfAborted();
    if (!site) return;
  }
  ctx.state.pageUrlUncertain = true;
  if ("freefallEngine" in request) return stopped();
  return { ok: false, completed: 0, uncertain: false, error: "freefall_origin_changed" };
}

/** Captures element ref labels from page browser results when Freefall is enabled. */
export function rememberBrowserElementLabels(
  ctx: RunContext,
  result: unknown,
  env: NodeJS.ProcessEnv = process.env,
): void {
  if (!freefallAccess.knownUnderPilot(ctx.run, env)) return;
  if (!result || typeof result !== "object") return;
  // A frame's src can change or redirect. Only a provider-confirmed top-level
  // control is covered by the page origin, including on older computer images.
  const topLevel = new Set<string>();
  ctx.state.freefallTopLevelRefs = topLevel;
  const elements = (result as { elements?: unknown }).elements;
  if (!Array.isArray(elements)) return;
  const labels = new Map<string, string>();
  for (const item of elements) {
    if (labels.size >= MAX_REMEMBERED_ELEMENTS) break;
    if (!item || typeof item !== "object") continue;
    const node = item as { ref?: unknown; name?: unknown; topLevel?: boolean };
    if (typeof node.ref === "string" && node.topLevel === true) topLevel.add(node.ref);
    if (typeof node.ref === "string" && typeof node.name === "string" && controlName(node.name)) {
      labels.set(node.ref.trim(), controlName(node.name));
    }
  }
  const url = (result as { url?: unknown }).url || ctx.state.pageUrl;
  for (const [ref, refused] of ctx.state.freefallRefusedClicks ?? []) {
    if (refused.url === url && !elements.some((node) => node?.ref === ref))
      labels.set(ref, refused.name);
  }
  ctx.state.pageElementLabels = labels;
}

/** Builds the chat ask block for a Freefall bot computer proposal without truncating detail. */
export function buildFreefallProposalAskBlock(
  effectId: string,
  toolName: string,
  args: Record<string, unknown>,
  secrets: readonly string[],
  elementLabels?: ReadonlyMap<string, string>,
  allowAlways = false,
  card?: FreefallCard,
): Extract<MessageBlock, { kind: "ask" }> {
  const described = describeFreefallAction(toolName, args, secrets, { elementLabels });
  if (toolName === "browser_act" && card?.engine) {
    const { login } = card.engine;
    described.title = freefallPlanTitle(card.engine);
    if (login) allowAlways = false;
    described.detail = freefallPlanDetail(card.engine);
    described.detailFormat = "text";
  } else if (toolName === "browser_act" && card?.site) {
    described.detail = card.site;
    described.detailFormat = "text";
  }
  return {
    kind: "ask",
    approvalEffectId: effectId,
    computerProposal: true,
    ...(card?.engine ? { engineExpiresAt: card.engine.expiresAt } : {}),
    ...(allowAlways && card?.temporaryTarget ? { temporaryTarget: card.temporaryTarget } : {}),
    ...(card?.site ? { site: card.site } : {}),
    text: described.title,
    ...(described.detail
      ? {
          detail: described.detail,
          detailFormat: described.detailFormat,
        }
      : {}),
    status: "pending",
    actions: [
      { id: "allow", label: "Confirm" },
      ...(allowAlways
        ? [{ id: "always", label: card?.site ? "Always allow on this site" : "Always allow" }]
        : []),
      { id: "deny", label: "Stop" },
    ],
  };
}

function isExpiredFreefallResult(result: unknown): boolean {
  return (
    typeof result === "object" && result !== null && "expired" in result && result.expired === true
  );
}

export function freefallRepeatDenied(freefallProposal: boolean, effectResult: unknown): boolean {
  return effectResult == null || (freefallProposal && isExpiredFreefallResult(effectResult));
}

export function freefallRepeatError(freefallProposal: boolean): string {
  return freefallProposal ? SECONDFIRE_FREEFALL_STOPPED_ERROR : DENIED_ACTION_ERROR;
}

export function freefallCardOptions(
  state: Exclude<FreefallGateResolution, { refusal: unknown }>,
  ctx: Pick<RunContext, "state">,
) {
  return state.active
    ? {
        freefallProposal: state.engine
          ? { expiresAt: state.engine.expiresAt }
          : state.expiresAt
            ? { expiresAt: state.expiresAt }
            : true,
        freefallAllowAlways: state.allowAlways,
        freefallCard: {
          site: state.engine?.site ?? state.site,
          temporaryTarget: state.temporaryTarget,
          engine: state.engine,
        },
        elementLabels: ctx.state.pageElementLabels,
      }
    : {};
}

export function freefallExpiryMs(
  freefallProposal?: boolean | { expiresAt: number },
): number | undefined {
  if (typeof freefallProposal === "object")
    return Math.max(0, freefallProposal.expiresAt - Date.now());
  return freefallProposal ? SECONDFIRE_FREEFALL_EXPIRY_MS : undefined;
}

/** Maps a denied or expired approval result into the Freefall tool result returned to the bot. */
export function mapDenied(freefallProposal: boolean, result: unknown): unknown {
  if (!freefallProposal) return result;
  if (isExpiredFreefallResult(result)) {
    return { error: SECONDFIRE_FREEFALL_EXPIRED_ERROR, expired: true };
  }
  if (
    typeof result === "object" &&
    result !== null &&
    "error" in result &&
    result.error === DENIED_ACTION_ERROR
  ) {
    return { error: SECONDFIRE_FREEFALL_STOPPED_ERROR, stopped: true };
  }
  return result;
}
