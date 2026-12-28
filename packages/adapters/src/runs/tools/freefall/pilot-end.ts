import type {
  AdapterContext,
  ComputerRef,
  PilotClosing,
  PilotClosingOfBefore,
} from "@secondfire/adapter-kit";
import { RetryJobLaterError } from "@secondfire/adapter-kit";
import type { MessageBlock, PilotComputer, PilotEnded, PilotTheirs } from "@secondfire/contracts";
import { PilotPlanSchema, pilotSite } from "@secondfire/contracts";
import { isFreefallEnabled, isRecord } from "@secondfire/core";
import {
  amendPilotAction,
  clearPilotDoubt,
  endPilotWork,
  finishPilotJob,
  leavePilotSite,
  markPilotAction,
  notePilotEnd,
  Prisma,
  pilotAtWork,
  pilotComputerIn,
  pilotHistory,
  pilotJobOpen,
  storedMessageBlocks,
} from "@secondfire/db";
import { bestEffort, getLogger } from "@secondfire/logging";
import { releaseComputerControlLease } from "../../../computers/screens/computer-control.js";
import type { RunContext } from "../../assembly/run-context.js";
import { publishOrReplaceRunBlock } from "../../assembly/run-messages.js";
import type { ExecutorDeps } from "../../executor/executor-deps.js";
import type { RunHold } from "../../lifecycle/run-attempt.js";
import { wakeRun } from "../../wakeups/wake-run.js";
import type { CloseDeps } from "./pilot-browser.js";
import {
  closeAgainIn,
  closeLater,
  closePilotBrowser,
  forget,
  pilotClosing,
  turnOff,
} from "./pilot-browser.js";
import { heldSignIns, keepSignIns } from "./pilot-sign-ins.js";
import { PILOT_ENDED } from "./pilot-work.prompt.js";

const END_MS = 90_000;
/** By then the server where they left a site did what there was to do, or never does. */
const LEFT_MS = 10_000;
type TurnDeps = Pick<ExecutorDeps, "prisma" | "sandbox" | "events" | "jobs">;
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
  if (sure && !leaked && !pause) await clearPilotDoubt(prisma, run.id, job);
  if (!pause || !sure || leaked) await closePilotJob(prisma, run.id, job);
  return ended;
}

/**
 * The person had the screen for Pilot's browser alone, so what they hold of it ends with their turn: only `lease`, the
 * hold they had as it ended. By now they may have the bot's own screen, on another one.
 */
export async function freeScreen(
  deps: TurnDeps,
  computerId: string,
  lease: string | null | undefined,
  context: AdapterContext,
  reason: "done" | "skipped" | "expired",
) {
  if (!lease) return;
  const row = await deps.prisma.computer.findUnique({ where: { id: computerId } });
  if (row?.controlLeaseId === lease)
    await releaseComputerControlLease(deps, row, row.controlBotId, lease, context, reason);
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
  start?: string;
  browser?: PilotComputer;
  person: boolean;
  lease?: string;
};
/** The bot's computer and its start, and Pilot's beside it once anybody heard of one. */
async function browserOf(prisma: ExecutorDeps["prisma"], runId: string, job: string) {
  const [own] = await prisma.$queryRaw<
    Array<Own & { start: string | null; browser: PilotComputer | null; lease: string | null }>
  >`
    SELECT computer, boot, browser->>'start' AS start, browser ? 'person' AS person,
      browser->>'lease' AS lease,
      CASE WHEN browser ? 'id' THEN ${pilotComputerIn(Prisma.sql`browser`)} END AS browser
    FROM secondfire_pilot_runs WHERE run_id = ${runId} AND browser->>'job' = ${job}`;
  return (
    own && {
      ...own,
      start: own.start ?? undefined,
      browser: own.browser ?? undefined,
      lease: own.lease ?? undefined,
    }
  );
}

/**
 * The browser that the person had to themselves is closed unread, and what they did there goes with it. Until that is
 * sure nobody calls it closed. `url`: the job goes on there, so what that address knows them by is passed on, when all
 * went as it should. Otherwise their card says that it is closed.
 */
