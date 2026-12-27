import type { SecondfireFreefallActionKind, SecondfireFreefallAllowRule } from "@rakazo/contracts";
import { SecondfireFreefallActionKindSchema } from "@rakazo/contracts";
import type { ActionApprovalRule } from "@rakazo/core";
import {
  ClientError,
  freefallBrowserAction,
  freefallOrigin,
  freefallRuleSite,
  freefallSingleUseInput,
  freefallStandingActionKind,
  freefallUserRun,
  isRecord,
  isSecondfirePilot,
} from "@rakazo/core";
import { GUEST_ROLE } from "../billing/billing.js";
import { OrganizationApprovalError } from "../bots/approval-settings.js";
import type { Prisma, PrismaClient } from "../database/client.js";
import { organizationPolicyForSpace } from "../spaces/organization-policy.js";
import { pilotOn } from "./secondfire-freefall-access.js";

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

type StandingRun = {
  id: string;
  spaceId: string;
  botId: string;
  userId: string;
  trigger: string;
  routineId: string | null;
  threadId: string;
};

// Read current ownership at both use and answer time. Run.userId alone can
// identify a member working with someone else's bot.
export async function freefallStandingRun(
  db: Pick<Prisma.TransactionClient, "run">,
  run: StandingRun,
) {
  const { id, spaceId, userId, botId, threadId, trigger, routineId } = run;
  const scheduled = trigger === "routine";
  if (scheduled ? !routineId : routineId || (trigger !== "user" && trigger !== "follow_up"))
    return false;
  const scope = { spaceId, userId, botId };
  const current = await db.run.findFirst({
    where: {
      id,
      ...scope,
      threadId,
      trigger,
      bot: { spaceId, userId, archivedAt: null },
      task: { ...scope, threadId },
      thread: {
        spaceId,
        userId,
        groupId: null,
        externalConversationId: null,
        OR: [
          { memberBotId: botId, memberUserId: userId, memberBot: { conversationMode: "private" } },
          // The default bot thread is private only while nobody else can read it.
          {
            botId,
            memberUserId: null,
            bot: {
              conversationMode: "shared",
              OR: [
                { space: { memberships: { none: { userId: { not: userId } } } } },
                {
                  access: "selected",
                  members: { none: { userId: { not: userId } } },
                  space: {
                    memberships: { none: { userId: { not: userId }, role: { contains: "owner" } } },
                  },
                },
              ],
            },
          },
        ],
      },
      space: { memberships: { some: { userId, member: { role: { not: GUEST_ROLE } } } } },
      delegatedFromRunId: null,
      externalMessage: null,
      ...(scheduled
        ? {
            routineId,
            routine: {
              ...scope,
              AND: [
                { OR: [{ threadId: null }, { threadId }] },
                { OR: [{ memberUserId: null }, { memberUserId: userId }] },
              ],
            },
            sourceMessageId: null,
            steeringMessages: {
              none: { OR: [{ originTrigger: { not: null } }, { userId: { not: userId } }] },
            },
          }
        : {
            routineId: null,
            sourceMessage: { threadId, role: "user", authorUserId: userId },
          }),
    },
    select: {
      id: true,
      task: scheduled && {
        select: { prompt: true, routinePromptLength: true, routinePromptSnapshot: true },
      },
    },
  });
  if (!current) return false;
  if (!scheduled) return true;
  // The queued task keeps the original boundary even if the watch was edited.
  const task = current.task;
  return task.routinePromptSnapshot || task.routinePromptLength === task.prompt.length;
}

// A settings edit has no bot. Only a verified owner approval in a private run
// can bind the account rule to that bot, in the same transaction as the save.
export async function rememberFreefallOrigin(
  tx: Prisma.TransactionClient,
  run: StandingRun,
  rule: { id: string; userId?: string; effect: string; matchKind: string; matchValue: string },
) {
  if (
    !isSecondfirePilot() ||
    rule.userId !== run.userId ||
    rule.effect !== "always_allow" ||
    (rule.matchKind !== "command" &&
      (rule.matchKind !== "tool" ||
        freefallBrowserAction(rule.matchValue) ||
        !SecondfireFreefallActionKindSchema.safeParse(rule.matchValue).success)) ||
    !(await freefallStandingRun(tx, run)) ||
    (await freefallChannelThread(tx, run.threadId))
  )
    return;
  await tx.$executeRaw`
    INSERT INTO secondfire_freefall_rule_origins (space_id, user_id, bot_id, rule_id)
    VALUES (${run.spaceId}, ${run.userId}, ${run.botId}, ${rule.id})
    ON CONFLICT DO NOTHING
  `;
}

