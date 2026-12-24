import type { PilotPlan, PilotStep, PilotWork } from "@rakazo/contracts";
import { PilotPlanSchema, PilotWorkSchema } from "@rakazo/contracts";
import {
  containsSecret,
  freefallUserRun,
  hasCardNumber,
  isRecord,
  SECONDFIRE_FREEFALL_EXPIRY_MS,
} from "@rakazo/core";
import type { PilotWorkStep, PrismaClient } from "@rakazo/db";
import { endPilotWork, freefallAccess, pilotWorkSteps } from "@rakazo/db";
import type { RunContext } from "../../assembly/run-context.js";
import { refusal } from "../../turn/tool-refusal.js";
import type { ToolCall } from "../run-tool-gate.js";
import type { ToolRequest } from "../run-tool-request.js";
import { modelRefusal } from "./lent-model.js";
import type { PilotOutcome } from "./pilot-session.js";
import {
  changedTwice,
  finalPage,
  frontSite,
  openPilotPage,
  pilotElsewhere,
  pilotEnding,
  pilotPage,
  pressApproved,
  workAlone,
} from "./pilot-session.js";
import type { PilotEnding } from "./pilot-work.prompt.js";
import {
  PILOT_ARGUMENTS,
  PILOT_ENDINGS,
  PILOT_NEEDS_URL,
  PILOT_REPORT,
  PILOT_UNAVAILABLE,
  PILOT_WAITS,
} from "./pilot-work.prompt.js";
import { ownScreen } from "./secondfire-engine.js";

// Model JSON cannot supply this marker. Only the server may ask for a card of a job.
export const pilotCardStep = Symbol("pilotCardStep");
type Ask = (args: Record<string, unknown>) => Promise<unknown>;

type WorkRun = {
  run: freefallAccess.Owner & { trigger: string };
  thread: Parameters<typeof freefallUserRun>[2];
  source: { ownerStartedRun: boolean; messagingChannelRun: boolean; channelId?: string };
  computer: { kind?: string; pageBrowserAllowed: boolean };
  tools: { disabled: ReadonlySet<string> };
};

/** Whether this is a run Pilot may work alone in: its person's own, in their private chat. */
function pilotWorkRun({ run, thread, source, computer, tools }: WorkRun) {
  return (
    source.ownerStartedRun &&
    !source.messagingChannelRun &&
    freefallUserRun(run.trigger, true, thread, source.channelId, null) &&
    computer.kind === "docker" &&
    computer.pageBrowserAllowed &&
    // Whoever took the browser from this bot did not mean to leave it to Pilot.
    !tools.disabled.has("browser_act") &&
    // A bot tied to one company and site keeps to the steps set for it.
    freefallAccess.enrollment(run) === undefined
  );
}

/** Whether to offer the tool. Every call checks again. */
export const pilotWorkOffered = async (
  prisma: PrismaClient,
  parts: WorkRun & { run: { id: string } },
) => pilotWorkRun(parts) && (await freefallAccess.pilotOn(prisma, parts.run));

/**
 * A new call of the bot: nothing runs before the person's yes, so it only becomes the card of the
 * job. A call that already has its yes, or that the server made for a card, goes on to the gate.
 */
export function pilotRoute(ctx: RunContext, request: ToolRequest, step: unknown, ask: Ask) {
  if (request.name !== "pilot_work" || request.approvedEffectKey || step === pilotCardStep) return;
  return propose(ctx, request, ask);
}

async function propose(ctx: RunContext, request: ToolRequest, ask: Ask) {
  const work = PilotWorkSchema.safeParse(request.args);
  if (!work.success) return refusal("pilot_work_arguments", PILOT_ARGUMENTS);
  if (!pilotWorkRun(ctx) || !ctx.deps.sandbox.pageBrowser)
    return refusal("pilot_work_unavailable", PILOT_UNAVAILABLE);
  if (containsSecret(work.data, ctx.secrets) || hasCardNumber(work.data.task))
    return refusal("pilot_work_secret", PILOT_ENDINGS.person);
  const refused = modelRefusal(ctx);
  if (refused) return refused;
  // A no, or an action nobody knows the end of, closes this kind of work for the whole run.
  const closed = await ctx.deps.prisma.externalEffect.findFirst({
    where: {
      runId: ctx.runId,
      spaceId: ctx.run.spaceId,
      kind: request.name,
      OR: [
        { status: { in: ["denied", "executing", "uncertain"] } },
        { result: { path: ["uncertain"], equals: true } },
      ],
    },
    select: { id: true },
  });
  if (closed) return refusal("pilot_work_closed", PILOT_ENDINGS.denied);
  const computer = await ctx.computer.get("tool", request.name);
  const boot = ctx.context.pilotBoot;
  if (!boot || !(await ownScreen(ctx, computer, null)))
    return refusal("pilot_work_closed", PILOT_ENDINGS.closed);
  // The yes is for one site, and the card shows it: the one to open, or the one already in front.
  const { url } = work.data;
  const site = url ? new URL(url).origin : await frontSite(ctx, computer);
  if (!site) return refusal("pilot_work_site", PILOT_NEEDS_URL);
  const pilot: PilotPlan = {
    computerId: ctx.computer.stored.id,
    boot,
    expiresAt: Date.now() + SECONDFIRE_FREEFALL_EXPIRY_MS,
    site,
  };
  return ask({ ...work.data, pilot });
}

