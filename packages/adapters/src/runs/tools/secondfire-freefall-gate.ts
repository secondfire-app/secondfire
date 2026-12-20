import type { ComputerRef } from "@rakazo/adapter-kit";
import type { MessageBlock } from "@rakazo/contracts";
import {
  containsSecret,
  describeFreefallAction,
  freefallBrowserAction,
  freefallOrigin,
  freefallStandingActionKind,
  freefallUserRun,
  isFreefallEnabled,
  isFreefallProposedAction,
  isRecord,
  SECONDFIRE_FREEFALL_EXPIRED_ERROR,
  SECONDFIRE_FREEFALL_EXPIRY_MS,
  SECONDFIRE_FREEFALL_STOPPED_ERROR,
  SECONDFIRE_FREEFALL_UNSHOWABLE_ERROR,
} from "@rakazo/core";
import {
  freefallChannelThread,
  hasFreefallAllowRule,
  organizationPolicyForSpace,
  temporaryGrantApplies,
  temporaryTarget,
} from "@rakazo/db";
import { DENIED_ACTION_ERROR } from "../../approvals/approval-effect.js";
import { sandboxKindCapabilities } from "../../computers/sandbox/sandbox-kind-capabilities.js";
import type { RunContext } from "../assembly/run-context.js";
import { refusal } from "../turn/tool-refusal.js";
import type { ToolCall } from "./run-tool-gate.js";
import type { ToolRequest } from "./run-tool-request.js";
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
  ctx: Pick<RunContext, "computer">,
  toolName: string,
  args?: Record<string, unknown>,
  env: NodeJS.ProcessEnv = process.env,
): boolean {
  if (!isFreefallEnabled(env) || !isFreefallProposedAction(toolName, args)) return false;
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
  ctx: Pick<RunContext, "computer" | "secrets" | "state">,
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

type FreefallCard = { site?: string; temporaryTarget?: string };
type FreefallGateResolution =
  | { active: false; matched?: true; site?: string }
  | ({ active: true; allowAlways: boolean } & FreefallCard)
  | { refusal: ReturnType<typeof refusal> };

export function forRequest(ctx: RunContext, request: ToolRequest, mandatory: boolean) {
  const { name, args, heldForApproval, ignoresAllowRules } = request;
  return resolveFreefallGate(ctx, name, args, mandatory || heldForApproval || ignoresAllowRules);
}

export async function freefallCardPolicy(ctx: RunContext, offered?: boolean) {
  if (!offered) return {};
  const policy = await organizationPolicyForSpace(ctx.deps.prisma, ctx.run.spaceId);
  return { freefallAllowAlways: policy.allowPermanentApprovals };
}

export function freefallOnceOnly(name: string): boolean {
  return (
    isFreefallEnabled() &&
    ["send_email", "secret_request", "forget_secret", "paid_request"].includes(name)
  );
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
  if (!target || (target === "browser" && ctx.computer.kind !== "docker")) return result;
  const { spaceId, userId, botId } = ctx.run;
  if (
    await temporaryGrantApplies(
      ctx.deps.prisma,
      { spaceId, userId, botId, runId: ctx.runId },
      target,
    )
  )
    return { active: false, matched: true, site: result.site };
  return { ...result, temporaryTarget: target };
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
    !freefallUserRun(
      ctx.run.trigger,
      ctx.source.ownerStartedRun,
      ctx.thread,
      ctx.source.channelId,
    ) ||
    containsSecret(args, ctx.secrets)
  )
    return once;
  const policy = await organizationPolicyForSpace(ctx.deps.prisma, ctx.run.spaceId);
  if (
    !policy.allowPermanentApprovals ||
    (await freefallChannelThread(ctx.deps.prisma, ctx.thread.id))
  )
    return once;

  const browser = freefallBrowserAction(actionKind);
  await recordIncomingFreefallRead(ctx);
  if (await freefallRedirectPending(ctx)) return once;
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
  const allowed = await hasFreefallAllowRule(ctx.deps.prisma, {
    spaceId: ctx.run.spaceId,
    userId: ctx.run.userId,
    botId: ctx.run.botId,
    actionKind,
    site,
  });
  return allowed
    ? { active: false, matched: true, site }
    : { active: true, allowAlways: true, site };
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

// An approval pause can outlive the page. Bind the click to the origin recorded by the
// server on the effect, even when resuming on a worker with no cached page URL.
export async function freefallClickRefusal(ctx: RunContext, call: ToolCall, computer: ComputerRef) {
  const request = call.applied?.effect.request;
  if (
    call.name !== "browser_act" ||
    !isFreefallEnabled() ||
    !isRecord(request) ||
    !request.freefallSite
  )
    return;
  try {
    const page = await ctx.providers.browser.snapshot(
      computer,
      { signal: ctx.context.signal },
      ctx.context,
    );
    const ref = clickRef(call.args);
    if (
      !page.error &&
      !page.loading &&
      freefallOrigin(page.url) === request.freefallSite &&
      page.elements.some((node) => node.ref === ref && node.topLevel === true)
    )
      return;
  } catch {
    ctx.context.signal.throwIfAborted();
  }
  ctx.state.pageUrlUncertain = true;
  return { ok: false, completed: 0, uncertain: false, error: "freefall_origin_changed" };
}

/** Captures element ref labels from page browser results when Freefall is enabled. */
export function rememberBrowserElementLabels(
  ctx: RunContext,
  result: unknown,
  env: NodeJS.ProcessEnv = process.env,
): void {
  if (!isFreefallEnabled(env)) return;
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
    if (typeof node.ref === "string" && typeof node.name === "string" && node.name.trim()) {
      labels.set(node.ref.trim(), node.name.trim());
    }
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
): MessageBlock {
  const described = describeFreefallAction(toolName, args, secrets, { elementLabels });
  if (toolName === "browser_act" && allowAlways && card?.site) {
    described.detail = card.site;
    described.detailFormat = "text";
  }
  return {
    kind: "ask",
    approvalEffectId: effectId,
    computerProposal: true,
    ...(allowAlways && card?.temporaryTarget ? { temporaryTarget: card.temporaryTarget } : {}),
    ...(allowAlways && card?.site ? { site: card.site } : {}),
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
        freefallProposal: true,
        freefallAllowAlways: state.allowAlways,
        freefallCard: { site: state.site, temporaryTarget: state.temporaryTarget },
        elementLabels: ctx.state.pageElementLabels,
      }
    : {};
}

export function freefallExpiryMs(freefallProposal?: boolean): number | undefined {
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
