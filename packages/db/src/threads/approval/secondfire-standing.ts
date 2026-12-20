import type { SecondfireFreefallActionKind } from "@rakazo/contracts";
import { connectionToolRuleValue } from "@rakazo/contracts";
import { freefallCompany, standingApprovalSite, toolAllowsStandingApproval } from "@rakazo/core";
import {
  currentBatchStandingApproval,
  saveStandingApproval,
  storedBatchActions,
} from "../../bots/approval-settings.js";
import { answerKind, saveFreefallAllowRule } from "../../computers/secondfire-freefall-rules.js";
import type { Prisma } from "../../database/client.js";
import { JsonColumnMismatchError, reportJsonColumnOnce } from "../../database/json-column.js";

type Tx = Prisma.TransactionClient;
type Approval = Parameters<typeof answerKind>[2] & { id: string; batchActions: Prisma.JsonValue };
export type StandingPermission =
  | {
      kind: "computer";
      actionKind: SecondfireFreefallActionKind;
      botId: string;
      site?: string;
      company?: string;
    }
  | { kind: "general"; site?: string; tools: NonNullable<ReturnType<typeof storedBatchActions>> };

/** Read the persisted effect inside the answer transaction. Never widen a computer grant into a tool rule. */
export async function permissionForAnswer(
  tx: Tx,
  run: Parameters<typeof answerKind>[1] & { botId: string },
  approvalEffect: Approval,
  card: { computerProposal?: boolean; site?: string },
  answer: string,
): Promise<StandingPermission | undefined> {
  if (card.computerProposal) {
    if (answer !== "always") return;
    const actionKind = await answerKind(tx, run, approvalEffect, card.site);
    if (!actionKind) return;
    return {
      kind: "computer",
      actionKind,
      botId: run.botId,
      site: card.site,
      company: freefallCompany(approvalEffect.request),
    };
  }
  // A request to a site allows only that site. A batch allows its individual actions.
  const site = standingApprovalSite(approvalEffect, answer);
  let tools: NonNullable<ReturnType<typeof storedBatchActions>> = [];
  if (!site && approvalEffect.kind !== "web_fetch") {
    try {
      const actions = storedBatchActions(approvalEffect.batchActions, approvalEffect.id) ?? [
        approvalEffect.kind,
      ];
      tools = await currentBatchStandingApproval(
        tx,
        actions.filter((tool) => typeof tool !== "string" || toolAllowsStandingApproval(tool)),
      );
    } catch (error) {
      if (!(error instanceof JsonColumnMismatchError)) throw error;
      reportJsonColumnOnce("Skipping standing approval for invalid batch actions", error.row);
    }
  }
  if (site || tools.length) return { kind: "general", site, tools };
}

/** Called only after this transaction has won the answer and effect claims. */
export async function savePermission(
  tx: Tx,
  input: { spaceId: string; answeredByUserId: string },
  permission: StandingPermission,
) {
  if (permission.kind === "computer") {
    const { botId, actionKind, site, company } = permission;
    return saveFreefallAllowRule(tx, {
      spaceId: input.spaceId,
      userId: input.answeredByUserId,
      botId,
      actionKind,
      site,
      company,
    });
  }
  const { site, tools } = permission;
  // Saved where the member's confirmations apply in this Space: the account or its override.
  for (const tool of site ? [site] : tools) {
    const target =
      typeof tool === "string"
        ? { matchKind: site ? "site" : "tool", matchValue: tool }
        : {
            matchKind: "connection_tool",
            matchValue: connectionToolRuleValue(tool),
          };
    await saveStandingApproval(
      tx,
      { userId: input.answeredByUserId, spaceId: input.spaceId },
      target,
    );
  }
}
