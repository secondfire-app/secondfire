import type { MessageBlock } from "@rakazo/contracts";
import {
  describeFreefallAction,
  isFreefallEnabled,
  isFreefallProposedTool,
  SECONDFIRE_FREEFALL_EXPIRED_ERROR,
  SECONDFIRE_FREEFALL_EXPIRY_MS,
  SECONDFIRE_FREEFALL_STOPPED_ERROR,
} from "@rakazo/core";
import { DENIED_ACTION_ERROR } from "../../approvals/approval-effect.js";
import { sandboxKindCapabilities } from "../../computers/sandbox/sandbox-kind-capabilities.js";
import type { RunContext } from "../assembly/run-context.js";

export { SECONDFIRE_FREEFALL_EXPIRY_MS, SECONDFIRE_FREEFALL_STOPPED_ERROR };

const MAX_REMEMBERED_ELEMENTS = 500;
const MAX_PROPOSAL_TITLE_LENGTH = 500;
const MAX_PROPOSAL_DETAIL_LENGTH = 4_000;

/**
 * Returns true when Freefall requires this tool call to become an explicit Confirm/Stop proposal
 * before executing on the bot's remote computer. Read-only tools and user-machine tools stay free.
 */
export function isFreefallComputerAction(
  ctx: Pick<RunContext, "computer">,
  toolName: string,
  env: NodeJS.ProcessEnv = process.env,
): boolean {
  if (!isFreefallEnabled(env) || !isFreefallProposedTool(toolName)) return false;
  if (!ctx.computer || ctx.computer.available === false) return false;
  const kind = ctx.computer.kind ?? ctx.computer.stored?.kind;
  if (!kind) return false;
  const capabilities = sandboxKindCapabilities(kind);
  return !capabilities.runsOnUserMachine && !capabilities.unavailable;
}

/** Captures element ref labels from page browser results so Freefall proposals avoid raw ref ids. */
export function rememberBrowserElementLabels(ctx: RunContext, result: unknown): void {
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

function clamp(text: string, maxLength: number): string {
  return text.length > maxLength ? `${text.slice(0, maxLength)}…` : text;
}

/** Builds the chat ask block for a Freefall bot computer proposal. */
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
    text: clamp(described.title, MAX_PROPOSAL_TITLE_LENGTH),
    ...(described.detail
      ? {
          detail: clamp(described.detail, MAX_PROPOSAL_DETAIL_LENGTH),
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
