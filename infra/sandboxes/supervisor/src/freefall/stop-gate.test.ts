import { deferred } from "@rakazo/core/test-async";
import { Hono } from "hono";
import { beforeEach, describe, expect, it, vi } from "vitest";

const machine = vi.hoisted(() => ({
  running: true,
  startedAt: "start-1",
  botId: "bot-1",
  answers: true,
  stays: false,
  /** Set to hold Docker's answer to a stop or to a command's launch. */
  stopHeld: undefined as Promise<void> | undefined,
  launchHeld: undefined as Promise<void> | undefined,
  stop: vi.fn(),
  kill: vi.fn(),
  launched: vi.fn(),
}));
const docker = vi.hoisted(() => ({
  inspect: async () => {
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
    await machine.stopHeld;
    if (!machine.answers) throw new Error("Docker is not answering");
    machine.running = machine.stays;
  },
  kill: async () => {
    machine.kill();
    machine.running = false;
  },
  exec: async () => ({
    start: async () => {
      await machine.launchHeld;
      // Docker launches the command on whatever start runs by then.
      machine.launched(machine.startedAt);
      const { PassThrough } = await import("node:stream");
      return new PassThrough();
    },
    inspect: async () => ({ ExitCode: 0 }),
  }),
}));
vi.mock("dockerode", () => ({
  default: class {
    getContainer() {
      return docker;
    }
  },
}));

const { pilotBootGate, pilotStartCheck, stopPilotComputer } = await import("./stop-gate.js");
const { closeOnPilotEnd, pilotContainer, pilotRequest, pilotWorkEnded } = await import(
  "./pilot-work.js"
);
const { withBotLifecycleLock } = await import("../locks.js");

beforeEach(() => {
  Object.assign(machine, {
    running: true,
    startedAt: "start-1",
    botId: "bot-1",
    answers: true,
    stays: false,
    stopHeld: undefined,
    launchHeld: undefined,
  });
  vi.useRealTimers();
  machine.stop.mockReset();
  machine.kill.mockReset();
  machine.launched.mockReset();
});

/** Computer routes behind the gate, shaped like the supervisor's. */
function computerRoutes() {
  const reached = vi.fn();
  const app = new Hono();
  app.use("/computers/:id/*", pilotBootGate);
  app.post("/computers/:id/actions", (c) => {
    reached();
    return c.json({ ok: true });
  });
  // Launches a command, then streams its output for as long as the reader takes.
  app.post("/computers/:id/exec", async () => {
    const exec = await pilotContainer(docker as never).exec({});
    const output = (await exec.start({})) as NodeJS.ReadWriteStream;
    const stream = new ReadableStream<Uint8Array>({
      start(controller) {
        output.on("close", closeOnPilotEnd(controller));
        controller.enqueue(new TextEncoder().encode("started\n"));
      },
    });
    return new Response(stream);
  });
  app.post("/computers", async (c) => {
    const pilot = await pilotStartCheck(c, docker as never);
    return pilot.refused ?? c.json({ resumed: Boolean(pilot.info) });
  });
  const request = (path: string, boot?: string) =>
    app.request(path, { method: "POST", headers: boot ? { "x-rakazo-pilot-boot": boot } : {} });
  return {
    send: (boot?: string) => request("/computers/computer-1/actions", boot),
    command: (boot?: string) => request("/computers/computer-1/exec", boot),
    start: (boot?: string) => request("/computers", boot),
    reached,
  };
}

