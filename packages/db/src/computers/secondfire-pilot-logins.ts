import { randomUUID } from "node:crypto";
import type { PilotStep, SecondfireFreefallAllowRule } from "@secondfire/contracts";
import { PilotPlanSchema } from "@secondfire/contracts";
import { isRecord } from "@secondfire/core";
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
 * `doubt`: the job whose doubt was on that yes as this login left. `came`: what came of it, once it left.
 */
export type PilotUsedLogin = Login & {
  site: string;
  grant?: string;
  back?: true;
  doubt?: string;
  came?: PilotLoginEnd;
};
/**
 * `tried`: the site answered, and nothing says whether it let the login in. `refused`: it said that it does not take it.
 * `unknown`: nobody knows what the site heard or answered. Nothing here says that a login got in.
 */
export type PilotLoginEnd = "tried" | "refused" | "unknown";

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
 * `grant`: its name, the card where it was said.
 */
export async function savePilotLogin(
  tx: Tx,
  run: Run,
  login: Login & { site: string },
  grant: string,
) {
  const activation = (await pilotActivation(tx, run))?.id;
  if (!activation) return;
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
 * `sends`: the very yes to write this job on. The job comes first, as for whoever ends it. `doubt`: the job whose doubt
 * is on the yes as this one is written there.
 */
export async function pilotLoginTurn(
  tx: Tx,
  run: Run,
  job: string,
  login: Login & { site: string },
  sends?: string,
): Promise<{ since: Date; grant: string; doubt?: string } | undefined> {
  const [work] = await tx.$queryRaw<unknown[]>`
    SELECT 1 FROM pilot_work WHERE run_id = ${run.id} AND effect_id = ${job} FOR KEY SHARE`;
  if (!work) return;
  const yes = await standingPilotLogin(tx, run, login);
  if (!yes || (sends && yes.grant !== sends)) return;
  const [row] = await tx.$queryRaw<Array<{ trying: string | null }>>`
    SELECT trying FROM pilot_logins WHERE ${thisYes(run, yes.grant)} FOR UPDATE`;
  if (!row) return;
  if (row.trying) {
    // Only the word that its computer is off ends an attempt, never the time alone: `leavePilotBrowser` had that word of
    // this very computer, or a Stop had it of everything on that start of the bot's. A job that is still there may be
    // about to say what came of it, or go on in another browser.
    const open = await tx.$queryRaw<unknown[]>`
      SELECT 1 FROM external_effects e
      LEFT JOIN pilot_work w ON w.effect_id = e.id
      LEFT JOIN secondfire_pilot_runs p ON p.run_id = e."runId"
      WHERE e.id = ${row.trying} AND (w.expires_at + interval '11 minutes' > clock_timestamp()
        OR (p.browser #>> '{before,job}' = e.id OR p.browser->>'job' = e.id AND p.browser ? 'id')
          AND NOT EXISTS (SELECT 1 FROM secondfire_pilot_burned_starts b
            WHERE b.computer_id = p.computer_id AND b.boot = p.boot AND b.proved_at IS NOT NULL))`;
    if (open.length) return;
    const cut = { ...login, grant: yes.grant, came: "unknown" } as const;
    if (await settlePilotLogin(tx, run, job, cut, row.trying)) return;
  }
  if (!sends) return yes;
  const [on] = await tx.$queryRaw<Array<{ doubt: string | null }>>`
    UPDATE pilot_logins SET trying = ${job} WHERE ${thisYes(run, sends)}
    RETURNING doubted_by AS doubt`;
  return { ...yes, doubt: on?.doubt ?? undefined };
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
 * What a login does to the yes for good that it went by. All of it is decided here, when the login left and when the
 * site asks for a password. One the person gave since then stays as it is, and so does one that stood beside a card:
 * the yes on a card is for that card alone.
 *
 * - `refused`: the yes ends.
 * - Anything else is no refusal: the yes stays, and this job counts, once. A second job in a row ends it, because each
 *   try more can lock the account.
 * - What was kept of an earlier job counts nothing: a site forgets it after some days.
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
  if (!grant || back) return false;
  if (came !== "refused") {
    const stays = await db.$executeRaw`
      UPDATE pilot_logins SET doubted_by = ${tried}, trying = NULLIF(trying, ${tried})
      WHERE ${thisYes(run, grant)} AND coalesce(doubted_by, ${tried}) = ${tried}`;
    if (stays) return false;
  }
  const ended = (await endPilotLogin(db, run, job, grant)) > 0 && came !== "refused";
  if (ended) await notePilotYesEnded(db, { id: `${job}:always:${site}`, runId: run.id, job, site });
  return ended;
}

/**
 * The attempt of this job is over, and nothing speaks against it. One that found a doubt there keeps the yes until its
 * job is over too: only then is that doubt gone, and one that went meanwhile would count it as the one before its own.
 */
export const overPilotLogin = (
  db: Pick<Tx, "$executeRaw">,
  scope: Required<YesScope>,
  job: string,
  { grant, came }: PilotUsedLogin,
) => db.$executeRaw`
  UPDATE pilot_logins SET trying = NULLIF(trying, ${job}) WHERE ${thisYes(scope, grant)}
    AND (doubted_by IS NULL OR ${came !== "tried"})`;

/**
 * A job that sent the login is over for sure, and nothing in it spoke against that: the doubt it found on the yes is not
 * in a row with one that comes. A doubt of any other job stays, because this end may come after a job that went later.
 */
export const clearPilotDoubt = (db: Pick<Tx, "$executeRaw">, runId: string, job: string) =>
  db.$executeRaw`
    UPDATE pilot_logins l SET doubted_by = NULL
    FROM pilot_work w, jsonb_array_elements(w.steps) s(step)
    WHERE w.run_id = ${runId} AND w.effect_id = ${job} AND s.step #>> '{login,came}' = 'tried'
      AND l.grant_id = s.step #>> '{login,grant}' AND l.doubted_by = s.step #>> '{login,doubt}'`;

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
