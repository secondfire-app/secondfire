import { deferred } from "@rakazo/core/test-async";
import { Hono } from "hono";
import { beforeEach, describe, expect, it, vi } from "vitest";

const machine = vi.hoisted(() => ({
  running: true,
  startedAt: "start-1",
  botId: "bot-1",
  answers: true,
  hangs: false,
  stays: false,
  stop: vi.fn(),
  kill: vi.fn(),
}));
const docker = vi.hoisted(() => ({
  inspect: async () => {
    if (machine.hangs) await new Promise(() => {});
    if (!machine.answers) throw new Error("Docker is not answering");
    return {
      State: { Running: machine.running, StartedAt: machine.startedAt },
      Config: {
        Labels: {
          "rakazo.managed": "true",
          "rakazo.botId": machine.botId,
          "rakazo.spaceId": "space-1",
        },
      },
    };
  },
  stop: async (options: unknown) => {
    machine.stop(options);
    if (!machine.answers) throw new Error("Docker is not answering");
    machine.running = machine.stays;
  },
  kill: async () => {
    machine.kill();
    if (!machine.answers) throw new Error("Docker is not answering");
    machine.running = machine.stays;
  },
}));
vi.mock("dockerode", () => ({
  default: class {
    getContainer() {
      return docker;
    }
  },
}));

const { pilotBootGate, pilotStartRefused, stopPilotComputer } = await import("./stop-gate.js");
const { assertPilotBoot, holdPilotRequest, pilotRequestsEnded } = await import("./pilot-work.js");
const { withBotLifecycleLock } = await import("../locks.js");

beforeEach(() => {
  Object.assign(machine, {
    running: true,
    startedAt: "start-1",
    botId: "bot-1",
    answers: true,
    hangs: false,
    stays: false,
  });
  vi.useRealTimers();
  machine.stop.mockReset();
  machine.kill.mockReset();
});

/** A computer route behind the gate; `hold` keeps a request between two of its steps. */
function computerRoutes(hold?: Promise<void>) {
  const reached = vi.fn();
  const ran = vi.fn();
  const refused = vi.fn();
  const app = new Hono();
  app.use("/computers/:id/*", pilotBootGate);
  app.post("/computers/:id/actions", async (c) => {
    reached();
    await hold;
    return c.json({ ok: true });
  });
  // Like a command's output: the response leaves while its work goes on.
  app.post("/computers/:id/exec", (c) => {
    const work = holdPilotRequest();
    void (async () => {
      reached();
      await hold;
      try {
        await assertPilotBoot(docker as never);
        ran();
      } catch {
        refused();
      } finally {
        work();
      }
    })();
    return c.body("streaming");
  });
  app.post("/computers", async (c) => (await pilotStartRefused(c, docker as never)) ?? c.json({}));
  const send = (boot?: string) =>
    app.request("/computers/computer-1/actions", {
      method: "POST",
      headers: boot ? { "x-rakazo-pilot-boot": boot } : {},
    });
  const command = (boot?: string) =>
    app.request("/computers/computer-1/exec", {
      method: "POST",
      headers: boot ? { "x-rakazo-pilot-boot": boot } : {},
    });
  const start = (boot?: string) =>
    app.request("/computers", {
      method: "POST",
      headers: boot ? { "x-rakazo-pilot-boot": boot } : {},
    });
  return { send, command, start, reached, ran, refused };
}

