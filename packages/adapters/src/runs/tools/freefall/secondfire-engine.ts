import { createHash } from "node:crypto";
import type { ComputerRef } from "@rakazo/adapter-kit";
import { FreefallProposalSchema, FreefallTargetSchema } from "@rakazo/contracts";
import {
  containsSecret,
  freefallOrigin,
  freefallStandingActionKind,
  freefallUserRun,
  isFreefallEnabled,
  isFreefallProposedAction,
  isRecord,
  SECONDFIRE_FREEFALL_EXPIRY_MS,
} from "@rakazo/core";
import { parseScreenLeaseId } from "@rakazo/core/node/screen-lease";
import { computerServesBot, freefallChannelThread } from "@rakazo/db";
import { z } from "zod";
import { getActiveTeachingSession } from "../../../bots/teaching-session.js";
import type { RunContext } from "../../assembly/run-context.js";
import { refusal } from "../../turn/tool-refusal.js";
import type { ToolCall } from "../run-tool-gate.js";
import type { ToolRequest } from "../run-tool-request.js";
import { enrollment } from "./enrollment.js";
import { ENGINE_STOPPED, ENGINE_UNCERTAIN } from "./secondfire-engine.prompt.js";

export const EnginePlanSchema = FreefallTargetSchema.extend({
  ...FreefallProposalSchema.shape,
  expiresAt: z.number().int().positive(),
  computerId: z.string().min(1),
  binding: z.string().regex(/^[0-9a-f]{64}$/),
});
export type EnginePlan = z.infer<typeof EnginePlanSchema>;
type Target = z.infer<typeof FreefallTargetSchema>;

function refused() {
  return { refusal: refusal("freefall_stopped", ENGINE_STOPPED) };
}

function singleButton(args: Record<string, unknown>) {
  if (freefallStandingActionKind("browser_act", args) !== "browser_act") return;
  const step = Array.isArray(args.actions) ? args.actions[0] : undefined;
  if (!isRecord(step) || Object.keys(step).some((key) => key !== "ref" && key !== "kind")) return;
  return typeof step.ref === "string" ? step.ref : undefined;
}

// A new snapshot can produce a new effect key. An interrupted or refused gesture must
// still stop the entire managed run, including after a worker restart.
function previousStop(ctx: RunContext, currentEffect?: string) {
  return ctx.deps.prisma.externalEffect.findFirst({
    where: {
      runId: ctx.runId,
      spaceId: ctx.run.spaceId,
      kind: { in: ["browser_act", "browser_navigate"] },
      ...(currentEffect && { id: { not: currentEffect } }),
      OR: [
        { status: { in: ["denied", "executing", "uncertain"] } },
        { result: { path: ["freefallStopped"], equals: true } },
        { result: { path: ["uncertain"], equals: true } },
      ],
    },
    select: { id: true },
  });
}

