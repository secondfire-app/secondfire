import { randomUUID } from "node:crypto";
import { ORPCError } from "@orpc/server";
import type {
  AdapterContext,
  ComputerRef,
  SandboxKindCapabilities,
  SandboxProvider,
} from "@secondfire/adapter-kit";
import type { Actor, ComputerState } from "@secondfire/contracts";
import {
  ClientError,
  CONFIRMED_COMMAND_LEASE_PREFIX,
  deadlineSignal,
  isSecondfirePilot,
  readSecondfireEnv,
  withAbort,
} from "@secondfire/core";
import { bestEffort } from "@secondfire/logging";

export { CONFIRMED_COMMAND_LEASE_PREFIX };
export const CONFIRMED_COMPUTER_COMMANDS = ["scroll_down"] as const;
export type ConfirmedComputerCommand = (typeof CONFIRMED_COMPUTER_COMMANDS)[number];
export type ConfirmedCommandStatus = "completed" | "stopped" | "cancelled";
export type ConfirmedCommandAuditStatus = ConfirmedCommandStatus | "failed";

/** Number of single-tick scroll steps so Stop can interrupt between steps. */
export const CONFIRMED_SCROLL_STEPS = 3;

/** Per-step deadline so a hung supervisor never holds the computer indefinitely. */
export const CONFIRMED_COMMAND_STEP_TIMEOUT_MS = 30_000;

/** Short-lived exclusive claim TTL, renewed while the command is still running. */
const CONFIRMED_COMMAND_LEASE_MS = 15_000;
const CONFIRMED_COMMAND_RENEW_MS = 5_000;

export function commandPreviewEnabled(env: NodeJS.ProcessEnv = process.env): boolean {
  return isSecondfirePilot(env) && readSecondfireEnv("COMPUTER_LAB", env) === "1";
}

/**
 * Provider-neutral availability for Secondfire team and private remote computers.
 * Excludes the user's own machine (no remote screen) and unavailable providers.
 */
export function commandPreviewAvailable(
  computer: { id?: string | null } | null | undefined,
  state: ComputerState,
  capabilities: Pick<SandboxKindCapabilities, "runsOnUserMachine" | "unavailable">,
  env: NodeJS.ProcessEnv = process.env,
): boolean {
  return Boolean(
    computer?.id &&
      state === "running" &&
      !capabilities.runsOnUserMachine &&
      !capabilities.unavailable &&
      commandPreviewEnabled(env),
  );
}

export interface ConfirmedCommandComputer {
  id: string;
  homeKey: string;
  kind: string;
  state: string;
  scope: string;
  providerRef: string | null;
  maintenanceId: string | null;
  userId: string;
  memberBotId: string | null;
  controlHolder: string;
  controlBotId: string | null;
  controlUserId: string | null;
  controlLeaseId: string | null;
  controlLeaseExpiresAt: Date | null;
}

export interface ConfirmedCommandDeps {
  env?: NodeJS.ProcessEnv;
  stepTimeoutMs?: number;
  getBot: (
    actor: Actor,
    botId: string,
  ) => Promise<{
    id: string;
    name: string;
    thread?: { id: string } | null;
    computer: ConfirmedCommandComputer | null;
  }>;
  expireStaleControl: (computer: ConfirmedCommandComputer | null) => Promise<boolean>;
  assertNotAnotherPersonsControl: (computer: ConfirmedCommandComputer, actor: Actor) => void;
  resolveWork: (input: {
    computer: ConfirmedCommandComputer;
    botId: string;
    botName: string;
  }) => Promise<{ busyBotName: string | null; takeoverRequested: boolean }>;
  capabilitiesOf: (
    kind: string,
  ) => Pick<SandboxKindCapabilities, "runsOnUserMachine" | "unavailable">;
  claimControl: (input: {
    computerId: string;
    botId: string;
    userId: string;
    leaseId: string;
    expiresAt: Date;
  }) => Promise<boolean>;
  renewClaim: (computerId: string, leaseId: string, expiresAt: Date) => Promise<boolean>;
  releaseClaim: (computerId: string, leaseId: string) => Promise<void>;
  wakeableRef: (computer: ConfirmedCommandComputer) => Promise<ComputerRef>;
  sandbox: Pick<SandboxProvider, "act">;
  actionContext: (actor: Actor, botId: string, signal: AbortSignal) => AdapterContext;
  recordAudit?: (input: {
    spaceId: string;
    threadId: string;
    botId: string;
    computerId: string;
    command: ConfirmedComputerCommand;
    userId: string;
    status: ConfirmedCommandAuditStatus;
    completedSteps: number;
  }) => Promise<void>;
  touchComputer: (computerId: string) => Promise<void>;
  scheduleSleep: (computerId: string) => void;
}

/**
 * Executes one bounded, explicitly confirmed command on a running remote team or private computer.
 * Runs in single-tick steps with a per-step deadline, aborts on deadline or claim loss, lets an
 * in-flight tick settle under the claim on Stop before releasing, and audits the real outcome.
 */
