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
 * A saved login as a job used it on a site. `given`: when the person had said yes for good, if they had: only that
 * yes ends when the site refuses. `back`: only what was kept of an earlier job was given back. `works`: the job then
 * did something there, and the page after that asked for no password.
 */
export type PilotUsedLogin = Login & { site: string; given?: string; back?: true; works?: true };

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

/** Listed with the other standing permissions. `grantId` is what takes one of these back. */
export async function pilotLogins(
  db: Pick<Tx, "$queryRaw" | "space">,
  scope: { spaceId: string; userId: string; botId?: string },
): Promise<SecondfireFreefallAllowRule[]> {
  if (!(await organizationPolicyForSpace(db, scope.spaceId)).allowPermanentApprovals) return [];
  const rows = await db.$queryRaw<
    Array<{ id: string; bot_id: string; bot_name: string; site: string; created_at: Date }>
  >`
    SELECT l.id, l.bot_id, b.name AS bot_name, l.site, l.created_at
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
    grantId: row.id,
    site: row.site,
    createdAt: row.created_at.toISOString(),
  }));
}

export async function removePilotLogin(
  db: Pick<Tx, "$executeRaw">,
  scope: { spaceId: string; userId: string; botId: string },
  id: string,
) {
  // What was kept of it goes along.
  await db.$executeRaw`
    DELETE FROM pilot_logins WHERE id = ${id} AND space_id = ${scope.spaceId}
      AND user_id = ${scope.userId} AND bot_id = ${scope.botId}`;
}

/**
 * The yes for good that this job used a login with ends. One the person gave since then stays. The site refused, not
 * the person, so this job goes on; had they taken it back before, there is nothing here to end.
 */
export async function endPilotLogin(
  db: Pick<Tx, "$executeRaw">,
  scope: { spaceId: string; userId: string; botId: string },
  job: string,
  { site, credentialId, savedAt, given }: PilotUsedLogin,
) {
  if (!given) return;
  const used = Prisma.sql`FROM pilot_logins WHERE space_id = ${scope.spaceId}
    AND user_id = ${scope.userId} AND bot_id = ${scope.botId} AND site = ${site}
    AND credential_id = ${credentialId} AND saved_at = ${new Date(savedAt)}
    AND date_trunc('milliseconds', created_at) = ${new Date(given)}`;
  await db.$executeRaw`
    UPDATE pilot_work SET handed = NULL
    WHERE effect_id = ${job} AND handed IN (SELECT grant_id ${used})`;
  await db.$executeRaw`DELETE ${used}`;
}