describe("Pilot Stop on the bot's computer", () => {
  it("refuses a Pilot request from an earlier start, and leaves other requests alone", async () => {
    const { send, reached } = computerRoutes();
    expect((await send("start-1")).status).toBe(200);
    // The computer started again since: a late request never reaches it.
    machine.startedAt = "start-2";
    expect((await send("start-1")).status).toBe(409);
    machine.running = false;
    expect((await send("start-2")).status).toBe(409);
    machine.answers = false;
    expect((await send("start-2")).status).toBe(500);
    expect(reached).toHaveBeenCalledTimes(1);
    // A request without a Pilot start is not this gate's.
    expect((await send()).status).toBe(200);
    expect(reached).toHaveBeenCalledTimes(2);
  });

  it("starts a stopped computer again only once its Pilot requests ended", async () => {
    const hold = deferred();
    const { send, reached } = computerRoutes(hold.promise);
    const request = send("start-1");
    await vi.waitFor(() => expect(reached).toHaveBeenCalled());
    let started = false;
    const start = pilotRequestsEnded("computer-1").then(() => {
      started = true;
    });
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(started).toBe(false);
    hold.resolve();
    await request;
    await start;
    expect(started).toBe(true);
    await expect(pilotRequestsEnded("computer-1")).resolves.toBeUndefined();
  });

  it("holds a restart until a command's work ends, and checks the start right before it", async () => {
    const hold = deferred();
    const { command, reached, ran, refused } = computerRoutes(hold.promise);
    expect((await command("start-1")).status).toBe(200);
    await vi.waitFor(() => expect(reached).toHaveBeenCalled());
    // The response left, but its work did not end: the computer waits to start again.
    let started = false;
    const start = pilotRequestsEnded("computer-1").then(() => {
      started = true;
    });
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(started).toBe(false);
    // Docker started it again meanwhile: the command never runs on the new start.
    machine.startedAt = "start-2";
    hold.resolve();
    await start;
    expect([ran.mock.calls.length, refused.mock.calls.length]).toEqual([0, 1]);
    // Work that is not a Pilot request's is not checked.
    await command();
    await vi.waitFor(() => expect(ran).toHaveBeenCalledTimes(1));
  });

  it("never starts a computer again for a Pilot run whose start ended", async () => {
    const { start } = computerRoutes();
    expect((await start("start-1")).status).toBe(200);
    machine.running = false;
    expect((await start("start-1")).status).toBe(409);
    machine.running = true;
    machine.startedAt = "start-2";
    expect((await start("start-1")).status).toBe(409);
    expect((await start()).status).toBe(200);
  });

  it("turns off only the start it was asked for, and only the bot's own computer", async () => {
    expect(await stopPilotComputer("computer-1", "bot-1", "space-1", "start-1")).toEqual({
      ok: true,
      stopped: true,
    });
    expect(machine.stop).toHaveBeenCalledWith({ t: 2 });
    // Asked again, or after the computer started again: proven, and the new start keeps running.
    machine.running = true;
    machine.startedAt = "start-2";
    expect(await stopPilotComputer("computer-1", "bot-1", "space-1", "start-1")).toEqual({
      ok: true,
      stopped: true,
    });
    expect(machine.stop).toHaveBeenCalledTimes(1);
    expect(machine.running).toBe(true);
    // Another bot's computer is never turned off.
    expect(await stopPilotComputer("computer-1", "bot-2", "space-1", "start-2")).toEqual({
      ok: false,
    });
    expect(machine.stop).toHaveBeenCalledTimes(1);
  });

  it("stays without proof while Docker does not answer", async () => {
    machine.answers = false;
    expect(await stopPilotComputer("computer-1", "bot-1", "space-1", "start-1")).toEqual({
      ok: false,
    });
    // Docker reads the computer but cannot turn it off.
    machine.answers = true;
    machine.stop.mockImplementationOnce(() => {
      machine.answers = false;
    });
    expect(await stopPilotComputer("computer-1", "bot-1", "space-1", "start-1")).toEqual({
      ok: false,
    });
    expect(machine.kill).toHaveBeenCalled();
    // Docker answers, but the computer still runs that start.
    machine.answers = true;
    machine.stays = true;
    expect(await stopPilotComputer("computer-1", "bot-1", "space-1", "start-1")).toEqual({
      ok: false,
    });
  });

  it("answers without proof and frees the bot when Docker never answers", async () => {
    vi.useFakeTimers();
    machine.hangs = true;
    const stop = stopPilotComputer("computer-1", "bot-1", "space-1", "start-1");
    const next = withBotLifecycleLock("bot-1", async () => "next");
    await vi.advanceTimersByTimeAsync(13_000);
    expect(await stop).toEqual({ ok: false });
    expect(await next).toBe("next");
  });
});
