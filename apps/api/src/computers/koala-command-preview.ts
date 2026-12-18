import { randomUUID } from "node:crypto";
import { ORPCError } from "@orpc/server";
import type {
  AdapterContext,
  ComputerRef,
  SandboxKindCapabilities,
  SandboxProvider,
} from "@rakazo/adapter-kit";
import type { Actor, ComputerState } from "@rakazo/contracts";
import { ClientError } from "@rakazo/core";

export const CONFIRMED_COMPUTER_COMMANDS = ["scroll_down"] as const;
export type ConfirmedComputerCommand = (typeof CONFIRMED_COMPUTER_COMMANDS)[number];
export type ConfirmedCommandStatus = "completed" | "cancelled";

/** Short-lived exclusive claim while a single confirmed command runs. */
const CONFIRMED_COMMAND_LEASE_MS = 15_000;

export function commandPreviewEnabled(env: NodeJS.ProcessEnv = process.env): boolean {
  return env.KOALA_PILOT === "1" && env.KOALA_COMPUTER_LAB === "1";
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
  releaseClaim: (computerId: string, leaseId: string) => Promise<void>;
  wakeableRef: (computer: ConfirmedCommandComputer) => Promise<ComputerRef>;
  sandbox: Pick<SandboxProvider, "act">;
  actionContext: (actor: Actor, botId: string, signal?: AbortSignal) => AdapterContext;
  recordAudit?: (input: {
    spaceId: string;
    threadId: string;
    botId: string;
    computerId: string;
    command: ConfirmedComputerCommand;
    userId: string;
    status: ConfirmedCommandStatus;
  }) => Promise<void>;
  touchComputer: (computerId: string) => Promise<void>;
  scheduleSleep: (computerId: string) => void;
}

/**
 * Executes one bounded, explicitly confirmed command on a running remote team or private computer,
 * reusing the existing Space/private-bot permissions, control checks, atomic claim and sandbox.act.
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
  if (computer?.state !== "running" || !computer.providerRef) {
    throw new ClientError("CONFLICT", "Computer is not running.");
  }
  if (computer.maintenanceId) {
    throw new ClientError("CONFLICT", "Computer is updating.");
  }
  const capabilities = deps.capabilitiesOf(computer.kind);
  if (capabilities.runsOnUserMachine || capabilities.unavailable) {
    throw new ClientError("CONFLICT", "Computer does not support remote screen commands.");
  }
  deps.assertNotAnotherPersonsControl(computer, actor);
  if (computer.controlHolder !== "none") {
    throw new ClientError("CONFLICT", "Computer is currently controlled.");
  }
  const work = await deps.resolveWork({
    computer,
    botId: bot.id,
    botName: bot.name,
  });
  if (work.busyBotName || work.takeoverRequested) {
    throw new ClientError("CONFLICT", "Computer is busy.");
  }
  if (signal?.aborted) {
    return { status: "cancelled" as const };
  }
  const leaseId = randomUUID();
  const claimed = await deps.claimControl({
    computerId: computer.id,
    botId: bot.id,
    userId: actor.userId,
    leaseId,
    expiresAt: new Date(Date.now() + CONFIRMED_COMMAND_LEASE_MS),
  });
  if (!claimed) {
    throw new ClientError("CONFLICT", "Computer is busy.");
  }
  let status: ConfirmedCommandStatus = "cancelled";
  try {
    if (!signal?.aborted) {
      const ref = await deps.wakeableRef(computer);
      if (!signal?.aborted) {
        try {
          await deps.sandbox.act(
            ref,
            {
              actions: [{ kind: "scroll", direction: "down", amount: 3 }],
              observe: false,
            },
            deps.actionContext(actor, bot.id, signal),
          );
          status = signal?.aborted ? "cancelled" : "completed";
        } catch (error) {
          if (!signal?.aborted) throw error;
          status = "cancelled";
        }
      }
    }
  } finally {
    await deps.releaseClaim(computer.id, leaseId);
  }
  if (status === "completed") {
    await deps.touchComputer(computer.id);
    deps.scheduleSleep(computer.id);
  }
  if (bot.thread && deps.recordAudit) {
    await deps.recordAudit({
      spaceId: actor.spaceId,
      threadId: bot.thread.id,
      botId: bot.id,
      computerId: computer.id,
      command: input.command,
      userId: actor.userId,
      status,
    });
  }
  return { status };
}
