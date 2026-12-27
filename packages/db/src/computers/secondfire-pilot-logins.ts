import { randomUUID } from "node:crypto";
import type { PilotStep, SecondfireFreefallAllowRule } from "@rakazo/contracts";
import { PilotPlanSchema } from "@rakazo/contracts";
import { isRecord } from "@rakazo/core";
import { Prisma } from "../database/client.js";
import { organizationPolicyForSpace } from "../spaces/organization-policy.js";
import { pilotActivation } from "./secondfire-freefall-access.js";
import { freefallChannelThread, freefallStandingRun } from "./secondfire-freefall-rules.js";

type Tx = Prisma.TransactionClient;
type Run = Parameters<typeof freefallStandingRun>[1];
type Login = Pick<NonNullable<PilotStep["login"]>, "credentialId" | "savedAt">;

/**
 * A saved login as a job used it on a site. `grant`: the yes for good that the person had given, if they had: only
 * that very one ends when the site refuses. `back`: only what was kept of an earlier job was given back.
 * `came`: what came of it, once it left.
 */
export type PilotUsedLogin = Login & {
  site: string;
  grant?: string;
  back?: true;
  came?: PilotLoginEnd;
};
/**
 * `tried`: the site answered, and nothing says whether it let the login in. `refused`: it said that it does not take it.
 * `unknown`: nobody knows what the site heard or answered. `confirmed`: it then gave what it had turned away before.
 */
export type PilotLoginEnd = "tried" | "refused" | "unknown" | "confirmed";

/** Only an ordinary saved login card can offer or record a standing permission. */
export function pilotCardLogin(request: Prisma.JsonValue) {
  const { data } = PilotPlanSchema.safeParse(isRecord(request) ? request.pilot : undefined);
  if (data?.step?.reason !== "delicate") return undefined;
  return data.step.login && { ...data.step.login, site: data.step.site };
}

/**
 * Whether this one login may be used without asking each time: its person's own work, in their
 * private chat, where the organization allows it and the login itself is not set to always ask.
 */
export async function pilotLoginMayStand(tx: Tx, run: Run, login: Login) {
  const [policy, item, own, channel] = await Promise.all([
    organizationPolicyForSpace(tx, run.spaceId),
    tx.vaultCredential.findFirst({
      where: {
        id: login.credentialId,
        userId: run.userId,
        updatedAt: new Date(login.savedAt),
        policy: "allow",
      },
      select: { id: true },
    }),
    freefallStandingRun(tx, run),
    freefallChannelThread(tx, run.threadId),
  ]);
  return Boolean(policy.allowPermanentApprovals && item && own && !channel);
}

/**
 * In the transaction that wins the answer, after `pilotLoginMayStand`. Each yes is one of its own, also for the same
 * login: what an earlier one allowed ends with it. Only the job it is given in goes on.
 */
export async function savePilotLogin(tx: Tx, run: Run, login: Login & { site: string }) {
  const activation = (await pilotActivation(tx, run))?.id;
  if (!activation) return;
  const grant = randomUUID();
  await tx.$executeRaw`
    UPDATE pilot_work SET handed = ${grant} WHERE run_id = ${run.id} AND handed IN (
      SELECT grant_id FROM pilot_logins WHERE space_id = ${run.spaceId} AND user_id = ${run.userId}
        AND bot_id = ${run.botId} AND credential_id = ${login.credentialId})`;
  await tx.$executeRaw`
    INSERT INTO pilot_logins (id, space_id, user_id, bot_id, credential_id, saved_at, site,
      activation, grant_id)
    VALUES (${randomUUID()}, ${run.spaceId}, ${run.userId}, ${run.botId}, ${login.credentialId},
      ${new Date(login.savedAt)}, ${login.site}, ${activation}, ${grant})
    ON CONFLICT (space_id, user_id, bot_id, credential_id) DO UPDATE SET
      saved_at = EXCLUDED.saved_at, site = EXCLUDED.site, activation = EXCLUDED.activation,
      grant_id = EXCLUDED.grant_id, created_at = clock_timestamp()`;
  await tx.$executeRaw`
    DELETE FROM pilot_sign_ins s USING pilot_logins l
    WHERE l.grant_id = ${grant} AND s.yes_id = l.id AND s.grant_id <> ${grant}`;
}

