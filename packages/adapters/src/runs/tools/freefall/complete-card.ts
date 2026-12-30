import type { MessageBlock, SecondfireGate } from "@secondfire/contracts";
import { freefallOnceOnly, markHiddenCharacters, sliceWellFormed } from "@secondfire/core";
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
import type { Action, Shown } from "./confirmed/action-fingerprint.js";
import { actionsOf, lookAt } from "./confirmed/action-fingerprint.js";
import { touchesHeldDraft } from "./confirmed/held-drafts.js";
import { asRecord, groupEntries, strayFields, unclearGroup } from "./groups.js";
import type { Unshowable } from "./mandatory-actions.prompt.js";
import { UNSHOWABLE } from "./mandatory-actions.prompt.js";

type Fields = Record<string, unknown>;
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

const plain = (key: string) => key.toLowerCase().replace(/[^a-z0-9]/g, "");
/** The lines only the server writes on a card. An argument with such a name could pass for one. */
const OURS =
  /^(?:connectedaccount|attachedfiles|(?:email|original)(?:from|to|cc|bcc|subject|attachments|text|html))$/;

const seenBy = new WeakMap<ToolCall, Promise<Shown[] | { problem: Unshowable }>>();

/** What the server knows of each action, read once so the card shows what was checked before it. */
function addedOnce(ctx: RunContext, call: ToolCall, card: ApprovalCardOptions, own: Ask) {
  const read = async () => {
    // A tool of the product has no connected account.
    if (freefallOnceOnly(call.name)) return [];
    const actions = actionsOf(call, card);
    const posing = ({ args }: Action) =>
      Object.keys(asRecord(args) ?? {}).some((key) => OURS.test(plain(key)));
    if (actions.some(posing)) return { problem: "unreadable" as const };
    if (await touchesHeldDraft(ctx, actions, call.connectorCall, call.applied?.effect.id))
      return { problem: "held" as const };
    const result: Shown[] = [];
    for (const action of actions) {
      const shown = await lookAt(ctx, call, card, action, { editable: own.outgoingDraft });
      if ("problem" in shown) return shown;
      result.push(shown);
    }
    return result;
  };
  const reading = seenBy.get(call) ?? read();
  seenBy.set(call, reading);
  return reading;
}

/** The arguments as the card lists them, with what the server added before each action's own. */
function withAdded(
  args: Fields,
  batch: ApprovalCardOptions["batch"],
  extra: readonly Shown[],
): Fields {
  const joined = (own: unknown, { account, lines }: Shown) => ({
    ...(account === undefined ? {} : { connected_account: account }),
    ...lines,
    ...asRecord(own),
  });
  if (!extra.length) return args;
  if (!batch) return joined(args, extra[0]!);
  const value = args[batch.items];
  const items = [value].flat().map((item, index) => {
    const entry = asRecord(item) ?? {};
    return { ...entry, [batch.arguments]: joined(entry[batch.arguments], extra[index]!) };
  });
  return { ...args, [batch.items]: Array.isArray(value) ? items : items[0] };
}

type Complete = { block: Ask } & Pick<SecondfireGate, "fingerprints" | "holds">;

/**
 * The card of a mandatory confirmation with everything the person agrees to, or why it cannot be
 * shown. Nothing is cut in silence: a long text says how much of it is shown, and a request whose
 * other data does not fit is refused.
 */
export async function completeCard(
  ctx: RunContext,
  effectId: string,
  call: ToolCall,
  card: ApprovalCardOptions,
): Promise<Complete | { problem: Unshowable }> {
  const { name, args } = call;
  const { batch } = card;
  if (batch) {
    const problem = unclearGroup(name, batch, args);
    if (problem) return { problem };
    if (groupEntries(batch, args).some((entry) => entry.args != null && !asRecord(entry.args)))
      return { problem: "unreadable" };
    if (strayFields(batch, args)) return { problem: "fields" };
  }
  if (card.mandatoryActions?.includes("send_email") && !card.ownCard && hidesEmail(args))
    return { problem: "unreadable" };
  const build = (shown: Fields) =>
    buildApprovalAskBlock(effectId, name, shown, ctx.secrets, card) as Ask;
  const own = build(args);
  const extra = await addedOnce(ctx, call, card, own);
  if ("problem" in extra) return extra;
  // These layouts carry the whole message in their own fields, so the account joins the rest.
  const used = extra.find(({ account }) => account)?.account;
  const account = used && markHiddenCharacters(used);
  const holds = extra.flatMap((shown) => shown.holds ?? []);
  const kept = {
    ...(extra.length ? { fingerprints: extra.map(({ fingerprint }) => fingerprint) } : {}),
    ...(holds.length ? { holds } : {}),
  };
  if (card.ownCard)
    return { block: { ...own, text: account ? `${own.text} (${account})` : own.text }, ...kept };
  if (own.outgoingDraft || own.emailEnvelope) {
    const line = account && `Connected account: ${account}`;
    const detail = [line, own.detail].filter(Boolean).join("\n\n");
    return { block: detail ? { ...own, detail } : own, ...kept };
  }
  const complete = withAdded(args, batch, extra);
  const block = build(complete);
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
  if (fits(block)) return { block: { ...block, text: title }, ...kept };
  for (const shown of EXCERPTS) {
    const note = (total: number) => fill(m["8iQcKX"].translation, { shown, total });
    const shorter = build(shortened(complete, shown, note) as Fields);
    if (fits(shorter)) return { block: { ...shorter, text: title }, ...kept };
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
