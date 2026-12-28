import { createHash } from "node:crypto";
import type { ComputerRef } from "@secondfire/adapter-kit";
import type { FreefallLogin, FreefallNavigation, FreefallPlan } from "@secondfire/contracts";
import {
  FreefallPlanSchema,
  FreefallProposalSchema,
  FreefallTargetSchema,
} from "@secondfire/contracts";
import {
  containsSecret,
  freefallOrigin,
  freefallStandingActionKind,
  freefallUserRun,
  isFreefallEnabled,
  isFreefallProposedAction,
  isRecord,
  SECONDFIRE_FREEFALL_EXPIRY_MS,
} from "@secondfire/core";
import { parseScreenLeaseId } from "@secondfire/core/node/screen-lease";
import { freefallAccess, freefallChannelThread, freefallStandingRun } from "@secondfire/db";
import type { z } from "zod";
import { getActiveTeachingSession } from "../../../bots/teaching-session.js";
import type { RunContext } from "../../assembly/run-context.js";
import { refusal } from "../../turn/tool-refusal.js";
import type { ToolCall } from "../run-tool-gate.js";
import type { ToolRequest } from "../run-tool-request.js";
import { modelRefusal } from "./lent-model.js";
import { loginExecution, loginFill, loginRefusal, planLogin } from "./login.js";
import { runScreen, screenPolicy } from "./screen.js";
import { ENGINE_STOPPED, ENGINE_UNCERTAIN, LOGIN_CHANGED } from "./secondfire-engine.prompt.js";

const { enrollment, privateComputer } = freefallAccess;

// Model JSON cannot supply this marker. Only the server gate may attach a plan.
export const trustedPlan = Symbol("freefallPlan");
export const navigationStep = Symbol("navigationStep");
export type EngineRequest = ToolRequest & {
  [trustedPlan]?: FreefallPlan;
  [navigationStep]?: FreefallNavigation;
};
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

/**
 * The bot's own screen as this run holds it now: private, running, with no person, lesson or
 * other work on it. Undefined when any of that no longer holds.
 */
