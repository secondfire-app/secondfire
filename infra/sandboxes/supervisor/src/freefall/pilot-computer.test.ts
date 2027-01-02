import { mkdtempSync } from "node:fs";
import { cp, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { Duplex, PassThrough } from "node:stream";
import { setTimeout } from "node:timers/promises";
import { deferred } from "@secondfire/core/test-async";
import * as logging from "@secondfire/logging";
import { Hono } from "hono";
import { afterAll, afterEach, beforeEach, describe, expect, it, onTestFinished, vi } from "vitest";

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
  /** By Docker's own id: two can have the same name. */
  networks: new Map<string, { Name: string; Labels: Record<string, string> }>(),
  /** What a search says of a network that is another one by the time it is looked at. */
  listed: new Map<string, Record<string, string>>(),
  /** Docker does not answer a search for computers. */
  deaf: false,
  /** Docker calls in the order they came. */
  calls: [] as string[],
  /** Docker does not answer a removal. */
  stuck: false,
  /** Docker does not say what a computer is. */
  blind: false,
  /** What an answer about a computer, true when it was asked for, takes to come. */
  looking: undefined as Promise<void> | undefined,
  /** How many computers Docker created: no two have the same id. */
  created: 0,
  /** Nothing can be run in a computer. */
  mute: false,
  /** What the computer answers to whatever is run in it. */
  said: undefined as object | undefined,
  /** Runs as a computer gives that answer. */
  onSaid: undefined as (() => void) | undefined,
  /** What whatever is run in a computer waits for. */
  slow: undefined as Promise<void> | undefined,
  /** What a creation waits for before it does anything, and what one fails with once its network is there. */
  creating: undefined as Promise<void> | undefined,
  /** What the creation of a network waits for. */
  joining: undefined as Promise<void> | undefined,
  full: false,
  /** The line to Docker breaks as it is asked for a computer: this creates that one, whenever it is called. */
  lost: undefined as ((create: () => void) => void) | undefined,
  /** How many removals of a network fail. */
  busy: 0,
  /** Runs as a computer starts, after its process began. */
  onStart: undefined as ((id: string) => void) | undefined,
  /** What the image says of itself. */
  image: {} as Record<string, string>,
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
    inspect: async () => {
      if (host.blind) throw new Error("Docker is not answering");
      const said = {
        Id: id,
        State: { Running: find().running, StartedAt: `${id}-start` },
        Config: { Labels: find().options.Labels, Env: find().options.Env },
        HostConfig: find().options.HostConfig,
        NetworkSettings: { Networks: {} },
      };
      if (host.looking) host.calls.push(`look ${id}`);
      await host.looking;
      return said;
    },
    start: async () => {
      find().running = true;
      host.onStart?.(id);
    },
    exec: async ({ Tty }: { Tty?: boolean } = {}) => {
      host.calls.push(`exec ${id}`);
      await host.slow;
      if (host.mute) throw new Error("no such process");
      if (!host.said) return { start: async () => new PassThrough() };
      // What tells this start of it apart.
      if (Tty) return { start: async () => new PassThrough().end("start:1") };
      host.onSaid?.();
      const text = Buffer.from(JSON.stringify(host.said));
      const head = Buffer.from([1, 0, 0, 0, 0, 0, 0, text.length]);
      const stream = new Duplex({ read: () => undefined, write: (_chunk, _how, done) => done() });
      stream.push(Buffer.concat([head, text]));
      stream.push(null);
      return { start: async () => stream, inspect: async () => ({ ExitCode: 0 }) };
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

/** What Docker finds by label: a name alone, or with its value. */
function wears(labels: Record<string, string>, wanted: string[]) {
  return wanted.every((one) => {
    const [name = "", ...value] = one.split("=");
    return value.length ? labels[name] === value.join("=") : name in labels;
  });
}

vi.mock("dockerode", () => ({
  default: class {
    getContainer = container;
    getImage = () => ({
      inspect: async () => ({ Config: { Cmd: ["/start"], Labels: host.image } }),
    });
    getNetwork = (named: string) => {
      const id = () =>
        [...host.networks].find(([Id, { Name }]) => Id === named || Name === named)?.[0];
      return {
        inspect: async () => {
          const Id = id();
          if (!Id) throw missing();
          return { Id, ...host.networks.get(Id) };
        },
        disconnect: async () => undefined,
        remove: async () => {
          if (host.busy-- > 0) throw new Error("network has active endpoints");
          host.networks.delete(id()!);
        },
      };
    };
    listNetworks = async ({ filters }: { filters: { label: string[] } }) =>
      [...host.networks].flatMap(([Id, one]) => {
        const Labels = host.listed.get(Id) ?? one.Labels;
        return wears(Labels, filters.label) ? [{ Id, ...one, Labels }] : [];
      });
    createNetwork = async ({ Name, Labels }: { Name: string; Labels: Record<string, string> }) => {
      const { joining } = host;
      host.joining = undefined;
      await joining;
      host.networks.set(`${Name}-id`, { Name, Labels });
    };
    listContainers = async ({ filters }: { filters: { label?: string[] } }) => {
      if (host.deaf) throw new Error("Docker is not answering");
      return [...host.machines.values()]
        .filter(({ options }) => filters.label && wears(options.Labels, filters.label))
        .map(({ id, options }) => ({ Id: id, Labels: options.Labels }));
    };
    createContainer = async (options: Created) => {
      const { creating } = host;
      host.creating = undefined;
      await creating;
      if (host.full) throw new Error("no space left on device");
      const create = () => turnedOn(`${options.name}-${++host.created}`, options, false);
      if (!host.lost) return create();
      host.lost(create);
      throw new Error("socket hang up");
    };
  },
}));
vi.mock("./pilot-files.js", () => ({
  passPilotFiles: async () => {
    throw new Error("The bot's computer is gone");
  },
}));
vi.stubEnv("SECONDFIRE_PILOT_COMPUTERS", "2");
vi.stubEnv("SANDBOX_COMPUTER_EGRESS", "open");
const data = mkdtempSync(path.join(tmpdir(), "pilot-supervisor-"));
vi.stubEnv("DATA_DIR", data);
afterAll(() => rm(data, { recursive: true, force: true }));

const {
  dropPilotBrowser,
  endPilotBrowser,
  holdPilot,
  resolvePilotComputerLimit,
  startPilotBrowser,
  stopPilotBrowser,
  sweepPilotBrowsers,
} = await import("./pilot-computer.js");
const { registerFreefall } = await import("./engine.js");
const { stopPilotComputer } = await import("./stop-gate.js");
const { pilotRequest } = await import("./pilot-work.js");
const { withBotLifecycleLock } = await import("../locks.js");

function turnedOn(id: string, options: Partial<Created>, running = true) {
  host.machines.set(id, {
    id,
    running,
    ended: deferred<void>(),
    options: { name: id, Env: [], Labels: {}, HostConfig: {}, ...options },
  });
  return container(id);
}

const here = { startPilotBrowser, pilotRequest };
/** From here on a supervisor finds what the one before left in the data folder, and no lock. */
async function unlocked() {
  const left = mkdtempSync(path.join(tmpdir(), "pilot-supervisor-"));
  onTestFinished(() => rm(left, { recursive: true, force: true }));
  await cp(process.env.DATA_DIR!, left, { recursive: true });
  vi.stubEnv("DATA_DIR", left);
}
/** Another supervisor, which knows nothing of what this one did. */
async function another() {
  vi.resetModules();
  const { pilotRequest } = await import("./pilot-work.js");
  return { ...(await import("./pilot-computer.js")), pilotRequest };
}

/** The name of the one start of a job, where a test does not ask for more. */
const starts = new Map<string, string>();
const startOf = (job: string) => {
  const start = starts.get(job) ?? crypto.randomUUID();
  starts.set(job, start);
  return start;
};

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
    begin: (
      job = `${name}-job`,
      { person = `${name}-person`, start = startOf(job), from = here } = {},
    ) =>
      from.pilotRequest.run({ id: name, boot, signal }, () =>
        from.startPilotBrowser(name, name, "space", { job, start, person }, signal),
      ),
    drop: (job: string, start: string | null = startOf(job)) =>
      pilotRequest.run({ id: name, boot, signal }, () =>
        dropPilotBrowser(name, name, "space", { job, start: start ?? undefined }),
      ),
  };
}
const beside = () =>
  [...host.machines.values()].filter(({ options }) => options.Labels["secondfire.pilot"]);

