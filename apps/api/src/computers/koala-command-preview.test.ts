import { ORPCError } from "@orpc/server";
import type { Actor } from "@rakazo/contracts";
import { ClientError } from "@rakazo/core";
import { describe, expect, it, vi } from "vitest";
import type { ConfirmedCommandComputer, ConfirmedCommandDeps } from "./koala-command-preview.js";
import {
  commandPreviewAvailable,
  commandPreviewEnabled,
  executeConfirmedComputerCommand,
} from "./koala-command-preview.js";

const actor: Actor = {
  userId: "user-1",
  spaceId: "space-1",
  email: "user@example.test",
  isDeploymentOwner: false,
};

function makeComputer(overrides: Partial<ConfirmedCommandComputer> = {}): ConfirmedCommandComputer {
  return {
    id: "computer-1",
    homeKey: "home-1",
    kind: "docker",
    state: "running",
    scope: "team",
    providerRef: "container-1",
    maintenanceId: null,
    userId: "user-1",
    memberBotId: null,
    controlHolder: "none",
    controlBotId: null,
    controlUserId: null,
    controlLeaseId: null,
    controlLeaseExpiresAt: null,
    ...overrides,
  };
}

function makeDeps(
  computer: ConfirmedCommandComputer | null = makeComputer(),
  overrides: Partial<ConfirmedCommandDeps> = {},
) {
  const act = vi.fn(async () => ({ completed: 1 }));
  const touchComputer = vi.fn(async () => undefined);
  const scheduleSleep = vi.fn();
  const deps: ConfirmedCommandDeps = {
    env: { KOALA_PILOT: "1", KOALA_COMPUTER_LAB: "1" },
    getBot: vi.fn(async () => ({ id: "bot-1", name: "Chief", computer })),
    expireStaleControl: vi.fn(async () => false),
    assertNotAnotherPersonsControl: vi.fn((c, currentActor) => {
      if (c.controlHolder === "user" && c.controlUserId !== currentActor.userId) {
        throw new ORPCError("CONFLICT", { message: "Someone else is using this computer" });
      }
    }),
    resolveWork: vi.fn(async () => ({ busyBotName: null, takeoverRequested: false })),
    capabilitiesOf: vi.fn((kind) => ({
      runsOnUserMachine: kind === "desktop",
      unavailable: kind === "unavailable",
    })),
    wakeableRef: vi.fn(async (c) => ({
      id: c.id,
      botId: "bot-1",
      kind: c.kind as "docker",
      providerRef: c.providerRef!,
    })),
    sandbox: { act },
    actionContext: vi.fn((currentActor, botId, signal) => ({
      botId,
      operationId: "op-1",
      traceId: "trace-1",
      spaceId: currentActor.spaceId,
      userId: currentActor.userId,
      signal: signal ?? new AbortController().signal,
    })),
    touchComputer,
    scheduleSleep,
    ...overrides,
  };
  return { deps, act, touchComputer, scheduleSleep };
}

describe("commandPreviewAvailable", () => {
  it("enables remote team and private computers without depending on the fake provider", () => {
    const enabledEnv = { KOALA_PILOT: "1", KOALA_COMPUTER_LAB: "1" };
    expect(commandPreviewEnabled(enabledEnv)).toBe(true);
    expect(
      commandPreviewAvailable(
        { id: "c-team" },
        "running",
        { runsOnUserMachine: false },
        enabledEnv,
      ),
    ).toBe(true);
    expect(
      commandPreviewAvailable(
        { id: "c-private" },
        "running",
        { runsOnUserMachine: false, unavailable: false },
        enabledEnv,
      ),
    ).toBe(true);
    expect(
      commandPreviewAvailable({ id: "c-host" }, "running", { runsOnUserMachine: true }, enabledEnv),
    ).toBe(false);
    expect(
      commandPreviewAvailable(
        { id: "c-dead" },
        "running",
        { runsOnUserMachine: false, unavailable: true },
        enabledEnv,
      ),
    ).toBe(false);
    expect(
      commandPreviewAvailable(
        { id: "c-stopped" },
        "stopped",
        { runsOnUserMachine: false },
        enabledEnv,
      ),
    ).toBe(false);
    expect(
      commandPreviewAvailable(
        { id: "c-off" },
        "running",
        { runsOnUserMachine: false },
        { KOALA_PILOT: "1", KOALA_COMPUTER_LAB: "0" },
      ),
    ).toBe(false);
    expect(
      commandPreviewAvailable(
        { id: "c-no-pilot" },
        "running",
        { runsOnUserMachine: false },
        { KOALA_PILOT: "0", KOALA_COMPUTER_LAB: "1" },
      ),
    ).toBe(false);
  });
});

