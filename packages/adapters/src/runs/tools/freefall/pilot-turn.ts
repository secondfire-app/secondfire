import type { ComputerRef } from "@secondfire/adapter-kit";
import type { PilotEnded, PilotTheirs, PilotWork } from "@secondfire/contracts";
import { PILOT_TURN_MS } from "@secondfire/contracts";
import { pausePilotWork, pilotBrowser, pilotTurnTaken, pilotWorkGrant } from "@secondfire/db";
import { bestEffort } from "@secondfire/logging";
import type { RunContext } from "../../assembly/run-context.js";
import { closePilotBrowser, pilotClosing, pilotRef, startPilotBrowser } from "./pilot-browser.js";
import { closePersonBrowser, closePilotJob, endPilotJob, freeScreen } from "./pilot-end.js";
import type { Page, PilotOutcome, Seen } from "./pilot-session.js";
import { openForPerson, pilotPage } from "./pilot-session.js";
import type { PilotEnding } from "./pilot-work.prompt.js";

type Work = { ctx: RunContext; computer: ComputerRef; id: string; work: PilotWork };

/** The job is over, and its next computer did not start as far as anybody heard. */
const dropUnheard = (ctx: RunContext, computer: ComputerRef, job: string) =>
  closePilotBrowser(
    ctx.deps,
    pilotClosing({ ...ctx.run, id: ctx.runId }, job, {
      ...{ computer, boot: ctx.context.pilotBoot!, person: false },
    }),
  );

/** Whether the job stopped because a site asks to sign in. */
const asksWho = (ending: PilotEnding, { asks }: Seen) =>
  ending === "login" || ending === "signed" || (ending === "asked" && asks !== undefined);

/**
 * The site asks to sign in and Pilot cannot, so its person does, once in a job. The browser where Pilot worked goes off
 * first, with all that was stopped in it. The person gets an empty one, which no site knows, and nothing of Pilot is attached to it until they give it back.
 */
export async function personTurn(
  { job: { ctx, computer, id: job, work }, knows }: Page,
  { ending }: Extract<PilotOutcome, { ending: unknown }>,
  seen: Seen,
): Promise<{ outcome: PilotOutcome; ended?: Omit<PilotEnded, "kept"> } | undefined> {
  const { prisma } = ctx.deps;
  const { url } = work;
  if (!url || !asksWho(ending, seen)) return;
  const site = new URL(url).origin;
  if (await pilotTurnTaken(prisma, ctx.runId, job)) {
    return { outcome: { ending: seen.asks === site ? "still" : ending } };
  }
  // What they write there could be read by others on the way. A supervisor that does not know of their turn would not
  // end it either.
  if (!url.startsWith("https:") || !knows("person")) return;
  const left = await pausePilotWork(prisma, ctx.runId, job);
  if (!left) return;
  const run = { ...ctx.run, id: ctx.runId };
  const ended = await endPilotJob(ctx.deps, run, job, { files: true, pause: true });
  if (!ended.sure || ended.leaked) return { outcome: { ending }, ended };
  if (await startPilotBrowser(ctx, computer, job, true)) {
    await dropUnheard(ctx, computer, job);
    await closePilotJob(prisma, ctx.runId, job);
    return { outcome: { ending: "alone" }, ended };
  }
  const page = await pilotPage({ ctx, computer, id: job, work });
  // The supervisor counts from when it is asked to open it, so the question to them is never the longer one.
  const expiresAt = Date.now() + PILOT_TURN_MS;
  if (!(await openForPerson(page, url, ctx.context.signal))) {
    await endPilotJob(ctx.deps, run, job, { person: true });
    return { outcome: { ending: "alone" }, ended };
  }
  return { outcome: { signIn: { site, left }, expiresAt } };
}

/** The person gave the browser back. Their keyboard and mouse are taken off it before anything else. */
export async function takeBack(ctx: RunContext, computer: ComputerRef, job: string) {
  const { prisma } = ctx.deps;
  const browser = await pilotBrowser(prisma, ctx.runId, job);
  if (browser)
    // When it does not answer, the end of that browser comes next all the same.
    await bestEffort(
      "take Pilot's browser back from its person",
      ctx.deps.sandbox.setScreenControl!(pilotRef(computer, browser), false, {
        ...ctx.context,
        pilotBoot: browser.boot,
      }),
    );
  await freeScreen(ctx.deps, ctx.computer.stored.id, ctx.run.userId, ctx.context, "done");
}

/**
 * The person signed in, and Pilot goes on: never in that browser, where all they did still is. That one is closed
 * unread, and only once it is surely gone is another one turned on, empty, for the same job. `theirs`: what the site of
 * the job needs to know them there. It passes through here once, and is written nowhere.
 */
export async function afterPerson({
  ctx,
  computer,
  id: job,
  work,
}: Work): Promise<{ theirs: PilotTheirs } | { ending: PilotEnding }> {
  const { prisma } = ctx.deps;
  const run = { ...ctx.run, id: ctx.runId };
  // They may have left the site, or stopped the job, a moment before.
  const grant = await pilotWorkGrant(prisma, run, job, ctx.context.pilotBoot);
  const goes = grant && grant.left > 0 ? work.url : undefined;
  const { gone, theirs } = await closePersonBrowser(ctx.deps, run, job, goes);
  ctx.context.signal.throwIfAborted();
  if (!grant) return { ending: "closed" };
  if (!goes) return { ending: "time" };
  if (!gone || !theirs) return { ending: "after" };
  if (await startPilotBrowser(ctx, computer, job)) {
    await dropUnheard(ctx, computer, job);
    return { ending: "after" };
  }
  return { theirs };
}