async function binding(
  ctx: RunContext,
  computer: ComputerRef,
  target: Target,
  currentEffect?: string,
) {
  const { spaceId, userId, botId } = ctx.run;
  const { stored } = ctx.computer;
  const enrolled = enrollment(ctx.run);
  if (
    !enrolled ||
    enrolled.deviceId ||
    !isFreefallEnabled() ||
    enrolled.site !== target.site ||
    enrolled.company !== target.company ||
    computer.botId !== stored.homeKey ||
    computer.kind !== "docker" ||
    ctx.context.spaceId !== spaceId ||
    ctx.context.userId !== userId ||
    ctx.context.botId !== botId ||
    ctx.context.runId !== ctx.runId ||
    !ctx.context.screenLeaseId ||
    ctx.computer.heldForTakeover ||
    ctx.state.screen.turn.mustLook ||
    (stored.scope === "member" && stored.userId !== userId) ||
    !ctx.source.ownerStartedRun ||
    !freefallUserRun(ctx.run.trigger, true, ctx.thread, ctx.source.channelId)
  )
    return;
  const lease = parseScreenLeaseId(ctx.context.screenLeaseId);
  if (lease.ownerId !== ctx.runId || lease.fence < 1) return;
  const db = ctx.deps.prisma;
  const [machine, run, teaching, channel, stopped] = await Promise.all([
    db.computer.findUnique({
      where: {
        id: stored.id,
        spaceId,
        state: "running",
        kind: "docker",
        scope: stored.scope,
        ...(stored.scope === "member" && { userId }),
        controlLeaseId: null,
        controlUserId: { equals: null },
        OR: [{ controlBotId: null }, { controlBotId: botId }],
        AND: [computerServesBot(botId, { computerSwitching: false })],
        executionLeases: {
          some: { runId: ctx.runId, botId, fence: lease.fence, expiresAt: { gt: new Date() } },
        },
      },
      select: {
        controlHolder: true,
        controlFence: true,
        screenGeneration: true,
        maintenanceId: true,
        providerRef: true,
        homeKey: true,
      },
    }),
    db.run.findFirst({
      where: {
        id: ctx.runId,
        spaceId,
        userId,
        botId,
        threadId: ctx.thread.id,
        status: "running",
        leaseOwner: ctx.workerId,
        leaseFence: ctx.fence,
        leaseExpiresAt: { gt: new Date() },
      },
      select: { id: true },
    }),
    getActiveTeachingSession(db, spaceId, botId, stored.scope === "member" ? userId : null),
    freefallChannelThread(db, ctx.thread.id),
    previousStop(ctx, currentEffect),
  ]);
  if (
    !machine ||
    machine.controlHolder === "user" ||
    machine.maintenanceId ||
    !run ||
    teaching ||
    channel ||
    stopped ||
    !machine.providerRef ||
    machine.homeKey !== computer.botId ||
    machine.providerRef !== computer.providerRef ||
    (ctx.state.screen.turn.controlFence !== undefined &&
      machine.controlFence !== ctx.state.screen.turn.controlFence)
  )
    return;
  return createHash("sha256")
    .update(
      JSON.stringify([
        spaceId,
        userId,
        botId,
        ctx.runId,
        ctx.thread.id,
        stored.id,
        machine.homeKey,
        computer.id,
        computer.providerRef,
        machine.controlFence,
        machine.screenGeneration,
        target.site,
        target.company,
        target.label,
        target.ref,
      ]),
    )
    .digest("hex");
}

export async function prepareEngine(ctx: RunContext, request: ToolRequest) {
  const { name, args } = request;
  if (!isFreefallProposedAction(name, args)) return;
  const enrolled = enrollment(
    ctx.run,
    freefallOrigin(name === "browser_navigate" ? args.url : ctx.state.pageUrl),
  );
  const replay =
    name === "browser_act" && request.approvedEffectKey && request.nextApprovedTool === name;
  if (name === "browser_act" && "freefallEngine" in args) {
    const saved = EnginePlanSchema.safeParse(args.freefallEngine);
    if (!replay || !saved.success || !enrolled || !isFreefallEnabled()) return refused();
    // Never regenerate a proposal on replay, even if the screen now offers a similar button.
    return { engine: saved.data };
  }
  if (enrolled === undefined) return;
  if (!enrolled || enrolled.deviceId || !isFreefallEnabled()) return refused();
  if (name === "browser_navigate" && freefallOrigin(args.url) === enrolled.site) {
    const stopped = await previousStop(ctx);
    return stopped ? refused() : undefined;
  }
  if (
    name !== "browser_act" ||
    replay ||
    ctx.computer.kind !== "docker" ||
    !ctx.deps.sandbox.pageBrowser
  )
    return refused();
  const ref = singleButton(args);
  if (
    !ref ||
    !ctx.state.freefallTopLevelRefs?.has(ref) ||
    ctx.state.pageUrlUncertain ||
    freefallOrigin(ctx.state.pageUrl) !== enrolled.site ||
    containsSecret(args, ctx.secrets)
  )
    return refused();
  const parsed = FreefallTargetSchema.safeParse({
    site: enrolled.site,
    company: enrolled.company,
    label: ctx.state.pageElementLabels?.get(ref),
    ref,
  });
  if (!parsed.success || containsSecret(parsed.data, ctx.secrets)) return refused();
  const target = parsed.data;
  try {
    const computer = await ctx.computer.get("tool", name);
    const scope = await binding(ctx, computer, target);
    if (!scope) return refused();
    const started = Date.now();
    ctx.context.signal.throwIfAborted();
    const response = await ctx.deps.sandbox.pageBrowser(
      computer,
      { command: "freefall", permission: "preview", ...target },
      ctx.context,
    );
    const proposed = FreefallProposalSchema.safeParse(response.proposal);
    if (
      !response.ok ||
      response.error ||
      response.uncertain ||
      !proposed.success ||
      containsSecret(proposed.data.record, ctx.secrets)
    )
      return refused();
    const expiresAt =
      started + (proposed.data.verdict === "confirm" ? 60_000 : SECONDFIRE_FREEFALL_EXPIRY_MS);
    return {
      engine: {
        ...target,
        ...proposed.data,
        expiresAt,
        binding: scope,
        computerId: ctx.computer.stored.id,
      },
    };
  } catch {
    ctx.context.signal.throwIfAborted();
    return refused();
  }
}

