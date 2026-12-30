import type { ConnectorTool } from "@secondfire/adapter-kit";
import { ACTIVE_RUN_STATUSES } from "@secondfire/core";
import { storedMessageBlocks } from "@secondfire/db";
import type { RunContext } from "../../../assembly/run-context.js";
import { accountOf, connectorOf } from "../account.js";
import { appAction, isListedRead } from "../app-operations.js";
import type { Draft } from "../outgoing-mail.js";
import type { Action } from "./action-fingerprint.js";

/** Whether an argument is the code, or an address that contains it. */
const names = (value: unknown, id: string): boolean =>
  typeof value === "string"
    ? value === id || (id.length > 7 && value.includes(id))
    : typeof value === "object" &&
      value !== null &&
      Object.values(value).some((item) => names(item, id));

/** The drafts on cards that wait for an answer, or that are being sent. */
async function heldDrafts(ctx: RunContext, ownEffectId: string | undefined) {
  const { prisma } = ctx.deps;
  const effects = await prisma.externalEffect.findMany({
    where: {
      spaceId: ctx.run.spaceId,
      status: { in: ["intended", "approved", "executing"] },
      run: { userId: ctx.run.userId, status: { in: [...ACTIVE_RUN_STATUSES] } },
    },
    select: { id: true, runId: true },
  });
  const open = new Set(effects.map(({ id }) => id).filter((id) => id !== ownEffectId));
  if (!open.size) return [];
  const messages = await prisma.message.findMany({
    where: { runId: { in: [...new Set(effects.map(({ runId }) => runId))] }, role: "bot" },
    orderBy: { createdAt: "desc" },
    take: 200,
    select: { id: true, blocks: true },
  });
  return messages
    .flatMap((message) => storedMessageBlocks(message))
    .flatMap((block) =>
      block.kind === "ask" && block.approvalEffectId && open.has(block.approvalEffectId)
        ? (block.secondfireGate?.holds ?? [])
        : [],
    );
}

/**
 * Whether one of the actions would touch a draft that another card shows, in the same mailbox. One
 * whose mailbox is unknown counts as the same. Reads may: they change nothing. Deleting its whole
 * conversation would take the draft with it.
 */
export async function touchesHeldDraft(
  ctx: RunContext,
  actions: readonly Action[],
  tool: Pick<ConnectorTool, "readOnly" | "route"> | undefined,
  ownEffectId: string | undefined,
  /** The account the connector uses, when it already chose one for the whole call. */
  used?: string,
): Promise<boolean> {
  const app = tool?.route?.resourceId;
  const changing = actions.filter(
    ({ action }) => !(isListedRead(action, app) ?? tool?.readOnly === true),
  );
  if (!changing.length) return false;
  const held = await heldDrafts(ctx, ownEffectId);
  if (!held.length) return false;
  const placed = await Promise.all(
    changing.map(async (own) => {
      const account = used ? { ref: used } : await accountOf(ctx, tool?.route, own);
      return { ...own, ref: account === "hidden" ? undefined : account.ref };
    }),
  );
  // Two connectors have their own reference for one mailbox, so only the same one can tell.
  const elsewhere = (account: Draft["account"], ref: string | undefined) =>
    account && ref && account.connector === connectorOf(tool?.route) && account.ref !== ref;
  return held.some(({ ids, thread, account }) =>
    placed.some(
      ({ action, args, ref }) =>
        !elsewhere(account, ref) &&
        (ids.some((id) => names(args, id)) ||
          (thread && names(args, thread) && appAction(action, app, args) === "delete_email")),
    ),
  );
}
