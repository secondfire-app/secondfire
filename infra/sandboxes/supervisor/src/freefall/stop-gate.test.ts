import { PassThrough } from "node:stream";
import { deferred } from "@secondfire/core/test-async";
import type Docker from "dockerode";
import { Hono } from "hono";
import { beforeEach, describe, expect, it, vi } from "vitest";

const ID = "a".repeat(64);
const machine = vi.hoisted(() => ({
  running: true,
  startedAt: "start-1",
  /** What tells the running start apart inside the computer. */
  identity: "boot:1",
  botId: "bot-1",
  answers: true,
  /** Docker no longer knows the computer. */
  removed: false,
  /** Holds Docker's launch of the next command until it resolves. */
  launchHeld: undefined as Promise<void> | undefined,
  /** Commands that ran in the computer, with the start they ran on. */
  ran: vi.fn(),
  /** Docker calls that would replace or turn off the container from outside. */
  outside: vi.fn(),
  /** Runs when Docker creates the next command, before it is launched. */
  onCreate: undefined as (() => void) | undefined,
  startFails: false,
  /** No process can start in the computer any more. */
  full: false,
  /** Holds Docker's own stop of the container until it resolves. */
  stopHeld: undefined as Promise<void> | undefined,
  /** Shut down, but Docker reports it only once no command's output waits for a reader. */
  stopping: false,
  outputs: new Set<unknown>(),
  networkMode: "computers",
  /** The bot's network Docker has now, and the one the container is attached to. */
  network: undefined as string | undefined,
  attached: undefined as string | undefined,
}));

/** Runs a command in the computer as the shell inside would, with its exit status. */
function runInside(cmd: string[]): { output: string; code: number; work?: true } {
  if (!machine.running) throw Object.assign(new Error("not running"), { statusCode: 409 });
  if (cmd[0] === "/bin/sh" && cmd[1] === "-c" && cmd[2]?.includes("printf"))
    return { output: machine.identity, code: 0 };
  let command = cmd;
  if (cmd[0] === "/bin/sh" && cmd[1] === "-c" && cmd[2]?.includes('exec "$@"')) {
    // The start guard: the named start must be the one running.
    if (cmd[3] !== machine.identity) return { output: "", code: 125 };
    command = cmd.slice(4);
  }
  if (command.join(" ").includes("kill -TERM 1")) {
    machine.stopping = true;
    return { output: "", code: 0 };
  }
  machine.ran(command, machine.startedAt);
  return { output: "", code: 0, work: true };
}

const docker = vi.hoisted(() => ({
  id: "a".repeat(64),
  inspect: async () => {
    if (!machine.answers) throw new Error("Docker is not answering");
    if (machine.removed) throw Object.assign(new Error("no such container"), { statusCode: 404 });
    if (machine.stopping && !machine.outputs.size) {
      machine.running = false;
      machine.stopping = false;
    }
    return {
      State: { Running: machine.running, StartedAt: machine.startedAt },
      HostConfig: { NetworkMode: machine.networkMode },
      NetworkSettings: {
        Networks:
          machine.networkMode === "computers"
            ? { computers: { IPAddress: "10.0.0.2" } }
            : machine.attached
              ? { [machine.networkMode]: { NetworkID: machine.attached } }
              : {},
      },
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
    machine.outside("stop", options);
    if (!machine.answers) throw new Error("Docker is not answering");
    await machine.stopHeld;
    machine.running = false;
  },
  kill: async () => machine.outside("kill"),
  remove: async () => machine.outside("remove"),
  restart: async () => machine.outside("restart"),
  start: async () => {
    if (machine.startFails || machine.attached !== machine.network)
      throw new Error("Docker could not start the computer");
    machine.running = true;
    machine.startedAt = "start-kept";
  },
  exec: async (options: { Cmd: string[] }) => {
    if (!machine.answers || machine.full) throw new Error("Docker is not answering");
    const created = machine.onCreate;
    machine.onCreate = undefined;
    created?.();
    let code = 0;
    return {
      start: async () => {
        const held = machine.launchHeld;
        machine.launchHeld = undefined;
        await held;
        if (!machine.answers) throw new Error("Docker is not answering");
        // Docker launches the command on whatever start runs by then.
        const output = new PassThrough();
        const ran = runInside(options.Cmd);
        code = ran.code;
        if (ran.work) {
          machine.outputs.add(output);
          output.once("close", () => machine.outputs.delete(output));
        }
        output.end(ran.output);
        return output;
      },
      inspect: async () => ({ ExitCode: code }),
    };
  },
}));
vi.mock("dockerode", () => ({
  default: class {
    // Pilot had no computer of its own beside this one.
    listContainers = async () => {
      if (!machine.answers) throw new Error("Docker is not answering");
      return [];
    };
    getContainer() {
      return docker;
    }
    getNetwork() {
      return {
        inspect: async () => {
          if (!machine.network) throw Object.assign(new Error("no network"), { statusCode: 404 });
          return { Id: machine.network };
        },
        disconnect: async () => {
          machine.attached = undefined;
        },
        connect: async () => {
          machine.attached = machine.network;
        },
      };
    }
    async createNetwork() {
      if (machine.network) throw new Error("network already exists");
      machine.network = "network-new";
    }
  },
}));

const { pilotBootGate, pilotKeep, pilotStartCheck, stopPilotComputer } = await import(
  "./stop-gate.js"
);
const { closeOnPilotEnd, dockerRead, pilotContainer, pilotRequest, pilotSetup, startIdentity } =
  await import("./pilot-work.js");
const { computerControlEndpoint } = await import("../computer-control.js");
const { computerNetworkNameFor } = await import("../computer-spec.js");
const { withBotLifecycleLock } = await import("../locks.js");

beforeEach(() => {
  Object.assign(machine, {
    running: true,
    startedAt: "start-1",
    identity: "boot:1",
    botId: "bot-1",
    answers: true,
    removed: false,
    launchHeld: undefined,
    onCreate: undefined,
    stopping: false,
    outputs: new Set(),
    startFails: false,
    full: false,
    stopHeld: undefined,
    networkMode: "computers",
    network: undefined,
    attached: undefined,
  });
  vi.useRealTimers();
  machine.ran.mockReset();
  machine.outside.mockReset();
});

/** The computer starts again, as the same container with its files. */
function startAgain() {
  machine.running = true;
  machine.stopping = false;
  machine.outputs.clear();
  machine.startedAt = "start-2";
  machine.identity = "boot:2";
}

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
    const exec = await pilotContainer(docker as never).exec({ Cmd: ["work"] });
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
    send: (boot?: string) => request(`/computers/${ID}/actions`, boot),
    command: (boot?: string) => request(`/computers/${ID}/exec`, boot),
    start: (boot?: string) => request("/computers", boot),
    reached,
  };
}

