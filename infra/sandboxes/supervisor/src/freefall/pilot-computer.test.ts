import { PassThrough } from "node:stream";
import { deferred } from "@rakazo/core/test-async";
import { beforeEach, describe, expect, it, vi } from "vitest";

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
  networks: new Set<string>(),
  /** Docker calls in the order they came. */
  calls: [] as string[],
  /** Docker does not answer a removal. */
  stuck: false,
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
    exec: async () => ({ start: async () => new PassThrough() }),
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
      remove: async () => host.networks.delete(name),
    });
    createNetwork = async ({ Name }: { Name: string }) => host.networks.add(Name);
    listContainers = async ({ filters }: { filters: { label?: string[] } }) =>
      [...host.machines.values()]
        .filter(({ options }) =>
          filters.label?.every((wanted) => {
            const [name = "", ...value] = wanted.split("=");
            return value.length ? options.Labels[name] === value.join("=") : name in options.Labels;
          }),
        )
        .map(({ id, options }) => ({ Id: id, Labels: options.Labels }));
    createContainer = async (options: Created) => turnedOn(`${options.name}-id`, options, false);
  },
}));
vi.stubEnv("SECONDFIRE_PILOT_COMPUTERS", "2");
vi.stubEnv("SANDBOX_COMPUTER_EGRESS", "open");

const {
  endPilotBrowser,
  resolvePilotComputerLimit,
  startPilotBrowser,
  stopPilotBrowser,
  sweepPilotBrowsers,
} = await import("./pilot-computer.js");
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
  return {
    boot,
    begin: () =>
      pilotRequest.run({ id: name, boot, signal }, () =>
        startPilotBrowser(name, name, "space", signal),
      ),
  };
}
const beside = () =>
  [...host.machines.values()].filter(({ options }) => options.Labels["secondfire.pilot"]);

beforeEach(() => {
  host.machines.clear();
  host.networks.clear();
  Object.assign(host, { calls: [], stuck: false, onStart: undefined });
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
    expect(HostConfig.NetworkMode).toBe([...host.networks][0]);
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
    await stopPilotBrowser("bot-1", "bot-1", "another-start");
    await stopPilotBrowser("bot-1", "bot-2", one.boot);
    expect(beside()).toHaveLength(1);
    host.stuck = true;
    await expect(stopPilotBrowser("bot-1", "bot-1", one.boot)).rejects.toThrow();
    host.stuck = false;
    await stopPilotBrowser("bot-1", "bot-1", one.boot);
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
    expect(host.calls).toHaveLength(1);
  });

  it("is turned off when the supervisor starts again, unless another installation has it", async () => {
    await bot("bot-1").begin();
    turnedOn("elsewhere", { Labels: { "secondfire.pilot": "x y", "secondfire.pilotOwner": "z" } });
    await sweepPilotBrowsers();
    expect(beside().map(({ id }) => id)).toEqual(["elsewhere"]);
    expect(host.machines.has("bot-1")).toBe(true);
  });

  it("is the only one that the end of a job turns off", async () => {
    bot("bot-1");
    await endPilotBrowser("bot-1");
    expect(host.machines.has("bot-1")).toBe(true);
  });

  it("refuses a limit that is no number of computers", () => {
    expect(resolvePilotComputerLimit("")).toBe(2);
    for (const wrong of ["0", "1.5", "many"])
      expect(() => resolvePilotComputerLimit(wrong)).toThrow("SECONDFIRE_PILOT_COMPUTERS");
  });
});