export async function freefallAccountRuleApplies(
  db: Pick<Prisma.TransactionClient, "$queryRaw">,
  scope: { spaceId: string; userId: string; botId: string },
  name: string,
  rules: ActionApprovalRule[],
) {
  // The account resolver has matched the prefixes and ruled out denials.
  // A local tool grant covers the whole call. Otherwise every prefix must be local.
  const matches = rules.filter(
    (r) =>
      r.effect === "always_allow" &&
      ((r.matchKind === "tool" && r.matchValue === name) ||
        (name === "shell" && r.matchKind === "command")),
  );
  const ids = matches.flatMap((rule) =>
    "id" in rule && typeof rule.id === "string" ? [rule.id] : [],
  );
  if (!ids.length) return false;
  const rows = await db.$queryRaw<{ id: string }[]>`
    SELECT rule_id AS id FROM secondfire_freefall_rule_origins
    WHERE rule_id = ANY(${ids}::text[]) AND space_id = ${scope.spaceId}
      AND user_id = ${scope.userId} AND bot_id = ${scope.botId}
  `;
  const local = new Set(rows.map((row) => row.id));
  const applies = (rule: ActionApprovalRule) =>
    "id" in rule && typeof rule.id === "string" && local.has(rule.id);
  return (
    matches.some((rule) => rule.matchKind === "tool" && applies(rule)) || matches.every(applies)
  );
}

export async function answerKind(
  tx: Prisma.TransactionClient,
  run: Parameters<typeof actionKindForEffect>[0] & StandingRun,
  effect: Parameters<typeof actionKindForEffect>[1],
  site?: string,
) {
  if (!(await pilotOn(tx, run)) || !(await freefallStandingRun(tx, run))) return null;
  const kind = actionKindForEffect(run, effect, site);
  return kind && !(await freefallChannelThread(tx, run.threadId)) ? kind : null;
}

/** Recheck the run too: pending cards may predate the private user-run restriction. */
export function actionKindForEffect(
  run: {
    trigger: string;
    routineId?: string | null;
    sourceMessage: { role: string } | null;
    thread: { groupId: string | null; externalConversationId?: string | null };
  },
  effect: {
    kind: string;
    request: Prisma.JsonValue;
  },
  site?: string,
): SecondfireFreefallActionKind | null {
  if (
    !freefallUserRun(
      run.trigger,
      run.sourceMessage?.role === "user",
      run.thread,
      undefined,
      run.routineId,
    )
  )
    return null;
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
    (answer === "allow" ||
      (["always", "ten_minutes"].includes(answer) &&
        !freefallSingleUseInput("browser_act", request)))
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

/** Removes one standing Freefall allow rule for this user, bot, and action kind in this Space. How many there were. */
export async function removeFreefallAllowRule(
  db: Pick<PrismaClient, "$executeRaw">,
  scope: FreefallRuleScope,
): Promise<number> {
  const actionKind = SecondfireFreefallActionKindSchema.parse(scope.actionKind);
  // Older clients send only bot and action. Remove the entire row in that case.
  if (scope.site !== undefined) {
    const site = freefallOrigin(scope.site);
    if (!site || !freefallBrowserAction(actionKind)) {
      throw new ClientError("BAD_REQUEST", "Invalid site for this Freefall rule.");
    }
    return db.$executeRaw`
      UPDATE secondfire_freefall_allow_rules SET sites = ARRAY(
        SELECT entry FROM unnest(sites) AS entry WHERE split_part(entry, '#', 1) <> ${site}
      )
      WHERE space_id = ${scope.spaceId} AND user_id = ${scope.userId}
        AND bot_id = ${scope.botId} AND action_kind = ${actionKind}
        AND EXISTS (SELECT 1 FROM unnest(sites) AS entry WHERE split_part(entry, '#', 1) = ${site})
    `;
  }
  return db.$executeRaw`
    DELETE FROM secondfire_freefall_allow_rules
    WHERE space_id = ${scope.spaceId}
      AND user_id = ${scope.userId}
      AND bot_id = ${scope.botId}
      AND action_kind = ${actionKind}
  `;
}
