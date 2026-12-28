import { ORPCError } from "@orpc/server";
import type { Actor } from "@secondfire/contracts";
import { ClientError } from "@secondfire/core";
import { describe, expect, it, vi } from "vitest";
import type {
  ConfirmedCommandComputer,
  ConfirmedCommandDeps,
} from "./secondfire-command-preview.js";
import {
  commandPreviewAvailable,
  commandPreviewEnabled,
  executeConfirmedComputerCommand,
} from "./secondfire-command-preview.js";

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
  const claimControl = vi.fn<ConfirmedCommandDeps["claimControl"]>(async () => true);
  const renewClaim = vi.fn<ConfirmedCommandDeps["renewClaim"]>(async () => true);
  const releaseClaim = vi.fn<ConfirmedCommandDeps["releaseClaim"]>(async () => undefined);
  const recordAudit = vi.fn<NonNullable<ConfirmedCommandDeps["recordAudit"]>>(
    async () => undefined,
  );
  const touchComputer = vi.fn(async () => undefined);
  const scheduleSleep = vi.fn();
  const deps: ConfirmedCommandDeps = {
    env: { KOALA_PILOT: "1", KOALA_COMPUTER_LAB: "1" },
    getBot: vi.fn(async () => ({
      id: "bot-1",
      name: "Chief",
      thread: { id: "thread-1" },
      computer,
    })),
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
    claimControl,
    renewClaim,
    releaseClaim,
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
      signal,
    })),
    recordAudit,
    touchComputer,
    scheduleSleep,
    ...overrides,
  };
  return {
    deps,
    act,
    claimControl,
    renewClaim,
    releaseClaim,
    recordAudit,
    touchComputer,
    scheduleSleep,
  };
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
    "claims, executes one confirmed scroll, audits, and releases on a running %s computer",
    async (scope) => {
      const computer = makeComputer({ scope, kind: "docker" });
      const { deps, act, claimControl, releaseClaim, recordAudit, touchComputer, scheduleSleep } =
        makeDeps(computer);
      const result = await executeConfirmedComputerCommand(deps, actor, {
        botId: "bot-1",
        command: "scroll_down",
      });
      expect(result).toEqual({ status: "completed" });
      expect(claimControl).toHaveBeenCalledOnce();
      expect(act).toHaveBeenCalledTimes(3);
      expect(act).toHaveBeenCalledWith(
        expect.objectContaining({ id: "computer-1", kind: "docker" }),
        { actions: [{ kind: "scroll", direction: "down", amount: 1 }], observe: false },
        expect.objectContaining({ botId: "bot-1", userId: "user-1", spaceId: "space-1" }),
      );
      expect(releaseClaim).toHaveBeenCalledWith(
        "computer-1",
        claimControl.mock.calls[0]?.[0]?.leaseId,
      );
      expect(recordAudit).toHaveBeenCalledWith({
        spaceId: "space-1",
        threadId: "thread-1",
        botId: "bot-1",
        computerId: "computer-1",
        command: "scroll_down",
        userId: "user-1",
        status: "completed",
        completedSteps: 3,
      });
      expect(touchComputer).toHaveBeenCalledWith("computer-1");
      expect(scheduleSleep).toHaveBeenCalledWith("computer-1");
    },
  );

  it("refuses execution when disabled, unauthorized, busy, controlled, updating, stopped or on user machine", async () => {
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
      makeDeps(makeComputer(), {
        claimControl: vi.fn(async () => false),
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

  it("returns cancelled when aborted before start and audits cancelled without calling sandbox.act", async () => {
    const preAborted = makeDeps(makeComputer());
    const preController = new AbortController();
    preController.abort();
    const preResult = await executeConfirmedComputerCommand(
      preAborted.deps,
      actor,
      { botId: "bot-1", command: "scroll_down" },
      preController.signal,
    );
    expect(preResult).toEqual({ status: "cancelled" });
    expect(preAborted.claimControl).not.toHaveBeenCalled();
    expect(preAborted.act).not.toHaveBeenCalled();
    expect(preAborted.recordAudit).toHaveBeenCalledWith(
      expect.objectContaining({ status: "cancelled", command: "scroll_down" }),
    );
    expect(preAborted.touchComputer).not.toHaveBeenCalled();
    expect(preAborted.scheduleSleep).not.toHaveBeenCalled();

    // Aborted after claim but before first step starts -> still cancelled (0 steps executed).
    const beforeStepController = new AbortController();
    const beforeStep = makeDeps(makeComputer(), {
      wakeableRef: vi.fn(async (c) => {
        beforeStepController.abort();
        return {
          id: c.id,
          botId: "bot-1",
          kind: c.kind as "docker",
          providerRef: c.providerRef!,
        };
      }),
    });
    const beforeStepResult = await executeConfirmedComputerCommand(
      beforeStep.deps,
      actor,
      { botId: "bot-1", command: "scroll_down" },
      beforeStepController.signal,
    );
    expect(beforeStepResult).toEqual({ status: "cancelled" });
    expect(beforeStep.act).not.toHaveBeenCalled();
    expect(beforeStep.releaseClaim).toHaveBeenCalledOnce();
    expect(beforeStep.recordAudit).toHaveBeenCalledWith(
      expect.objectContaining({ status: "cancelled", command: "scroll_down" }),
    );
  });

  it("keeps completed result and audit when releaseClaim fails, and audits failed attempts", async () => {
    const releaseFails = makeDeps(makeComputer(), {
      releaseClaim: vi.fn(async () => {
        throw new Error("db release failed");
      }),
    });
    const completed = await executeConfirmedComputerCommand(releaseFails.deps, actor, {
      botId: "bot-1",
      command: "scroll_down",
    });
    expect(completed).toEqual({ status: "completed" });
    const leaseId = releaseFails.claimControl.mock.calls[0]?.[0]?.leaseId ?? "";
    expect(leaseId).toMatch(/^cmd_/);
    expect(leaseId).toMatch(/^[A-Za-z0-9_-]{1,128}$/);
    expect(releaseFails.recordAudit).toHaveBeenCalledWith(
      expect.objectContaining({ status: "completed", command: "scroll_down" }),
    );

    const actFails = makeDeps(makeComputer(), {
      sandbox: {
        act: vi.fn(async () => {
          throw new Error("sandbox error");
        }),
      },
    });
    await expect(
      executeConfirmedComputerCommand(actFails.deps, actor, {
        botId: "bot-1",
        command: "scroll_down",
      }),
    ).rejects.toThrow("sandbox error");
    expect(actFails.releaseClaim).toHaveBeenCalledOnce();
    expect(actFails.recordAudit).toHaveBeenCalledWith({
      spaceId: "space-1",
      threadId: "thread-1",
      botId: "bot-1",
      computerId: "computer-1",
      command: "scroll_down",
      userId: "user-1",
      status: "failed",
      completedSteps: 0,
    });

    const refused = makeDeps(makeComputer({ maintenanceId: "maint-1" }));
    await expect(
      executeConfirmedComputerCommand(refused.deps, actor, {
        botId: "bot-1",
        command: "scroll_down",
      }),
    ).rejects.toBeInstanceOf(ClientError);
    expect(refused.recordAudit).toHaveBeenCalledWith({
      spaceId: "space-1",
      threadId: "thread-1",
      botId: "bot-1",
      computerId: "computer-1",
      command: "scroll_down",
      userId: "user-1",
      status: "failed",
      completedSteps: 0,
    });
  });

  it("A/C: stops remaining scroll steps on Stop after step 1 completes and audits stopped", async () => {
    const controller = new AbortController();
    const stepAct = vi.fn(async () => ({ completed: 1 }));
    const { deps, releaseClaim, recordAudit } = makeDeps(makeComputer(), {
      renewClaim: vi.fn(async () => {
        controller.abort();
        return true;
      }),
      sandbox: { act: stepAct },
    });

    const result = await executeConfirmedComputerCommand(
      deps,
      actor,
      { botId: "bot-1", command: "scroll_down" },
      controller.signal,
    );
    expect(result).toEqual({ status: "stopped" });
    expect(stepAct).toHaveBeenCalledTimes(1);
    expect(releaseClaim).toHaveBeenCalledOnce();
    expect(recordAudit).toHaveBeenCalledWith(
      expect.objectContaining({ status: "stopped", command: "scroll_down", completedSteps: 1 }),
    );
  });

  it("B: renews the cmd_ claim while a long command runs and releases it when finished", async () => {
    vi.useFakeTimers();
    try {
      const finishSteps: Array<() => void> = [];
      const renewClaim = vi.fn(async () => true);
      const { deps, releaseClaim } = makeDeps(makeComputer(), {
        renewClaim,
        sandbox: {
          act: vi.fn(
            () =>
              new Promise<{ completed: number }>((resolve) => {
                finishSteps.push(() => resolve({ completed: 1 }));
              }),
          ),
        },
      });

      const promise = executeConfirmedComputerCommand(deps, actor, {
        botId: "bot-1",
        command: "scroll_down",
      });
      // Advance 21 seconds (longer than the 15s initial lease) while step 1 is still running.
      await vi.advanceTimersByTimeAsync(21_000);
      expect(renewClaim.mock.calls.length).toBeGreaterThanOrEqual(3);
      expect(releaseClaim).not.toHaveBeenCalled();

      // Finish all 3 steps and verify claim is released and renewals stop.
      for (let i = 0; i < 3; i += 1) {
        finishSteps[i]?.();
        await vi.advanceTimersByTimeAsync(0);
      }
      const result = await promise;
      expect(result).toEqual({ status: "completed" });
      expect(releaseClaim).toHaveBeenCalledOnce();
      const renewalsAfterDone = renewClaim.mock.calls.length;
      await vi.advanceTimersByTimeAsync(15_000);
      expect(renewClaim.mock.calls.length).toBe(renewalsAfterDone);
    } finally {
      vi.useRealTimers();
    }
  });

  it("1) stops remaining steps and returns stopped when claim renewal fails or returns false", async () => {
    let stepCalls = 0;
    const renewClaim = vi.fn(async () => false);
    const { deps, releaseClaim, recordAudit } = makeDeps(makeComputer(), {
      renewClaim,
      sandbox: {
        act: vi.fn(async () => {
          stepCalls += 1;
          return { completed: 1 };
        }),
      },
    });
    const result = await executeConfirmedComputerCommand(deps, actor, {
      botId: "bot-1",
      command: "scroll_down",
    });
    expect(result).toEqual({ status: "stopped" });
    expect(stepCalls).toBe(1);
    expect(releaseClaim).toHaveBeenCalledOnce();
    expect(recordAudit).toHaveBeenCalledWith(
      expect.objectContaining({ status: "stopped", completedSteps: 1 }),
    );
  });

  it("2) aborts a hanging step at the per-step deadline, and on Stop waits for the in-flight tick to settle before release", async () => {
    // Per-step deadline aborts a hanging sandbox.act and releases the claim.
    let observedDeadlineSignal: AbortSignal | undefined;
    const hanging = makeDeps(makeComputer(), {
      stepTimeoutMs: 40,
      sandbox: {
        act: vi.fn(
          (_ref, _req, ctx) =>
            new Promise<{ completed: number }>((_resolve, reject) => {
              observedDeadlineSignal = ctx.signal;
              ctx.signal.addEventListener("abort", () => reject(ctx.signal.reason), { once: true });
            }),
        ),
      },
    });
    await expect(
      executeConfirmedComputerCommand(hanging.deps, actor, {
        botId: "bot-1",
        command: "scroll_down",
      }),
    ).rejects.toThrow();
    expect(observedDeadlineSignal?.aborted).toBe(true);
    expect(hanging.releaseClaim).toHaveBeenCalledOnce();
    expect(hanging.recordAudit).toHaveBeenCalledWith(
      expect.objectContaining({ status: "failed", completedSteps: 0 }),
    );

    // When act ignores its signal, Stop must wait for the in-flight tick to finish before releasing
    // the claim, and skip all remaining steps.
    const order: string[] = [];
    const stopController = new AbortController();
    let observedStopSignal: AbortSignal | undefined;
    let stepStarted!: () => void;
    let finishTick!: () => void;
    const started = new Promise<void>((resolve) => {
      stepStarted = resolve;
    });
    const actIgnoringSignal = vi.fn(
      (_ref, _req, ctx) =>
        new Promise<{ completed: number }>((resolve) => {
          observedStopSignal = ctx.signal;
          stepStarted();
          finishTick = () => {
            order.push("tick-done");
            resolve({ completed: 1 });
          };
        }),
    );
    const stopping = makeDeps(makeComputer(), {
      sandbox: { act: actIgnoringSignal },
      releaseClaim: vi.fn(async () => {
        order.push("release");
      }),
    });
    const runPromise = executeConfirmedComputerCommand(
      stopping.deps,
      actor,
      { botId: "bot-1", command: "scroll_down" },
      stopController.signal,
    );
    await started;
    stopController.abort();
    await Promise.resolve();
    expect(observedStopSignal?.aborted).toBe(false);
    expect(order).toEqual([]);

    finishTick();
    const stoppedResult = await runPromise;
    expect(order).toEqual(["tick-done", "release"]);
    expect(actIgnoringSignal).toHaveBeenCalledTimes(1);
    expect(stoppedResult).toEqual({ status: "stopped" });
    expect(stopping.recordAudit).toHaveBeenCalledWith(
      expect.objectContaining({ status: "stopped", completedSteps: 1 }),
    );
  });

  it("3) records completedSteps in audit when a later step fails after partial scroll", async () => {
    let calls = 0;
    const partial = makeDeps(makeComputer(), {
      sandbox: {
        act: vi.fn(async () => {
          calls += 1;
          if (calls === 3) throw new Error("step 3 failed");
          return { completed: 1 };
        }),
      },
    });
    await expect(
      executeConfirmedComputerCommand(partial.deps, actor, {
        botId: "bot-1",
        command: "scroll_down",
      }),
    ).rejects.toThrow("step 3 failed");
    expect(partial.releaseClaim).toHaveBeenCalledOnce();
    expect(partial.recordAudit).toHaveBeenCalledWith(
      expect.objectContaining({ status: "failed", completedSteps: 2 }),
    );
  });
});
