import { randomUUID } from "node:crypto";
import type { ComputerRef, PilotClosing } from "@secondfire/adapter-kit";
import {
  pilotTurnOffJob,
  pilotTurnOffJobKey,
  SandboxRequestRejectedError,
} from "@secondfire/adapter-kit";
import type { PilotComputer, PilotPageCommand } from "@secondfire/contracts";
import {
  FreefallStopReplySchema,
  PILOT_TURN_MS,
  PilotComputerReplySchema,
  PilotPageReplySchema,
} from "@secondfire/contracts";
import { keepPilotBrowser, leavePilotBrowser } from "@secondfire/db";
import { getLogger } from "@secondfire/logging";
import { announceComputerStatus } from "../../../computers/computer-status-events.js";
import type { RunContext } from "../../assembly/run-context.js";
import type { ExecutorDeps } from "../../executor/executor-deps.js";

/** Longer than the computer takes to close every page, to do it the hard way, and to pass the files. */
const END_MS = 90_000;
const LOOK_MS = 20_000;
/** How long before one that did not answer is asked again: more and more, as it has gone off by itself meanwhile. */
const AGAIN_MS = { least: 5_000, most: 10 * 60_000 };
/** By then a start was answered, or never is: more than the supervisor gives it. */
const HEARD_MS = 2 * 60_000;
/**
 * How long a start that nobody heard of is asked about, also when nothing of it is there. When the line to Docker breaks,
 * nobody knows whether its computer is still being created.
 */
const MAY_COME_MS = 10 * 60_000;
/** By then each one is over, also when nobody was left to end it: the turn of a person, and any other job. */
const OVER_MS = { person: PILOT_TURN_MS + 2 * 60_000, job: 36 * 60_000 };

export type CloseDeps = Pick<ExecutorDeps, "prisma" | "sandbox" | "events">;
type Wanted = Pick<Extract<PilotPageCommand, { op: "end" }>, "keep" | "files" | "theirs">;

export const pilotClosing = (
  { id, spaceId, userId, botId }: { id: string; spaceId: string; userId: string; botId: string },
  job: string,
  own: Pick<PilotClosing, "computer" | "boot" | "start" | "browser" | "person">,
): PilotClosing => ({
  ...{ runId: id, job, spaceId, userId, botId, ...own, since: Date.now() },
});

/** Word of it for whoever is there by then, also when this server ends. */
export const closeLater = (one: PilotClosing, ms: number) =>
  pilotTurnOffJob(one, new Date(Date.now() + ms));
export const closeAgainIn = ({ since }: PilotClosing) =>
  Math.min(Math.max((Date.now() - since) / 4, AGAIN_MS.least), AGAIN_MS.most);

/** Pilot's own computer, reached the way the bot's is. No bot has its name, so no tool of a bot can ask for it. */
export const pilotRef = (computer: ComputerRef, { id, botId }: PilotComputer): ComputerRef => ({
  ...computer,
  id,
  providerRef: id,
  botId,
});

/**
 * Turns on a computer for this job alone, with an empty browser. There is no other way for a job to
 * get a browser: when this one does not start, the job ends, and the bot's is never used instead. Each start has a
 * name of its own, and somebody is to turn it off from before it is asked for, also when this server ends in between.
 * `person`: it is for the person to have to themselves.
 */
export async function startPilotBrowser(
  ctx: RunContext,
  computer: ComputerRef,
  job: string,
  person?: true,
): Promise<"full" | "yours" | "off" | "closed" | undefined> {
  const { sandbox, prisma, jobs } = ctx.deps;
  const start = randomUUID();
  const unheard = pilotClosing({ ...ctx.run, id: ctx.runId }, job, {
    ...{ computer, boot: ctx.context.pilotBoot!, start, person: false },
  });
  const keep = (one: PilotClosing, ms: number) =>
    prisma.$transaction(async (tx) => {
      const { browser } = one;
      if (!(await keepPilotBrowser(tx, ctx.runId, job, start, browser, browser && person)))
        return false;
      await jobs.enqueueIn(tx, closeLater(one, ms));
      return true;
    });
  if (!(await keep(unheard, HEARD_MS))) return "closed";
  const { userId } = ctx.run;
  const command = { command: "freefall_computer", job, start, person: userId } as const;
  const { data: reply } = PilotComputerReplySchema.safeParse(
    // A supervisor of an earlier version refuses the question, and did nothing: it could not tell two starts apart.
    await sandbox.pageBrowser!(computer, command, ctx.context).catch((error: unknown) => {
      ctx.context.signal.throwIfAborted();
      return { ok: false, error: "off", cause: error };
    }),
  );
  if (!reply?.ok) {
    await closePilotBrowser(ctx.deps, unheard);
    return reply?.error ?? "off";
  }
  const one = { ...unheard, browser: reply.computer, person: person === true };
  // A browser that would send over the connections it already has is used for nothing.
  const fresh = reply.computer.knows?.includes("fresh");
  if (fresh && (await keep(one, person ? OVER_MS.person : OVER_MS.job))) return;
  // Or a no or a Stop came first, and nobody else knows of this computer.
  await closePilotBrowser(ctx.deps, one);
  return "off";
}

