import type { ComputerRef } from "@rakazo/adapter-kit";
import type { PilotEnded, PilotWork } from "@rakazo/contracts";
import { leavePilotBrowser, pausePilotWork, pilotBrowser, pilotTurnTaken } from "@rakazo/db";
import { bestEffort } from "@rakazo/logging";
import type { RunContext } from "../../assembly/run-context.js";
import { dropPilotBrowser, pilotRef, startPilotBrowser } from "./pilot-browser.js";
import { closePilotJob, endPilotJob, freeScreen } from "./pilot-end.js";
import type { PilotOutcome, Seen } from "./pilot-session.js";
import { openForPerson, pilotPage } from "./pilot-session.js";
import type { PilotEnding } from "./pilot-work.prompt.js";

/** How long the person has the browser to themselves. */
const TURN_MS = 10 * 60_000;

type Work = { ctx: RunContext; computer: ComputerRef; id: string; work: PilotWork };

/** Whether the job stopped because a site asks to sign in. */
const asksWho = (ending: PilotEnding, { asks }: Seen) =>
  ending === "login" || ending === "signed" || (ending === "asked" && asks !== undefined);

/**
 * The site asks to sign in and Pilot cannot, so its person does, once in a job. The browser where Pilot worked goes off
 * first, with all that was stopped in it. The person gets an empty one, which knows only what was kept of this site,
 * and nothing of Pilot is attached to it until they give it back.
 */
export async function personTurn(
  { ctx, computer, id: job, work }: Work,
  { ending }: Extract<PilotOutcome, { ending: unknown }>,
  seen: Seen,
): Promise<{ outcome: PilotOutcome; ended?: Omit<PilotEnded, "kept"> } | undefined> {
  const { prisma } = ctx.deps;
  const { url } = work;
  if (!url || !asksWho(ending, seen)) return;
  const site = new URL(url).origin;
  if (await pilotTurnTaken(prisma, ctx.runId, job)) {
    return { outcome: { ending: seen.asks === site ? "again" : ending } };
  }
  // What they write there could be read by others on the way.
  if (!url.startsWith("https:")) return;
  const left = await pausePilotWork(prisma, ctx.runId, job);
  if (!left) return;
  const run = { ...ctx.run, id: ctx.runId };
  const ended = await endPilotJob(ctx.deps, run, job, {
    files: true,
    pause: true,
    asks: seen.asks,
  });
  if (!ended.sure || ended.leaked) return { outcome: { ending }, ended };
  await leavePilotBrowser(prisma, ctx.runId, job);
  if (await startPilotBrowser(ctx, computer, job)) {
    await bestEffort(
      "turn off a computer of Pilot that never answered",
      dropPilotBrowser(ctx.deps, computer, job, ctx.context),
    );
    await closePilotJob(prisma, ctx.runId, job);
    return { outcome: { ending: "alone" }, ended };
  }
  const page = await pilotPage({ ctx, computer, id: job, work });
  if (!(await openForPerson(page, url, site, ctx.context.signal))) {
    await endPilotJob(ctx.deps, run, job, { person: true });
    return { outcome: { ending: "alone" }, ended };
  }
  return { outcome: { signIn: { site, left }, expiresAt: Date.now() + TURN_MS } };
}

/**
 * The person gave the browser back. Their keyboard and mouse are taken off it before anything else, and only then does
 * Pilot come near it.
 */
export async function takeBack(ctx: RunContext, computer: ComputerRef, job: string) {
  const { prisma } = ctx.deps;
  const browser = await pilotBrowser(prisma, ctx.runId, job);
  if (browser)
    await ctx.deps.sandbox.setScreenControl!(pilotRef(computer, browser), false, ctx.context);
  await freeScreen(ctx.deps, ctx.computer.stored.id, ctx.run.userId, ctx.context, "done");
}
