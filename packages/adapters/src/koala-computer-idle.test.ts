import type { JobPublisher } from "@rakazo/adapter-kit";
import { describe, expect, it, vi } from "vitest";
import {
  KOALA_IDLE_RESTART_EVERY_MS,
  koalaRestartIdleAfterTurn,
  koalaRestartIdleOnUse,
} from "./koala-computer-idle.js";

const jobs = {} as JobPublisher;

function lazyComputer() {
  return {
    get: vi.fn(async () => "computer-ref"),
    ready: "computer-ref" as string | undefined,
    throwIfFailed: vi.fn(),
  };
}

describe("Koala idle time of an agent's computer", () => {
  it("restarts the idle time at a use, once per burst of uses", async () => {
    let clock = 1_000_000;
    const schedule = vi.fn();
    const lazy = lazyComputer();
    const computer = koalaRestartIdleOnUse(lazy, {
      jobs,
      computerId: "computer-1",
      schedule,
      now: () => clock,
    });

    expect(await computer.get()).toBe("computer-ref");
    clock += 5_000;
    await computer.get();
    expect(schedule).toHaveBeenCalledTimes(1);
    clock += KOALA_IDLE_RESTART_EVERY_MS;
    await computer.get();
    expect(schedule).toHaveBeenCalledTimes(2);
    expect(schedule).toHaveBeenLastCalledWith(jobs, "computer-1");
    expect(computer.ready).toBe("computer-ref");
    computer.throwIfFailed();
    expect(lazy.throwIfFailed).toHaveBeenCalledOnce();
  });

  it("does not restart the idle time when the computer could not start", async () => {
    const schedule = vi.fn();
    const lazy = { ...lazyComputer(), get: vi.fn(async () => Promise.reject(new Error("down"))) };
    const computer = koalaRestartIdleOnUse(lazy, { jobs, computerId: "computer-1", schedule });

    await expect(computer.get()).rejects.toThrow("down");
    expect(schedule).not.toHaveBeenCalled();
  });

  it("restarts the idle time when a turn that used the computer ends, only then", () => {
    const schedule = vi.fn();
    koalaRestartIdleAfterTurn(jobs, "computer-1", schedule);
    koalaRestartIdleAfterTurn(jobs, undefined, schedule);
    expect(schedule).toHaveBeenCalledExactlyOnceWith(jobs, "computer-1");
  });
});
