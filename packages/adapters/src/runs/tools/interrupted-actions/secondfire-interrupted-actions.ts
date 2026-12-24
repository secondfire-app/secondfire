import type { MessageBlock } from "@rakazo/contracts";
import { CATALOG_APPROVAL_TOOL } from "@rakazo/contracts";
import { connectorToolRequiresApproval, isRecord, sliceWellFormed } from "@rakazo/core";
import {
  boundDirectApprovalDetails,
  catalogApprovalDetails,
  catalogApprovalInnerArgs,
} from "../../../approvals/approval-effect.js";
import { redactConnectorPayload } from "../../../integrations/connector-safety.js";
import { messagesFor } from "../../../mcp/secondfire-gmail.js";
import type { EffectState, RunContext } from "../../assembly/run-context.js";
import { refusal } from "../../turn/tool-refusal.js";
import { BUILTIN_AGENT_TOOL_NAMES, READ_ONLY_AGENT_TOOLS } from "../run-tool-selection.js";
import { actionOutcome } from "./secondfire-action-outcome.js";
import { earlierActionsNote, unreadActionsError } from "./secondfire-interrupted-actions.prompt.js";
import { rememberToldActions, toldActions } from "./secondfire-told-actions.js";

/** A tool that needs no approval runs from "intended", so a call cut short stays there. */
const MAY_HAVE_RUN = new Set(["intended", "executing", "uncertain", "completed"]);
const MAX_ACTIONS = 20;
const MAX_ARGUMENTS_LENGTH = 1_000;

/** What the restored transcript does not show, and whether the model can see it yet. */
interface EarlierActions {
  ids: string[];
  /** Tools of the actions that did or may have gone through. */
  mayHaveActed: ReadonlySet<string>;
  note: string;
  read: boolean;
}
const earlierActions = new WeakMap<EffectState, EarlierActions>();

/**
 * A process that dies loses the turn, and the next attempt starts again without a trace of what
 * the first one did. Upstream recognizes only a call with the same arguments, and a model rarely
 * writes a message twice in the same words, so a second copy would go out. Finds every such
 * action, whatever its tool, before the model writes anything. Returns the note for a new prompt;
 * a restored transcript takes it through `takeEarlierActions` instead.
 */
export async function loadEarlierActions(
  ctx: RunContext,
  restored: boolean,
): Promise<string | undefined> {
  const { effects } = ctx.state;
  // The first claim of a run has nothing behind it.
  if (effects.freshChat || ctx.fence <= 1) return;
  const rows = await ctx.deps.prisma.externalEffect.findMany({
    where: { runId: ctx.runId, spaceId: ctx.run.spaceId },
    orderBy: [{ createdAt: "asc" }, { id: "asc" }],
    select: {
      id: true,
      kind: true,
      idempotencyKey: true,
      status: true,
      request: true,
      result: true,
    },
  });
  const told = new Set(toldActions(effects));
  // A saved turn carries the keys of the calls its transcript shows.
  const shown = new Set(
    effects.occurrences.map(({ fingerprint, occurrence }) =>
      occurrence > 0 ? `${fingerprint}:${occurrence}` : fingerprint,
    ),
  );
  const unseen = rows.filter(
    (row) =>
      MAY_HAVE_RUN.has(row.status) &&
      !isRead(ctx, row.kind) &&
      !effects.consumedIds.has(row.id) &&
      !told.has(row.id) &&
      !shown.has(row.idempotencyKey),
  );
  if (!unseen.length) return;
  const outcomes = new Map(
    unseen.map((row) => [row, actionOutcome(row, !BUILTIN_AGENT_TOOL_NAMES.has(row.kind))]),
  );
  const listed = newestOfEachKind(unseen);
  const missing: Record<string, number> = {};
  for (const row of unseen) if (!listed.has(row)) missing[row.kind] = (missing[row.kind] ?? 0) + 1;
  const found: EarlierActions = {
    ids: unseen.map(({ id }) => id),
    mayHaveActed: new Set(
      unseen.filter((row) => outcomes.get(row) !== "failed").map(({ kind }) => kind),
    ),
    note: earlierActionsNote(
      unseen
        .filter((row) => listed.has(row))
        .map((row) => ({
          tool: row.kind,
          outcome: outcomes.get(row)!,
          arguments: fitting(redactConnectorPayload(argumentsOf(row.request), ctx.secrets)),
        })),
      missing,
    ),
    read: false,
  };
  earlierActions.set(effects, found);
  return restored ? undefined : takeEarlierActions(ctx);
}

