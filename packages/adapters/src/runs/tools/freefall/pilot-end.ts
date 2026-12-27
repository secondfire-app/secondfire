import type { ComputerRef } from "@rakazo/adapter-kit";
import type { MessageBlock, PilotComputer, PilotEnded } from "@rakazo/contracts";
import { PilotPlanSchema, pilotSite } from "@rakazo/contracts";
import { isFreefallEnabled, isRecord } from "@rakazo/core";
import {
  amendPilotAction,
  endPilotWork,
  finishPilotJob,
  markPilotAction,
  notePilotEnd,
  pilotAtWork,
  pilotHistory,
  pilotJobOpen,
} from "@rakazo/db";
import { bestEffort, getLogger } from "@rakazo/logging";
import type { RunContext } from "../../assembly/run-context.js";
import { publishOrReplaceRunBlock } from "../../assembly/run-messages.js";
import type { ExecutorDeps } from "../../executor/executor-deps.js";
import type { RunHold } from "../../lifecycle/run-attempt.js";
import { dropPilotBrowser, endPilotBrowser } from "./pilot-browser.js";
import { heldSignIns, keepSignIns } from "./pilot-sign-ins.js";
import { PILOT_ENDED } from "./pilot-work.prompt.js";

/** Longer than the computer takes to close every page, to do it the hard way, and to pass the files. */
const END_MS = 90_000;
type Run = Parameters<typeof publishOrReplaceRunBlock>[1] &
  Parameters<typeof keepSignIns>[0]["run"];
type Asked = { id: string; expired?: boolean };

/**
 * A job is over: the computer closes the pages where something was stopped, and only then lets go of the
 * browser. `card`: the one that asked about a request which waits there. The history says only what the
 * computer confirmed, and the card says why its request did not leave.
 */
export async function endPilotJob(
  deps: ExecutorDeps,
  run: Run,
  job: string,
  card?: Asked,
  /** Somebody tells the person of the files. */
  files?: true,
) {
  const { prisma } = deps;
  const ended = await askEnd(deps, run, job, files);
  const { sure, closed = [], dropped = [], late, lateOpened, leaked, unsent, why } = ended;
  if (!ended.none && (!sure || leaked))
    getLogger().warn("pilot.end_unsure", { runId: run.id, why: why ?? ["unsaid"] });
  if (!sure || leaked) await amendPilotAction(prisma, run.id, job, "uncertain");
  else if (late) await amendPilotAction(prisma, run.id, job, lateOpened ? "opened" : "stopped");
  if (card) {
    const why =
      unsent === "moved" ? "moved" : card.expired && unsent ? "expired" : unsent && "skipped";
    await markPilotAction(prisma, run.id, card.id, (sure && why) || "uncertain");
    if (sure && (why === "moved" || why === "expired")) await tellCard(deps, run, card.id, why);
  }
  if (sure)
    for (const [action, sites] of [
      ["closed", closed],
      ["dropped", dropped],
    ] as const)
      for (const site of sites)
        await notePilotEnd(prisma, {
          id: `${job}:${action}:${site}`,
          runId: run.id,
          job,
          action,
          site,
        });
  await finishPilotJob(prisma, run.id, job);
  await endPilotWork(prisma, [run.id]);
  return ended;
}

/**
 * The job's own computer is asked, and goes off. A job that never had one has nothing to close. How the sites
 * know the saved logins is kept here, and goes no further.
 */
