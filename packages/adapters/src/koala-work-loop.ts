import type { PrismaClient } from "@rakazo/db";
import { runAsSystem } from "@rakazo/db";

/**
 * Koala fork, memoria fase 5 blocco D: the engine of a loop (an agent's, a routine's, a
 * background job's). Three exits: the goal reached, the budget spent (rounds, time, tokens), two
 * rounds in a row without improvement. The database counts and refuses a round past an exit;
 * Koala Gateway refuses the model calls of a stopped loop (pass `loopId` on each call). The
 * step that executes never scores itself: the evaluator is declared up front, and only it may.
 */
export type KoalaLoopDefinition = {
  spaceId: string;
  kind: "agent" | "routine" | "background";
  runId?: string;
  routineId?: string;
  executor: { kind: "agent" | "routine" | "job"; id: string };
  evaluator: { kind: "code" | "person" | "judge"; id: string };
  /** The score that ends the loop as done. */
  goal: number;
  /** The score of the starting point, measured by the evaluator before the first round. */
  baseline: number;
  budget: { rounds: number; ms: number; tokens?: number };
};

export type KoalaLoopExit = "goal" | "budget" | "flat";
export type KoalaLoopOutcome = {
  loopId: string;
  exit: KoalaLoopExit;
  rounds: number;
  best: number;
  budgetSpent: "giri" | "tempo" | "token" | null;
};

type Db = Pick<PrismaClient, "$queryRaw">;
const system = <T>(reason: string, work: () => Promise<T>) => runAsSystem(reason, work);

export async function startKoalaLoop(db: Db, loop: KoalaLoopDefinition): Promise<string> {
  const [row] = await system(
    "koala loop: start",
    () => db.$queryRaw<Array<{ id: string }>>`SELECT koala_loop_start(${loop.spaceId}, ${loop.kind},
      ${loop.runId ?? null}, ${loop.routineId ?? null}, ${loop.executor.kind}, ${loop.executor.id},
      ${loop.evaluator.kind}, ${loop.evaluator.id}, ${loop.goal}::numeric, ${loop.baseline}::numeric,
      ${loop.budget.rounds}::integer, ${loop.budget.ms}::bigint, ${loop.budget.tokens ?? null}::bigint) AS id`,
  );
  return row!.id;
}

/** The next round, or undefined once the loop is past an exit. */
export async function openKoalaLoopRound(db: Db, loopId: string): Promise<number | undefined> {
  const [row] = await system(
    "koala loop: open a round",
    () =>
      db.$queryRaw<
        Array<{ round: number | null }>
      >`SELECT koala_loop_open_round(${loopId}) AS round`,
  );
  return row?.round ?? undefined;
}

/** The evaluator's score of a round (null when the round failed); returns the loop's status. */
export async function scoreKoalaLoopRound(
  db: Db,
  loopId: string,
  round: number,
  score: number | null,
  evaluatorId: string,
): Promise<"running" | KoalaLoopExit> {
  const [row] = await system(
    "koala loop: score a round",
    () => db.$queryRaw<Array<{ status: "running" | KoalaLoopExit }>>`
      SELECT koala_loop_score_round(${loopId}, ${round}::integer, ${score}::numeric, ${evaluatorId}) AS status`,
  );
  return row!.status;
}

export async function koalaLoopState(
  db: Db,
  loopId: string,
): Promise<KoalaLoopOutcome & { status: string }> {
  const [row] = await system(
    "koala loop: read its end",
    () =>
      db.$queryRaw<
        Array<{
          status: string;
          rounds: number;
          best: string;
          budgetSpent: KoalaLoopOutcome["budgetSpent"];
        }>
      >`SELECT status, rounds, best::text AS best, "budgetSpent" FROM koala_work_loops WHERE id = ${loopId}`,
  );
  return {
    loopId,
    status: row!.status,
    exit: row!.status as KoalaLoopExit,
    rounds: row!.rounds,
    best: Number(row!.best),
    budgetSpent: row!.budgetSpent,
  };
}

/**
 * Runs a loop to one of its exits. `step` executes a round (its model calls carry `loopId`);
 * `evaluate` is the declared evaluator and the only one that scores. A step that throws is a
 * round without improvement.
 */
export async function runKoalaLoop<T>(
  db: Db,
  loop: KoalaLoopDefinition,
  step: (round: { loopId: string; round: number }) => Promise<T>,
  evaluate: (result: T, round: { loopId: string; round: number }) => Promise<number>,
): Promise<KoalaLoopOutcome> {
  if (loop.evaluator.id === loop.executor.id)
    throw new Error("Koala loop: whoever executes never scores its own work.");
  const loopId = await startKoalaLoop(db, loop);
  while (true) {
    const round = await openKoalaLoopRound(db, loopId);
    if (round === undefined) break;
    let score: number | null;
    try {
      score = await evaluate(await step({ loopId, round }), { loopId, round });
    } catch {
      score = null;
    }
    const status = await scoreKoalaLoopRound(db, loopId, round, score, loop.evaluator.id);
    if (status !== "running") break;
  }
  const { status: _status, ...outcome } = await koalaLoopState(db, loopId);
  return outcome;
}