/** The yes for good to this very login on this site, and since when. Undefined when the person must be asked. */
export async function standingPilotLogin(tx: Tx, run: Run, login: Login & { site: string }) {
  const activation = (await pilotActivation(tx, run))?.id;
  if (!activation) return;
  const [row] = await tx.$queryRaw<Array<{ since: Date; grant: string }>>`
    SELECT created_at AS since, grant_id AS "grant" FROM pilot_logins
    WHERE space_id = ${run.spaceId} AND user_id = ${run.userId} AND bot_id = ${run.botId}
      AND credential_id = ${login.credentialId} AND saved_at = ${new Date(login.savedAt)}
      AND site = ${login.site} AND activation = ${activation}`;
  return row && (await pilotLoginMayStand(tx, run, login)) ? row : undefined;
}

/**
 * The one yes for good with this name. Each yes has a name of its own, also one for the same login, so whoever saw or
 * used an earlier one never ends a later one: not a list that was open for a while, and not the refusal of a site.
 * Whoever ends a yes by name does it through this. What else ends one ends the login, the bot or Pilot with it.
 */
const thisYes = (scope: Required<YesScope>, grant: string) => Prisma.sql`
  FROM pilot_logins WHERE grant_id = ${grant} AND space_id = ${scope.spaceId}
    AND user_id = ${scope.userId} AND bot_id = ${scope.botId}`;
type YesScope = { spaceId: string; userId: string; botId?: string };

/** Listed with the other standing permissions. `grantId` names the yes that is shown, and takes that one back. */
export async function pilotLogins(
  db: Pick<Tx, "$queryRaw" | "space">,
  scope: YesScope,
): Promise<SecondfireFreefallAllowRule[]> {
  if (!(await organizationPolicyForSpace(db, scope.spaceId)).allowPermanentApprovals) return [];
  const rows = await db.$queryRaw<
    Array<{ grant_id: string; bot_id: string; bot_name: string; site: string; created_at: Date }>
  >`
    SELECT l.grant_id, l.bot_id, b.name AS bot_name, l.site, l.created_at
    FROM pilot_logins l JOIN bots b ON b.id = l.bot_id
    JOIN secondfire_pilot_bots p ON p.space_id = l.space_id AND p.bot_id = l.bot_id
      AND p.activation = l.activation
    JOIN vault_credentials v ON v.id = l.credential_id AND v."updatedAt" = l.saved_at
    WHERE l.space_id = ${scope.spaceId} AND l.user_id = ${scope.userId}
      AND (${scope.botId ?? null}::text IS NULL OR l.bot_id = ${scope.botId ?? null})
    ORDER BY b.name, l.created_at`;
  return rows.map((row) => ({
    botId: row.bot_id,
    botName: row.bot_name,
    actionKind: "browser_act",
    login: true,
    grantId: row.grant_id,
    site: row.site,
    createdAt: row.created_at.toISOString(),
  }));
}

export async function removePilotLogin(
  db: Pick<Tx, "$executeRaw">,
  scope: Required<YesScope>,
  grant: string,
) {
  // What was kept of it goes along.
  await db.$executeRaw`DELETE ${thisYes(scope, grant)}`;
}

/**
 * The yes for good that this job used a login with ends. One the person gave since then stays. The site refused, not
 * the person, so this job goes on; had they taken it back before, there is nothing here to end.
 */
export async function endPilotLogin(
  db: Pick<Tx, "$executeRaw">,
  scope: Required<YesScope>,
  job: string,
  { grant }: PilotUsedLogin,
) {
  if (!grant) return;
  await db.$executeRaw`
    UPDATE pilot_work SET handed = NULL
    WHERE effect_id = ${job} AND handed = ${grant} AND EXISTS (SELECT 1 ${thisYes(scope, grant)})`;
  await removePilotLogin(db, scope, grant);
}