describe("executeConfirmedComputerCommand", () => {
  it.each(["team", "member"] as const)(
    "executes one confirmed scroll on a running %s computer via the provider-neutral sandbox",
    async (scope) => {
      const computer = makeComputer({ scope, kind: "docker" });
      const { deps, act, touchComputer, scheduleSleep } = makeDeps(computer);
      const result = await executeConfirmedComputerCommand(deps, actor, {
        botId: "bot-1",
        command: "scroll_down",
      });
      expect(result).toEqual({ ok: true });
      expect(act).toHaveBeenCalledOnce();
      expect(act).toHaveBeenCalledWith(
        expect.objectContaining({ id: "computer-1", kind: "docker" }),
        { actions: [{ kind: "scroll", direction: "down", amount: 3 }], observe: false },
        expect.objectContaining({ botId: "bot-1", userId: "user-1", spaceId: "space-1" }),
      );
      expect(touchComputer).toHaveBeenCalledWith("computer-1");
      expect(scheduleSleep).toHaveBeenCalledWith("computer-1");
    },
  );

  it("refuses execution when disabled, unauthorized, busy, controlled, stopped or on user machine", async () => {
    const off = makeDeps(makeComputer(), { env: { KOALA_PILOT: "1", KOALA_COMPUTER_LAB: "0" } });
    await expect(
      executeConfirmedComputerCommand(off.deps, actor, { botId: "bot-1", command: "scroll_down" }),
    ).rejects.toBeInstanceOf(ORPCError);
    expect(off.act).not.toHaveBeenCalled();

    const isolated = makeDeps(makeComputer(), {
      getBot: vi.fn(async () => {
        throw new ORPCError("NOT_FOUND");
      }),
    });
    await expect(
      executeConfirmedComputerCommand(isolated.deps, actor, {
        botId: "bot-other",
        command: "scroll_down",
      }),
    ).rejects.toBeInstanceOf(ORPCError);
    expect(isolated.act).not.toHaveBeenCalled();

    for (const bad of [
      makeDeps(makeComputer({ state: "stopped" })),
      makeDeps(makeComputer({ maintenanceId: "maint-1" })),
      makeDeps(makeComputer({ kind: "desktop" })),
      makeDeps(makeComputer({ kind: "unavailable" })),
      makeDeps(makeComputer({ controlHolder: "user", controlUserId: "user-2" })),
      makeDeps(makeComputer({ controlHolder: "user", controlUserId: "user-1" })),
      makeDeps(makeComputer(), {
        resolveWork: vi.fn(async () => ({ busyBotName: "Chief", takeoverRequested: false })),
      }),
      makeDeps(makeComputer(), {
        resolveWork: vi.fn(async () => ({ busyBotName: null, takeoverRequested: true })),
      }),
    ]) {
      await expect(
        executeConfirmedComputerCommand(bad.deps, actor, {
          botId: "bot-1",
          command: "scroll_down",
        }),
      ).rejects.toThrow();
      expect(bad.act).not.toHaveBeenCalled();
    }

    const host = makeDeps(makeComputer({ kind: "desktop" }));
    await expect(
      executeConfirmedComputerCommand(host.deps, actor, {
        botId: "bot-1",
        command: "scroll_down",
      }),
    ).rejects.toBeInstanceOf(ClientError);
  });

  it("skips sandbox execution when aborted by immediate Stop", async () => {
    const { deps, act, touchComputer, scheduleSleep } = makeDeps(makeComputer());
    const controller = new AbortController();
    controller.abort();
    const result = await executeConfirmedComputerCommand(
      deps,
      actor,
      { botId: "bot-1", command: "scroll_down" },
      controller.signal,
    );
    expect(result).toEqual({ ok: true });
    expect(act).not.toHaveBeenCalled();
    expect(touchComputer).not.toHaveBeenCalled();
    expect(scheduleSleep).not.toHaveBeenCalled();
  });
});
