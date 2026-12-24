import type { PilotPlan, PilotWork } from "@rakazo/contracts";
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
  openPilotPage,
  pilotEnding,
  pilotPage,
  pressApproved,
  workAlone,
} from "./pilot-session.js";
import type { PilotEnding } from "./pilot-work.prompt.js";
import {
  PILOT_ARGUMENTS,
  PILOT_ENDINGS,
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
  const pilot: PilotPlan = {
    computerId: ctx.computer.stored.id,
    boot,
    expiresAt: Date.now() + SECONDFIRE_FREEFALL_EXPIRY_MS,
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
 * one allows its gesture, and the job goes on only inside the ten minutes of the first.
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
      const page = await pilotPage(task);
      const { left } = await page.live();
      const { signal } = ctx.context;
      ctx.computer.checkpoint.markDirty();
      let changing = false;
      if (plan.step) {
        const until = Math.min(plan.expiresAt, Date.now() + left);
        if (!(await pressApproved(page, plan.step, until, signal))) {
          await page.note({ what: "changed", changed: true });
          changing = changedTwice((await page.live()).steps);
        }
      } else if (work.url) await openPilotPage(page, work.url, signal);
      outcome = changing ? { ending: "changing" } : await workAlone(task, page);
    }
  } catch (error) {
    const ending = pilotEnding(error);
    if (!ending) {
      // Stop, or a failure nobody foresaw: the effect stays claimed, so it is never repeated.
      await endPilotWork(prisma, [ctx.runId]);
      throw error;
    }
    outcome = { ending };
  } finally {
    ctx.state.pageUrlUncertain = true;
    ctx.state.freefallTopLevelRefs?.clear();
    ctx.state.pageElementLabels?.clear();
    steps = await pilotWorkSteps(prisma, ctx.runId, job);
  }
  if ("ask" in outcome) {
    const { ask: step, expiresAt } = outcome;
    // Closed before the card exists: once asked, only the answer to it can press anything.
    if (!(await call.persistEffectResult({ ok: true, completed: steps.length, note: PILOT_WAITS })))
      return call.finish(report("uncertain", steps));
    const pilot: PilotPlan = { computerId: plan.computerId, boot: plan.boot, expiresAt, step, job };
    const answer = await ask({ ...work, pilot });
    // No card went out, so nobody can allow what this job still needs.
    if (!ctx.state.approval.pausePending) await endPilotWork(prisma, [ctx.runId]);
    return answer;
  }
  await endPilotWork(prisma, [ctx.runId]);
  const { ending, said } = outcome;
  const page = ending === "closed" ? undefined : pageOf(await look());
  return call.finish({ ...report(ending, steps), ...(said && { said }), ...(page && { page }) });
}

/** What browser_snapshot read, without the envelope a tool's answer has. */
function pageOf(result: unknown) {
  const view = isRecord(result) && isRecord(result.details) ? result.details : result;
  if (!isRecord(view)) return;
  const { url, title, tree, loading, error } = view;
  return { url, title, tree, loading, error };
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
