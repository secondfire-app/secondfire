import { randomUUID } from "node:crypto";
import { NoNumberBoughtError, RetryJobLaterError } from "@secondfire/adapter-kit";
import { withLease } from "@secondfire/db";
import { afterAll, afterEach, describe, expect, it, vi } from "vitest";
import { TelephonyEmulator } from "../providers/telephony/emulator/telephony-emulator.js";
import { openCallback } from "./callback/session.js";
import {
  fakeJobs,
  PHONE_CALL_INPUT,
  phoneCallFixture,
  postgresOnly,
} from "./phone-call.test-support.js";
import { PHONE_CALL_LEASE_MS, phoneCallLeaseKey } from "./phone-call-recovery.js";
import { userPhoneLine } from "./phone-lines.js";
import { phonePurchases, settlePhonePurchase } from "./secondfire-phone-line-once.js";

describe.runIf(postgresOnly)("a user's phone line", () => {
  const db = phoneCallFixture();
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllEnvs();
  });
  afterAll(() => db.close());

  /** Purchases that take a while, as with a real provider. */
  function slowPurchases() {
    const buy = db.telephony.buyNumber.bind(db.telephony);
    return vi.spyOn(db.telephony, "buyNumber").mockImplementation(async (request) => {
      await new Promise((resolve) => setTimeout(resolve, 200));
      return buy(request);
    });
  }

  it("is bought once when one approval, or two, are carried out at the same time", async () => {
    const run = await db.seed();
    // Two processes, each with a service of its own.
    const [one, two] = [db.service().calls, db.service().calls];
    const buy = slowPurchases();
    const dial = vi.spyOn(db.telephony, "placeCall");
    const owned = db.telephony.numbers.size;
    const approval = `approval-${randomUUID()}`;
    const [first, again, other] = await Promise.all([
      db.place(one, run, approval),
      db.place(two, run, approval),
      db.place(two, run),
    ]);
    expect(first).toEqual(again);
    expect(other).toMatchObject({ ok: true });
    expect(buy).toHaveBeenCalledOnce();
    expect(db.telephony.numbers.size).toBe(owned + 1);
    expect(dial).toHaveBeenCalledTimes(2);
  });

  it("does not make one user wait for another", async () => {
    const [one, two] = [await db.seed(), await db.seed()];
    const { calls } = db.service();
    const buy = vi.spyOn(db.telephony, "buyNumber");
    let other: Promise<unknown> | undefined;
    buy.mockImplementationOnce(async () => {
      buy.mockRestore();
      other = db.place(calls, two);
      await expect(other).resolves.toMatchObject({ ok: true });
      throw new Error("no numbers");
    });
    await expect(db.place(calls, one)).resolves.toHaveProperty("error");
    expect(other).toBeDefined();
  });

  const VOICE_URL = "http://127.0.0.1/inbound";
  const MINUTE = 60_000;
  const DAY = 24 * 60 * MINUTE;
  const UNCLEAR = { error: expect.stringContaining("may already have been bought") };
  type Deps = ReturnType<typeof purchases>["deps"];
  /** The person looks in the account, as Settings asks them to, and says it is not there. */
  async function absent(deps: Deps, run: { userId: string; spaceId: string }) {
    const desk = phonePurchases(() => deps);
    const shown = await desk.unsettled(run.userId);
    return shown && desk.declareAbsent(run, shown.id);
  }
  /** The number is paid for, but the answer is lost and the account's list lags behind. */
  function losesAnswer(telephony: TelephonyEmulator) {
    const buy = telephony.buyNumber.bind(telephony);
    vi.spyOn(telephony, "buyNumber").mockImplementationOnce(async (request) => {
      await buy(request);
      throw new Error("The answer was lost");
    });
    return vi.spyOn(telephony, "numbersNamed").mockResolvedValue([]);
  }
  function purchases(maxNumbers = 100) {
    const jobs = fakeJobs();
    const telephony = new TelephonyEmulator();
    const deps = {
      prisma: db.prisma,
      telephony,
      jobs,
      providerId: `emulator-${randomUUID()}`,
      limits: { maxNumbers, dailyCalls: 10, maxCallMinutes: 5 },
    };
    const { providerId: provider } = deps;
    const lines = () => db.fixture(() => db.prisma.phoneLine.findMany({ where: { provider } }));
    const open = () =>
      db.fixture(
        () =>
          db.prisma.$queryRaw<{ id: string }[]>`
            SELECT id FROM phone_line_purchases WHERE provider=${provider}`,
      );
    /** Time goes by: the stopped server's lease lapses and no request is under way any more. */
    const later = (ms: number) =>
      db.fixture(async () => {
        await db.prisma
          .$executeRaw`DELETE FROM leases WHERE key LIKE ${`phone-line:${provider}:%`}`;
        await db.prisma.$executeRaw`
          UPDATE phone_line_purchases SET started_at=started_at-${ms}::float8*interval '1 millisecond'
          WHERE provider=${provider}`;
      });
    const job = async () => {
      for (const { id } of await open())
        await settlePhonePurchase(deps, { provider, attemptId: id }).catch((error) => {
          if (!(error instanceof RetryJobLaterError)) throw error;
        });
    };
    return { deps, jobs, telephony, lines, open, later, job };
  }

  type Stop = "before" | "uncommitted" | "after";
  /** A server that stops for good at its nth step outside itself, with or without its effect. */
  function stopping({ deps }: ReturnType<typeof purchases>, at: number, how: Stop) {
    let steps = 0;
    const gone = () => Promise.reject(new Error("This server has stopped"));
    const step = async (work: (undo: boolean) => Promise<unknown>) => {
      const now = ++steps;
      if (now > at || (now === at && how === "before")) return gone();
      const result = await work(now === at && how === "uncommitted");
      return now === at ? gone() : result;
    };
    const watch = <T extends object>(target: T, names: string[]) =>
      new Proxy(target, {
        get(from, name) {
          const value = Reflect.get(from, name);
          if (typeof value !== "function" || !names.includes(String(name)))
            return typeof value === "function" ? value.bind(from) : value;
          return (...args: unknown[]) =>
            step((undo) => {
              if (undo && name === "$transaction")
                return value.call(from, async (tx: unknown) => {
                  await (args[0] as (tx: unknown) => Promise<unknown>)(tx);
                  return gone();
                });
              return value.apply(from, args);
            });
        },
      });
    return {
      deps: {
        ...deps,
        prisma: watch(deps.prisma, ["$transaction", "$executeRaw", "$queryRaw"]),
        telephony: watch(deps.telephony, ["buyNumber", "releaseNumber", "numbersNamed"]),
      },
      stopped: () => steps >= at,
    };
  }

  it.each<Stop>(["before", "uncommitted", "after"])(
    "is never paid for twice, wherever a server stops (%s the step)",
    async (how) => {
      const run = await db.seed();
      let reached = true;
      for (let at = 1; reached; at++) {
        const market = purchases();
        const { deps, telephony, lines, open, later, job } = market;
        const server = stopping(market, at, how);
        await userPhoneLine(server.deps, run, VOICE_URL).catch(() => undefined);
        reached = server.stopped();
        const paid = () => expect(telephony.numbers.size, `step ${at}`).toBeLessThanOrEqual(1);
        paid();
        // Another server is asked at once, then again when the first one is known to be gone.
        await later(0);
        await userPhoneLine(deps, run, VOICE_URL);
        paid();
        await job();
        paid();
        await later(11 * MINUTE);
        await job();
        // Only the person can tell that nothing was bought when the server stopped before asking.
        if (telephony.numbers.size === 0 && (await open()).length) {
          await expect(userPhoneLine(deps, run, VOICE_URL)).resolves.toEqual(UNCLEAR);
          await later(DAY);
          await job();
          await expect(absent(deps, run)).resolves.toBe("closed");
        }
        await expect(userPhoneLine(deps, run, VOICE_URL)).resolves.toHaveProperty("number");
        expect((await lines()).map(({ externalId }) => externalId)).toEqual([
          ...telephony.numbers.keys(),
        ]);
        expect(telephony.numbers.size).toBe(1);
        expect(await open()).toEqual([]);
        await db.fixture(() =>
          db.prisma.phoneLine.deleteMany({ where: { provider: deps.providerId } }),
        );
      }
    },
  );

  it("is the number the provider names when its answer was lost", async () => {
    const run = await db.seed();
    const { deps, telephony, lines } = purchases();
    const buy = telephony.buyNumber.bind(telephony);
    vi.spyOn(telephony, "buyNumber").mockImplementationOnce(async (request) => {
      await buy(request);
      throw new Error("The answer was lost");
    });
    const line = await userPhoneLine(deps, run, VOICE_URL);
    expect(line).toMatchObject({ number: [...telephony.numbers.values()][0]!.number });
    expect(await lines()).toHaveLength(1);
  });

  it.each(["cannot be asked", "names two numbers"])(
    "is not bought, and says so, while the provider %s",
    async (what) => {
      const run = await db.seed();
      const { deps, telephony, later, job, open } = purchases();
      const buy = vi.spyOn(telephony, "buyNumber").mockRejectedValue(new Error("lost"));
      const ask = vi.spyOn(telephony, "numbersNamed");
      if (what === "cannot be asked") ask.mockRejectedValue(new Error("unavailable"));
      else ask.mockResolvedValue(["PN-1", "PN-2"].map((id) => ({ externalId: id, number: id })));
      const release = vi.spyOn(telephony, "releaseNumber");
      for (const minutes of [0, 11, 60]) {
        await later(minutes * MINUTE);
        await expect(userPhoneLine(deps, run, VOICE_URL)).resolves.toEqual({
          error: expect.stringContaining("may already have been bought"),
        });
        await job();
      }
      expect(buy).toHaveBeenCalledOnce();
      expect(release).not.toHaveBeenCalled();
      expect(await open()).toHaveLength(1);
    },
  );

  it("is not bought again because the account does not list the first one yet", async () => {
    const run = await db.seed();
    const { deps, telephony, later, job, lines, open } = purchases();
    const list = losesAnswer(telephony);
    for (const minutes of [0, 11, 26 * 60]) {
      await later(minutes * MINUTE);
      await job();
      await expect(userPhoneLine(deps, run, VOICE_URL)).resolves.toEqual(UNCLEAR);
    }
    expect(telephony.numbers.size).toBe(1);
    list.mockRestore();
    // It showed up after all, so their word is not needed.
    await expect(absent(deps, run)).resolves.toBe("found");
    expect((await lines()).map(({ externalId }) => externalId)).toEqual([
      ...telephony.numbers.keys(),
    ]);
    expect(await open()).toEqual([]);
  });

  it("can be bought again once its own person says that the account does not have it", async () => {
    const [run, other] = [await db.seed(), await db.seed()];
    const { deps, jobs, telephony, later, open } = purchases();
    const desk = phonePurchases(() => deps);
    vi.spyOn(telephony, "buyNumber").mockRejectedValueOnce(new Error("lost"));
    await userPhoneLine(deps, run, VOICE_URL);
    const [{ id } = { id: "" }] = await open();
    // As long as the job still looks there is nothing to decide.
    expect(await desk.unsettled(run.userId)).toBeNull();
    await expect(desk.declareAbsent(run, id)).resolves.toBe("unchanged");
    await later(DAY);
    expect(await desk.unsettled(run.userId)).toEqual({
      id,
      name: `Secondfire ${id}`,
      date: expect.any(String),
    });
    expect(await desk.unsettled(other.userId)).toBeNull();
    await expect(desk.declareAbsent(other, id)).resolves.toBe("unchanged");
    const list = vi.spyOn(telephony, "numbersNamed").mockRejectedValueOnce(new Error("away"));
    await expect(desk.declareAbsent(run, id)).resolves.toBe("unavailable");
    list.mockRestore();
    expect(await open()).toHaveLength(1);
    await expect(desk.declareAbsent(run, id)).resolves.toBe("closed");
    expect(jobs.cancelIn).toHaveBeenCalledWith(expect.anything(), `phone_line.purchase:${id}`);
    const kept = await db.fixture(() =>
      db.prisma.auditEvent.findMany({
        where: { spaceId: run.spaceId, action: "phone.purchase_declared_absent" },
      }),
    );
    expect(kept).toEqual([
      expect.objectContaining({
        actorId: run.userId,
        metadata: { purchase: `Secondfire ${id}` },
      }),
    ]);
    await expect(userPhoneLine(deps, run, VOICE_URL)).resolves.toHaveProperty("number");
  });

  it("is bought on the next call when the provider certainly sold none", async () => {
    const run = await db.seed();
    const { deps, telephony, open } = purchases();
    vi.spyOn(telephony, "buyNumber").mockRejectedValueOnce(new NoNumberBoughtError("none left"));
    await expect(userPhoneLine(deps, run, VOICE_URL)).resolves.toHaveProperty("error");
    expect(await open()).toEqual([]);
    await expect(userPhoneLine(deps, run, VOICE_URL)).resolves.toHaveProperty("number");
  });

  it("goes back when nobody can have it, and nothing is bought until it did", async () => {
    const run = await db.seed();
    const { deps, telephony, open, job, later } = purchases();
    const release = vi.spyOn(telephony, "releaseNumber");
    release.mockRejectedValueOnce(new Error("unavailable"));
    release.mockRejectedValueOnce(new Error("unavailable"));
    // The space is deleted while the number is being bought, so the line cannot be recorded.
    const gone = { ...run, spaceId: "a-deleted-space" };
    await expect(userPhoneLine(deps, gone, VOICE_URL)).resolves.toHaveProperty("error");
    await expect(userPhoneLine(deps, run, VOICE_URL)).resolves.toHaveProperty("error");
    expect(telephony.numbers.size).toBe(1);
    expect(await open()).toHaveLength(1);
    await later(0);
    await job();
    expect(telephony.numbers.size).toBe(0);
    expect(await open()).toEqual([]);
  });

  it("is never given back when only its name says it is ours", async () => {
    const run = await db.seed();
    const { deps, telephony, job } = purchases();
    const buy = telephony.buyNumber.bind(telephony);
    vi.spyOn(telephony, "buyNumber").mockImplementationOnce(async (request) => {
      await buy(request);
      throw new Error("The answer was lost");
    });
    const release = vi.spyOn(telephony, "releaseNumber");
    await userPhoneLine(deps, { ...run, spaceId: "a-deleted-space" }, VOICE_URL);
    await job();
    expect(release).not.toHaveBeenCalled();
    expect(telephony.numbers.size).toBe(1);
  });

  it("is kept when an earlier release recorded a line meanwhile, and the extra one goes", async () => {
    const run = await db.seed();
    const { deps, telephony, lines, job } = purchases();
    const buy = telephony.buyNumber.bind(telephony);
    vi.spyOn(telephony, "buyNumber").mockImplementationOnce(async (request) => {
      const theirs = await buy(request);
      await db.fixture(() =>
        db.prisma.phoneLine.create({
          data: {
            ...theirs,
            provider: deps.providerId,
            userId: run.userId,
            spaceId: run.spaceId,
          },
        }),
      );
      return buy(request);
    });
    const given = await userPhoneLine(deps, run, VOICE_URL);
    await job();
    const [line] = await lines();
    expect(given).toEqual({ id: line!.id, number: line!.number });
    expect([...telephony.numbers.keys()]).toEqual([line!.externalId]);
  });

  it("does not go over the deployment's limit when two people buy at once", async () => {
    const [one, two] = [await db.seed(), await db.seed()];
    const { deps, telephony } = purchases(1);
    const results = await Promise.all([one, two].map((run) => userPhoneLine(deps, run, VOICE_URL)));
    expect(results.filter((result) => "number" in result)).toHaveLength(1);
    expect(telephony.numbers.size).toBe(1);
  });

  it("counts a purchase that becomes a line meanwhile only once toward the limit", async () => {
    const [one, two] = [await db.seed(), await db.seed()];
    const market = purchases(2);
    const { deps, telephony, job } = market;
    losesAnswer(telephony).mockResolvedValueOnce([]);
    await userPhoneLine(deps, one, VOICE_URL);
    vi.mocked(telephony.numbersNamed).mockRestore();
    let counted = false;
    /** The first person's purchase settles right after the second one's was counted. */
    const watched = <T extends object>(target: T): T =>
      new Proxy(target, {
        get(from, name) {
          const value = Reflect.get(from, name) as (...args: unknown[]) => Promise<unknown>;
          if (name === "$transaction")
            return (work: (tx: object) => unknown, options: unknown) =>
              value.call(from, (tx: object) => work(watched(tx)), options);
          if (name !== "$queryRaw") return typeof value === "function" ? value.bind(from) : value;
          return async (sql: TemplateStringsArray, ...values: unknown[]) => {
            const rows = await value.call(from, sql, ...values);
            if (!counted && sql.join("").includes("count(*)")) {
              counted = true;
              await job();
            }
            return rows;
          };
        },
      });
    const prisma = watched(deps.prisma);
    await expect(userPhoneLine({ ...deps, prisma }, two, VOICE_URL)).resolves.toHaveProperty(
      "number",
    );
    expect(counted).toBe(true);
    expect(telephony.numbers.size).toBe(2);
  });

  it("reports the answers given in words next to the numbers", async () => {
    vi.stubEnv("SECONDFIRE_PHONE_CALLBACKS", "1");
    const run = await db.seed();
    const { calls } = db.service();
    const callback = {
      fields: [
        { name: "Colour", type: "text" as const },
        { name: "Count", type: "number" as const },
      ],
    };
    const placed = await db.fixture(() =>
      calls.place(run, { ...PHONE_CALL_INPUT, callback }, randomUUID(), {}),
    );
    if ("error" in placed) throw new Error(placed.error);
    const { callId } = placed;
    await calls.answered({ ...run, id: callId });
    await db.fixture(async () => {
      const call = await db.prisma.phoneCall.findUniqueOrThrow({
        where: { id: callId },
        select: {
          id: true,
          userId: true,
          spaceId: true,
          botId: true,
          threadId: true,
          facts: true,
        },
      });
      await withLease(
        db.prisma,
        phoneCallLeaseKey(callId),
        { ttlMs: PHONE_CALL_LEASE_MS },
        async (lease) => {
          const session = openCallback(
            { prisma: db.prisma, connectors: [] as never },
            call,
            lease,
            lease.signal,
            () => {},
          );
          const save = (field: string, value: unknown) =>
            session.handle("save_answer", { field, value });
          expect(await save("Colour", "blue")).toBe("recorded");
          expect(await save("Count", 3)).toBe("recorded");
          expect(await save("Colour", 3)).toBe("invalid");
          expect(await save("Count", "three")).toBe("invalid");
        },
      );
    });
    const { externalId } = await db.row(callId);
    await calls.observe({ externalId: externalId!, status: "completed" });
    expect(await calls.readForBot(run, callId)).toMatchObject({
      status: "ended",
      callback: {
        answers: [
          { name: "Colour", value: "blue" },
          { name: "Count", value: 3 },
        ],
      },
    });
  });
});