async function askEnd(
  { prisma, sandbox, secretStore }: ExecutorDeps,
  run: Run,
  job: string,
  files?: true,
): Promise<Omit<PilotEnded, "kept">> {
  const [own] = await prisma.$queryRaw<
    Array<{ computer: ComputerRef; boot: string; browser: PilotComputer | { id: null } }>
  >`
    SELECT computer, boot, browser - 'job' AS browser FROM secondfire_pilot_runs
    WHERE run_id = ${run.id} AND browser->>'job' = ${job}`;
  if (!own) return { sure: false, none: true };
  const { computer, boot, browser } = own;
  const context = {
    operationId: "pilot-end",
    traceId: run.id,
    spaceId: run.spaceId,
    userId: run.userId,
    botId: run.botId,
    runId: run.id,
    signal: AbortSignal.timeout(END_MS),
  };
  if (!browser.id) {
    await bestEffort(
      "turn off a computer of Pilot that never answered",
      dropPilotBrowser({ sandbox }, computer, job, { ...context, pilotBoot: boot }),
    );
    return { sure: false, none: true };
  }
  try {
    const source = { deps: { prisma, secretStore }, run, job, context };
    const held = await heldSignIns(source).catch((error: unknown) => {
      // The browser is closed all the same, and the next job signs in again.
      getLogger().warn("pilot.sign_ins_unreadable", { error });
      return [];
    });
    const ended = await endPilotBrowser({ sandbox }, computer, browser, job, context, {
      ...(held.length && { keep: held.map(({ site }) => site) }),
      ...(files && { files }),
    });
    if (ended) {
      const { kept, ...told } = ended;
      if (kept && (told.sure || told.none) && !told.leaked) await keepSignIns(source, held, kept);
      return told;
    }
  } catch {
    // Nobody knows how it ended, and that is what is told.
  }
  return { sure: false };
}

async function tellCard(deps: ExecutorDeps, run: Run, id: string, unsent: "expired" | "moved") {
  const own = (block: MessageBlock) => block.kind === "ask" && block.approvalEffectId === id;
  const messages = await deps.prisma.message.findMany({
    where: { threadId: run.threadId, runId: run.id, role: "bot" },
    select: { blocks: true },
  });
  const card = messages.flatMap(({ blocks }) => blocks as MessageBlock[]).find(own);
  if (card?.kind === "ask") await publishOrReplaceRunBlock(deps, run, { ...card, unsent }, own);
}

/**
 * A no, a card nobody answered, or an attempt that was cut off: the job is over, and the run that goes on
 * is the first that can tell the computer.
 */
export async function settlePilotWork({ deps, run, runId, current }: RunHold) {
  if (!current.startedAt || !run.userId || !isFreefallEnabled()) return;
  const effect = await deps.prisma.externalEffect.findFirst({
    where: { runId, spaceId: run.spaceId, kind: "pilot_work" },
    orderBy: { createdAt: "desc" },
    select: { id: true, status: true, request: true, result: true },
  });
  // After a yes the job goes on.
  if (!effect || !["denied", "executing", "uncertain"].includes(effect.status)) return;
  const { id, request, result } = effect;
  const { data: plan } = PilotPlanSchema.safeParse(isRecord(request) ? request.pilot : undefined);
  const job = plan?.job ?? id;
  if (!plan || !(await pilotJobOpen(deps.prisma, runId, job))) return;
  const expired = isRecord(result) && result.expired === true;
  await endPilotJob(
    deps,
    { ...run, id: runId, userId: run.userId },
    job,
    plan.step?.hand ? { id, expired } : undefined,
  );
}

/** The bot may look, but acts on the screen only when no job of Pilot is on it. `runId`: this run's own does not count. */
export const pilotHasScreen = async (
  { deps, computer }: Pick<RunContext, "deps" | "computer">,
  runId?: string,
) => isFreefallEnabled() && pilotAtWork(deps.prisma, computer.stored.id, runId);

/** What the bot has to tell the person about how the last job of this run ended. */
export async function pilotEndNotes(
  { prisma }: Pick<ExecutorDeps, "prisma">,
  run: { id: string; spaceId: string; threadId: string },
) {
  const all = await pilotHistory(prisma, { ...run, runId: run.id });
  const lines = all.slice(all.findLastIndex(({ action }) => action === "job"));
  const sites = (wanted: string) =>
    lines.flatMap(({ action, site }) => (action === wanted ? pilotSite(site) : [])).join(", ");
  const { expired, moved, uncertain, closed, dropped } = PILOT_ENDED;
  const last = lines.findLast(({ action }) => action !== "closed" && action !== "dropped")?.result;
  return [
    ...(last === "expired" ? [expired] : last === "moved" ? [moved] : []),
    ...(last === "uncertain" ? [uncertain] : []),
    ...(sites("closed") ? [closed(sites("closed"))] : []),
    ...(sites("dropped") ? [dropped(sites("dropped"))] : []),
  ];
}
