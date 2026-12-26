import { PassThrough } from "node:stream";
import { deferred } from "@rakazo/core/test-async";
import * as logging from "@rakazo/logging";
import { Hono } from "hono";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

type Created = {
  name: string;
  Env: string[];
  Labels: Record<string, string>;
  HostConfig: Record<string, unknown>;
};
type Machine = {
  id: string;
  running: boolean;
  options: Created;
  ended: ReturnType<typeof deferred<void>>;
};
const host = vi.hoisted(() => ({
  machines: new Map<string, Machine>(),
  networks: new Map<string, Record<string, string>>(),
  /** Docker calls in the order they came. */
  calls: [] as string[],
  /** Docker does not answer a removal. */
  stuck: false,
  /** What a creation waits for before it does anything, and what one fails with once its network is there. */
  creating: undefined as Promise<void> | undefined,
  full: false,
  /** How many removals of a network fail. */
  busy: 0,
  /** Runs as a computer starts, after its process began. */
  onStart: undefined as ((id: string) => void) | undefined,
}));
const missing = () => Object.assign(new Error("no such container"), { statusCode: 404 });

function container(id: string) {
  const find = () => {
    const machine = host.machines.get(id);
    if (!machine) throw missing();
    return machine;
  };
  return {
    id,
    inspect: async () => ({
      Id: id,
      State: { Running: find().running, StartedAt: `${id}-start` },
      Config: { Labels: find().options.Labels, Env: find().options.Env },
      HostConfig: find().options.HostConfig,
      NetworkSettings: { Networks: {} },
    }),
    start: async () => {
      find().running = true;
      host.onStart?.(id);
    },
    exec: async () => {
      host.calls.push(`exec ${id}`);
      return { start: async () => new PassThrough() };
    },
    wait: async () => find().ended.promise,
    remove: async () => {
      const machine = find();
      if (host.stuck) throw new Error("Docker is not answering");
      host.calls.push(`remove ${id}`);
      host.machines.delete(id);
      machine.ended.resolve();
    },
  };
}

vi.mock("dockerode", () => ({
  default: class {
    getContainer = container;
    getImage = () => ({ inspect: async () => ({ Config: { Cmd: ["/start"] } }) });
    getNetwork = (name: string) => ({
      inspect: async () => (host.networks.has(name) ? { Id: name } : Promise.reject(missing())),
      remove: async () => {
        if (host.busy-- > 0) throw new Error("network has active endpoints");
        host.networks.delete(name);
      },
    });
    listNetworks = async () => [...host.networks].map(([Name, Labels]) => ({ Name, Labels }));
    createNetwork = async ({ Name, Labels }: { Name: string; Labels: Record<string, string> }) =>
      host.networks.set(Name, Labels);
    listContainers = async ({ filters }: { filters: { label?: string[] } }) =>
      [...host.machines.values()]
        .filter(({ options }) =>
          filters.label?.every((wanted) => {
            const [name = "", ...value] = wanted.split("=");
            return value.length ? options.Labels[name] === value.join("=") : name in options.Labels;
          }),
        )
        .map(({ id, options }) => ({ Id: id, Labels: options.Labels }));
    createContainer = async (options: Created) => {
      const { creating } = host;
      host.creating = undefined;
      await creating;
      if (host.full) throw new Error("no space left on device");
      return turnedOn(`${options.name}-id`, options, false);
    };
  },
}));
vi.stubEnv("SECONDFIRE_PILOT_COMPUTERS", "2");
vi.stubEnv("SANDBOX_COMPUTER_EGRESS", "open");

const {
  dropPilotBrowser,
  endPilotBrowser,
  resolvePilotComputerLimit,
  startPilotBrowser,
  stopPilotBrowser,
  sweepPilotBrowsers,
} = await import("./pilot-computer.js");
const { registerFreefall } = await import("./engine.js");
const { stopPilotComputer } = await import("./stop-gate.js");
const { pilotRequest } = await import("./pilot-work.js");

function turnedOn(id: string, options: Partial<Created>, running = true) {
  host.machines.set(id, {
    id,
    running,
    ended: deferred<void>(),
    options: { name: id, Env: [], Labels: {}, HostConfig: {}, ...options },
  });
  return container(id);
}

/** The computer a bot has today, with a job of Pilot on it. */
function bot(name: string) {
  turnedOn(name, {
    Env: ["TZ=Europe/Rome", "PRIVATE=of-the-bot"],
    Labels: { "rakazo.managed": "true", "rakazo.botId": name, "rakazo.spaceId": "space" },
  });
  const boot = `${name}-start`;
  const { signal } = new AbortController();
  const beside = { id: name, boot, bot: name, space: "space" };
  return {
    boot,
    beside,
    begin: (job = `${name}-job`) =>
      pilotRequest.run({ id: name, boot, signal }, () =>
        startPilotBrowser(name, name, "space", job, signal),
      ),
    drop: (job: string) =>
      pilotRequest.run({ id: name, boot, signal }, () =>
        dropPilotBrowser(name, name, "space", job),
      ),
  };
}
const beside = () =>
  [...host.machines.values()].filter(({ options }) => options.Labels["secondfire.pilot"]);