const reset = {
  deaf: false,
  stuck: false,
  blind: false,
  looking: undefined,
  mute: false,
  said: undefined,
  onSaid: undefined,
  slow: undefined,
  creating: undefined,
  joining: undefined,
  full: false,
  lost: undefined,
  busy: 0,
  onStart: undefined,
  image: { "secondfire.pilot.passage": "1" },
};
beforeEach(() => {
  // Also for a module that a test loads again.
  vi.stubEnv("DATA_DIR", data);
  host.machines.clear();
  host.networks.clear();
  host.listed.clear();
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
    expect(HostConfig.NetworkMode).toBe([...host.networks.values()][0]!.Name);
    expect(Env).toContain("TZ=Europe/Rome");
    expect(Env).toContain("SECONDFIRE_PILOT_BROWSER=1");
    expect(Env.join()).not.toContain("of-the-bot");
    expect(Labels["rakazo.botId"]).toBe("pilot-bot-1");
  });

  it("starts none from an earlier image, whose browser goes out by itself", async () => {
    const before = host.created;
    host.image = { "secondfire.pilot.fresh": "1" };
    expect(await bot("bot-1").begin()).toEqual({ ok: false, error: "off" });
    expect(host.created).toBe(before);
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

  it("never lets one person have every place", async () => {
    vi.stubEnv("SECONDFIRE_PILOT_COMPUTERS", "3");
    const [full, yours] = [
      { ok: false, error: "full" },
      { ok: false, error: "yours" },
    ];
    const mine = [bot("bot-1"), bot("bot-2"), bot("bot-3")];
    const begun = await Promise.all(
      mine.map((one) => one.begin(undefined, { person: "person-1" })),
    );
    expect(begun.filter((one) => one.ok)).toHaveLength(2);
    expect(begun).toContainEqual(yours);
    expect(await bot("bot-4").begin(undefined, { person: "person-2" })).toMatchObject({ ok: true });
    expect(await bot("bot-5").begin(undefined, { person: "person-2" })).toEqual(full);
    vi.stubEnv("SECONDFIRE_PILOT_COMPUTERS", "2");
    for (const { id } of beside()) await endPilotBrowser(id);
    expect(await mine[0]!.begin("again", { person: "person-1" })).toMatchObject({ ok: true });
    expect(await mine[1]!.begin("again", { person: "person-1" })).toEqual(yours);
    expect(await bot("bot-4").begin("again", { person: "person-2" })).toMatchObject({ ok: true });
    // Where there is one place, nobody can leave it to others.
    vi.stubEnv("SECONDFIRE_PILOT_COMPUTERS", "1");
    for (const { id } of beside()) await endPilotBrowser(id);
    expect(await mine[0]!.begin("alone", { person: "person-1" })).toMatchObject({ ok: true });
    expect(await mine[1]!.begin("alone", { person: "person-1" })).toEqual(yours);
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
    const first = await one.begin("found-1");
    expect(await one.begin("found-1")).toEqual(first);
    expect(beside()).toHaveLength(1);
    expect(host.calls.filter((call) => call.startsWith("remove"))).toEqual([]);
    await one.drop("found-2");
    expect(beside()).toHaveLength(1);
    await one.drop("found-1");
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

  it("calls Pilot's own gone only once Docker does not know it any more, however long it is off", async () => {
    const id = "a".repeat(64);
    const Labels = {
      ...{ "rakazo.managed": "true", "rakazo.botId": "pilot-bot-1", "rakazo.spaceId": "space" },
      "secondfire.pilot": "bot-1 bot-1-start",
    };
    turnedOn(id, { Labels }, false);
    const look = () => stopPilotComputer(id, "pilot-bot-1", "space", `${id}-start`, true);
    expect(await look()).toEqual({ ok: false });
    host.machines.delete(id);
    expect(await look()).toEqual({ ok: true, stopped: true });
  });

  it("ends one start of a job, and never the next one of the same job", async () => {
    const [first, next] = [crypto.randomUUID(), crypto.randomUUID()];
    const one = bot("bot-1");
    await one.begin("starts-1", { start: first });
    await one.drop("starts-1", first);
    expect(beside()).toEqual([]);
    const begun = await one.begin("starts-1", { start: next });
    expect(begun).toMatchObject({ ok: true });
    // A late word about the first, and a late request for it.
    await one.drop("starts-1", first);
    expect(await one.begin("starts-1", { start: first })).toEqual({ ok: false, error: "off" });
    expect(here()).toHaveLength(1);
    expect(await one.begin("starts-1", { start: next })).toEqual(begun);
    await one.drop("starts-1", next);
    expect(beside()).toEqual([]);
  });

  it("ends none that has a name for a word that names none, before it starts or after", async () => {
    const one = bot("bot-1");
    const start = crypto.randomUUID();
    // What an earlier version left in the queue.
    await one.drop("named-1", null);
    expect(await one.begin("named-1", { start })).toMatchObject({ ok: true });
    await one.drop("named-1", null);
    expect(here()).toHaveLength(1);
    await one.drop("named-1", start);
    expect(beside()).toEqual([]);
  });

  it("does not call a start over while Docker may still create its computer", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    const docker = deferred<void>();
    host.creating = docker.promise;
    const one = bot("bot-1");
    const start = crypto.randomUUID();
    const begun = one.begin("slow-1", { start });
    await vi.advanceTimersByTimeAsync(46_000);
    expect(await begun).toEqual({ ok: false, error: "off" });
    let over = false;
    const dropped = one.drop("slow-1", start).then(() => {
      over = true;
    });
    await vi.advanceTimersByTimeAsync(1_000);
    host.machines.get("bot-1")!.running = false;
    expect(await stopPilotComputer("bot-1", "bot-1", "space", one.boot, true)).toEqual({
      ok: false,
    });
    expect(over).toBe(false);
    docker.resolve();
    await dropped;
    expect(beside()).toEqual([]);
  });

  it.each([
    ["the computer", "creating"],
    ["its network", "joining"],
  ] as const)(
    "lets Stop and the end finish although Docker never answers for %s",
    async (_name, asked) => {
      vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
      host[asked] = new Promise(() => {});
      const one = bot("bot-1");
      const begun = one.begin(asked);
      await vi.advanceTimersByTimeAsync(46_000);
      expect(await begun).toEqual({ ok: false, error: "off" });
      host.machines.get("bot-1")!.running = false;
      const look = () => stopPilotComputer("bot-1", "bot-1", "space", one.boot, true);
      expect(await look()).toEqual({ ok: false });
      // From here on it is what Docker says that counts, and it has to say it.
      host.deaf = true;
      await vi.advanceTimersByTimeAsync(60_000);
      expect(await look()).toEqual({ ok: false });
      host.deaf = false;
      await vi.advanceTimersByTimeAsync(60_000);
      expect(await look()).toEqual({ ok: true, stopped: true });
      expect(await one.drop(asked)).toEqual({ ok: false, error: "off" });
      expect(await stopPilotComputer("bot-1", "bot-1", "space", one.boot)).toEqual({
        ok: true,
        stopped: true,
      });
    },
  );
});

it("keeps the supervisor lock exclusive without leaving a journal for the next update", async () => {
  const folder = mkdtempSync(path.join(tmpdir(), "pilot-lock-"));
  vi.stubEnv("DATA_DIR", folder);
  const first = await another();
  const lock = await first.holdPilot();
  try {
    expect(await readdir(folder)).toEqual(["pilot-supervisor.lock"]);
    await expect((await another()).holdPilot()).rejects.toThrow("Another supervisor");
  } finally {
    lock.close();
    await rm(folder, { recursive: true, force: true });
  }
});

it("does nothing of Pilot's where another supervisor of the installation has it, and says why", async () => {
  await holdPilot();
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
  const one = bot("bot-1");
  await one.begin("job-1");
  bot("bot-2");
  const [own] = beside();
  const second = await another();
  const app = new Hono();
  (await import("./engine.js")).registerFreefall(app as never);
  host.calls = [];
  void second.sweepPilotBrowsers();
  await vi.advanceTimersByTimeAsync(120_000);
  const ask = async (id: string, name: string, body: object, headers = {}) => {
    const from = { id, boot: `${id}-start`, signal: new AbortController().signal };
    const reply = await second.pilotRequest.run(from, () =>
      app.request(`/computers/${id}/freefall`, {
        method: "POST",
        headers: { "x-rakazo-bot-id": name, "x-rakazo-space-id": "space", ...headers },
        body: JSON.stringify(body),
      }),
    );
    return [reply.status, await reply.json()];
  };
  const refused = [409, { ok: false, error: "pilot_elsewhere" }];
  const start = { command: "freefall_computer", job: "job-1", start: startOf("job-1") };
  const stop = { command: "freefall_stop", boot: "bot-1-start" };
  const told = { "x-secondfire-pilot-beside": "1" };
  expect(await ask("bot-2", "bot-2", { ...start, person: "ada" })).toEqual(refused);
  expect(await ask("bot-1", "bot-1", { ...start, off: true })).toEqual(refused);
  expect(await ask("bot-1", "bot-1", stop, told)).toEqual(refused);
  expect(await ask("bot-1", "bot-1", { ...stop, check: true }, told)).toEqual(refused);
  const end = { command: "freefall_pilot", op: "end", job: "job-1" };
  expect(await ask(own!.id, "pilot-bot-1", end)).toEqual(refused);
  expect(beside()).toEqual([own]);
  expect([host.calls, host.networks.size]).toEqual([[], 1]);
  expect(host.machines.get("bot-1")!.running).toBe(true);
  // A bot without Pilot stops here as ever.
  host.machines.get("bot-2")!.running = false;
  expect(await ask("bot-2", "bot-2", { ...stop, boot: "bot-2-start" })).toEqual([
    200,
    { ok: true, stopped: true },
  ]);
  expect(await bot("bot-2").begin()).toMatchObject({ ok: true });
});

describe("Stop of a start where Pilot had nothing", () => {
  const stopped = { ok: true, stopped: true };
  const stop = (name: string, check = false, told = false, from = stopPilotComputer) => {
    host.machines.get(name)!.running = false;
    return from(name, name, "space", `${name}-start`, check, false, told);
  };

  it("asks Docker for no computer of Pilot's, while one that had a job still needs that answer", async () => {
    bot("bot-1");
    await bot("bot-2").begin();
    host.deaf = true;
    for (const check of [false, true]) {
      expect(await stop("bot-1", check)).toEqual(stopped);
      // Another bot's job, or what the server remembers of one from long ago, changes nothing for this one.
      expect(await stop("bot-1", check, true)).toEqual(stopped);
      expect(await stop("bot-2", check)).toEqual({ ok: false });
    }
    host.deaf = false;
    expect(await stop("bot-2")).toEqual(stopped);
    expect(beside()).toEqual([]);
  });

  it("looks for what an earlier process left there, when the server knows of a job", async () => {
    await bot("bot-1").begin();
    bot("bot-2");
    const [own] = beside();
    vi.resetModules();
    const later = await import("./stop-gate.js");
    host.deaf = true;
    expect(await stop("bot-1", false, true, later.stopPilotComputer)).toEqual({ ok: false });
    expect(await stop("bot-2", false, false, later.stopPilotComputer)).toEqual(stopped);
    host.deaf = false;
    expect(beside()).toEqual([own]);
    expect(await stop("bot-1", false, true, later.stopPilotComputer)).toEqual(stopped);
    expect(beside()).toEqual([]);
  });
});

describe("a job that is over before its computer was asked for", () => {
  it("gets none when the request to start comes after the one to end", async () => {
    const one = bot("bot-1");
    await one.drop("early-1");
    expect(await one.begin("early-1")).toEqual({ ok: false, error: "off" });
    expect(beside()).toEqual([]);
    expect(host.networks.size).toBe(0);
    expect(await one.begin("early-2")).toMatchObject({ ok: true });
  });

  it("keeps none that was still starting", async () => {
    const one = bot("bot-1");
    let ended: Promise<unknown> | undefined;
    host.onStart = () => {
      ended = one.drop("halfway-1");
    };
    expect(await one.begin("halfway-1")).toEqual({ ok: false, error: "off" });
    await ended;
    expect(beside()).toEqual([]);
  });
});

describe("a server and a supervisor of different versions", () => {
  const app = new Hono();
  registerFreefall(app as never);
  const ask = async (id: string, name: string, body: object, boot = "bot-1-start") => {
    const { signal } = new AbortController();
    const reply = await pilotRequest.run({ id, boot, signal }, () =>
      app.request(`/computers/${id}/freefall`, {
        method: "POST",
        headers: {
          ...{ "x-rakazo-bot-id": name, "x-rakazo-space-id": "space" },
          ...{ "x-rakazo-screen-id": "screen", "x-rakazo-screen-lease-id": "run:1" },
        },
        body: JSON.stringify(body),
      }),
    );
    return (await reply.json()) as { ok: boolean; computer: { id: string; botId: string } };
  };
  const before = { command: "freefall_computer", job: "job-1", start: crypto.randomUUID() };
  const start = { ...before, person: "ada" };

  it("turns on none for a server that does not say whose job it is, and tells the others what it knows", async () => {
    bot("bot-1");
    expect(await ask("bot-1", "bot-1", before)).toMatchObject({ ok: false });
    expect(beside()).toEqual([]);
    const reply = await ask("bot-1", "bot-1", start);
    const { id } = beside()[0]!;
    const knows = ["sign-ins", "files", "person", "slow", "wrong", "passage", "cut", "long-report"];
    expect(reply).toEqual({
      ok: true,
      computer: { id, botId: "pilot-bot-1", boot: `${id}-start`, knows },
    });
  });

  it("turns the computer off at the end whatever else the server asks for", async () => {
    bot("bot-1");
    const { computer } = await ask("bot-1", "bot-1", start);
    host.mute = true;
    await ask(computer.id, computer.botId, {
      command: "freefall_pilot",
      op: "end",
      job: "job-1",
      later: { version: 2 },
    });
    expect(beside()).toEqual([]);
  });

  const site = "https://shop.example";
  const open = {
    ...{ command: "freefall_pilot", op: "open", url: `${site}/`, sites: [site] },
    left: 10 * 60_000,
  };
  const minutes = (count: number) => vi.advanceTimersByTimeAsync(count * 60_000);

  it("takes the browser from its person after ten minutes, with nobody left to ask, until it is gone", async () => {
    bot("bot-1");
    const { computer } = await ask("bot-1", "bot-1", start);
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    await ask(computer.id, computer.botId, open);
    await minutes(10);
    // What they gave back at the last moment still finds it.
    expect(beside()).toHaveLength(1);
    host.stuck = true;
    await minutes(1);
    expect(beside()).toHaveLength(1);
    host.stuck = false;
    await minutes(1);
    expect(beside()).toEqual([]);
  });

  it("lets the end that was asked for in time finish", async () => {
    bot("bot-1");
    const { computer } = await ask("bot-1", "bot-1", start);
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    await ask(computer.id, computer.botId, open);
    host.said = { ok: true, ended: { sure: true, none: true } };
    const closed = deferred<void>();
    host.slow = closed.promise;
    await minutes(10);
    const command = { command: "freefall_pilot", op: "end", job: "job-1", theirs: `${site}/` };
    const end = ask(computer.id, computer.botId, command, `${computer.id}-start`);
    await minutes(0.5);
    expect(beside()).toHaveLength(1);
    closed.resolve();
    expect(await end).toMatchObject({ ended: { sure: true } });
    expect(beside()).toEqual([]);
  });

  const end = { command: "freefall_pilot", op: "end", job: "job-1" };

  it("goes off when the end that was asked for never finishes, however often it is asked", async () => {
    bot("bot-1");
    const { computer } = await ask("bot-1", "bot-1", start);
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    await ask(computer.id, computer.botId, open);
    host.said = { ok: true, ended: { sure: true, none: true } };
    host.slow = new Promise(() => undefined);
    await minutes(10);
    for (let asked = 0; asked < 3; asked += 1) {
      void ask(computer.id, computer.botId, end, `${computer.id}-start`);
      expect(beside()).toHaveLength(1);
      await minutes(0.75);
    }
    expect(beside()).toEqual([]);
  });

  it("goes off when Docker did not say what it is as its end was asked for", async () => {
    bot("bot-1");
    const { computer } = await ask("bot-1", "bot-1", start);
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    await ask(computer.id, computer.botId, open);
    const closing = deferred<void>();
    host.said = { ok: true, ended: { sure: true, none: true } };
    host.slow = closing.promise;
    const asked = ask(computer.id, computer.botId, end, `${computer.id}-start`);
    await minutes(0);
    host.blind = true;
    closing.resolve();
    expect(await asked).toMatchObject({ ok: false, uncertain: true });
    host.blind = false;
    await minutes(0.5);
    expect(beside()).toEqual([]);
  });

  it("takes nothing from the job that goes on in another one", async () => {
    bot("bot-1");
    const first = await ask("bot-1", "bot-1", start);
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    await ask(first.computer.id, first.computer.botId, open);
    await ask(first.computer.id, first.computer.botId, {
      ...{ command: "freefall_pilot", op: "end", job: "job-1", theirs: `${site}/` },
    });
    expect(beside()).toEqual([]);
    const next = await ask("bot-1", "bot-1", start);
    await minutes(12);
    expect(beside().map(({ id }) => id)).toEqual([next.computer.id]);
  });

  it("ends no other computer of the same job when an end of the first one goes on late", async () => {
    bot("bot-1");
    const first = await ask("bot-1", "bot-1", start);
    const looked = deferred<void>();
    host.said = { ok: true, ended: { sure: true, none: true } };
    host.onSaid = () => {
      host.looking = looked.promise;
    };
    const late = ask(first.computer.id, first.computer.botId, end, `${first.computer.id}-start`);
    await vi.waitFor(() => expect(host.calls).toContain(`look ${first.computer.id}`));
    Object.assign(host, { looking: undefined, onSaid: undefined });
    host.machines.get(first.computer.id)!.ended.resolve();
    host.machines.delete(first.computer.id);
    const next = await ask("bot-1", "bot-1", start);
    expect(next.computer.id).not.toBe(first.computer.id);
    looked.resolve();
    await late;
    await setTimeout(20);
    expect(beside().map(({ id }) => id)).toEqual([next.computer.id]);
  });

  it("passes on what the site knew of its person, and writes none of it in a log", async () => {
    const log = Object.fromEntries(
      ["error", "warn", "info", "debug"].map((level) => [level, vi.fn()]),
    );
    vi.spyOn(logging, "getLogger").mockReturnValue(log as never);
    bot("bot-1");
    const { computer } = await ask("bot-1", "bot-1", start);
    const cookie = {
      ...{ name: "sso", value: "biscotto-comune-1", path: "/" },
      domain: ".example",
    };
    const ended = { sure: true, none: true, theirs: [{ ...cookie, secure: true, httpOnly: true }] };
    host.said = { ok: true, ended };
    const asks = { ...end, theirs: `${site}/` };
    const reply = await ask(computer.id, computer.botId, asks, `${computer.id}-start`);
    expect(reply).toEqual({ ok: true, ended });
    const next = await ask("bot-1", "bot-1", start);
    host.said = undefined;
    host.mute = true;
    // The next computer does not take them: whatever is told of it is not told with them.
    const begun = {
      ...{ command: "freefall_pilot", op: "start", job: "job-1", url: `${site}/`, sites: [site] },
      ...{ theirs: ended.theirs, own: { wrote: [], shown: [] }, expiresAt: Date.now() + 60_000 },
    };
    expect(await ask(next.computer.id, next.computer.botId, begun)).toMatchObject({ ok: false });
    expect(JSON.stringify(Object.values(log).flatMap(({ mock }) => mock.calls))).not.toContain(
      cookie.value,
    );
    vi.mocked(logging.getLogger).mockRestore();
  });

  it("turns the computer off also when its files cannot be passed, and says so", async () => {
    bot("bot-1");
    const { computer } = await ask("bot-1", "bot-1", start);
    host.said = { ok: true, ended: { sure: true, files: [{ name: "a.pdf" }] } };
    expect(
      await ask(computer.id, computer.botId, { ...end, files: true }, `${computer.id}-start`),
    ).toEqual({
      ok: true,
      ended: { sure: true, files: [{ name: "a.pdf", why: "failed" }] },
    });
    expect(beside()).toEqual([]);
  });
});

describe("what is left on Docker", () => {
  it("removes nothing that is not Pilot's and of this installation at once", async () => {
    await bot("bot-1").begin();
    const [own] = beside();
    const [mine] = [...host.networks.values()];
    const { "secondfire.pilotOwner": owner, "secondfire.pilotJob": job } = own!.options.Labels;
    const key = mine!.Labels["secondfire.pilot"]!;
    const old = { "rakazo.computerOwner": owner!, "rakazo.botId": key };
    const theirs = { ...mine!.Labels, "secondfire.pilotOwner": "z", "rakazo.computerOwner": "z" };
    // The same name on another installation, a name from before names were told apart, and one with no word of Pilot.
    host.networks.set("theirs", { Name: mine!.Name, Labels: theirs });
    host.networks.set("changed", { Name: mine!.Name, Labels: theirs });
    host.listed.set("changed", mine!.Labels);
    host.networks.set("historic", { Name: `rakazo-computer-${key}`, Labels: old });
    host.networks.set("unsaid", { Name: "rakazo-computer-pilot-notes", Labels: old });
    host.networks.set("renamed", { Name: "another-name", Labels: mine!.Labels });
    turnedOn("unsaid", {
      Labels: { "secondfire.pilotOwner": owner!, "secondfire.pilotJob": job! },
    });
    turnedOn("theirs", { Labels: { ...own!.options.Labels, "secondfire.pilotOwner": "z" } });
    for (const id of ["unsaid", "theirs", "bot-1"])
      await expect(endPilotBrowser(id)).rejects.toThrow("on this installation");
    await endPilotBrowser(own!.id);
    await sweepPilotBrowsers();
    expect([...host.networks.keys()]).toEqual([
      ...["theirs", "changed", "historic", "unsaid", "renamed"],
    ]);
    expect([...host.machines.keys()]).toEqual(["bot-1", "unsaid", "theirs"]);
  });

  it("leaves no network after a computer that could not be created", async () => {
    host.full = true;
    expect(await bot("bot-1").begin()).toEqual({ ok: false, error: "off" });
    await vi.waitFor(() => expect(host.networks.size).toBe(0));
  });

  it.each([
    ["this process", false],
    ["the next one", true],
  ])("removes what Docker created long after its answer was lost, in %s", async (_name, again) => {
    vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
    await unlocked();
    vi.resetModules();
    const locks = vi.spyOn(DatabaseSync.prototype, "exec");
    onTestFinished(() => locks.mockRestore());
    const before = await import("./pilot-computer.js");
    await before.sweepPilotBrowsers();
    let create = () => {};
    host.lost = (late) => {
      create = late;
    };
    const one = bot("bot-1");
    const { signal } = new AbortController();
    const of = { job: "lost-1", start: crypto.randomUUID(), person: "person-1" };
    // The store that says which start of the bot's computer asks is of these modules too.
    const asks = (await import("./pilot-work.js")).pilotRequest;
    const from = { id: "bot-1", boot: one.boot, signal };
    expect(
      await asks.run(from, () => before.startPilotBrowser("bot-1", "bot-1", "space", of, signal)),
    ).toEqual({ ok: false, error: "off" });
    await asks.run(from, () => before.dropPilotBrowser("bot-1", "bot-1", "space", of));
    if (again) {
      vi.clearAllTimers();
      // The first one died, and the system let go of its lock.
      (locks.mock.contexts[0] as DatabaseSync).close();
      vi.resetModules();
    }
    // Nothing is left to do, and nobody looks right now.
    await (again ? await import("./pilot-computer.js") : before).sweepPilotBrowsers();
    create();
    expect(beside().map(({ running }) => running)).toEqual([false]);
    await vi.advanceTimersByTimeAsync(11 * 60_000);
    await vi.waitFor(() => expect(beside()).toEqual([]));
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

  it("gives the same job a computer although Docker never answered for its first network", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    const docker = deferred<void>();
    host.joining = docker.promise;
    const one = bot("bot-1");
    const waiting = one.begin("the-job");
    await vi.advanceTimersByTimeAsync(45_000);
    expect(await waiting).toEqual({ ok: false, error: "off" });
    let again: unknown;
    const start = crypto.randomUUID();
    void one.begin("the-job", { start }).then((reply) => {
      again = reply;
    });
    await vi.advanceTimersByTimeAsync(5_000);
    expect(again).toMatchObject({ ok: true });
    // The first one comes after all, and goes. The second is the one the job has.
    docker.resolve();
    await vi.advanceTimersByTimeAsync(5_000);
    expect(host.networks.size).toBe(1);
    expect(beside()).toHaveLength(1);
    expect(await one.begin("the-job", { start })).toEqual(again);
  });

  it("answers in time also when the turn of its bot does not come, and starts nothing afterwards", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    const before = deferred<void>();
    void withBotLifecycleLock("bot-1", () => before.promise);
    let answer: unknown;
    void bot("bot-1")
      .begin()
      .then((reply) => {
        answer = reply;
      });
    await vi.advanceTimersByTimeAsync(44_000);
    expect(answer).toBeUndefined();
    await vi.advanceTimersByTimeAsync(1_000);
    expect(answer).toEqual({ ok: false, error: "off" });
    before.resolve();
    await vi.advanceTimersByTimeAsync(5_000);
    expect([beside(), host.networks.size]).toEqual([[], 0]);
  });
});