export async function executeConfirmedComputerCommand(
  deps: ConfirmedCommandDeps,
  actor: Actor,
  input: { botId: string; command: ConfirmedComputerCommand },
  signal?: AbortSignal,
): Promise<{ status: ConfirmedCommandStatus }> {
  if (!commandPreviewEnabled(deps.env ?? process.env)) {
    throw new ORPCError("NOT_FOUND");
  }
  let bot = await deps.getBot(actor, input.botId);
  if (await deps.expireStaleControl(bot.computer)) {
    bot = await deps.getBot(actor, input.botId);
  }
  const computer = bot.computer;
  let completedSteps = 0;
  const audit = async (status: ConfirmedCommandAuditStatus) => {
    if (!bot.thread || !computer || !deps.recordAudit) return;
    await deps.recordAudit({
      spaceId: actor.spaceId,
      threadId: bot.thread.id,
      botId: bot.id,
      computerId: computer.id,
      command: input.command,
      userId: actor.userId,
      status,
      completedSteps,
    });
  };
  const fail = async (error: unknown): Promise<never> => {
    await bestEffort("audit failed confirmed command", audit("failed"));
    throw error;
  };
  if (computer?.state !== "running" || !computer.providerRef) {
    return fail(new ClientError("CONFLICT", "Computer is not running."));
  }
  if (computer.maintenanceId) {
    return fail(new ClientError("CONFLICT", "Computer is updating."));
  }
  const capabilities = deps.capabilitiesOf(computer.kind);
  if (capabilities.runsOnUserMachine || capabilities.unavailable) {
    return fail(new ClientError("CONFLICT", "Computer does not support remote screen commands."));
  }
  try {
    deps.assertNotAnotherPersonsControl(computer, actor);
  } catch (error) {
    return fail(error);
  }
  if (computer.controlHolder !== "none") {
    return fail(new ClientError("CONFLICT", "Computer is currently controlled."));
  }
  const work = await deps.resolveWork({
    computer,
    botId: bot.id,
    botName: bot.name,
  });
  if (work.busyBotName || work.takeoverRequested) {
    return fail(new ClientError("CONFLICT", "Computer is busy."));
  }
  if (signal?.aborted) {
    await audit("cancelled");
    return { status: "cancelled" as const };
  }
  const leaseId = `${CONFIRMED_COMMAND_LEASE_PREFIX}${randomUUID()}`;
  const claimed = await deps.claimControl({
    computerId: computer.id,
    botId: bot.id,
    userId: actor.userId,
    leaseId,
    expiresAt: new Date(Date.now() + CONFIRMED_COMMAND_LEASE_MS),
  });
  if (!claimed) {
    return fail(new ClientError("CONFLICT", "Computer is busy."));
  }
  let claimLost = false;
  const claimAbort = new AbortController();
  const verifyClaim = async (): Promise<boolean> => {
    const renewed = await bestEffort(
      "renew confirmed command claim",
      deps.renewClaim(computer.id, leaseId, new Date(Date.now() + CONFIRMED_COMMAND_LEASE_MS)),
    );
    if (renewed !== true) {
      claimLost = true;
      claimAbort.abort(new Error("Confirmed command claim lost"));
      return false;
    }
    return true;
  };
  const renewTimer = setInterval(() => {
    void verifyClaim();
  }, CONFIRMED_COMMAND_RENEW_MS);
  const stepTimeoutMs = deps.stepTimeoutMs ?? CONFIRMED_COMMAND_STEP_TIMEOUT_MS;
  let sentSteps = 0;
  let runError: unknown;
  let failed = false;
  try {
    if (!signal?.aborted && !claimLost) {
      const ref = await deps.wakeableRef(computer);
      for (let step = 0; step < CONFIRMED_SCROLL_STEPS; step += 1) {
        if (signal?.aborted || claimLost) break;
        if (step > 0 && !(await verifyClaim())) break;
        if (signal?.aborted || claimLost) break;
        // Leave the Stop request signal out of stepSignal so an in-flight tick settles under the
        // claim before release; Stop prevents the remaining steps from starting.
        const stepSignal = AbortSignal.any([deadlineSignal(stepTimeoutMs), claimAbort.signal]);
        sentSteps += 1;
        try {
          await withAbort(
            deps.sandbox.act(
              ref,
              {
                actions: [{ kind: "scroll", direction: "down", amount: 1 }],
                observe: false,
              },
              deps.actionContext(actor, bot.id, stepSignal),
            ),
            stepSignal,
          );
          completedSteps += 1;
        } catch (error) {
          if (claimLost) break;
          failed = true;
          runError = error;
          break;
        }
        if (signal?.aborted || claimLost) break;
      }
    }
  } catch (error) {
    failed = true;
    runError = error;
  } finally {
    clearInterval(renewTimer);
    await bestEffort("release confirmed command claim", deps.releaseClaim(computer.id, leaseId));
  }
  if (failed) {
    return fail(runError);
  }
  const status: ConfirmedCommandStatus =
    completedSteps === CONFIRMED_SCROLL_STEPS
      ? "completed"
      : sentSteps > 0 || claimLost
        ? "stopped"
        : "cancelled";
  if (completedSteps > 0) {
    await deps.touchComputer(computer.id);
    deps.scheduleSleep(computer.id);
  }
  await audit(status);
  return { status };
}