const inPilotRequest = <T>(work: () => Promise<T>) =>
  pilotRequest.run({ id: ID, boot: "start-1", signal: new AbortController().signal }, work);
const stop = (boot = "start-1", check?: true) =>
  stopPilotComputer(ID, "bot-1", "space-1", boot, check);

describe("Pilot Stop on the bot's computer", () => {
  it("refuses a Pilot request from an earlier start, and leaves other requests alone", async () => {
    const { send, reached } = computerRoutes();
    expect((await send("start-1")).status).toBe(200);
    // The computer started again since: a late request never reaches it.
    startAgain();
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

  it("does nothing on a later start with a command Docker launches late", async () => {
    const launch = deferred();
    const exec = await inPilotRequest(() =>
      pilotContainer(docker as never).exec({ Cmd: ["work"] }),
    );
    machine.launchHeld = launch.promise;
    const late = exec.start({}).catch(() => "gave up");
    // Stop turns the computer off; it starts again at once, the same container.
    expect(await stop()).toEqual({ ok: true, stopped: true });
    startAgain();
    launch.resolve();
    await late;
    expect(machine.ran).not.toHaveBeenCalled();
    expect(machine.running).toBe(true);
    // On its own start the same command runs.
    machine.identity = "boot:1";
    machine.startedAt = "start-1";
    const now = await inPilotRequest(() => pilotContainer(docker as never).exec({ Cmd: ["work"] }));
    await now.start({});
    expect(machine.ran).toHaveBeenCalledWith(["work"], "start-1");
  });

  it("sends a Pilot request's desktop actions through the start guard, never the control service", async () => {
    // A computer whose control service is reachable: every label reads as its token.
    const labels = new Proxy({}, { get: () => "token" });
    const info = {
      ...(await docker.inspect()),
      Config: { Labels: labels },
    } as unknown as Docker.ContainerInspectInfo;
    expect(computerControlEndpoint(info)).toBeDefined();
    // The control service has one token for every start: Pilot work never uses it.
    expect(await inPilotRequest(async () => computerControlEndpoint(info))).toBeUndefined();
  });

  it("closes a stream nobody reads as Stop turns the computer off, so Docker can report it off", async () => {
    const { command } = computerRoutes();
    const response = await command("start-1");
    expect(response.status).toBe(200);
    expect(await stop()).toEqual({ ok: true, stopped: true });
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
    startAgain();
    expect((await start("start-1")).status).toBe(409);
    expect(await (await start()).json()).toEqual({ resumed: false });
  });

  it("turns off only the start it was asked for, from inside, and keeps the container", async () => {
    expect(await stop()).toEqual({ ok: true, stopped: true });
    expect(machine.running).toBe(false);
    // Asked again, or after the computer started again: proven, and the new start keeps running.
    expect(await stop()).toEqual({ ok: true, stopped: true });
    startAgain();
    expect(await stop()).toEqual({ ok: true, stopped: true });
    expect(machine.running).toBe(true);
    // Another bot's computer is never turned off.
    expect(await stopPilotComputer(ID, "bot-2", "space-1", "start-2")).toEqual({ ok: false });
    expect(machine.running).toBe(true);
    expect(machine.outside).not.toHaveBeenCalled();
  });

  it("stays unconfirmed while Docker does not answer, frees the bot, and never reaches a later start", async () => {
    machine.answers = false;
    expect(await stop()).toEqual({ ok: false });
    // Docker reads the computer but holds the launch: Stop gives up in time.
    machine.answers = true;
    await startIdentity(docker as never, "start-1", new AbortController().signal);
    vi.useFakeTimers();
    const launch = deferred();
    machine.launchHeld = launch.promise;
    const unanswered = stop();
    const next = withBotLifecycleLock("bot-1", async () => "next");
    await vi.advanceTimersByTimeAsync(13_000);
    expect(await unanswered).toEqual({ ok: false });
    expect(await next).toBe("next");
    vi.useRealTimers();
    // The computer starts again; Docker launches the late Stop on that start.
    startAgain();
    launch.resolve();
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(machine.running).toBe(true);
    expect(await stop()).toEqual({ ok: true, stopped: true });
    expect(machine.outside).not.toHaveBeenCalled();
  });

  it("turns a full computer off from outside when forced, and only the start it was asked for", async () => {
    const force = (boot = "start-1", bot = "bot-1") =>
      stopPilotComputer(ID, bot, "space-1", boot, false, true);
    machine.full = true;
    expect(await stop()).toEqual({ ok: false });
    expect(machine.running).toBe(true);
    expect(await force("start-1", "bot-2")).toEqual({ ok: false });
    expect(machine.outside).not.toHaveBeenCalled();
    expect(await force()).toEqual({ ok: true, stopped: true });
    expect(machine.running).toBe(false);
    // The container, its files and its network stay: Docker was only asked to stop it.
    expect(machine.outside.mock.calls).toEqual([["stop", { t: 2 }]]);
    startAgain();
    expect(await force()).toEqual({ ok: true, stopped: true });
    expect(machine.running).toBe(true);
    expect(machine.outside).toHaveBeenCalledOnce();
  });

  it("holds the bot until a forced stop settles, so a late one never reaches the next start", async () => {
    vi.useFakeTimers();
    machine.botId = "bot-forced";
    const settle = deferred();
    machine.stopHeld = settle.promise;
    const forced = stopPilotComputer(ID, "bot-forced", "space-1", "start-1", false, true);
    let started = false;
    const next = withBotLifecycleLock("bot-forced", async () => {
      startAgain();
      started = true;
    });
    await vi.advanceTimersByTimeAsync(13_000);
    expect(await forced).toEqual({ ok: false });
    expect(started).toBe(false);
    vi.useRealTimers();
    settle.resolve();
    await next;
    expect(machine).toMatchObject({ running: true, startedAt: "start-2" });
  });

  it("only reads, when asked to check, and proves a removed computer by its full id", async () => {
    expect(await stop("start-1", true)).toEqual({ ok: false });
    expect(machine.running).toBe(true);
    startAgain();
    expect(await stop("start-1", true)).toEqual({ ok: true, stopped: true });
    machine.removed = true;
    expect(await stop("start-2", true)).toEqual({ ok: true, stopped: true });
    expect(await stopPilotComputer("short", "bot-1", "space-1", "start-2", true)).toEqual({
      ok: false,
    });
    expect(machine.outside).not.toHaveBeenCalled();
  });

  it("gives up from when Stop arrives while a request that Docker never answers holds the bot", async () => {
    vi.useFakeTimers();
    machine.botId = "bot-held";
    // A computer request holds the bot while Docker never answers its read.
    const held = withBotLifecycleLock("bot-held", () => dockerRead(new Promise(() => {})));
    const freed = expect(held).rejects.toThrow("Docker did not answer in time");
    const stopping = stopPilotComputer(ID, "bot-held", "space-1", "start-1");
    await vi.advanceTimersByTimeAsync(12_500);
    expect(await stopping).toEqual({ ok: false });
    // The read gives up in time too, so later requests and Stop get the bot again.
    await vi.advanceTimersByTimeAsync(3_000);
    await freed;
    vi.useRealTimers();
    expect(machine.running).toBe(true);
    expect(await stopPilotComputer(ID, "bot-held", "space-1", "start-1")).toEqual({
      ok: true,
      stopped: true,
    });
  });

  it("runs a resumed start's setup only on that start, even when Docker creates it later", async () => {
    await startIdentity(docker as never, "start-1", new AbortController().signal);
    const setup = async () => {
      const exec = await pilotContainer(docker as never).exec({ Cmd: ["aliases"] });
      await exec.start({});
      if ((await exec.inspect()).ExitCode !== 0) throw new Error("setup failed");
    };
    // The computer starts again while Docker creates the setup command.
    machine.onCreate = startAgain;
    const container = docker as unknown as Docker.Container;
    await expect(pilotSetup({ boot: "start-1" }, container, setup)).rejects.toThrow(
      "pilot_computer_stopped",
    );
    expect(machine.ran).not.toHaveBeenCalled();
    // Work that is not a Pilot run's sets the computer up as before.
    await pilotSetup({}, container, setup);
    expect(machine.ran).toHaveBeenCalledWith(["aliases"], "start-2");
  });

  it("never ends a later start's requests when a setup of an earlier start comes late", async () => {
    const { command } = computerRoutes();
    startAgain();
    const response = await command("start-2");
    expect(response.status).toBe(200);
    // A reopening of the first start arrives only now: refused, and it leaves the later
    // start's output open.
    const setup = async () => {
      const exec = await pilotContainer(docker as never).exec({ Cmd: ["aliases"] });
      await exec.start({});
    };
    const container = docker as unknown as Docker.Container;
    await expect(pilotSetup({ boot: "start-1" }, container, setup)).rejects.toThrow(
      "pilot_computer_stopped",
    );
    const chunk = await response.body?.getReader().read();
    expect(new TextDecoder().decode(chunk?.value)).toBe("started\n");
  });

  it("starts a container a Pilot Stop turned off only on that start, and changes nothing else", async () => {
    const setup = vi.fn(async () => undefined);
    const app = new Hono();
    app.post("/computers", async (c) => {
      const kept = await pilotKeep(
        c,
        machine.removed ? undefined : (docker as never),
        "owner",
        setup,
      );
      return kept ?? c.json({ usual: true });
    });
    const start = async (keep?: string) => {
      const headers: Record<string, string> = keep ? { "x-rakazo-pilot-keep": keep } : {};
      const response = await app.request("/computers", { method: "POST", headers });
      const text = await response.text();
      return {
        status: response.status,
        body: response.ok || response.status === 409 ? JSON.parse(text) : text,
      };
    };
    const stale = (boot: string) => ({
      status: 409,
      body: { ok: false, error: "pilot_keep_stale", boot },
    });
    const gone = { status: 409, body: { ok: false, error: "pilot_computer_gone" } };
    // Without the header the usual start decides.
    expect(await start()).toEqual({ status: 200, body: { usual: true } });
    // Another container, or none: refused, nothing created in its place.
    expect(await start(`${"b".repeat(64)} start-1`)).toEqual(gone);
    machine.removed = true;
    expect(await start(`${ID} start-1`)).toEqual(gone);
    machine.removed = false;
    // On another start, running or off: refused with that start, nothing touched.
    expect(await start(`${ID} start-0`)).toEqual(stale("start-1"));
    machine.running = false;
    expect(await start(`${ID} start-0`)).toEqual(stale("start-1"));
    expect(machine.running).toBe(false);
    // Still off on that start: it starts again as it is, and is set up.
    expect(await start(`${ID} start-1`)).toMatchObject({
      status: 200,
      body: { id: ID, resumed: true, started: true },
    });
    expect(setup).toHaveBeenCalledTimes(1);
    // Docker fails to start it: an error, and nothing else is tried.
    machine.running = false;
    machine.startedAt = "start-1";
    machine.startFails = true;
    expect((await start(`${ID} start-1`)).status).toBe(500);
    expect(setup).toHaveBeenCalledTimes(1);
    expect(machine.outside).not.toHaveBeenCalled();
  });

  it.each([
    ["given back by a usual stop", undefined, undefined],
    ["removed under the container", undefined, "network-old"],
    ["created again under the container", "network-now", "network-old"],
  ])("joins the bot's network %s before starting the same container", async (_, now, attached) => {
    Object.assign(machine, {
      running: false,
      networkMode: computerNetworkNameFor("bot-1"),
      network: now,
      attached,
    });
    const app = new Hono();
    app.post("/computers", async (c) => {
      const kept = await pilotKeep(c, docker as never, "owner", async () => undefined);
      return kept ?? c.json({ usual: true });
    });
    const headers = { "x-rakazo-pilot-keep": `${ID} start-1` };
    const response = await app.request("/computers", { method: "POST", headers });
    expect(response.status).toBe(200);
    expect(machine.attached).toBe(now ?? "network-new");
    expect(machine.running).toBe(true);
    expect(machine.outside).not.toHaveBeenCalled();
  });
});
