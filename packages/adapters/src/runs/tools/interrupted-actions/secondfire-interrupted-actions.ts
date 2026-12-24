import type { MessageBlock } from "@rakazo/contracts";
import { CATALOG_APPROVAL_TOOL } from "@rakazo/contracts";
import { isRecord, redactSecrets } from "@rakazo/core";
import { truncate } from "../../../approvals/approval-ask.js";
import {
  boundDirectApprovalDetails,
  catalogApprovalDetails,
  catalogApprovalInnerArgs,
} from "../../../approvals/approval-effect.js";
import { messagesFor } from "../../../mcp/secondfire-gmail.js";
import type { EffectState, RunContext } from "../../assembly/run-context.js";
import { refusal } from "../../turn/tool-refusal.js";
import type { EarlierCall } from "./secondfire-interrupted-actions.prompt.js";
import { earlierCallsNotice } from "./secondfire-interrupted-actions.prompt.js";

const MAX_CALLS = 10;
const MAX_REQUEST_LENGTH = 1_000;

/** Actions this attempt was told about, so the card for the next one can say so to the person. */
const reported = new WeakMap<EffectState, Set<string>>();

/**
 * A worker that dies after an action leaves no trace of it in the next attempt's turn. Upstream
 * recognizes the same call only by its exact arguments, and a model rarely writes a message twice
 * in the same words, so a second copy would go out. The first new call of that kind is answered
 * with what already ran instead of running.
 */
export async function reportEarlierCalls(
  ctx: RunContext,
  kind: string,
  effectKey: string,
): Promise<{ error: string } | undefined> {
  const { effects } = ctx.state;
  if (effects.freshChat) return;
  const rows = await ctx.deps.prisma.externalEffect.findMany({
    where: {
      runId: ctx.runId,
      spaceId: ctx.run.spaceId,
      kind,
      // A pause for the person saves the turn; a crash, a restart or an outage may not.
      run: { attempts: { some: { status: "interrupted" } } },
    },
    orderBy: { createdAt: "asc" },
    select: { id: true, idempotencyKey: true, status: true, request: true, result: true },
  });
  // The same call again: its own row already decides what happens.
  if (rows.some((row) => row.idempotencyKey === effectKey)) return;
  // A saved turn carries the keys of the calls its transcript shows.
  const known = new Set(
    effects.occurrences.map(({ fingerprint, occurrence }) =>
      occurrence > 0 ? `${fingerprint}:${occurrence}` : fingerprint,
    ),
  );
  const unknown = rows.filter(
    (row) =>
      ["executing", "uncertain", "completed"].includes(row.status) &&
      !effects.consumedIds.has(row.id) &&
      !known.has(row.idempotencyKey),
  );
  if (!unknown.length) return;
  for (const { id } of unknown) effects.consumedIds.add(id);
  const kinds = reported.get(effects) ?? new Set();
  reported.set(effects, kinds.add(kind));
  return refusal(
    "earlier_attempt_acted",
    earlierCallsNotice(
      kind,
      unknown.slice(-MAX_CALLS).map(({ status, result, request }) => ({
        outcome: outcomeOf(status, result),
        request: truncate(
          redactSecrets(JSON.stringify(argumentsOf(request)), ctx.secrets),
          MAX_REQUEST_LENGTH,
        ),
      })),
    ),
  );
}

function outcomeOf(status: string, result: unknown): EarlierCall["outcome"] {
  if (status !== "completed") return "unknown";
  return isRecord(result) && result.error !== undefined ? "failed" : "completed";
}

function argumentsOf(request: unknown): unknown {
  const catalog = catalogApprovalDetails(request, CATALOG_APPROVAL_TOOL);
  if (catalog) return catalogApprovalInnerArgs(catalog) ?? catalog.args;
  return boundDirectApprovalDetails(request, CATALOG_APPROVAL_TOOL)?.args ?? request;
}

/** Tells the person who decides that a similar action may already have gone through. */
export async function warnOfEarlierCalls(
  ctx: RunContext,
  kind: string,
  block: MessageBlock,
): Promise<MessageBlock> {
  if (block.kind !== "ask" || !reported.get(ctx.state.effects)?.has(kind)) return block;
  const m = await messagesFor({ prisma: ctx.deps.prisma, userId: ctx.run.userId });
  const warning = m.iNtAc1.translation;
  return { ...block, detail: block.detail ? `${warning}\n\n${block.detail}` : warning };
}
