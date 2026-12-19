import type { MessageBlock } from "@rakazo/contracts";
import {
  describeFreefallAction,
  freefallStandingActionKind,
  isFreefallEnabled,
  isFreefallProposedAction,
  SECONDFIRE_FREEFALL_EXPIRED_ERROR,
  SECONDFIRE_FREEFALL_EXPIRY_MS,
  SECONDFIRE_FREEFALL_STOPPED_ERROR,
  SECONDFIRE_FREEFALL_UNSHOWABLE_ERROR,
} from "@rakazo/core";
import { hasFreefallAllowRule, organizationPolicyForSpace } from "@rakazo/db";
import { DENIED_ACTION_ERROR } from "../../approvals/approval-effect.js";
import { sandboxKindCapabilities } from "../../computers/sandbox/sandbox-kind-capabilities.js";
import type { RunContext } from "../assembly/run-context.js";
import { refusal } from "../turn/tool-refusal.js";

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

type FreefallGateResolution =
  | { active: false; allowAlways: false }
  | { active: true; allowAlways: boolean }
  | { refusal: ReturnType<typeof refusal> };

/**
 * Resolves Freefall gating for a tool call, including per-user, per-bot standing allow rules.
 * Standing rules never apply and "Always allow" is never offered when:
 * - the action cannot be shown in full (`unshowable`);
 * - the action kind is not eligible for standing approval (e.g. recurring `command` watches);
 * - the run was not started by the owner;
 * - outside content has entered the run (`isRunTainted`);
 * - the organization disables permanent approvals (`allowPermanentApprovals === false`).
 */
export async function resolveFreefallGate(
  ctx: RunContext,
  toolName: string,
  args: Record<string, unknown>,
  tainted: () => Promise<boolean>,
  env: NodeJS.ProcessEnv = process.env,
): Promise<FreefallGateResolution> {
  const checked = checkFreefallAction(ctx, toolName, args, env);
  if (checked === false) return { active: false, allowAlways: false };
  if (typeof checked === "object") return { refusal: checked };

  const actionKind = freefallStandingActionKind(toolName, args);
  if (!actionKind || !ctx.source.ownerStartedRun) {
    return { active: true, allowAlways: false };
  }
  if (await tainted()) {
    return { active: true, allowAlways: false };
  }
  const policy = await organizationPolicyForSpace(ctx.deps.prisma, ctx.run.spaceId);
  if (!policy.allowPermanentApprovals) {
    return { active: true, allowAlways: false };
  }
  const allowed = await hasFreefallAllowRule(ctx.deps.prisma, {
    spaceId: ctx.run.spaceId,
    userId: ctx.run.userId,
    botId: ctx.run.botId,
    actionKind,
  });
  if (allowed) {
    return { active: false, allowAlways: false };
  }
  return { active: true, allowAlways: true };
}

/** Captures element ref labels from page browser results when Freefall is enabled. */
export function rememberBrowserElementLabels(
  ctx: RunContext,
  result: unknown,
  env: NodeJS.ProcessEnv = process.env,
): void {
  if (!isFreefallEnabled(env)) return;
  if (!result || typeof result !== "object") return;
  const elements = (result as { elements?: unknown }).elements;
  if (!Array.isArray(elements)) return;
  const labels = new Map<string, string>();
  for (const item of elements) {
    if (labels.size >= MAX_REMEMBERED_ELEMENTS) break;
    if (!item || typeof item !== "object") continue;
    const node = item as { ref?: unknown; name?: unknown };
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
): MessageBlock {
  const described = describeFreefallAction(toolName, args, secrets, { elementLabels });
  return {
    kind: "ask",
    approvalEffectId: effectId,
    computerProposal: true,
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
      ...(allowAlways ? [{ id: "always", label: "Always allow" }] : []),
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
  freefallProposal: boolean,
  ctx: Pick<RunContext, "state">,
  allowAlways = false,
) {
  return freefallProposal
    ? {
        freefallProposal: true,
        freefallAllowAlways: allowAlways,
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
