import {
  FREEFALL_DESKTOP_APP,
  FreefallDesktopReply,
  FreefallDesktopRequest,
  freefallDesktopTarget,
} from "@secondfire/contracts";
import { containsSecret, freefallUserRun, isFreefallEnabled, isRecord } from "@secondfire/core";
import { freefallAccess, freefallChannelThread } from "@secondfire/db";
import {
  hasScreenControl,
  USER_COMPUTER_ACT_TOOL,
  USER_COMPUTER_OBSERVE_TOOL,
  USER_COMPUTER_TOOLS,
  userComputerAppName,
} from "../../../computers/host/user-computer-tools.js";
import type {
  UserComputerSummary,
  UserDevice,
  UserDeviceGateway,
} from "../../../computers/host/user-device-protocol.js";
import type { RunContext } from "../../assembly/run-context.js";
import type { ToolCall } from "../run-tool-gate.js";
import { privateRun } from "./computer-access.js";
import { ENGINE_STOPPED, ENGINE_UNCERTAIN } from "./secondfire-engine.prompt.js";

const { enrollment, reservedDevice } = freefallAccess;

type DesktopOwner = Pick<RunContext["run"], "spaceId" | "userId" | "botId">;

function hasPersonalScreen(owner: DesktopOwner, device: { deviceId: string; platform?: string }) {
  const target = enrollment(owner);
  if (!target || !device.platform) return false;
  return Boolean(
    target.deviceId &&
      target.deviceId === device.deviceId &&
      isFreefallEnabled() &&
      ["linux", "darwin", "win32"].includes(device.platform),
  );
}

// Filter the original capability calculation, including its connection flag.
// A managed Linux window uses the dedicated protocol, never the native driver.
export async function pairings(owner: DesktopOwner, devices: Promise<UserComputerSummary[]>) {
  const computers = await devices;
  const target = enrollment(owner);
  if (target === undefined) return computers.filter((device) => !reservedDevice(device.deviceId));
  const visible = computers.filter((device) => hasPersonalScreen(owner, device));
  if (visible.length)
    return visible.map((device) => ({ ...device, screenOnly: true, managed: true }));
}

export function pairedScreen(device: UserComputerSummary & { managed?: boolean }) {
  return device.managed || hasScreenControl(device.platform);
}

export async function permitsDevice(ctx: RunContext, owner: string, device: UserDevice) {
  if (enrollment(ctx.run) === undefined) return !reservedDevice(device.deviceId);
  return owner === ctx.run.userId && hasPersonalScreen(ctx.run, device) && (await privateRun(ctx));
}

export function managedCall(
  ctx: RunContext,
  name: string,
  args: Record<string, unknown>,
  device: UserDevice,
) {
  return personalRequest(ctx, name, args) && hasPersonalScreen(ctx.run, device);
}

export { reservedDevice };

export async function personalComputers(
  ctx: RunContext,
  devices: UserDeviceGateway,
  owner: string,
) {
  const target = enrollment(ctx.run);
  if (target === undefined) return;
  if (target === false || !target.deviceId) return [];
  const request = personalRequest(ctx, USER_COMPUTER_OBSERVE_TOOL, {
    app: FREEFALL_DESKTOP_APP,
    computerId: target.deviceId,
  });
  if (!request || !(await privateRun(ctx))) return [];
  return (await devices.list(owner))
    .filter((device) => device.connected && hasPersonalScreen(ctx.run, device))
    .map((device) => ({
      computerId: device.deviceId,
      platform: device.platform,
      app: FREEFALL_DESKTOP_APP,
      company: request.company,
      site: request.site,
      tools: [USER_COMPUTER_OBSERVE_TOOL, USER_COMPUTER_ACT_TOOL],
    }));
}

