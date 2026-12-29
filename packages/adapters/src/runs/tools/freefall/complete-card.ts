import type { MessageBlock } from "@secondfire/contracts";
import { sliceWellFormed } from "@secondfire/core";
import type { ApprovalCardOptions } from "../../../approvals/approval-ask.js";
import {
  approvalDetailLength,
  buildApprovalAskBlock,
  MAX_APPROVAL_SUMMARY_LENGTH,
  readableToolName,
} from "../../../approvals/approval-ask.js";
import { messagesFor } from "../../../mcp/secondfire-gmail.js";
import type { RunContext } from "../../assembly/run-context.js";
import { refusal } from "../../turn/tool-refusal.js";
import type { ToolCall } from "../run-tool-gate.js";
import { asRecord, groupEntries, unclearGroup } from "./groups.js";
import type { Unshowable } from "./mandatory-actions.prompt.js";
import { UNSHOWABLE } from "./mandatory-actions.prompt.js";

type Ask = Extract<MessageBlock, { kind: "ask" }>;

/** How much of a long text the card keeps when the whole request does not fit. */
const EXCERPTS = [1_000, 400, 120];
/** Only the text of a message can be shortened, never who it reaches, what it costs or what goes. */
const LONG_TEXT = new Set(
  "body html text content contents message markdown note notes memo comment description".split(" "),
);
const isLongText = (key: string) =>
  LONG_TEXT.has(
    key
      .replace(/([a-z0-9])([A-Z])/g, "$1_$2")
      .toLowerCase()
      .split(/[^a-z0-9]+/)
      .at(-1)!,
  );

function shortened(
  value: unknown,
  keep: number,
  note: (total: number) => string,
  key = "",
): unknown {
  if (Array.isArray(value)) return value.map((item) => shortened(item, keep, note, key));
  const record = asRecord(value);
  if (record)
    return Object.fromEntries(
      Object.entries(record).map(([name, item]) => [name, shortened(item, keep, note, name)]),
    );
  if (typeof value !== "string" || !isLongText(key) || value.length <= keep) return value;
  return `${sliceWellFormed(value, keep)}\n${note(value.length)}`;
}

/** A whole email in one encoded field hides its recipients from the person. */
function hidesEmail(value: unknown): boolean {
  if (Array.isArray(value)) return value.some(hidesEmail);
  const record = asRecord(value);
  return Boolean(
    record &&
      Object.entries(record).some(([key, item]) =>
        key.toLowerCase() === "raw" ? typeof item === "string" && item : hidesEmail(item),
      ),
  );
}

/**
 * The card of a mandatory confirmation with everything the person agrees to, or why it cannot be
 * shown. Nothing is cut in silence: a long text says how much of it is shown, and a request whose
 * other data does not fit is refused.
 */
export async function completeCard(
  ctx: RunContext,
  effectId: string,
  { name, args }: Pick<ToolCall, "name" | "args">,
  card: ApprovalCardOptions,
): Promise<{ block: Ask } | { problem: Unshowable }> {
  const { batch } = card;
  if (batch) {
    const problem = unclearGroup(name, batch, args);
    if (problem) return { problem };
    if (groupEntries(batch, args).some((entry) => entry.args != null && !asRecord(entry.args)))
      return { problem: "unreadable" };
  }
  const build = (shown: Record<string, unknown>) =>
    buildApprovalAskBlock(effectId, name, shown, ctx.secrets, card) as Ask;
  const block = build(args);
  // These layouts carry the whole message in their own fields.
  if (card.ownCard || block.outgoingDraft || block.emailEnvelope) return { block };
  if (card.mandatoryActions?.includes("send_email") && hidesEmail(args))
    return { problem: "unreadable" };
  const m = await messagesFor({ prisma: ctx.deps.prisma, userId: ctx.run.userId });
  const fill = (text: string, values: Record<string, number>) =>
    text.replace(/\{(\w+)\}/g, (_, key: string) => String(values[key]));
  // The detail names every action and argument, so a title too long to read can only count them.
  const title =
    block.text.length <= MAX_APPROVAL_SUMMARY_LENGTH
      ? block.text
      : batch
        ? fill(m["B-bdFG"].translation, { count: groupEntries(batch, args).length })
        : `Allow ${readableToolName(name)}?`;
  const fits = ({ detail }: Ask) => (detail?.length ?? 0) <= approvalDetailLength(name);
  if (fits(block)) return { block: { ...block, text: title } };
  for (const shown of EXCERPTS) {
    const note = (total: number) => fill(m["8iQcKX"].translation, { shown, total });
    const shorter = build(shortened(args, shown, note) as Record<string, unknown>);
    if (fits(shorter)) return { block: { ...shorter, text: title } };
  }
  return { problem: "large" };
}

/**
 * Stops a call whose card could not show everything, before anyone is asked. The refusal settles
 * the call, so it counts as no denial and the bot can send the same work in smaller requests.
 */
export async function refuseUnshowable(ctx: RunContext, call: ToolCall, card: ApprovalCardOptions) {
  if (!card.mandatoryActions?.length) return;
  const complete = await completeCard(ctx, call.applied!.effect.id, call, card);
  return "problem" in complete
    ? call.finish(refusal(`approval_${complete.problem}`, UNSHOWABLE[complete.problem]))
    : undefined;
}
