import { displayName } from "@secondfire/core";
import { freefallAccess, organizationPolicyForSpace } from "@secondfire/db";
import type { ApprovalCardOptions } from "../../../approvals/approval-ask.js";
import { approvalActionName, buildApprovalAskBlock } from "../../../approvals/approval-ask.js";
import type { RunContext } from "../../assembly/run-context.js";
import { notifyRun } from "../../lifecycle/run-notifications.js";
import { proposalNotice } from "../../lifecycle/secondfire-proposal-notice.js";
import { warnOfEarlierActions } from "../interrupted-actions/secondfire-interrupted-actions.js";
import type { ToolCall } from "../run-tool-gate.js";

export async function approvalBlock(
  ctx: RunContext,
  call: ToolCall,
  card: ApprovalCardOptions,
  /** What the card shows of the call, with a computer's name in place of its id. */
  shown: ToolCall["args"],
) {
  const { name, args, applied } = call;
  await freefallAccess.rememberPilotConfirmation(ctx.deps.prisma, ctx.run, applied!.effect.id);
  const allowPermanentApprovals =
    (!card.onceOnly || card.freefallAllowAlways) &&
    (await organizationPolicyForSpace(ctx.deps.prisma, ctx.run.spaceId)).allowPermanentApprovals;
  const block = buildApprovalAskBlock(
    applied!.effect.id,
    name,
    name === "update_bot" && "previousInstructions" in args
      ? { ...args, botId: ctx.bot.id }
      : shown,
    ctx.secrets,
    {
      ...card,
      freefallAllowAlways: card.freefallAllowAlways && allowPermanentApprovals,
      onceOnly: card.onceOnly || !allowPermanentApprovals,
    },
  );
  return warnOfEarlierActions(ctx, applied!.effect.kind, block);
}

export async function notifyApproval(
  ctx: RunContext,
  call: ToolCall,
  card: ApprovalCardOptions,
  messageId?: string,
) {
  const { deps, run, bot, thread } = ctx;
  const { name, args } = call;
  if (card.freefallProposal)
    await notifyRun(deps, run, proposalNotice(bot.id, thread.id, messageId), {
      privateProposal: true,
    });
  else
    await notifyRun(deps, run, {
      webMessageId: messageId, // SECONDFIRE: web-push
      kind: "help",
      title: `${displayName(bot.name, "Bot")} needs approval`,
      // Only the action, with no verb: the card's title can name a recipient or subject, and a call
      // can decline rather than allow, so both stay on the card.
      body: approvalActionName(name, args, card.batch, ctx.secrets),
      botId: bot.id,
      threadId: thread.id,
    });
}
