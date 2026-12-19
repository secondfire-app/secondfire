import type { SecondfireFreefallActionKind, SecondfireFreefallAllowRule } from "@rakazo/contracts";
import { SecondfireFreefallActionKindSchema } from "@rakazo/contracts";
import { freefallStandingActionKind, isRecord } from "@rakazo/core";
import { OrganizationApprovalError } from "../bots/approval-settings.js";
import type { Prisma, PrismaClient } from "../database/client.js";
import { organizationPolicyForSpace } from "../spaces/organization-policy.js";

/** Resolves the standing Freefall action kind from an external effect row, or null if ineligible. */
export function freefallStandingActionKindForEffect(effect: {
  kind: string;
  request: Prisma.JsonValue;
}): SecondfireFreefallActionKind | null {
  return freefallStandingActionKind(
    effect.kind,
    isRecord(effect.request) ? effect.request : undefined,
  );
}

type FreefallRulesDb = Pick<PrismaClient, "$queryRaw" | "$executeRaw" | "space">;
type FreefallRulesTx = Pick<Prisma.TransactionClient, "$queryRaw" | "$executeRaw" | "space">;

type FreefallRuleScope = {
  spaceId: string;
  userId: string;
  botId: string;
  actionKind: SecondfireFreefallActionKind;
};

/**
 * Returns true when this user has a standing Freefall allow rule for this bot and action kind
 * inside this Space, and the organization allows permanent approvals.
 */
export async function hasFreefallAllowRule(
  db: FreefallRulesDb,
  scope: FreefallRuleScope,
): Promise<boolean> {
  if (!(await organizationPolicyForSpace(db, scope.spaceId)).allowPermanentApprovals) {
    return false;
  }
  const rows = await db.$queryRaw<{ found: number }[]>`
    SELECT 1 AS found
    FROM secondfire_freefall_allow_rules
    WHERE space_id = ${scope.spaceId}
      AND user_id = ${scope.userId}
      AND bot_id = ${scope.botId}
      AND action_kind = ${scope.actionKind}
    LIMIT 1
  `;
  return rows.length > 0;
}

/**
 * Saves a standing Freefall allow rule for one user, one bot, and one action kind in this Space.
 * Refuses when the organization disables permanent approvals.
 */
export async function saveFreefallAllowRule(
  tx: FreefallRulesTx,
  scope: FreefallRuleScope,
): Promise<void> {
  const actionKind = SecondfireFreefallActionKindSchema.parse(scope.actionKind);
  if (!(await organizationPolicyForSpace(tx, scope.spaceId)).allowPermanentApprovals) {
    throw new OrganizationApprovalError("permanent approvals");
  }
  await tx.$executeRaw`
    INSERT INTO secondfire_freefall_allow_rules (space_id, user_id, bot_id, action_kind)
    VALUES (${scope.spaceId}, ${scope.userId}, ${scope.botId}, ${actionKind})
    ON CONFLICT (space_id, user_id, bot_id, action_kind) DO NOTHING
  `;
}

/** Lists this user's standing Freefall allow rules in the current Space (optionally for one bot). */
export async function listFreefallAllowRules(
  db: FreefallRulesDb,
  scope: { spaceId: string; userId: string; botId?: string },
): Promise<SecondfireFreefallAllowRule[]> {
  if (!(await organizationPolicyForSpace(db, scope.spaceId)).allowPermanentApprovals) {
    return [];
  }
  const rows = scope.botId
    ? await db.$queryRaw<
        Array<{ bot_id: string; bot_name: string; action_kind: string; created_at: Date }>
      >`
        SELECT r.bot_id, b.name AS bot_name, r.action_kind, r.created_at
        FROM secondfire_freefall_allow_rules r
        JOIN bots b ON b.id = r.bot_id
        WHERE r.space_id = ${scope.spaceId}
          AND r.user_id = ${scope.userId}
          AND r.bot_id = ${scope.botId}
        ORDER BY r.created_at ASC
      `
    : await db.$queryRaw<
        Array<{ bot_id: string; bot_name: string; action_kind: string; created_at: Date }>
      >`
        SELECT r.bot_id, b.name AS bot_name, r.action_kind, r.created_at
        FROM secondfire_freefall_allow_rules r
        JOIN bots b ON b.id = r.bot_id
        WHERE r.space_id = ${scope.spaceId}
          AND r.user_id = ${scope.userId}
        ORDER BY b.name ASC, r.created_at ASC
      `;
  return rows.map((row) => ({
    botId: row.bot_id,
    botName: row.bot_name,
    actionKind: SecondfireFreefallActionKindSchema.parse(row.action_kind),
    createdAt:
      row.created_at instanceof Date ? row.created_at.toISOString() : String(row.created_at),
  }));
}

/** Removes one standing Freefall allow rule for this user, bot, and action kind in this Space. */
export async function removeFreefallAllowRule(
  db: Pick<PrismaClient, "$executeRaw">,
  scope: FreefallRuleScope,
): Promise<void> {
  const actionKind = SecondfireFreefallActionKindSchema.parse(scope.actionKind);
  await db.$executeRaw`
    DELETE FROM secondfire_freefall_allow_rules
    WHERE space_id = ${scope.spaceId}
      AND user_id = ${scope.userId}
      AND bot_id = ${scope.botId}
      AND action_kind = ${actionKind}
  `;
}
