import type { SecondfireFreefallActionKind, SecondfireFreefallAllowRule } from "@rakazo/contracts";
import { SecondfireFreefallActionKindSchema } from "@rakazo/contracts";
import {
  ClientError,
  freefallBrowserAction,
  freefallOrigin,
  freefallRuleSite,
  freefallStandingActionKind,
  freefallUserRun,
  isRecord,
} from "@rakazo/core";
import { OrganizationApprovalError } from "../bots/approval-settings.js";
import type { Prisma, PrismaClient } from "../database/client.js";
import { organizationPolicyForSpace } from "../spaces/organization-policy.js";

// Channel posts land in the bot's regular thread. An app request in that same
// thread has a user trigger and no channel marker of its own.
export async function freefallChannelThread(db: Pick<PrismaClient, "message">, threadId: string) {
  return Boolean(
    await db.message.findFirst({
      where: { threadId, blocks: { array_contains: [{ kind: "channel_message" }] } },
      select: { id: true },
    }),
  );
}

export async function answerKind(
  tx: Prisma.TransactionClient,
  run: Parameters<typeof actionKindForEffect>[0] & { thread: { id: string } },
  effect: Parameters<typeof actionKindForEffect>[1],
  site?: string,
) {
  const kind = actionKindForEffect(run, effect, site);
  return kind && !(await freefallChannelThread(tx, run.thread.id)) ? kind : null;
}

/** Recheck the run too: pending cards may predate the private user-run restriction. */
export function actionKindForEffect(
  run: {
    trigger: string;
    sourceMessage: { role: string } | null;
    thread: { groupId: string | null; externalConversationId?: string | null };
  },
  effect: {
    kind: string;
    request: Prisma.JsonValue;
  },
  site?: string,
): SecondfireFreefallActionKind | null {
  if (!freefallUserRun(run.trigger, run.sourceMessage?.role === "user", run.thread)) return null;
  const args = isRecord(effect.request) ? effect.request : undefined;
  if (freefallBrowserAction(effect.kind)) {
    const expected = freefallOrigin(
      effect.kind === "browser_navigate" ? args?.url : args?.freefallSite,
    );
    if (!expected || expected !== site) return null;
  }
  return freefallStandingActionKind(effect.kind, args);
}

type FreefallRulesDb = Pick<PrismaClient, "$queryRaw" | "$executeRaw" | "space">;
type FreefallRulesTx = Pick<Prisma.TransactionClient, "$queryRaw" | "$executeRaw" | "space">;

type FreefallRuleScope = {
  spaceId: string;
  userId: string;
  botId: string;
  actionKind: SecondfireFreefallActionKind;
  site?: string;
  company?: string;
};

export function validEngineAnswer(
  request: unknown,
  answer: string,
  owner: boolean,
  now = Date.now(),
) {
  if (!isRecord(request) || !("freefallEngine" in request) || answer === "deny") return true;
  const plan = request.freefallEngine;
  return (
    owner &&
    isRecord(plan) &&
    typeof plan.expiresAt === "number" &&
    plan.expiresAt > now &&
    plan.site === request.freefallSite &&
    ((plan.verdict === "allow" && ["allow", "always", "ten_minutes"].includes(answer)) ||
      (plan.verdict === "confirm" && answer === "allow"))
  );
}

/**
 * Returns true when this user has a standing Freefall allow rule for this bot and action kind
 * inside this Space, and the organization allows permanent approvals.
 */
export async function hasFreefallAllowRule(
  db: FreefallRulesDb,
  scope: FreefallRuleScope,
): Promise<boolean> {
  return (await freefallRuleDecision(db, scope)) === "allow";
}