const reset = {
  stuck: false,
  creating: undefined,
  full: false,
  busy: 0,
  onStart: undefined,
};
beforeEach(() => {
  host.machines.clear();
  host.networks.clear();
  Object.assign(host, { calls: [] }, reset);
});
afterEach(async () => {
  Object.assign(host, reset);
  vi.useRealTimers();
  // Every job ends with its bot's computer.
  for (const { ended } of host.machines.values()) ended.resolve();
  await new Promise(setImmediate);
  await sweepPilotBrowsers();
});

describe("the computer of Pilot alone", () => {
  it("shares nothing with the bot's but the image, the limits and the clock", async () => {
    const begun = await bot("bot-1").begin();
    expect(begun).toEqual({
      ok: true,
      computer: { id: beside()[0]!.id, botId: "pilot-bot-1", boot: `${beside()[0]!.id}-start` },
    });
    const { Env, HostConfig, Labels } = beside()[0]!.options;
    expect(HostConfig).toMatchObject({ AutoRemove: true, Binds: undefined, Mounts: undefined });
    expect(HostConfig.NetworkMode).toBe([...host.networks.keys()][0]);
    expect(Env).toContain("TZ=Europe/Rome");
    expect(Env.join()).not.toContain("of-the-bot");
    expect(Labels["rakazo.botId"]).toBe("pilot-bot-1");
  });

  it("starts no more than the installation allows, and one again once another ended", async () => {
    const [first, second, third] = [bot("bot-1"), bot("bot-2"), bot("bot-3")];
    const begun = await Promise.all([first.begin(), second.begin(), third.begin()]);
    expect(begun.filter((one) => one.ok)).toHaveLength(2);
    expect(begun.filter((one) => !one.ok)).toEqual([{ ok: false, error: "full" }]);
    await endPilotBrowser(beside()[0]!.id);
    const late = [first, second, third][begun.findIndex((one) => !one.ok)]!;
    expect(await late.begin()).toMatchObject({ ok: true });
    expect(beside()).toHaveLength(2);
  });

  it("goes with a Stop of that very start, and says nothing when Docker does not", async () => {
    const one = bot("bot-1");
    await one.begin();
    await stopPilotBrowser({ ...one.beside, boot: "another-start" });
    await stopPilotBrowser({ ...one.beside, bot: "bot-2" });
    await stopPilotBrowser({ ...one.beside, space: "another" });
    expect(beside()).toHaveLength(1);
    host.stuck = true;
    await expect(stopPilotBrowser(one.beside)).rejects.toThrow();
    host.stuck = false;
    await stopPilotBrowser(one.beside);
    expect(beside()).toEqual([]);
    expect(host.machines.has("bot-1")).toBe(true);
  });

  it("goes when the bot's computer does", async () => {
    await bot("bot-1").begin();
    host.machines.get("bot-1")!.ended.resolve();
    await vi.waitFor(() => expect(beside()).toEqual([]));
  });

  it("is not left on when the bot's was turned off while it started", async () => {
    const one = bot("bot-1");
    host.onStart = () => {
      host.machines.get("bot-1")!.running = false;
    };
    expect(await one.begin()).toEqual({ ok: false, error: "off" });
    expect(beside()).toEqual([]);
    // Nor does a late request begin one.
    expect(await one.begin()).toEqual({ ok: false, error: "off" });
    expect(host.calls.filter((call) => call.startsWith("remove"))).toHaveLength(1);
  });

  it("is turned off when it is left from before, unless another installation has it", async () => {
    await bot("bot-1").begin();
    const [own] = beside();
    turnedOn("before", { Labels: { ...own!.options.Labels, "secondfire.pilotJob": "before" } });
    turnedOn("elsewhere", { Labels: { "secondfire.pilot": "x y", "secondfire.pilotOwner": "z" } });
    await sweepPilotBrowsers();
    expect(beside().map(({ id }) => id)).toEqual([own!.id, "elsewhere"]);
    expect(host.machines.has("bot-1")).toBe(true);
  });

  it("is given again to the job that asks again, and found by it when nobody heard which it was", async () => {
    const one = bot("bot-1");
    const first = await one.begin("job-1");
    expect(await one.begin("job-1")).toEqual(first);
    expect(beside()).toHaveLength(1);
    expect(host.calls.filter((call) => call.startsWith("remove"))).toEqual([]);
    await one.drop("job-2");
    expect(beside()).toHaveLength(1);
    await one.drop("job-1");
    expect(beside()).toEqual([]);
  });

  it("falls back to two at a time when the limit is no number of computers, and says so", () => {
    const error = vi.fn();
    vi.spyOn(logging, "getLogger").mockReturnValue({ error } as never);
    expect(resolvePilotComputerLimit("")).toBe(2);
    expect(resolvePilotComputerLimit("3")).toBe(3);
    expect(error).not.toHaveBeenCalled();
    for (const wrong of ["0", "1.5", "many"]) expect(resolvePilotComputerLimit(wrong)).toBe(2);
    expect(error).toHaveBeenCalledTimes(3);
    vi.restoreAllMocks();
  });
});