/** The approved work of a call, exactly as the server recorded it for the card. */
function approvedPlan(
  ctx: RunContext,
  call: ToolCall,
): { id: string; work: PilotWork; plan: PilotPlan } | undefined {
  const effect = call.applied?.effect;
  // Only a card a person said yes to. No saved rule, reviewer or setting can stand for it.
  if (
    effect?.status !== "approved" ||
    !call.claimedEffect ||
    call.bypassApproval ||
    effect.kind !== call.name ||
    effect.runId !== ctx.runId ||
    effect.spaceId !== ctx.run.spaceId ||
    !isRecord(effect.request)
  )
    return;
  const { pilot, ...given } = effect.request;
  const work = PilotWorkSchema.safeParse(given);
  const plan = PilotPlanSchema.safeParse(pilot);
  if (work.success && plan.success) return { id: effect.id, work: work.data, plan: plan.data };
}

/**
 * Runs what one card allowed, then goes on with the job. The first card allows the job. A later
 * one allows its gesture, or one more site, and the job goes on only inside the ten minutes of the
 * first.
 */
export async function pilotWork(
  ctx: RunContext,
  call: ToolCall,
  { ask, look }: { ask: Ask; look: () => Promise<unknown> },
) {
  const approved = approvedPlan(ctx, call);
  if (!approved || !pilotWorkRun(ctx) || !ctx.deps.sandbox.pageBrowser)
    return call.finish(refusal("pilot_work_closed", PILOT_ENDINGS.closed));
  const { id, work, plan } = approved;
  const { prisma } = ctx.deps;
  const job = plan.job ?? id;
  let steps: PilotWorkStep[] = [];
  let outcome: PilotOutcome;
  let page: Awaited<ReturnType<typeof pilotPage>> | undefined;
  let expiresAt = 0;
  try {
    const refused = modelRefusal(ctx);
    if (refused) {
      await endPilotWork(prisma, [ctx.runId]);
      return await call.finish(refused);
    }
    const computer = await ctx.computer.get("tool", call.name);
    if (plan.computerId !== ctx.computer.stored.id || plan.boot !== ctx.context.pilotBoot)
      outcome = { ending: "closed" };
    else {
      // A person used the screen meanwhile: the bot looks before anything else.
      if (ctx.state.screen.turn.mustLook) await look();
      const task = { ctx, computer, id: job, work };
      page = await pilotPage(task);
      const { left } = await page.live();
      expiresAt = Date.now() + left;
      const { signal } = ctx.context;
      ctx.computer.checkpoint.markDirty();
      let changing = false;
      let again: PilotStep | undefined;
      if (plan.step) {
        const pressed = await pressApproved(
          page,
          plan.step,
          Math.min(plan.expiresAt, expiresAt),
          signal,
        );
        if (!pressed) {
          await page.note({ what: "changed", changed: true });
          changing = changedTwice((await page.live()).steps);
        } else if (pressed !== true) again = pressed;
      } else if (work.url && !plan.job) await openPilotPage(page, work.url, signal);
      if (again) outcome = { ask: again, expiresAt };
      else outcome = changing ? { ending: "changing" } : await workAlone(task, page);
    }
  } catch (error) {
    const ending = pilotEnding(error);
    const site = pilotElsewhere(error);
    if (!ending && !site) {
      // Stop, or a failure nobody foresaw: the effect stays claimed, so it is never repeated.
      await endPilotWork(prisma, [ctx.runId]);
      throw error;
    }
    outcome = site ? { site, expiresAt } : { ending: ending! };
  } finally {
    ctx.state.pageUrlUncertain = true;
    ctx.state.freefallTopLevelRefs?.clear();
    ctx.state.pageElementLabels?.clear();
    steps = await pilotWorkSteps(prisma, ctx.runId, job);
  }
  if (!("ending" in outcome)) {
    const { expiresAt } = outcome;
    const step = "ask" in outcome ? outcome.ask : undefined;
    // The yes to a step also opens the site it leads to. Any other site has a card of its own.
    const site = "site" in outcome ? outcome.site : step?.leads;
    // Closed before the card exists: once asked, only the answer to it can press anything.
    if (!(await call.persistEffectResult({ ok: true, completed: steps.length, note: PILOT_WAITS })))
      return call.finish(report("uncertain", steps));
    const pilot: PilotPlan = {
      computerId: plan.computerId,
      boot: plan.boot,
      expiresAt,
      job,
      ...(step && { step }),
      ...(site && site !== "null" && { site }),
    };
    const answer = await ask({ ...work, pilot });
    // No card went out, so nobody can allow what this job still needs.
    if (!ctx.state.approval.pausePending) await endPilotWork(prisma, [ctx.runId]);
    return answer;
  }
  const { ending, said } = outcome;
  const seen = page && (await finalPage(page, ctx.context.signal));
  await endPilotWork(prisma, [ctx.runId]);
  return call.finish({
    ...report(ending, steps),
    ...(said && { said }),
    ...(seen && { page: seen }),
  });
}

function report(ending: PilotEnding, steps: PilotWorkStep[]) {
  return {
    ok: ending === "done",
    ...(ending === "uncertain" && { uncertain: true, stopped: true }),
    ended: PILOT_ENDINGS[ending],
    done: steps.filter((step) => !step.changed).map((step) => step.what),
    next: PILOT_REPORT,
  };
}