export async function closePersonBrowser(
  deps: ExecutorDeps,
  run: Run,
  job: string,
  url?: string,
): Promise<{ gone: boolean; theirs?: PilotTheirs }> {
  const own = await browserOf(deps.prisma, run.id, job);
  if (!own?.browser) return { gone: true };
  const { gone, ended } = await closePilotBrowser(
    deps,
    pilotClosing(run, job, own),
    // As a browser writes it: what goes there depends on its path.
    url ? { theirs: new URL(url).href } : {},
    url ? undefined : () => tellClosed(deps, run),
  );
  return { gone, theirs: ended?.theirs };
}

/**
 * What is left to do about one computer of Pilot: the card of who left the site while they had it, then to turn it off,
 * then to say so on the card of who had it.
 */
export async function closePilotBrowserLater(deps: TurnDeps, one: PilotClosing) {
  // Neither of the first two waits for the other, nor fails with it.
  const [answered, off] = await Promise.allSettled([answerLeft(deps, one), turnOff(deps, one)]);
  if (off.status === "rejected" || !off.value.gone)
    throw new RetryJobLaterError(closeAgainIn(one), { held: true });
  await tellGone(deps, one);
  await forget(deps, one);
  if (answered.status === "fulfilled") return;
  // It stays written down until the card has its answer, however often that fails.
  getLogger().warn("pilot.card_unanswered", { runId: one.runId, error: answered.reason });
  throw new RetryJobLaterError(closeAgainIn(one), { held: true });
}

/** Of a job that went on in another one nothing is said. */
async function tellGone(deps: CloseDeps, { runId, job, browser }: PilotClosing) {
  const own = await browserOf(deps.prisma, runId, job);
  if (!browser || !own?.person || own.browser?.id !== browser.id) return;
  const run = await deps.prisma.run.findUnique({ where: { id: runId } });
  if (run && run.status !== "cancelled") await tellClosed(deps, run);
}

/** The answer to the card that asked them to sign in, as if it was given in the chat. `before`: only if it counts. */
export async function answerTurn(
  { prisma, events, jobs }: TurnDeps,
  {
    spaceId,
    userId,
    runId,
    card: id,
  }: Pick<PilotClosing, "spaceId" | "userId" | "runId"> & {
    card: string;
  },
  answer: "allow" | "deny",
  before: () => Promise<unknown>,
) {
  const messages = await prisma.message.findMany({
    where: { runId, role: "bot" },
    orderBy: { seq: "desc" },
    select: { id: true, threadId: true, blocks: true },
  });
  const card = messages.find((message) =>
    storedMessageBlocks(message).some(
      (block) => block.kind === "ask" && block.approvalEffectId === id,
    ),
  );
  if (!card) return false;
  await before();
  const answered = await events.answerRunInput({
    ...{ spaceId, threadId: card.threadId, runId, messageId: card.id, approvalEffectId: id },
    ...{ answeredByUserId: userId, answer },
  });
  if (answered) await wakeRun(jobs, runId);
  return answered;
}

/** Who left the site has the screen no longer, and their card is answered as when they skip it. */
async function answerLeft(deps: TurnDeps, one: PilotClosing) {
  const { card, lease, runId: id } = one;
  if (!card) return;
  const asks = () =>
    deps.prisma.externalEffect.findFirst({
      where: { id: card, status: "intended", run: { status: "waiting_input" } },
      select: { request: true },
    });
  const open = await asks();
  if (!open) return;
  const { computerId } = PilotPlanSchema.parse(isRecord(open.request) && open.request.pilot);
  const answered = await answerTurn(deps, { ...one, card }, "deny", () =>
    freeScreen(deps, computerId, lease, endContext({ ...one, id }), "skipped"),
  );
  if (!answered && (await asks())) throw new Error("The card has no answer yet");
}

/**
 * The person takes away how a site knows them. When they are signing in there right now, that ends too: from the commit
 * on no window leads to that browser, and whatever is left to do about it is written down with it. It is done at once,
 * and by whoever finds it written when this server ends before.
 */