describe("whose computer is turned off", () => {
  /** The same bot, start and job on another installation of the same Docker. */
  const twin = (from: Machine) => {
    const Labels = { ...from.options.Labels, "secondfire.pilotOwner": "another-installation" };
    turnedOn("twin", { ...from.options, Labels });
  };
  const here = () => beside().map(({ id }) => id);

  it("never touches the one another installation has for the same bot and job", async () => {
    const one = bot("bot-1");
    await one.begin();
    twin(beside()[0]!);
    await one.begin("the-next-job");
    expect(here()).toHaveLength(2);
    await stopPilotBrowser(one.beside);
    expect(here()).toEqual(["twin"]);
    await sweepPilotBrowsers();
    expect(here()).toEqual(["twin"]);
  });

  it("runs and turns off nothing for a request that names another bot, space, job or computer", async () => {
    const one = bot("bot-1");
    await one.begin("job-1");
    const [own] = here();
    twin(beside()[0]!);
    const app = new Hono();
    registerFreefall(app as never);
    const end = async (id: string, name: string, space: string, job: string) => {
      const reply = await app.request(`/computers/${id}/freefall`, {
        method: "POST",
        headers: { "x-rakazo-bot-id": name, "x-rakazo-space-id": space },
        body: JSON.stringify({ command: "freefall_pilot", op: "end", job }),
      });
      return reply.json();
    };
    host.calls = [];
    for (const [id, name, space, job] of [
      [own!, "pilot-bot-2", "space", "job-1"],
      [own!, "pilot-bot-1", "another", "job-1"],
      [own!, "pilot-bot-1", "space", "job-2"],
      ["twin", "pilot-bot-1", "space", "job-1"],
      // The bot's own computer, where the server of an earlier version still sends a job.
      ["bot-1", "bot-1", "space", "job-1"],
    ] as const)
      expect(await end(id, name, space, job)).toMatchObject({ ok: false, uncertain: true });
    expect(host.calls).toEqual([]);
    expect(here()).toHaveLength(2);
    await endPilotBrowser(own!);
    expect(here()).toEqual(["twin"]);
  });

  it("turns off nothing when Stop only asks, and says that Pilot's is still on", async () => {
    const one = bot("bot-1");
    await one.begin();
    const look = () => stopPilotComputer("bot-1", "bot-1", "space", one.boot, true);
    expect(await look()).toEqual({ ok: false });
    host.machines.get("bot-1")!.running = false;
    expect(await look()).toEqual({ ok: false });
    // Nor when the computer turns out to be somebody else's.
    expect(await stopPilotComputer("bot-1", "bot-2", "space", one.boot)).toEqual({ ok: false });
    expect(beside()).toHaveLength(1);
    await stopPilotBrowser(one.beside);
    expect(await look()).toEqual({ ok: true, stopped: true });
  });
});

describe("what is left on Docker", () => {
  it("leaves no network after a computer that could not be created", async () => {
    host.full = true;
    expect(await bot("bot-1").begin()).toEqual({ ok: false, error: "off" });
    await vi.waitFor(() => expect(host.networks.size).toBe(0));
  });

  it("leaves none after a computer that Docker had removed by itself", async () => {
    await bot("bot-1").begin();
    const [own] = beside();
    host.machines.delete(own!.id);
    own!.ended.resolve();
    await vi.waitFor(() => expect(host.networks.size).toBe(0));
  });

  it("tries again until Docker let go of what is left from before", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    await bot("bot-1").begin();
    const [own] = beside();
    host.busy = 2;
    host.stuck = true;
    own!.ended.resolve();
    await vi.advanceTimersByTimeAsync(500);
    expect(beside()).toHaveLength(1);
    host.stuck = false;
    await vi.advanceTimersByTimeAsync(60_000);
    expect(beside()).toEqual([]);
    expect(host.networks.size).toBe(0);
  });

  it("keeps nobody else waiting for a start that Docker does not answer, and removes it when it comes late", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    const docker = deferred<void>();
    host.creating = docker.promise;
    const stuck = bot("bot-1");
    const waiting = stuck.begin();
    await vi.advanceTimersByTimeAsync(10);
    expect(await bot("bot-2").begin()).toMatchObject({ ok: true });
    await vi.advanceTimersByTimeAsync(45_000);
    expect(await waiting).toEqual({ ok: false, error: "off" });
    // Its network does not wait for that answer.
    await vi.advanceTimersByTimeAsync(5_000);
    expect(host.networks.size).toBe(1);
    docker.resolve();
    await vi.advanceTimersByTimeAsync(5_000);
    expect(beside().map(({ options }) => options.Labels["rakazo.botId"])).toEqual(["pilot-bot-2"]);
    expect(host.networks.size).toBe(1);
    expect(await stuck.begin()).toMatchObject({ ok: true });
  });
});