/** The note, once: whoever takes it puts it in front of the model before its next response. */
export function takeEarlierActions(ctx: RunContext): string | undefined {
  const { effects } = ctx.state;
  const found = earlierActions.get(effects);
  if (!found || found.read) return;
  found.read = true;
  rememberToldActions(effects, found.ids);
  return found.note;
}

/**
 * A saved turn finishes the calls it had left before the model answers again. One that never
 * started was written without the list, so it waits for a model that has read it.
 */
export async function refuseUnreadCall(
  ctx: RunContext,
  call: { kind: string; effectKey: string; executionId: string },
): Promise<{ error: string } | undefined> {
  const { effects } = ctx.state;
  const found = earlierActions.get(effects);
  if (!found || found.read || isRead(ctx, call.kind)) return;
  // A call that did start, or that the person answered, is settled by its own row.
  const started = await ctx.deps.prisma.externalEffect.findUnique({
    where: { idempotencyKey: call.effectKey },
    select: { id: true },
  });
  if (started) return;
  releaseOccurrence(effects, call.executionId);
  return refusal("earlier_actions_unread", unreadActionsError);
}

/** Tells the person who decides that a similar action may already have gone through. */
export async function warnOfEarlierActions(
  ctx: RunContext,
  kind: string,
  block: MessageBlock,
): Promise<MessageBlock> {
  if (block.kind !== "ask" || !earlierActions.get(ctx.state.effects)?.mayHaveActed.has(kind))
    return block;
  // A turn that only paused for an answer lost nothing the person should check.
  const interrupted = await ctx.deps.prisma.attempt.count({
    where: { runId: ctx.runId, status: "interrupted" },
  });
  if (!interrupted) return block;
  const m = await messagesFor({ prisma: ctx.deps.prisma, userId: ctx.run.userId });
  const warning = m.iNtAc1.translation;
  return { ...block, detail: block.detail ? `${warning}\n\n${block.detail}` : warning };
}

function isRead(ctx: RunContext, kind: string): boolean {
  if (BUILTIN_AGENT_TOOL_NAMES.has(kind)) return READ_ONLY_AGENT_TOOLS.has(kind);
  const tool = ctx.tools.connector.get(kind);
  return !connectorToolRequiresApproval(kind, tool?.readOnly, tool?.readOnlyVetted);
}

/** Many page clicks must not push the one email out of the list. */
function newestOfEachKind<Row extends { kind: string }>(rows: readonly Row[]): ReadonlySet<Row> {
  const newer = new Map<string, number>();
  const ranked = rows.toReversed().map((row) => {
    const rank = newer.get(row.kind) ?? 0;
    newer.set(row.kind, rank + 1);
    return { row, rank };
  });
  ranked.sort((left, right) => left.rank - right.rank);
  return new Set(ranked.slice(0, MAX_ACTIONS).map(({ row }) => row));
}

/** Shortens long strings instead of the JSON, which stays whole. */
function fitting(value: unknown): unknown {
  for (const limit of [400, 100, 30]) {
    const short = shortened(value, limit);
    if (JSON.stringify(short ?? null).length <= MAX_ARGUMENTS_LENGTH) return short;
  }
  return "[too long to list]";
}

function shortened(value: unknown, limit: number): unknown {
  if (typeof value === "string")
    return value.length > limit
      ? `${sliceWellFormed(value, limit)}… [${value.length - limit} more characters]`
      : value;
  if (Array.isArray(value)) return value.map((item) => shortened(item, limit));
  if (!isRecord(value)) return value;
  return Object.fromEntries(
    Object.entries(value).map(([key, item]) => [key, shortened(item, limit)]),
  );
}

function argumentsOf(request: unknown): unknown {
  const catalog = catalogApprovalDetails(request, CATALOG_APPROVAL_TOOL);
  if (catalog) return catalogApprovalInnerArgs(catalog) ?? catalog.args;
  return boundDirectApprovalDetails(request, CATALOG_APPROVAL_TOOL)?.args ?? request;
}

/** The refused call did nothing, so the same call later is still the first of its kind. */
function releaseOccurrence(effects: EffectState, executionId: string): void {
  const index = effects.occurrences.findLastIndex((entry) => entry.executionId === executionId);
  const [entry] = index < 0 ? [] : effects.occurrences.splice(index, 1);
  if (entry && effects.counts.get(entry.fingerprint) === entry.occurrence + 1)
    effects.counts.set(entry.fingerprint, entry.occurrence);
}
