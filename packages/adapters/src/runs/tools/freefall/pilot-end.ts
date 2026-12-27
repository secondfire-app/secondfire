import type { AdapterContext, BackgroundJobPayloads, ComputerRef } from "@rakazo/adapter-kit";
import {
  pilotCloseBrowserJob,
  pilotCloseBrowserJobKey,
  RetryJobLaterError,
} from "@rakazo/adapter-kit";
import type { MessageBlock, PilotComputer, PilotEnded, PilotTheirs } from "@rakazo/contracts";
import { FreefallStopReplySchema, PilotPlanSchema, pilotSite } from "@rakazo/contracts";
import { isFreefallEnabled, isRecord } from "@rakazo/core";
import {
  amendPilotAction,
  endPilotWork,
  finishPilotJob,
  leavePilotBrowser,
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
import { heldSignIns, keepSignIns } from "./pilot-sign-ins.js";
import { PILOT_ENDED } from "./pilot-work.prompt.js";

/** Longer than the computer takes to close every page, to do it the hard way, and to pass the files. */
const END_MS = 90_000;
/** How long before a browser that did not answer is asked again. After the last it has turned itself off long since. */
const AGAIN_MS = 5_000;
const GONE_MS = 36 * 60_000;
type Run = Parameters<typeof publishOrReplaceRunBlock>[1] &
  Parameters<typeof keepSignIns>[0]["run"];
type Asked = { id: string; expired?: boolean };
type End = {
  /** The card that asked about a request which waits there. */
  card?: Asked;
  /** Somebody tells the person of the files. */
  files?: true;
  /** The job goes on, in another browser. */
  pause?: true;
  /** The person had this browser to themselves: nothing of it is kept, and Pilot did nothing there. */
  person?: true;
};
type Ended = Omit<PilotEnded, "kept" | "theirs">;
/** What is left once the run of the job may be over: another one takes care of it. */
type CloseDeps = Pick<ExecutorDeps, "prisma" | "sandbox" | "events">;
type CardRun = Parameters<typeof publishOrReplaceRunBlock>[1];

/**
 * A job is over: the computer closes the pages where something was stopped, and only then lets go of the
 * browser. The history says only what the computer confirmed, and the card says why its request did not leave.
 */
export async function endPilotJob(
  deps: ExecutorDeps,
  run: Run,
  job: string,
  { card, pause, ...how }: End = {},
): Promise<Ended> {
  const { prisma } = deps;
  if (how.person) {
    await closePersonBrowser(deps, run, job);
    await closePilotJob(prisma, run.id, job);
    return { sure: true };
  }
  const ended = await askEnd(deps, run, job, how);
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

const endContext = (run: Pick<Run, "id" | "spaceId" | "userId" | "botId">) => ({
  operationId: "pilot-end",
  traceId: run.id,
  spaceId: run.spaceId,
  userId: run.userId,
  botId: run.botId,
  runId: run.id,
  signal: AbortSignal.timeout(END_MS),
});

type Own = {
  computer: ComputerRef;
  boot: string;
  browser: PilotComputer | { id: null };
  person: boolean;
};
/** The bot's computer and its start, and Pilot's beside it as far as anybody heard of one. */
async function browserOf(prisma: ExecutorDeps["prisma"], runId: string, job: string) {
  const [own] = await prisma.$queryRaw<Own[]>`
    SELECT computer, boot, browser - 'job' - 'person' AS browser, browser ? 'person' AS person
    FROM secondfire_pilot_runs WHERE run_id = ${runId} AND browser->>'job' = ${job}`;
  return own;
}

/**
 * The browser that the person had to themselves is closed unread, and what they did there goes with it. Until that is
 * sure nobody calls it closed, and it is tried again, also when this server ends. `url`: the job goes on there, so what
 * that address knows them by is passed on, when all went as it should. Otherwise their card says that it is closed.
 */
export async function closePersonBrowser(
  deps: ExecutorDeps,
  run: Run,
  job: string,
  url?: string,
): Promise<{ gone: boolean; theirs?: PilotTheirs }> {
  const { prisma, sandbox, jobs } = deps;
  const own = await browserOf(prisma, run.id, job);
  if (!own?.browser.id) return { gone: true };
  const context = endContext(run);
  const until = Date.now() + GONE_MS;
  const again = (ms: number) =>
    pilotCloseBrowserJob({ runId: run.id, job, until }, new Date(Date.now() + ms));
  await jobs.enqueue(again(END_MS + AGAIN_MS));
  const wanted = url ? { theirs: url } : {};
  const ended = await endPilotBrowser(
    { sandbox },
    own.computer,
    own.browser,
    job,
    context,
    wanted,
  ).catch(() => {
    // Without the error: it may quote what the browser passed on.
    getLogger().warn("pilot.person_browser_end_unknown", { runId: run.id });
  });
  // An answer comes only once the computer is gone.
  if (!ended && !(await browserGone(deps, own, job, context))) {
    await jobs.enqueue(again(AGAIN_MS));
    return { gone: false };
  }
  if (!url) await tellClosed(deps, run);
  await leavePilotBrowser(prisma, run.id, job);
  await jobs.cancel(pilotCloseBrowserJobKey(job));
  return { gone: true, theirs: ended?.theirs };
}

/** Turns it off without a word to its pages. True once Docker no longer has it, also when the bot's own went first. */
async function browserGone(
  { sandbox }: Pick<ExecutorDeps, "sandbox">,
  { computer, boot }: Own,
  job: string,
  context: AdapterContext,
) {
  try {
    await dropPilotBrowser({ sandbox }, computer, job, { ...context, pilotBoot: boot });
    return true;
  } catch {
    // Refused on another start of the bot's computer. Then only the end of that start says what became of it.
  }
  try {
    const asks = { command: "freefall_stop", boot, check: true } as const;
    const reply = await sandbox.pageBrowser!(computer, asks, { ...context, pilotBeside: true });
    return FreefallStopReplySchema.safeParse(reply).success;
  } catch {
    return false;
  }
}

/** Tries again to close a browser that a person had, and says so on their card once it is gone. */
export async function closePilotBrowserLater(
  deps: CloseDeps,
  { runId, job, until }: BackgroundJobPayloads["pilot.close-browser"],
) {
  const run = await deps.prisma.run.findUnique({ where: { id: runId } });
  if (!run) return;
  const own = await browserOf(deps.prisma, runId, job);
  // By then it has turned itself off. One that is not the person's is of the job, which went on.
  if (!own?.person || Date.now() >= until) return;
  if (!(await browserGone(deps, own, job, endContext(run))))
    throw new RetryJobLaterError(AGAIN_MS, { held: true });
  if (run.status !== "cancelled") await tellClosed(deps, run);
  await leavePilotBrowser(deps.prisma, runId, job);
}

/**
 * The job's own computer is asked, and goes off. A job that never had one has nothing to close. How the sites
 * know this browser is kept here, and goes no further.
 */
async function askEnd(
  { prisma, sandbox, secretStore }: ExecutorDeps,
  run: Run,
  job: string,
  { files }: End,
): Promise<Ended> {
  const own = await browserOf(prisma, run.id, job);
  if (!own) return { sure: false, none: true };
  const { computer, boot, browser } = own;
  const context = endContext(run);
  if (!browser.id) {
    await bestEffort(
      "turn off a computer of Pilot that never answered",
      dropPilotBrowser({ sandbox }, computer, job, { ...context, pilotBoot: boot }),
    );
    // One that came before it is surely gone, or there would be no word of another.
    return { sure: true, none: true };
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

/** Their ten minutes were over, or they skipped it, and by now their browser is surely gone. */
const tellClosed = (deps: CloseDeps, run: CardRun) =>
  changeCard(
    deps,
    run,
    (block) => block.pilotSignIn !== undefined,
    ({ pilotSignIn, ...card }) => ({
      ...card,
      pilotSignIn: pilotSignIn && { ...pilotSignIn, closed: true },
    }),
  );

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
  deps: CloseDeps,
  run: CardRun,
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
  // An attempt that was cut off after they gave it back may have worked in the next one already.
  const theirs = plan.signIn && (await browserOf(deps.prisma, runId, job))?.person;
  const card = plan.step?.hand && { id, expired };
  await endPilotJob(deps, mine, job, theirs ? { person: true } : { ...(card && { card }) });
  if (!plan.signIn) return;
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
  const { expired, moved, uncertain, closed, dropped, always, open } = PILOT_ENDED;
  const [theirs] = await prisma.$queryRaw<unknown[]>`
    SELECT 1 FROM secondfire_pilot_runs WHERE run_id = ${run.id} AND browser ? 'person'`;
  const last = lines.findLast(
    ({ action }) => !["closed", "dropped", "always"].includes(action),
  )?.result;
  return [
    ...(last === "expired" ? [expired] : last === "moved" ? [moved] : []),
    ...(last === "uncertain" ? [uncertain] : []),
    ...(theirs ? [open] : []),
    ...(sites("closed") ? [closed(sites("closed"))] : []),
    ...(sites("dropped") ? [dropped(sites("dropped"))] : []),
    ...(sites("always") ? [always(sites("always"))] : []),
  ];
}
