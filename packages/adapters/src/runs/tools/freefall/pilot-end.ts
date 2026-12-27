import type { AdapterContext, ComputerRef } from "@rakazo/adapter-kit";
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
import { releaseComputerControlLease } from "../../../computers/screens/computer-control.js";
import type { RunContext } from "../../assembly/run-context.js";
import { publishOrReplaceRunBlock } from "../../assembly/run-messages.js";
import type { ExecutorDeps } from "../../executor/executor-deps.js";
import type { RunHold } from "../../lifecycle/run-attempt.js";
import { dropPilotBrowser, endPilotBrowser } from "./pilot-browser.js";
import { keepPilotSignIns, pilotKeeps } from "./pilot-sign-ins.js";
import { PILOT_ENDED } from "./pilot-work.prompt.js";

/** Longer than the computer takes to close every page, to do it the hard way, and to pass the files. */
const END_MS = 90_000;
type Run = Parameters<typeof publishOrReplaceRunBlock>[1] & { userId: string };
type Asked = { id: string; expired?: boolean };
type End = {
  /** The card that asked about a request which waits there. */
  card?: Asked;
  /** Somebody tells the person of the files. */
  files?: true;
  /** The job goes on, in another browser. */
  pause?: true;
  /** The site that still asks to sign in, so nothing of it is worth keeping. */
  asks?: string;
  /** The person had this browser to themselves, and nothing of it is kept or told. */
  person?: true;
};

/**
 * A job is over: the computer closes the pages where something was stopped, and only then lets go of the
 * browser. The history says only what the computer confirmed, and the card says why its request did not leave.
 */
export async function endPilotJob(
  deps: ExecutorDeps,
  run: Run,
  job: string,
  { card, pause, ...how }: End = {},
) {
  const { prisma } = deps;
  const ended = await askEnd(deps, run, job, how);
  if (how.person) {
    await closePilotJob(prisma, run.id, job);
    return ended;
  }
  const { sure, closed = [], dropped = [], late, lateOpened, leaked, unsent } = ended;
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
  if (!pause || !sure || leaked) await closePilotJob(prisma, run.id, job);
  return ended;
}

/** The person had the screen for Pilot's browser alone, so what they hold of it ends with their turn. */
export async function freeScreen(
  deps: ExecutorDeps,
  computerId: string,
  userId: string,
  context: AdapterContext,
  reason: "done" | "skipped" | "expired",
) {
  const row = await deps.prisma.computer.findUnique({ where: { id: computerId } });
  if (row?.controlHolder === "user" && row.controlLeaseId && row.controlUserId === userId)
    await releaseComputerControlLease(
      deps,
      row,
      row.controlBotId,
      row.controlLeaseId,
      context,
      reason,
    );
}

/** Nothing of the job is on any computer. */
export async function closePilotJob(prisma: ExecutorDeps["prisma"], runId: string, job: string) {
  await finishPilotJob(prisma, runId, job);
  await endPilotWork(prisma, [runId]);
}

const endContext = (run: Run) => ({
  operationId: "pilot-end",
  traceId: run.id,
  spaceId: run.spaceId,
  userId: run.userId,
  botId: run.botId,
  runId: run.id,
  signal: AbortSignal.timeout(END_MS),
});

/**
 * The job's own computer is asked, and goes off. A job that never had one has nothing to close. How the sites
 * know the saved logins is kept here, and goes no further.
 */
async function askEnd(
  { prisma, sandbox, secretStore }: ExecutorDeps,
  run: Run,
  job: string,
  { files, person, asks }: End,
): Promise<Omit<PilotEnded, "kept">> {
  const [own] = await prisma.$queryRaw<
    Array<{ computer: ComputerRef; boot: string; browser: PilotComputer | { id: null } }>
  >`
    SELECT computer, boot, browser - 'job' AS browser FROM secondfire_pilot_runs
    WHERE run_id = ${run.id} AND browser->>'job' = ${job}`;
  if (!own) return { sure: false, none: true };
  const { computer, boot, browser } = own;
  const context = endContext(run);
  if (!browser.id) {
    await bestEffort(
      "turn off a computer of Pilot that never answered",
      dropPilotBrowser({ sandbox }, computer, job, { ...context, pilotBoot: boot }),
    );
    return { sure: false, none: true };
  }
  try {
    const source = { deps: { prisma, secretStore }, run, context };
    const keeps = person
      ? []
      : await pilotKeeps(source, job).catch((error: unknown) => {
          // The browser is closed all the same, and the next job signs in again.
          getLogger().warn("pilot.sign_ins_unreadable", { error });
          return [];
        });
    const wanted = keeps.flatMap(({ site }) => (site === asks ? [] : [site]));
    const ended = await endPilotBrowser({ sandbox }, computer, browser, job, context, {
      ...(wanted.length && { keep: wanted }),
      ...(files && { files }),
    });
    if (ended) {
      const { kept, ...told } = ended;
      if (kept && (told.sure || told.none) && !told.leaked)
        await keepPilotSignIns(source, job, keeps, kept);
      return told;
    }
  } catch {
    // Nobody knows how it ended, and that is what is told.
  }
  return { sure: false };
}

const tellCard = (deps: ExecutorDeps, run: Run, id: string, unsent: "expired" | "moved") =>
  changeCard(
    deps,
    run,
    (block) => block.approvalEffectId === id,
    (card) => ({ ...card, unsent }),
  );

/** The card where the person was asked to sign in says that the site asked again after they did. */
export const tellAgain = (deps: ExecutorDeps, run: Run) =>
  changeCard(
    deps,
    run,
    (block) => block.pilotSignIn !== undefined,
    ({ pilotSignIn, ...card }) => ({
      ...card,
      pilotSignIn: pilotSignIn && { ...pilotSignIn, again: true },
    }),
  );

type Card = Extract<MessageBlock, { kind: "ask" }>;
/** Changes the last card of a run that this is about. */
async function changeCard(
  deps: ExecutorDeps,
  run: Run,
  about: (card: Card) => boolean,
  change: (card: Card) => Card,
) {
  const messages = await deps.prisma.message.findMany({
    where: { threadId: run.threadId, runId: run.id, role: "bot" },
    orderBy: { seq: "asc" },
    select: { blocks: true },
  });
  const card = messages
    .flatMap(({ blocks }) => blocks as MessageBlock[])
    .findLast((block): block is Card => block.kind === "ask" && about(block));
  if (card)
    await publishOrReplaceRunBlock(
      deps,
      run,
      change(card),
      (block) => block.kind === "ask" && block.approvalEffectId === card.approvalEffectId,
    );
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
  const mine = { ...run, id: runId, userId: run.userId };
  if (!plan.signIn) {
    await endPilotJob(deps, mine, job, plan.step?.hand ? { card: { id, expired } } : {});
    return;
  }
  await endPilotJob(deps, mine, job, { person: true });
  const context = endContext(mine);
  await freeScreen(deps, plan.computerId, run.userId, context, expired ? "expired" : "skipped");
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