export async function ownScreen(ctx: RunContext, computer: ComputerRef, routineId: string | null) {
  const { spaceId, userId, botId } = ctx.run;
  const { stored } = ctx.computer;
  if (
    !isFreefallEnabled() ||
    computer.botId !== stored.homeKey ||
    computer.kind !== "docker" ||
    ctx.context.spaceId !== spaceId ||
    ctx.context.userId !== userId ||
    ctx.context.botId !== botId ||
    ctx.context.runId !== ctx.runId ||
    !ctx.context.screenLeaseId ||
    ctx.computer.heldForTakeover ||
    ctx.state.screen.turn.mustLook ||
    stored.scope !== "dedicated" ||
    stored.homeKey !== botId ||
    ctx.computer.mode !== "dedicated" ||
    !ctx.source.ownerStartedRun ||
    ctx.source.messagingChannelRun ||
    !freefallUserRun(ctx.run.trigger, true, ctx.thread, ctx.source.channelId, routineId)
  )
    return;
  const lease = parseScreenLeaseId(ctx.context.screenLeaseId);
  if (lease.ownerId !== ctx.runId || lease.fence < 1) return;
  const db = ctx.deps.prisma;
  if (ctx.run.trigger === "routine" && !(await freefallStandingRun(db, ctx.run))) return;
  const [machine, run, teaching, channel] = await Promise.all([
    db.computer.findUnique({
      where: {
        ...privateComputer(ctx.run, stored.id),
        state: "running",
        controlLeaseId: null,
        controlUserId: { equals: null },
        OR: [{ controlBotId: null }, { controlBotId: botId }],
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
    getActiveTeachingSession(db, spaceId, botId, null),
    freefallChannelThread(db, ctx.thread.id),
  ]);
  if (
    !machine ||
    machine.controlHolder === "user" ||
    machine.maintenanceId ||
    !run ||
    teaching ||
    channel ||
    !machine.providerRef ||
    machine.homeKey !== computer.botId ||
    machine.providerRef !== computer.providerRef ||
    (ctx.state.screen.turn.controlFence !== undefined &&
      machine.controlFence !== ctx.state.screen.turn.controlFence)
  )
    return;
  return [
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
  ];
}

export async function binding(
  ctx: RunContext,
  computer: ComputerRef,
  target: Target,
  login?: FreefallLogin,
  currentEffect?: string,
) {
  const enrolled = enrollment(ctx.run);
  if (
    !enrolled ||
    enrolled.deviceId ||
    enrolled.site !== target.site ||
    enrolled.company !== target.company
  )
    return;
  const [screen, stopped] = await Promise.all([
    ownScreen(ctx, computer, login || enrolled.screen ? null : ctx.run.routineId),
    previousStop(ctx, currentEffect),
  ]);
  if (!screen || stopped) return;
  return createHash("sha256")
    .update(
      JSON.stringify([
        ...screen,
        target.site,
        target.company,
        ...(enrolled.navigation ? [enrolled.navigation] : []),
        ...(enrolled.screen ? [enrolled.screen] : []),
        ...(login
          ? [login.credentialId, login.savedAt, login.name, login.entry]
          : enrolled.screen
            ? []
            : [target.label, target.ref]),
      ]),
    )
    .digest("hex");
}

export async function prepareEngine(ctx: RunContext, request: EngineRequest) {
  const { name, args } = request;
  if (!isFreefallProposedAction(name, args)) return;
  const enrolled = enrollment(
    ctx.run,
    freefallOrigin(name === "browser_navigate" ? args.url : ctx.state.pageUrl),
  );
  const replay =
    name === "browser_act" && request.approvedEffectKey && request.nextApprovedTool === name;
  if (name === "browser_act" && "freefallEngine" in args) {
    const saved = FreefallPlanSchema.safeParse(args.freefallEngine);
    if (!replay || !saved.success || !enrolled || !isFreefallEnabled()) return refused();
    // Never regenerate a proposal on replay, even if the screen now offers a similar button.
    return { engine: saved.data };
  }
  if (enrolled === undefined) return;
  if (!enrolled || enrolled.deviceId || !isFreefallEnabled()) return refused();
  const navigation = request[navigationStep];
  if (Boolean(navigation) !== Boolean(enrolled.navigation)) return refused();
  if (
    navigation &&
    ((navigation.path ?? "/") !== enrolled.navigation?.path ||
      !navigation.sections.every(({ id, label }) =>
        enrolled.navigation?.sections.some(
          (section) => section.id === id && section.label === label,
        ),
      ))
  )
    return refused();
  if (enrolled.screen && name !== "browser_act") return refused();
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
  const fill = loginFill(args);
  const ref = fill ? "login" : singleButton(args);
  if (
    enrolled.screen &&
    (fill
      ? fill.name !== enrolled.screen.readOnlyLogin.name
      : !ref ||
        enrolled.screen.titles[Number(ref.slice(1)) - 1] !== ctx.state.pageElementLabels?.get(ref))
  )
    return refused();
  if (
    !ref ||
    (!fill &&
      (!ctx.state.freefallTopLevelRefs?.has(ref) ||
        ctx.state.pageUrlUncertain ||
        freefallOrigin(ctx.state.pageUrl) !== enrolled.site)) ||
    containsSecret(args, ctx.secrets)
  )
    return refused();
  // Say so before asking anyone to approve work this model cannot do.
  const unusable = enrolled.screen && !fill && modelRefusal(ctx);
  if (unusable) return { refusal: unusable };
  const parsed = FreefallTargetSchema.safeParse({
    site: enrolled.site,
    company: enrolled.company,
    label: fill ? "Login" : ctx.state.pageElementLabels?.get(ref),
    ref,
  });
  if (!parsed.success || containsSecret(parsed.data, ctx.secrets)) return refused();
  const target = parsed.data;
  try {
    const computer = await ctx.computer.get("tool", name);
    if (navigation && (fill || request.purchase || request.cardUse || request.loginUse))
      return refused();
    let login: FreefallLogin | undefined;
    if (fill) {
      // The first binding precedes the vault lookup and has no login plan yet.
      if (ctx.run.trigger === "routine") return refused();
      const current =
        !ctx.state.pageUrlUncertain && freefallOrigin(ctx.state.pageUrl) === target.site
          ? ctx.state.pageUrl
          : undefined;
      const entry = URL.parse(fill.site ?? current ?? target.site);
      if (
        entry?.protocol !== "https:" ||
        entry.origin !== target.site ||
        entry.href !== entry.origin + entry.pathname ||
        request.purchase ||
        request.cardUse
      )
        return refused();
      if (!(await binding(ctx, computer, target))) return refused();
      login = await planLogin(
        ctx,
        target.site,
        fill.name,
        entry.href,
        enrolled.screen?.readOnlyLogin,
      );
      if (!login) {
        const error = await loginRefusal(ctx, target.site, fill.name);
        return { refusal: refusal(error.code, error.message) };
      }
      if (containsSecret([login.title, login.entry], ctx.secrets)) return refused();
    }
    const scope = await binding(ctx, computer, target, login);
    if (!scope) return refused();
    const screen =
      enrolled.screen && !login
        ? await screenPolicy(ctx, target.site, enrolled.screen, scope)
        : undefined;
    const started = Date.now();
    ctx.context.signal.throwIfAborted();
    const response = await ctx.deps.sandbox.pageBrowser(
      computer,
      {
        command: "freefall",
        permission: "preview",
        ...(navigation && { navigation }),
        ...(screen && { screen }),
        ...target,
        ...(login && { login: { entry: login.entry, session: scope } }),
      },
      ctx.context,
    );
    const proposed = FreefallProposalSchema.safeParse(response.proposal);
    if (
      !response.ok ||
      response.error ||
      response.uncertain ||
      !proposed.success ||
      containsSecret([proposed.data.record, proposed.data.path, proposed.data.button], ctx.secrets)
    )
      return refused();
    const expiresAt =
      started +
      (!login && !screen && proposed.data.verdict === "confirm"
        ? 60_000
        : SECONDFIRE_FREEFALL_EXPIRY_MS);
    const engine = FreefallPlanSchema.parse({
      ...target,
      ...proposed.data,
      expiresAt,
      binding: scope,
      ...(navigation && { navigation }),
      ...(screen && { screen }),
      computerId: ctx.computer.stored.id,
      ...(login && { login }),
    });
    return { engine };
  } catch {
    ctx.context.signal.throwIfAborted();
    return refused();
  }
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
  const parsed = FreefallPlanSchema.safeParse(saved?.freefallEngine);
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
  const {
    site,
    company,
    label,
    ref,
    computerId,
    binding: scope,
    login,
    navigation,
    screen,
    ...proposal
  } = plan;
  const target = { site, company, label, ref };
  const current = enrollment(ctx.run);
  if (!current || Boolean(current.navigation) !== Boolean(navigation)) return stopped();
  if (
    current.screen ? (login ? login.name !== current.screen.readOnlyLogin.name : !screen) : screen
  )
    return stopped();
  const fill = loginFill(call.args);
  const once = effect.status === "approved" && call.claimedEffect;
  if (
    site !== saved?.freefallSite ||
    computerId !== ctx.computer.stored.id ||
    (login
      ? !fill ||
        fill.name !== login.name ||
        (fill.site !== undefined && URL.parse(fill.site)?.href !== login.entry)
      : ref !== singleButton(call.args)) ||
    proposal.expiresAt <= Date.now() ||
    (!once && (proposal.verdict === "confirm" || effect.status !== "intended"))
  )
    return stopped();
  if (!call.claimedEffect) {
    const prior = await call.claimOrReturn("intended");
    if (prior !== undefined) return prior;
  }
  let dispatched = false;
  let recordUse: (() => Promise<void>) | undefined;
  try {
    if (!call.claimedEffect || scope !== (await binding(ctx, computer, target, login, effect.id)))
      return stopped();
    if (screen && current.screen) {
      if (!once) return stopped();
      const settings = current.screen;
      const check = async () =>
        scope === (await binding(ctx, computer, target, undefined, effect.id)) &&
        screen.session === (await screenPolicy(ctx, site, settings, scope)).session;
      if (!(await check())) return stopped();
      dispatched = true;
      return await runScreen(ctx, computer, plan, screen, check);
    }
    const execution = login && once ? await loginExecution(ctx, plan, login) : undefined;
    if (login && !execution)
      return { ...stopped(), error: (await loginRefusal(ctx, site, login.name)).message };
    if (execution?.recordUse && scope !== (await binding(ctx, computer, target, login, effect.id)))
      return stopped();
    if (!once) proposal.expiresAt = Math.min(proposal.expiresAt, await grantDeadline());
    ctx.context.signal.throwIfAborted();
    if (Date.now() >= proposal.expiresAt) return stopped();
    let arm: FreefallPlan["screen"];
    if (execution && current.screen && login) {
      // Use the same computer/run scope as the subsequent destination request.
      const common = await binding(ctx, computer, target, undefined, effect.id);
      if (!common) return stopped();
      arm = await screenPolicy(ctx, site, current.screen, common, login);
    }
    ctx.context.signal.throwIfAborted();
    if (Date.now() >= proposal.expiresAt) return stopped();
    recordUse = execution?.recordUse;
    dispatched = true;
    const result = await ctx.deps.sandbox.pageBrowser(
      computer,
      {
        command: "freefall",
        permission: once ? "once" : "grant",
        ...target,
        proposal,
        ...(navigation && { navigation }),
        ...(execution && { login: { ...execution.command, ...(arm && { screen: arm }) } }),
      },
      ctx.context,
    );
    if (
      login &&
      result.error === "freefall_login_changed" &&
      !result.ok &&
      result.uncertain === false &&
      result.completed === 0
    ) {
      recordUse = undefined;
      return { ok: false, completed: 0, error: LOGIN_CHANGED, newConfirmationRequired: true };
    }
    if (
      !result.ok ||
      result.verified !== true ||
      result.completed !== 1 ||
      result.uncertain ||
      result.error
    )
      return stopped(true);
    if (execution) return { ok: true, completed: 1, verified: true };
    return { ok: true, completed: 1, verified: true, record: plan.record };
  } catch {
    return stopped(dispatched);
  } finally {
    ctx.state.pageUrlUncertain = true;
    ctx.state.freefallTopLevelRefs?.clear();
    ctx.state.pageElementLabels?.clear();
    await recordUse?.();
  }
}
