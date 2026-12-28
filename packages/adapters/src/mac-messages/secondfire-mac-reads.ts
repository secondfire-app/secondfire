import type { MacReadAction, MessageBlock } from "@secondfire/contracts";
import { isMacRead, MAC_READ_ACTIONS } from "@secondfire/contracts";
import type { ActionApprovalResolved } from "@secondfire/core";
import { isRecord, redactSecrets } from "@secondfire/core";
import type { PrismaClient } from "@secondfire/db";
import { MAC_READ_ANSWER, macReadAllowed, macReadConsent } from "@secondfire/db";
import { truncate } from "../approvals/approval-ask.js";
import { messagesFor } from "../mcp/secondfire-gmail.js";
import type { RunContext } from "../runs/assembly/run-context.js";
import { MAC_READ_NOT_ALLOWED } from "./secondfire-mac-reads.prompt.js";

type Args = Record<string, unknown>;
type Ask = Extract<MessageBlock, { kind: "ask" }>;

const ONCE_TITLES = {
  read_mac_messages: "7LyI4P",
  search_mac_mail: "oWJZEU",
  read_mac_mail: "uIMhTr",
} as const;

/** The longest mail search a bot can write, so a search always shows whole. */
const REQUESTED_LENGTH = 200;

// Characters that draw nothing or reorder text, and the backslash the card would draw longer.
const UNSEEN = /(?!\s)[\p{Cc}\p{Cf}\p{Cs}\p{Default_Ignorable_Code_Point}\u2800]|\\(?=u\{)/gu;

/**
 * What the bot asked to read. Its own words stay on one line between quotes that only we write, so
 * they cannot pass for ours. Every unseen character becomes one visible sign before the cut, so
 * the line cannot grow afterwards, and stacked accents cannot draw over our words.
 */
function requested(
  name: MacReadAction,
  args: Args,
  secrets: string[],
  words: (id: "7fxuac" | "KvReG0" | "5liQVL" | "oVPLYy") => string,
) {
  const [label, value] =
    name === "read_mac_messages"
      ? (["KvReG0", args.chat] as const)
      : name === "search_mac_mail"
        ? (["5liQVL", args.query] as const)
        : (["oVPLYy", args.messageId] as const);
  if (value === undefined && name === "read_mac_messages") return words("7fxuac");
  const text = redactSecrets(String(value ?? ""), secrets)
    .replace(/["“”„‟«»]/g, "'")
    .replace(UNSEEN, "\u{fffd}")
    .replace(/(\p{M}{2})\p{M}+/gu, "$1\u{fffd}")
    .replace(/\s+/g, " ")
    .trim();
  return `${words(label)}: “${truncate(text, REQUESTED_LENGTH)}”`;
}

/**
 * Before a bot reads the owner's texts or email, the owner says yes once in this chat. No saved
 * rule, approval mode or reviewer answers for them: only a saved Block, which refuses the read,
 * and a saved Always ask, whose yes covers one read.
 */
export async function macReadGate(
  ctx: RunContext,
  name: string,
  { [MAC_READ_ANSWER]: _forged, ...args }: Args,
  rules: ActionApprovalResolved,
): Promise<
  { args: Args; effectRequest: Args; card?: (approvalEffectId: string) => Ask } | undefined
> {
  if (!isMacRead(name)) return;
  const unasked = { args, effectRequest: args };
  if (rules.decision === "deny" || (await ctx.trust.receivedOutsideMessage())) return unasked;
  const consent = await macReadConsent(ctx.deps.prisma, ctx.runId);
  const once = rules.source === "require_approval";
  if (consent === "unavailable" || (consent === "given" && !once)) return unasked;
  const m = await messagesFor({ prisma: ctx.deps.prisma, userId: ctx.run.userId });
  const words = (id: keyof typeof m) => m[id].translation;
  const text = once
    ? {
        title: words(ONCE_TITLES[name]),
        // The bot's words come last, so they can never push ours out of sight.
        detail: [words("lP1Mbb"), words("MDLu1l"), requested(name, args, ctx.secrets, words)],
        allow: words("4cK4Hk"),
      }
    : {
        title: words("nylBEf"),
        detail: [words("-7dpHg"), words("MDLu1l"), words("VpBrK5")],
        allow: words("lU1QOo"),
      };
  return {
    args,
    effectRequest: { ...args, [MAC_READ_ANSWER]: once ? "once" : "chat" },
    card: (approvalEffectId) => ({
      kind: "ask",
      approvalEffectId,
      status: "pending",
      detailFormat: "text",
      text: text.title,
      detail: text.detail.join("\n\n"),
      actions: [
        { id: "allow", label: text.allow, ...(once ? {} : { lasts: true as const }) },
        { id: "deny", label: words("6K9o3s") },
      ],
    }),
  };
}

/** A no to one of these reads stands for all of them for the rest of the turn. */
export function macReadKinds(kind: string) {
  return isMacRead(kind) ? { in: [...MAC_READ_ACTIONS] } : kind;
}

/** Stops a read that reached its handler without the owner's yes. */
export async function macReadRefusal(ctx: RunContext, action: string) {
  if (!isMacRead(action) || (await macReadAllowed(ctx.deps.prisma, ctx.runId, action))) return;
  if ((await macReadConsent(ctx.deps.prisma, ctx.runId)) === "unavailable") return;
  return { status: "denied", error: MAC_READ_NOT_ALLOWED };
}

type Row = { runId: string; operation: unknown };
const readAction = ({ operation }: Pick<Row, "operation">) =>
  isRecord(operation) && typeof operation.action === "string" && isMacRead(operation.action)
    ? operation.action
    : undefined;

/** The requests the Mac may see: a read without the owner's yes stays on the server. */
export async function deliverableMacReads<T extends Row>(
  store: Pick<PrismaClient, "run" | "externalEffect">,
  rows: T[],
): Promise<T[]> {
  const allowed = await Promise.all(
    rows.map((row) => {
      const action = readAction(row);
      return !action || macReadAllowed(store, row.runId, action);
    }),
  );
  return rows.filter((_, index) => allowed[index]);
}

/** Tells the desktop app that this server asks first; an older server never says so. */
export function ownerAsked(row: Pick<Row, "operation">) {
  return readAction(row) ? { ownerAsked: true as const } : {};
}
