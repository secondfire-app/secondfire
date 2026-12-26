import { PILOT_SITES_MAX, PilotPlanSchema } from "@rakazo/contracts";
import { ClientError, isRecord } from "@rakazo/core";
import type { Prisma } from "../database/client.js";
import { pilotActivation } from "./secondfire-freefall-access.js";
import { recordPilotAnswer } from "./secondfire-pilot-history.js";

type Tx = Pick<Prisma.TransactionClient, "$queryRaw" | "$executeRaw">;
type Run = { id: string; spaceId: string; userId: string; botId: string };
type Answer = { allowed: boolean; by: string };

/**
 * Something the job did, for the person to read in `what`: never what was typed. `wrote` is that, only to recognize
 * it in what a page sends. Nobody is shown it, and it goes with the job.
 */
export type PilotWorkStep = { what: string; changed?: true; wrote?: string };
/** A job's permission as it is now. `left` is zero or less once its ten minutes are over. */
type PilotWorkGrant = { left: number; calls: number; sites: string[]; steps: PilotWorkStep[] };

/** Whether a card is still worth a yes. One answered after its ten minutes allows nothing. */
export function pilotCardOpen(request: Prisma.JsonValue) {
  const plan = PilotPlanSchema.safeParse(isRecord(request) ? request.pilot : undefined);
  return plan.success && plan.data.expiresAt > Date.now();
}

/**
 * In the transaction that wins the answer. The first card of a job gives ten minutes from this
 * moment. A later card allows its one gesture, or one more site, and never adds time. A no ends the
 * whole job.
 */
export async function answerPilotWork(
  tx: Tx,
  run: Run & { threadId: string },
  { id, request }: { id: string; request: Prisma.JsonValue },
  { allowed, by }: Answer,
) {
  const { data: plan } = PilotPlanSchema.safeParse(isRecord(request) ? request.pilot : undefined);
  if (plan) await recordPilotAnswer(tx, run, { id, plan, by, allowed });
  if (!allowed) {
    return endPilotWork(tx, [run.id]);
  }
  if (!plan) throw new ClientError("CONFLICT", "This permission for Pilot is no longer available.");
  if (plan.job) {
    if (plan.site)
      await tx.$executeRaw`
        UPDATE pilot_work SET sites = array_append(sites, ${plan.site})
        WHERE run_id = ${run.id} AND effect_id = ${plan.job} AND NOT ${plan.site} = ANY(sites)
          AND cardinality(sites) < ${PILOT_SITES_MAX}`;
    return;
  }
  const saved = await tx.$executeRaw`
    INSERT INTO pilot_work
      (run_id, effect_id, space_id, user_id, bot_id, computer_id, boot, activation, sites,
        expires_at)
    SELECT r.run_id, c.effect_id, r.space_id, r.user_id, r.bot_id, r.computer_id, r.boot,
      p.activation, ARRAY[${plan.site}], clock_timestamp() + interval '10 minutes'
    FROM secondfire_pilot_runs r
    JOIN secondfire_pilot_confirmations c ON c.effect_id = ${id}
    JOIN secondfire_pilot_bots p ON p.space_id = r.space_id AND p.bot_id = r.bot_id
      AND p.activation = c.activation
    WHERE r.run_id = ${run.id} AND r.space_id = ${run.spaceId} AND r.user_id = ${run.userId}
      AND r.bot_id = ${run.botId} AND r.computer_id = ${plan.computerId} AND r.boot = ${plan.boot}
      AND NOT r.computer ? 'listed'
    ON CONFLICT (run_id) DO UPDATE SET effect_id = EXCLUDED.effect_id,
      computer_id = EXCLUDED.computer_id, boot = EXCLUDED.boot, activation = EXCLUDED.activation,
      sites = EXCLUDED.sites, calls = 0, steps = '[]', expires_at = EXCLUDED.expires_at`;
  if (saved !== 1)
    throw new ClientError("CONFLICT", "This permission for Pilot is no longer available.");
}

/**
 * The permission of a job, only while its own run works on the very start of the computer it was
 * given for and under the same Pilot activation. Nothing else can read it as a yes.
 */
export async function pilotWorkGrant(
  db: Tx,
  run: Run,
  job: string,
  boot: string | undefined,
): Promise<PilotWorkGrant | undefined> {
  const [row] = await db.$queryRaw<Array<PilotWorkGrant & { activation: string }>>`
    SELECT w.activation, w.calls, w.sites, w.steps,
      (EXTRACT(EPOCH FROM w.expires_at - clock_timestamp()) * 1000)::float8 AS left
    FROM pilot_work w
    JOIN runs r ON r.id = w.run_id AND r."spaceId" = w.space_id AND r."userId" = w.user_id
      AND r."botId" = w.bot_id AND r.status = 'running'
    JOIN secondfire_pilot_runs s ON s.run_id = w.run_id AND s.computer_id = w.computer_id
      AND s.boot = w.boot
    WHERE w.run_id = ${run.id} AND w.effect_id = ${job} AND w.space_id = ${run.spaceId}
      AND w.user_id = ${run.userId} AND w.bot_id = ${run.botId} AND w.boot = ${boot ?? ""}
      AND NOT EXISTS (SELECT 1 FROM secondfire_pilot_burned_starts b
        WHERE b.computer_id = w.computer_id AND b.boot = w.boot)`;
  if (!row || (await pilotActivation(db, run))?.id !== row.activation) return;
  const { left, calls, sites, steps } = row;
  return { left: Math.floor(left), calls, sites, steps };
}

/** What a job did so far, for its report, even once its permission no longer holds. */
export async function pilotWorkSteps(db: Tx, runId: string, job: string) {
  const [row] = await db.$queryRaw<Array<{ steps: PilotWorkStep[] }>>`
    SELECT steps FROM pilot_work WHERE run_id = ${runId} AND effect_id = ${job}`;
  return row?.steps ?? [];
}

/** Every action the person was asked about in this job, as its cards showed it. */
export async function pilotCardSteps(db: Tx, runId: string, job: string) {
  const rows = await db.$queryRaw<Array<{ pilot: unknown }>>`
    SELECT request->'pilot' AS pilot FROM external_effects
    WHERE "runId" = ${runId} AND request #>> '{pilot,job}' = ${job}`;
  return rows.flatMap(({ pilot }) => PilotPlanSchema.safeParse(pilot).data?.step ?? []);
}

export async function notePilotWork(
  db: Tx,
  runId: string,
  job: string,
  { calls = 0, step }: { calls?: number; step?: PilotWorkStep },
) {
  await db.$executeRaw`
    UPDATE pilot_work SET calls = calls + ${calls},
      steps = steps || ${JSON.stringify(step ? [step] : [])}::jsonb
    WHERE run_id = ${runId} AND effect_id = ${job}`;
}

/** One yes is for one job: once it is over, however it went, the next one asks again. */
export async function endPilotWork(db: Tx, runIds: string[]) {
  await db.$executeRaw`DELETE FROM pilot_work WHERE run_id = ANY(${runIds})`;
  await dropPilotPhotos(db, runIds);
}

/** Without its key nobody can read, or send, what the computer still keeps for a card. */
export async function dropPilotPhotos(db: Tx, runIds: string[]) {
  await db.$executeRaw`
    UPDATE external_effects SET request = request #- '{pilot,step,photo}'
    WHERE "runId" = ANY(${runIds}) AND request #> '{pilot,step,photo}' IS NOT NULL`;
}
