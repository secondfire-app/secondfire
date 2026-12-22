import { deferred } from "@rakazo/core/test-async";
import { Hono } from "hono";
import { beforeEach, describe, expect, it, vi } from "vitest";

const machine = vi.hoisted(() => ({
  running: true,
  startedAt: "start-1",
  botId: "bot-1",
  answers: true,
  stays: false,
  stop: vi.fn(),
  kill: vi.fn(),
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

const { pilotBootGate, pilotRequestsEnded, stopPilotComputer } = await import("./stop-gate.js");

beforeEach(() => {
  Object.assign(machine, {
    running: true,
    startedAt: "start-1",
    botId: "bot-1",
    answers: true,
    stays: false,
  });
  machine.stop.mockReset();
  machine.kill.mockReset();
});

/** A computer route behind the gate; `hold` keeps a request between two of its steps. */
function computerRoutes(hold?: Promise<void>) {
  const reached = vi.fn();
  const app = new Hono();
  app.use("/computers/:id/*", pilotBootGate);
  app.post("/computers/:id/actions", async (c) => {
    reached();
    await hold;
    return c.json({ ok: true });
  });
  const send = (boot?: string) =>
    app.request("/computers/computer-1/actions", {
      method: "POST",
      headers: boot ? { "x-rakazo-pilot-boot": boot } : {},
    });
  return { send, reached };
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
});
