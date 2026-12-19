import type { MessageBlock } from "@rakazo/contracts";
import {
  describeFreefallAction,
  isFreefallEnabled,
  isFreefallProposedAction,
  SECONDFIRE_FREEFALL_EXPIRED_ERROR,
  SECONDFIRE_FREEFALL_EXPIRY_MS,
  SECONDFIRE_FREEFALL_STOPPED_ERROR,
  SECONDFIRE_FREEFALL_UNSHOWABLE_ERROR,
} from "@rakazo/core";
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
export function checkFreefallAction(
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

export function freefallCardOptions(freefallProposal: boolean, ctx: Pick<RunContext, "state">) {
  return freefallProposal
    ? { freefallProposal: true, elementLabels: ctx.state.pageElementLabels }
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