export function engineDetail(plan: EnginePlan) {
  return [plan.company, `Documento ${plan.record}`, plan.site, `Pulsante «${plan.label}»`].join(
    "\n",
  );
}

export function stopped(uncertain = false) {
  return {
    ok: false,
    completed: 0,
    freefallStopped: true,
    stopped: true,
    uncertain,
    error: uncertain ? ENGINE_UNCERTAIN : ENGINE_STOPPED,
  };
}

export async function executeEngine(
  ctx: RunContext,
  call: ToolCall,
  computer: ComputerRef,
  grantDeadline: () => Promise<number>,
) {
  if (call.name !== "browser_act") return;
  const effect = call.applied?.effect;
  const saved = isRecord(effect?.request) ? effect.request : undefined;
  if (
    !saved?.freefallEngine &&
    enrollment(ctx.run) === undefined &&
    !("freefallEngine" in call.args)
  )
    return;
  const parsed = EnginePlanSchema.safeParse(saved?.freefallEngine);
  if (
    !parsed.success ||
    !effect ||
    !ctx.deps.sandbox.pageBrowser ||
    effect.runId !== ctx.runId ||
    effect.spaceId !== ctx.run.spaceId ||
    effect.kind !== call.name ||
    call.spend
  )
    return stopped();
  const plan = parsed.data;
  const { site, company, label, ref, computerId, binding: scope, ...proposal } = plan;
  const target = { site, company, label, ref };
  const once = call.claimedFrom === "approved" && call.claimedEffect;
  if (
    site !== saved?.freefallSite ||
    computerId !== ctx.computer.stored.id ||
    ref !== singleButton(call.args) ||
    proposal.expiresAt <= Date.now() ||
    (!once &&
      (proposal.verdict === "confirm" ||
        (effect.status !== "intended" && call.claimedFrom !== "intended")))
  )
    return stopped();
  if (!call.claimedEffect) {
    const prior = await call.claimOrReturn("intended");
    if (prior !== undefined) return prior;
  }
  let dispatched = false;
  try {
    if (!call.claimedEffect || scope !== (await binding(ctx, computer, target, effect.id)))
      return stopped();
    if (!once) proposal.expiresAt = Math.min(proposal.expiresAt, await grantDeadline());
    ctx.context.signal.throwIfAborted();
    if (Date.now() >= proposal.expiresAt) return stopped();
    dispatched = true;
    const result = await ctx.deps.sandbox.pageBrowser(
      computer,
      { command: "freefall", permission: once ? "once" : "grant", ...target, proposal },
      ctx.context,
    );
    if (
      !result.ok ||
      result.verified !== true ||
      result.completed !== 1 ||
      result.uncertain ||
      result.error
    )
      return stopped(true);
    return { ok: true, completed: 1, verified: true, record: plan.record };
  } catch {
    return stopped(dispatched);
  } finally {
    ctx.state.pageUrlUncertain = true;
    ctx.state.freefallTopLevelRefs?.clear();
    ctx.state.pageElementLabels?.clear();
  }
}
