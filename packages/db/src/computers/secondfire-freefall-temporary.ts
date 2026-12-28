import type { SecondfireFreefallAllowRule } from "@secondfire/contracts";
import { FreefallPlanSchema } from "@secondfire/contracts";
import { freefallOrigin, freefallRuleSite, isFreefallEnabled, isRecord } from "@secondfire/core";
import type { Prisma } from "../database/client.js";
import { organizationPolicyForSpace } from "../spaces/organization-policy.js";
import { answerKind } from "./secondfire-freefall-rules.js";

type Tx = Prisma.TransactionClient;
type Scope = { spaceId: string; userId: string; botId: string; runId: string };

// The binding covers the computer, run and enrolled navigation settings.
// Keep the record in the key so a different section requires its own consent.
export function temporaryTarget(kind: string, args: unknown, site?: string) {
  if (kind !== "browser_act" || !isRecord(args)) return;
  const parsed = FreefallPlanSchema.safeParse(args.freefallEngine);
  if (!parsed.success || parsed.data.verdict !== "allow" || parsed.data.site !== site) return;
  const { company, binding, record } = parsed.data;
  return `${freefallRuleSite(site, company)}&read=${binding}:${record}`;
}

export async function saveTemporaryGrant(
  tx: Tx,
  input: { spaceId: string; runId: string; answeredByUserId: string },
  run: Parameters<typeof answerKind>[1] & { botId: string; userId: string },
  effect: Parameters<typeof answerKind>[2] & { id: string },
  ask: {
    site?: string;
    temporaryTarget?: string;
    computerProposal?: boolean;
    actions?: { id: string }[];
  },
) {
  if (
    !isFreefallEnabled() ||
    !ask.computerProposal ||
    !ask.temporaryTarget ||
    run.userId !== input.answeredByUserId ||
    !ask.actions?.some((a) => a.id === "always")
  )
    return false;
  const kind = await answerKind(tx, run, effect, ask.site);
  const target = temporaryTarget(effect.kind, effect.request, ask.site);
  if (
    !kind ||
    !target ||
    ask.temporaryTarget !== ask.site ||
    input.runId !== run.id ||
    input.spaceId !== run.spaceId ||
    !(await organizationPolicyForSpace(tx, input.spaceId)).allowPermanentApprovals
  )
    return false;
  await tx.$executeRaw`
    INSERT INTO secondfire_freefall_temporary(space_id,user_id,bot_id,run_id,grant_id,target)
    VALUES (${input.spaceId},${run.userId},${run.botId},${input.runId},${effect.id},${target})
    ON CONFLICT(space_id,user_id,bot_id,run_id,target)
    DO UPDATE SET grant_id=EXCLUDED.grant_id, created_at=EXCLUDED.created_at
  `;
  return true;
}

export async function temporaryGrantApplies(
  db: Pick<Tx, "$queryRaw">,
  scope: Scope,
  target: string,
) {
  return Boolean(await temporaryGrantDeadline(db, scope, target));
}

export async function temporaryGrantDeadline(
  db: Pick<Tx, "$queryRaw">,
  scope: Scope,
  target: string,
) {
  if (!target.includes("&read=")) return;
  const rows = await db.$queryRaw<{ expires_at: Date }[]>`
    SELECT g.created_at + interval '10 minutes' AS expires_at
    FROM secondfire_freefall_temporary g
    JOIN runs r ON r.id=g.run_id AND r."userId"=g.user_id AND r."spaceId"=g.space_id AND r."botId"=g.bot_id
    JOIN secondfire_pilot_confirmations c ON c.effect_id=g.grant_id
    JOIN secondfire_pilot_bots p ON p.space_id=g.space_id AND p.bot_id=g.bot_id AND p.activation=c.activation
    WHERE g.space_id=${scope.spaceId} AND g.user_id=${scope.userId} AND g.bot_id=${scope.botId}
      AND g.run_id=${scope.runId} AND g.target=${target}
      AND r.status IN ('running','waiting_input','queued','leased') AND r."completedAt" IS NULL
      AND g.created_at + interval '10 minutes' > clock_timestamp()
  `;
  return rows[0]?.expires_at.getTime();
}

export async function temporaryGrants(
  db: Pick<Tx, "$queryRaw">,
  scope: { spaceId: string; userId: string; botId?: string },
): Promise<SecondfireFreefallAllowRule[]> {
  const rows = await db.$queryRaw<
    {
      bot_id: string;
      bot_name: string;
      grant_id: string;
      target: string;
      created_at: Date;
      expires_at: Date;
    }[]
  >`
    SELECT g.*, b.name AS bot_name, g.created_at + interval '10 minutes' AS expires_at
    FROM secondfire_freefall_temporary g JOIN bots b ON b.id=g.bot_id
    JOIN runs r ON r.id=g.run_id AND r."userId"=g.user_id AND r."spaceId"=g.space_id AND r."botId"=g.bot_id
    JOIN secondfire_pilot_confirmations c ON c.effect_id=g.grant_id
    JOIN secondfire_pilot_bots p ON p.space_id=g.space_id AND p.bot_id=g.bot_id AND p.activation=c.activation
    WHERE g.space_id=${scope.spaceId} AND g.user_id=${scope.userId}
      AND g.target LIKE '%&read=%' AND r."completedAt" IS NULL
      AND (${scope.botId ?? null}::text IS NULL OR g.bot_id=${scope.botId ?? null})
      AND r.status IN ('running','waiting_input','queued','leased')
      AND g.created_at + interval '10 minutes' > clock_timestamp()
  `;
  return rows.map((row) => ({
    botId: row.bot_id,
    botName: row.bot_name,
    grantId: row.grant_id,
    actionKind: "browser_act",
    site: freefallOrigin(row.target),
    createdAt: row.created_at.toISOString(),
    expiresAt: row.expires_at.toISOString(),
  }));
}

export async function stopTemporaryGrant(
  db: Pick<Tx, "$executeRaw">,
  scope: Omit<Scope, "runId">,
  grantId: string,
) {
  return db.$executeRaw`
    DELETE FROM secondfire_freefall_temporary WHERE grant_id=${grantId}
      AND space_id=${scope.spaceId} AND user_id=${scope.userId} AND bot_id=${scope.botId}
  `;
}
