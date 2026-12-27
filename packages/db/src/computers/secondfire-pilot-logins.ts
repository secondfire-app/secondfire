import { randomUUID } from "node:crypto";
import type { PilotStep, SecondfireFreefallAllowRule } from "@rakazo/contracts";
import { PilotPlanSchema } from "@rakazo/contracts";
import { isRecord } from "@rakazo/core";
import { Prisma } from "../database/client.js";
import { organizationPolicyForSpace } from "../spaces/organization-policy.js";
import { pilotActivation } from "./secondfire-freefall-access.js";
import { freefallChannelThread, freefallStandingRun } from "./secondfire-freefall-rules.js";
import { notePilotYesEnded } from "./secondfire-pilot-history.js";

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
 * login: what an earlier one allowed ends with it. Only the job it is given in goes on. The trigger `pilot_new_yes` gives
 * the row the name of the new yes and clears what counted against the one before, so the version before does it too.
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
 * The yes for good by which this job may send the login without asking. Such logins leave one at a time, whichever job
 * or computer sends them, so that each one finds what came of the one before: the job writes itself on the yes right
 * before it sends, and what came of it takes it off again. An attempt whose job is over without a word may have left,
 * and is a doubt.
 *
 * Undefined when the person must be asked: there is no such yes, another job is sending it, or that doubt ended it.
 * `sends`: the very yes to write this job on. The job comes first, as for whoever ends it.
 */
export async function pilotLoginTurn(
  tx: Tx,
  run: Run,
  job: string,
  login: Login & { site: string },
  sends?: string,
) {
  const [work] = await tx.$queryRaw<unknown[]>`
    SELECT 1 FROM pilot_work WHERE run_id = ${run.id} AND effect_id = ${job} FOR KEY SHARE`;
  if (!work) return;
  const yes = await standingPilotLogin(tx, run, login);
  if (!yes || (sends && yes.grant !== sends)) return;
  const [row] = await tx.$queryRaw<Array<{ trying: string | null }>>`
    SELECT trying FROM pilot_logins WHERE ${thisYes(run, yes.grant)} FOR UPDATE`;
  if (!row) return;
  if (row.trying) {
    // Nothing of a job leaves its computer any more eleven minutes after its own ten.
    const open = await tx.$queryRaw<unknown[]>`
      SELECT 1 FROM pilot_work WHERE effect_id = ${row.trying}
        AND expires_at + interval '11 minutes' > clock_timestamp()`;
    if (open.length) return;
    const cut = { ...login, grant: yes.grant, came: "unknown" } as const;
    if (await settlePilotLogin(tx, run, job, cut, row.trying)) return;
  }
  if (sends)
    await tx.$executeRaw`UPDATE pilot_logins SET trying = ${job} WHERE ${thisYes(run, sends)}`;
  return yes;
}

/**
 * The one yes for good with this name. Each yes has a name of its own, also one for the same login, so whoever saw or
 * used an earlier one never ends a later one: not a list that was open for a while, and not the refusal of a site.
 * Whoever changes or ends a yes by name asks for it with this, on the very row that is written: when another yes takes
 * its place at that moment, PostgreSQL asks it again of the new one. A row that was looked up before is not asked again.
 * What else ends one ends the login, the bot or Pilot with it.
 */
const thisYes = (scope: Required<YesScope>, grant = "") => Prisma.sql`
  grant_id = ${grant} AND space_id = ${scope.spaceId} AND user_id = ${scope.userId}
    AND bot_id = ${scope.botId}`;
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
  return db.$executeRaw`DELETE FROM pilot_logins WHERE ${thisYes(scope, grant)}`;
}

/**
 * What a login, or what was kept of one, does to the yes for good that it went by. All of it is decided here, when the
 * login left and when the site asks for a password. One the person gave since then stays as it is.
 *
 * - `confirmed`: whatever was in doubt before is not any more.
 * - `refused`: the yes ends.
 * - Anything else is no refusal: the yes stays, and this job counts, once. A second job in a row ends it, because each
 *   try more can lock the account. What was kept does not count once it held in a later job: a site that forgets it
 *   after some days did let the login in.
 *
 * `tried`: the job that this is of, when it is over and this one found that out.
 *
 * True when the count ended it, which the person is told in the history of this job.
 */
export async function settlePilotLogin(
  db: Pick<Tx, "$executeRaw" | "$queryRaw">,
  run: Required<YesScope> & { id: string },
  job: string,
  { grant, site, came, back }: PilotUsedLogin,
  tried = job,
) {
  if (!grant) return false;
  const yes = thisYes(run, grant);
  const over = Prisma.sql`trying = NULLIF(trying, ${tried})`;
  if (came === "confirmed") {
    await db.$executeRaw`UPDATE pilot_logins SET doubted_by = NULL, ${over} WHERE ${yes}`;
    return false;
  }
  if (came !== "refused") {
    const worked = Prisma.sql`${Boolean(back)} AND proof IS NOT DISTINCT FROM ${HELD}`;
    const stays = await db.$executeRaw`
      UPDATE pilot_logins
      SET doubted_by = CASE WHEN ${worked} THEN doubted_by ELSE ${tried} END, ${over}
      WHERE ${yes} AND (${worked} OR coalesce(doubted_by, ${tried}) = ${tried})`;
    if (stays) return false;
  }
  const ended = (await endPilotLogin(db, run, job, grant)) > 0 && came !== "refused";
  if (ended) await notePilotYesEnded(db, { id: `${job}:always:${site}`, runId: run.id, job, site });
  return ended;
}
const HELD = "held";

/**
 * The attempt of this job is over, and nothing speaks against it. When the login left, `turned` is the seal of the
 * address that its site had turned away before, or null.
 */
export const overPilotLogin = (
  db: Pick<Tx, "$executeRaw">,
  scope: Required<YesScope>,
  job: string,
  { grant }: PilotUsedLogin,
  turned?: string | null,
) => db.$executeRaw`
  UPDATE pilot_logins SET trying = NULLIF(trying, ${job}),
    proof = CASE WHEN ${turned === undefined} THEN proof ELSE ${turned ?? null} END
  WHERE ${thisYes(scope, grant)}`;

/**
 * A later job was given what was kept, and its site gave the address with the seal `given`. That it did so says
 * something only where it had turned that very address away before: any other page may be one that everybody gets.
 * Whether that proves that the login had got in.
 */
export async function pilotLoginHeld(
  db: Pick<Tx, "$executeRaw">,
  scope: Required<YesScope>,
  { grant }: PilotUsedLogin,
  given: string,
) {
  const held = await db.$executeRaw`
    UPDATE pilot_logins SET proof = ${HELD}, doubted_by = NULL
    WHERE ${thisYes(scope, grant)} AND proof = ${given}`;
  return held > 0;
}

/** The site or the count ends it, not the person, so this job goes on. */
async function endPilotLogin(
  db: Pick<Tx, "$executeRaw">,
  scope: Required<YesScope>,
  job: string,
  grant: string,
) {
  await db.$executeRaw`
    UPDATE pilot_work SET handed = NULL
    WHERE effect_id = ${job} AND handed = ${grant} AND EXISTS (
      SELECT 1 FROM pilot_logins WHERE ${thisYes(scope, grant)})`;
  return removePilotLogin(db, scope, grant);
}