export async function freefallRuleDecision(db: FreefallRulesDb, scope: FreefallRuleScope) {
  if (!(await organizationPolicyForSpace(db, scope.spaceId)).allowPermanentApprovals)
    return "disabled";
  const site = freefallOrigin(scope.site);
  if (freefallBrowserAction(scope.actionKind) && !site) return "disabled";
  const rows = await db.$queryRaw<{ found: number }[]>`
    SELECT 1 AS found
    FROM secondfire_freefall_allow_rules
    WHERE space_id = ${scope.spaceId}
      AND user_id = ${scope.userId}
      AND bot_id = ${scope.botId}
      AND action_kind = ${scope.actionKind}
      AND (action_kind NOT IN ('browser_act', 'browser_navigate') OR ${freefallRuleSite(site ?? "", scope.company)} = ANY(sites))
    LIMIT 1
  `;
  return rows.length > 0 ? "allow" : "ask";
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
  if (freefallBrowserAction(actionKind)) {
    const site = freefallOrigin(scope.site);
    if (!site) return;
    await tx.$executeRaw`
      INSERT INTO secondfire_freefall_allow_rules AS r (space_id, user_id, bot_id, action_kind, sites)
      VALUES (${scope.spaceId}, ${scope.userId}, ${scope.botId}, ${actionKind}, ARRAY[${freefallRuleSite(site, scope.company)}]::text[])
      ON CONFLICT (space_id, user_id, bot_id, action_kind)
      DO UPDATE SET sites = r.sites || EXCLUDED.sites WHERE NOT r.sites @> EXCLUDED.sites
    `;
    return;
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
        Array<{
          bot_id: string;
          bot_name: string;
          action_kind: string;
          sites: string[];
          created_at: Date;
        }>
      >`
        SELECT r.bot_id, b.name AS bot_name, r.action_kind, r.sites, r.created_at
        FROM secondfire_freefall_allow_rules r
        JOIN bots b ON b.id = r.bot_id
        WHERE r.space_id = ${scope.spaceId}
          AND r.user_id = ${scope.userId}
          AND r.bot_id = ${scope.botId}
        ORDER BY r.created_at ASC
      `
    : await db.$queryRaw<
        Array<{
          bot_id: string;
          bot_name: string;
          action_kind: string;
          sites: string[];
          created_at: Date;
        }>
      >`
        SELECT r.bot_id, b.name AS bot_name, r.action_kind, r.sites, r.created_at
        FROM secondfire_freefall_allow_rules r
        JOIN bots b ON b.id = r.bot_id
        WHERE r.space_id = ${scope.spaceId}
          AND r.user_id = ${scope.userId}
        ORDER BY b.name ASC, r.created_at ASC
      `;
  return rows.flatMap((row) => {
    const actionKind = SecondfireFreefallActionKindSchema.parse(row.action_kind);
    const rule = {
      botId: row.bot_id,
      botName: row.bot_name,
      actionKind,
      createdAt: row.created_at.toISOString(),
    };
    return freefallBrowserAction(actionKind)
      ? [...new Set(row.sites.map(freefallOrigin))].map((site) => ({ ...rule, site }))
      : [rule];
  });
}

/** Removes one standing Freefall allow rule for this user, bot, and action kind in this Space. */
export async function removeFreefallAllowRule(
  db: Pick<PrismaClient, "$executeRaw">,
  scope: FreefallRuleScope,
): Promise<void> {
  const actionKind = SecondfireFreefallActionKindSchema.parse(scope.actionKind);
  // Older clients send only bot and action. Remove the entire row in that case.
  if (scope.site !== undefined) {
    const site = freefallOrigin(scope.site);
    if (!site || !freefallBrowserAction(actionKind)) {
      throw new ClientError("BAD_REQUEST", "Invalid site for this Freefall rule.");
    }
    await db.$executeRaw`
      UPDATE secondfire_freefall_allow_rules SET sites = ARRAY(
        SELECT entry FROM unnest(sites) AS entry WHERE split_part(entry, '#', 1) <> ${site}
      )
      WHERE space_id = ${scope.spaceId} AND user_id = ${scope.userId}
        AND bot_id = ${scope.botId} AND action_kind = ${actionKind}
    `;
    return;
  }
  await db.$executeRaw`
    DELETE FROM secondfire_freefall_allow_rules
    WHERE space_id = ${scope.spaceId}
      AND user_id = ${scope.userId}
      AND bot_id = ${scope.botId}
      AND action_kind = ${actionKind}
  `;
}
