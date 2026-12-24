import { displayName } from "@rakazo/core";
import { freefallAccess, organizationPolicyForSpace } from "@rakazo/db";
import type { ApprovalCardOptions } from "../../../approvals/approval-ask.js";
import { approvalActionName, buildApprovalAskBlock } from "../../../approvals/approval-ask.js";
import type { RunContext } from "../../assembly/run-context.js";
import { notifyRun } from "../../lifecycle/run-notifications.js";
import { proposalNotice } from "../../lifecycle/secondfire-proposal-notice.js";
import type { ToolCall } from "../run-tool-gate.js";

export async function approvalBlock(ctx: RunContext, call: ToolCall, card: ApprovalCardOptions) {
  const { name, args, applied } = call;
  await freefallAccess.rememberPilotConfirmation(ctx.deps.prisma, ctx.run, applied!.effect.id);
  const allowPermanentApprovals =
    (!card.onceOnly || card.freefallAllowAlways || Boolean(card.freefallCard?.temporaryTarget)) &&
    (await organizationPolicyForSpace(ctx.deps.prisma, ctx.run.spaceId)).allowPermanentApprovals;
  return buildApprovalAskBlock(
    applied!.effect.id,
    name,
    name === "update_bot" && "previousInstructions" in args ? { ...args, botId: ctx.bot.id } : args,
    ctx.secrets,
    {
      ...card,
      freefallAllowAlways: card.freefallAllowAlways && allowPermanentApprovals,
      ...(!allowPermanentApprovals && {
        freefallCard: { ...card.freefallCard, temporaryTarget: undefined },
      }),
      onceOnly: card.onceOnly || !allowPermanentApprovals,
    },
  );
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
      kind: "help",
      title: `${displayName(bot.name, "Bot")} needs approval`,
      // Only the action, with no verb: the card's title can name a recipient or subject, and a call
      // can decline rather than allow, so both stay on the card.
      body: approvalActionName(name, args, card.batch, ctx.secrets),
      botId: bot.id,
      threadId: thread.id,
    });
}