// The managed device has no raw fallback, even if the device disconnects or an older
// client does not understand screenFreefall. A different approach requires a new run.
export function personalRequest(ctx: RunContext, name: string, args: Record<string, unknown>) {
  if (!USER_COMPUTER_TOOLS.has(name)) return;
  const target = enrollment(ctx.run);
  const demo = userComputerAppName(args.app).toLowerCase() === FREEFALL_DESKTOP_APP.toLowerCase();
  if (target === undefined && !demo) return;
  const { spaceId, userId, botId } = ctx.run;
  if (
    target === false ||
    !target?.deviceId ||
    !isFreefallEnabled() ||
    args.app !== FREEFALL_DESKTOP_APP ||
    target.deviceId !== args.computerId ||
    ctx.source.userComputerOwner !== userId ||
    !ctx.source.ownerStartedRun ||
    !freefallUserRun(ctx.run.trigger, true, ctx.thread, ctx.source.channelId) ||
    ctx.context.userId !== userId ||
    ctx.context.spaceId !== spaceId ||
    ctx.context.botId !== botId ||
    ctx.context.runId !== ctx.runId ||
    ctx.bot.id !== botId ||
    containsSecret(args, ctx.secrets)
  )
    return false;
  const guide = name === USER_COMPUTER_OBSERVE_TOOL;
  if (guide) {
    if (args.query || args.actions) return false;
  } else {
    const step = Array.isArray(args.actions) && args.actions.length === 1 && args.actions[0];
    if (
      name !== USER_COMPUTER_ACT_TOOL ||
      !isRecord(step) ||
      step.kind !== "click" ||
      step.element !== 1 ||
      Object.keys(step).length !== 2
    )
      return false;
  }
  const parsed = FreefallDesktopRequest.safeParse({
    method: "screenFreefall",
    intent: guide ? "guide" : "open",
    botId,
    botName: ctx.bot.name,
    spaceId,
    userId,
    runId: ctx.runId,
    deviceId: target.deviceId,
    site: target.site,
    company: target.company,
  });
  return parsed.success && !containsSecret(parsed.data, ctx.secrets) ? parsed.data : false;
}

export async function runPersonal(
  ctx: RunContext,
  call: ToolCall,
  connected: { owner: string; device: UserDevice; devices: UserDeviceGateway },
  request: FreefallDesktopRequest | false,
) {
  const stop = (uncertain = false) =>
    call.finish({
      completed: 0,
      freefallStopped: true,
      stopped: true,
      uncertain,
      error: uncertain ? ENGINE_UNCERTAIN : ENGINE_STOPPED,
    });
  const effect = call.applied?.effect;
  if (
    !request ||
    !effect ||
    effect.runId !== ctx.runId ||
    effect.spaceId !== request.spaceId ||
    effect.kind !== call.name ||
    connected.owner !== request.userId ||
    !hasPersonalScreen(ctx.run, connected.device) ||
    !(await privateRun(ctx)) ||
    connected.device.deviceId !== request.deviceId
  )
    return stop();
  if (!call.claimedEffect) {
    const prior = await call.claimOrReturn("intended");
    if (prior !== undefined) return prior;
  }
  if (!call.claimedEffect) return stop();
  const { prisma } = ctx.deps;
  const [active, channel, previous] = await Promise.all([
    prisma.run.findFirst({
      where: {
        id: ctx.runId,
        spaceId: request.spaceId,
        userId: request.userId,
        botId: request.botId,
        threadId: ctx.thread.id,
        status: "running",
        leaseOwner: ctx.workerId,
        leaseFence: ctx.fence,
        leaseExpiresAt: { gt: new Date() },
      },
      select: { id: true },
    }),
    freefallChannelThread(prisma, ctx.thread.id),
    prisma.externalEffect.findFirst({
      where: {
        runId: ctx.runId,
        spaceId: request.spaceId,
        id: { not: effect.id },
        kind: { in: [USER_COMPUTER_ACT_TOOL, USER_COMPUTER_OBSERVE_TOOL] },
        OR: [
          { status: { in: ["denied", "executing", "uncertain"] } },
          { result: { path: ["freefallStopped"], equals: true } },
          { kind: USER_COMPUTER_ACT_TOOL, status: "completed" },
        ],
      },
      select: { id: true },
    }),
  ]);
  // The confirmation must come from the Pilot activation that is still on.
  if (
    !active ||
    channel ||
    previous ||
    !(await freefallAccess.pilotConfirmationValid(prisma, request, effect))
  )
    return stop();
  const { signal } = ctx.context;
  signal.throwIfAborted();
  try {
    let reply: FreefallDesktopReply | undefined;
    for await (const value of connected.devices.request<unknown>(
      request.userId,
      request,
      signal,
      request.deviceId,
    )) {
      if (reply) return stop(request.intent === "open");
      reply = FreefallDesktopReply.parse(value);
    }
    const target = freefallDesktopTarget(request.company);
    if (reply?.status === "stopped") return stop();
    if (reply?.status === "guided" && request.intent === "guide") {
      return call.finish({
        app: FREEFALL_DESKTOP_APP,
        site: request.site,
        company: request.company,
        record: target.record,
        tree: `[1] button "${target.label}"`,
        completed: 0,
      });
    }
    if (reply?.status === "verified" && request.intent === "open")
      return call.finish({ completed: 1, verified: true, record: target.record });
    return stop(request.intent === "open");
  } catch {
    signal.throwIfAborted();
    return stop(request.intent === "open");
  }
}
