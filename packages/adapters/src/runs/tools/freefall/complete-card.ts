import { createHash } from "node:crypto";
import type { MessageBlock } from "@secondfire/contracts";
import { freefallOnceOnly, markHiddenCharacters, sliceWellFormed } from "@secondfire/core";
import { storedMessageBlocks } from "@secondfire/db";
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
import type { Account } from "./account.js";
import { accountOf } from "./account.js";
import { appAction } from "./app-operations.js";
import { asRecord, groupEntries, strayFields, unclearGroup } from "./groups.js";
import type { Unshowable } from "./mandatory-actions.prompt.js";
import { CHANGED, UNSHOWABLE } from "./mandatory-actions.prompt.js";
import { shownEmail } from "./outgoing-mail.js";

type Fields = Record<string, unknown>;
type Added = { account?: Account; lines: Fields; seen?: string };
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
  /^(?:connectedaccount|(?:email|original)(?:from|to|cc|bcc|subject|attachments|text|html))$/;

/** What the server knows about each action and its arguments do not say. */
async function added(
  ctx: RunContext,
  { name, args, connectorCall }: ToolCall,
  { batch, mandatoryActions, outgoingDraft, ownCard }: ApprovalCardOptions,
): Promise<Added[] | { problem: Unshowable }> {
  // A tool of the product has no connected account.
  if (freefallOnceOnly(name)) return [{ lines: {} }];
  const { route } = connectorCall;
  const entries = batch
    ? groupEntries(batch, args)
    : [{ action: route?.toolName ?? name, args, account: undefined }];
  const result: Added[] = [];
  for (const { action, args: given, account } of entries) {
    const own = asRecord(given) ?? {};
    if (Object.keys(own).some((key) => OURS.test(plain(key)))) return { problem: "unreadable" };
    // A gateway's card already starts with its connection.
    const used = batch?.approvalScope ? "none" : accountOf(ctx, route, { action, account });
    if (used === "hidden") return { problem: "account" };
    // Another action of the group asks for the yes: what this one does, its arguments say.
    const sends =
      mandatoryActions?.includes("send_email") &&
      !outgoingDraft &&
      !ownCard &&
      (!batch || appAction(action, route?.resourceId, own) === "send_email");
    const email = sends
      ? await shownEmail(ctx, { call: connectorCall, batch, action, args: own, account })
      : { lines: {} };
    if (!email) return { problem: "email" };
    result.push({ ...email, ...(used === "none" ? {} : { account: used }) });
  }
  return result;
}

const seenBy = new WeakMap<ToolCall, ReturnType<typeof added>>();
/** Read once for each call, so the card shows the same email that was checked before asking. */
function addedOnce(ctx: RunContext, call: ToolCall, card: ApprovalCardOptions) {
  const reading = seenBy.get(call) ?? added(ctx, call, card);
  seenBy.set(call, reading);
  return reading;
}

/** The arguments as the card lists them, with what the server added before each action's own. */
function withAdded(
  args: Fields,
  batch: ApprovalCardOptions["batch"],
  extra: readonly Added[],
): Fields {
  const joined = (own: unknown, { account, lines }: Added) => ({
    ...(account === undefined ? {} : { connected_account: account.name }),
    ...lines,
    ...asRecord(own),
  });
  if (!batch) return joined(args, extra[0]!);
  const value = args[batch.items];
  const items = [value].flat().map((item, index) => {
    const entry = asRecord(item) ?? {};
    return { ...entry, [batch.arguments]: joined(entry[batch.arguments], extra[index]!) };
  });
  return { ...args, [batch.items]: Array.isArray(value) ? items : items[0] };
}

/** Which accounts and emails the card shows, to tell after the yes whether they are still those. */
const fingerprint = (extra: readonly Added[]) =>
  extra.some(({ account, seen }) => account || seen)
    ? createHash("sha256")
        .update(JSON.stringify(extra.map(({ account, seen }) => [account?.id, seen])))
        .digest("hex")
    : undefined;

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
): Promise<{ block: Ask; seen?: string } | { problem: Unshowable }> {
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
  const extra = await addedOnce(ctx, call, card);
  if ("problem" in extra) return extra;
  const build = (shown: Fields) =>
    buildApprovalAskBlock(effectId, name, shown, ctx.secrets, card) as Ask;
  const own = build(args);
  // These layouts carry the whole message in their own fields, so the account joins the rest.
  const used = extra.find(({ account }) => account)?.account;
  const account = used && markHiddenCharacters(used.name);
  const seen = fingerprint(extra);
  if (card.ownCard)
    return { block: { ...own, text: account ? `${own.text} (${account})` : own.text }, seen };
  if (own.outgoingDraft || own.emailEnvelope) {
    const line = account && `Connected account: ${account}`;
    const detail = [line, own.detail].filter(Boolean).join("\n\n");
    return { block: detail ? { ...own, detail } : own, seen };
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
  if (fits(block)) return { block: { ...block, text: title }, seen };
  for (const shown of EXCERPTS) {
    const note = (total: number) => fill(m["8iQcKX"].translation, { shown, total });
    const shorter = build(shortened(complete, shown, note) as Fields);
    if (fits(shorter)) return { block: { ...shorter, text: title }, seen };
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

/**
 * Looks again, after the yes, at what the server put on the card: the account must be the same and
 * an email named only by its code must still be the one shown. A card of an older version that kept
 * no trace of such an email grants nothing.
 */
export async function refuseChanged(ctx: RunContext, call: ToolCall, card: ApprovalCardOptions) {
  if (!card.mandatoryActions?.length || freefallOnceOnly(call.name)) return;
  const effectId = call.applied!.effect.id;
  const messages = await ctx.deps.prisma.message.findMany({
    where: { runId: ctx.runId, role: "bot" },
    orderBy: { createdAt: "desc" },
    take: 20,
    select: { id: true, blocks: true },
  });
  const shown = messages
    .flatMap((message) => storedMessageBlocks(message))
    .find((block) => block.kind === "ask" && block.approvalEffectId === effectId);
  const before = shown?.kind === "ask" ? shown.secondfireGate?.seen : undefined;
  const extra = await addedOnce(ctx, call, card);
  const same =
    "problem" in extra
      ? before === undefined && extra.problem !== "email"
      : before === undefined
        ? extra.every(({ seen }) => seen === undefined)
        : before === fingerprint(extra);
  return same ? undefined : call.finish(refusal("approval_changed", CHANGED));
}