/** Whether a promise settled within a short wait. */
async function settled(promise: Promise<unknown>) {
  let done = false;
  const mark = () => {
    done = true;
  };
  void promise.then(mark, mark);
  await new Promise((resolve) => setTimeout(resolve, 20));
  return done;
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

  it("holds a restart while a command is being launched, and checks the start right before", async () => {
    const { command } = computerRoutes();
    const launch = deferred();
    machine.launchHeld = launch.promise;
    const late = command("start-1");
    await new Promise((resolve) => setTimeout(resolve, 20));
    // Docker has not answered the launch yet: the computer does not start again.
    const restart = pilotWorkEnded("computer-1");
    expect(await settled(restart)).toBe(false);
    launch.resolve();
    await restart;
    expect((await late).status).toBe(200);
    expect(machine.launched).toHaveBeenCalledWith("start-1");
    // Started again before a launch: the command never reaches the new start.
    machine.launchHeld = undefined;
    const exec = await pilotRequest.run(
      { id: "computer-1", boot: "start-1", signal: new AbortController().signal },
      () => pilotContainer(docker as never).exec({}),
    );
    machine.startedAt = "start-2";
    await expect(exec.start({})).rejects.toThrow("turned off by Stop");
    expect(machine.launched).toHaveBeenCalledTimes(1);
  });

  it("starts a stopped computer again under a stream nobody reads, and closes that stream", async () => {
    const { command } = computerRoutes();
    const response = await command("start-1");
    expect(response.status).toBe(200);
    // The command launched; its output waits for a reader that never reads.
    expect(await settled(pilotWorkEnded("computer-1"))).toBe(true);
    expect(await stopPilotComputer("computer-1", "bot-1", "space-1", "start-1")).toEqual({
      ok: true,
      stopped: true,
    });
    const reader = response.body?.getReader();
    const drained = (async () => {
      for (;;) if ((await reader?.read())?.done !== false) return "ended";
    })();
    await expect(drained).rejects.toThrow("turned off by Stop");
  });

  it("never starts or replaces a computer for a Pilot run whose start ended", async () => {
    const { start } = computerRoutes();
    expect(await (await start("start-1")).json()).toEqual({ resumed: true });
    machine.running = false;
    expect((await start("start-1")).status).toBe(409);
    machine.running = true;
    machine.startedAt = "start-2";
    expect((await start("start-1")).status).toBe(409);
    expect(await (await start()).json()).toEqual({ resumed: false });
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

  it("stays without proof while Docker does not answer, with Docker's stop alone", async () => {
    machine.answers = false;
    expect(await stopPilotComputer("computer-1", "bot-1", "space-1", "start-1")).toEqual({
      ok: false,
    });
    // Docker reads the computer but refuses to stop it: nothing else is sent.
    machine.answers = true;
    machine.stop.mockImplementationOnce(() => {
      throw new Error("Docker refused the stop");
    });
    expect(await stopPilotComputer("computer-1", "bot-1", "space-1", "start-1")).toEqual({
      ok: false,
    });
    // Docker answers, but the computer still runs that start.
    machine.stays = true;
    expect(await stopPilotComputer("computer-1", "bot-1", "space-1", "start-1")).toEqual({
      ok: false,
    });
    expect(machine.kill).not.toHaveBeenCalled();
  });

  it("frees the bot when Docker's stop does not answer, and keeps the computer off until it does", async () => {
    vi.useFakeTimers();
    const answer = deferred();
    machine.stopHeld = answer.promise;
    const stop = stopPilotComputer("computer-1", "bot-1", "space-1", "start-1");
    const next = withBotLifecycleLock("bot-1", async () => "next");
    await vi.advanceTimersByTimeAsync(13_000);
    expect(await stop).toEqual({ ok: false });
    expect(await next).toBe("next");
    // Asked again, it waits on the same stop: only one is in flight.
    const again = stopPilotComputer("computer-1", "bot-1", "space-1", "start-1");
    await vi.advanceTimersByTimeAsync(13_000);
    expect(await again).toEqual({ ok: false });
    expect(machine.stop).toHaveBeenCalledTimes(1);
    // The computer does not start again while that stop is in flight.
    vi.useRealTimers();
    const restart = pilotWorkEnded("computer-1");
    expect(await settled(restart)).toBe(false);
    answer.resolve();
    await restart;
    // Started again after Docker answered: nothing of that stop reaches the new start.
    machine.running = true;
    machine.startedAt = "start-2";
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(machine.running).toBe(true);
    expect(machine.kill).not.toHaveBeenCalled();
    expect(await stopPilotComputer("computer-1", "bot-1", "space-1", "start-1")).toEqual({
      ok: true,
      stopped: true,
    });
  });
});