export async function leaveSite(
  deps: TurnDeps,
  whose: Pick<PilotClosing, "spaceId" | "userId" | "botId">,
  site: string,
) {
  const all = await deps.prisma.$transaction(async (tx) => {
    const left = await leavePilotSite(tx, whose, site);
    const all = left.map(({ runId, job, card, lease, start, ...own }) => ({
      ...pilotClosing({ ...whose, id: runId }, job, {
        ...{ ...own, start: start ?? undefined, person: true },
      }),
      ...(card && { card }),
      ...(lease && { lease }),
    }));
    for (const one of all) await deps.jobs.enqueueIn(tx, closeLater(one, LEFT_MS));
    return all;
  });
  for (const one of all) {
    const answered = await bestEffort(
      "end the turn of who left a site",
      answerLeft(deps, one).then(() => true),
    );
    // Nobody waits for it: their window is closed already. What failed here is all done again from the queue.
    void bestEffort<unknown>(
      "close the browser of who left a site",
      answered
        ? closePilotBrowser(deps, one, {}, () => tellGone(deps, one))
        : deps.jobs.enqueue(closeLater(one, 0)),
    );
  }
}

/** What an earlier version left in the queue, in either way it wrote that. Its older one named only the job. */
export async function closePilotBrowserOfBefore(deps: TurnDeps, left: PilotClosingOfBefore) {
  if (!("until" in left)) return closePilotBrowserLater(deps, left);
  const { runId, job } = left;
  const run = await deps.prisma.run.findUnique({ where: { id: runId } });
  const own = run?.userId ? await browserOf(deps.prisma, runId, job) : undefined;
  // One that is not the person's is of the job, which went on.
  if (!run?.userId || !own?.person || !own.browser) return;
  await closePilotBrowserLater(
    deps,
    pilotClosing({ ...run, userId: run.userId }, job, { ...own, person: true }),
  );
}

/**
 * The job's own computer is asked, and goes off. A job that never had one has nothing to close. How the sites
 * know this browser is kept here, and goes no further.
 */
async function askEnd(deps: ExecutorDeps, run: Run, job: string, { files }: End): Promise<Ended> {
  const { prisma, secretStore } = deps;
  const own = await browserOf(prisma, run.id, job);
  if (!own) return { sure: false, none: true };
  const one = pilotClosing(run, job, own);
  if (!own.browser) {
    await closePilotBrowser(deps, one);
    // One that came before it is surely gone, or there would be no word of another.
    return { sure: true, none: true };
  }
  const source = { deps: { prisma, secretStore }, run, job, context: endContext(run) };
  const held = await heldSignIns(source).catch((error: unknown) => {
    // The browser is closed all the same, and the next job signs in again.
    getLogger().warn("pilot.sign_ins_unreadable", { error });
    return [];
  });
  const { ended } = await closePilotBrowser(deps, one, {
    ...(held.length && { keep: held.map(({ site }) => site) }),
    ...(files && { files }),
  });
  // Nobody knows how it ended, and that is what is told.
  if (!ended) return { sure: false };
  const { kept, ...told } = ended;
  try {
    if (kept && (told.sure || told.none) && !told.leaked) await keepSignIns(source, held, kept);
  } catch {
    return { sure: false };
  }
  return told;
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
  const own = plan.signIn && (await browserOf(deps.prisma, runId, job));
  const theirs = own?.person;
  const card = plan.step?.hand && { id, expired };
  await endPilotJob(deps, mine, job, theirs ? { person: true } : { ...(card && { card }) });
  if (!own) return;
  const context = endContext(mine);
  await freeScreen(deps, plan.computerId, own.lease, context, expired ? "expired" : "skipped");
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
  const sites = (wanted: "closed" | "dropped" | "yesEnded") =>
    lines
      .filter((line) => (wanted === "yesEnded" ? line.yesEnded : line.action === wanted))
      .map(({ site }) => pilotSite(site))
      .join(", ");
  const { expired, moved, uncertain, closed, dropped, always, open } = PILOT_ENDED;
  const [theirs] = await prisma.$queryRaw<unknown[]>`
    SELECT 1 FROM secondfire_pilot_runs WHERE run_id = ${run.id} AND browser ? 'person'`;
  const last = lines.findLast(
    ({ action, yesEnded }) => !yesEnded && !["closed", "dropped"].includes(action),
  )?.result;
  return [
    ...(last === "expired" ? [expired] : last === "moved" ? [moved] : []),
    ...(last === "uncertain" ? [uncertain] : []),
    ...(theirs ? [open] : []),
    ...(sites("closed") ? [closed(sites("closed"))] : []),
    ...(sites("dropped") ? [dropped(sites("dropped"))] : []),
    ...(sites("yesEnded") ? [always(sites("yesEnded"))] : []),
  ];
}