/**
 * The one way this server turns a computer of Pilot off. It names the very one, so an attempt that comes late never
 * reaches another of the same job, and it is asked again, also when this server ends, until it is surely gone. `ended`:
 * what it answered, which is not needed to know that it is gone. `onGone`: before anybody forgets which one it was.
 */
export async function closePilotBrowser(
  deps: CloseDeps & Pick<ExecutorDeps, "jobs">,
  one: PilotClosing,
  wanted: Wanted = {},
  onGone?: () => Promise<unknown>,
) {
  await deps.jobs.enqueue(closeLater(one, END_MS + LOOK_MS + AGAIN_MS.least));
  const { gone, ended } = await turnOff(deps, one, wanted);
  if (!gone) {
    await deps.jobs.enqueue(closeLater(one, closeAgainIn(one)));
    return { gone };
  }
  await onGone?.();
  await forget(deps, one);
  await deps.jobs.cancel(pilotTurnOffJobKey(one));
  return { gone, ended };
}

const contextOf = ({ runId, spaceId, userId, botId }: PilotClosing, ms: number) => ({
  operationId: "pilot-end",
  traceId: runId,
  spaceId,
  userId,
  botId,
  runId,
  signal: AbortSignal.timeout(ms),
});

/** One attempt. `gone` only on the word of who runs the computers. */
export async function turnOff({ sandbox }: CloseDeps, one: PilotClosing, wanted: Wanted = {}) {
  const { computer, boot, start, browser, job, runId } = one;
  const stopped = async (at: ComputerRef, boot: string, beside?: true) =>
    FreefallStopReplySchema.safeParse(
      await sandbox.pageBrowser!(
        at,
        { command: "freefall_stop", boot, check: true },
        { ...contextOf(one, LOOK_MS), ...(beside && { pilotBeside: true }) },
      ),
    ).success;
  try {
    if (browser) {
      const ended = await endPilotBrowser({ sandbox }, one, browser, wanted).catch(() => {
        // Without the error: it may quote what the browser passed on.
        getLogger().warn("pilot.browser_end_unknown", { runId });
      });
      // An answer comes only once it is gone.
      return {
        gone: Boolean(ended) || (await stopped(pilotRef(computer, browser), browser.boot)),
        ended,
      };
    }
    // Whichever it got or still gets, and it never gets another one.
    const off = { command: "freefall_computer", job, start, off: true } as const;
    const dropped = await sandbox.pageBrowser!(computer, off, {
      ...contextOf(one, END_MS),
      pilotBoot: boot,
    }).catch(() => {
      getLogger().warn("pilot.browser_end_unknown", { runId });
    });
    // Refused on another start of the bot's computer. Then only the end of that start says what became of it.
    const none = Boolean(dropped) || (await stopped(computer, boot, true));
    // Without a name nothing was asked for that could still come.
    return { gone: none && (!start || Date.now() - one.since >= MAY_COME_MS) };
  } catch {
    return { gone: false };
  }
}

/** It is gone: no window leads there any more, and one that showed nothing of it looks again. */
export async function forget(
  { prisma, events }: CloseDeps,
  { runId, job, botId, browser, person }: PilotClosing,
) {
  if (!browser) return;
  await leavePilotBrowser(prisma, runId, job, browser.id);
  if (!person) return;
  const computer = await prisma.computer.findFirst({
    where: { bots: { some: { id: botId } }, state: "running" },
  });
  if (computer) await announceComputerStatus({ prisma, events }, computer, "running");
}

/** The end of a job, told to its own computer, which goes off with it. */
async function endPilotBrowser(
  { sandbox }: Pick<ExecutorDeps, "sandbox">,
  one: PilotClosing,
  browser: PilotComputer,
  { keep, files, theirs }: Wanted,
) {
  // Only what the supervisor said it knows: one that refuses the end would leave the computer on.
  const known = (what: string) => browser.knows?.includes(what);
  const more = {
    ...(keep && known("sign-ins") && { keep }),
    ...(files && known("files") && { files }),
    ...(theirs && known("person") && { theirs }),
  };
  const end = (asks: typeof more) =>
    sandbox.pageBrowser!(
      pilotRef(one.computer, browser),
      { command: "freefall_pilot", op: "end", job: one.job, ...asks },
      { ...contextOf(one, END_MS), pilotBoot: browser.boot },
    );
  const reply = PilotPageReplySchema.parse(
    await end(more).catch((error: unknown) => {
      // It has given way to an earlier version since then, which refused the question and did nothing.
      if (error instanceof SandboxRequestRejectedError && Object.keys(more).length) return end({});
      throw error;
    }),
  );
  return "ended" in reply ? reply.ended : undefined;
}
