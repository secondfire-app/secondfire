import type { MessageBlock } from "@rakazo/contracts";
import { isMacRead, MAC_READ_ACTIONS } from "@rakazo/contracts";
import type { ActionApprovalResolved } from "@rakazo/core";
import { isRecord } from "@rakazo/core";
import type { PrismaClient } from "@rakazo/db";
import { MAC_READ_ANSWER, macReadAllowed, macReadConsent } from "@rakazo/db";
import { messagesFor } from "../mcp/secondfire-gmail.js";
import type { RunContext } from "../runs/assembly/run-context.js";
import { MAC_READ_NOT_ALLOWED } from "./secondfire-mac-reads.prompt.js";

type Args = Record<string, unknown>;
type Ask = Extract<MessageBlock, { kind: "ask" }>;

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
  const text = once
    ? { title: m["1ACNsD"], detail: m.PEQINA, allow: m["4cK4Hk"] }
    : { title: m.nylBEf, detail: m.Tv1rxF, allow: m.lU1QOo };
  return {
    args,
    effectRequest: { ...args, [MAC_READ_ANSWER]: once ? "once" : "chat" },
    card: (approvalEffectId) => ({
      kind: "ask",
      approvalEffectId,
      status: "pending",
      detailFormat: "text",
      text: text.title.translation,
      detail: text.detail.translation,
      actions: [
        { id: "allow", label: text.allow.translation, ...(once ? {} : { lasts: true as const }) },
        { id: "deny", label: m["6K9o3s"].translation },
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
