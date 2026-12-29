import { randomUUID } from "node:crypto";
import { withLease } from "@secondfire/db";
import { afterAll, afterEach, describe, expect, it, vi } from "vitest";
import { openCallback } from "./callback/session.js";
import {
  fakeJobs,
  PHONE_CALL_INPUT,
  phoneCallFixture,
  postgresOnly,
} from "./phone-call.test-support.js";
import { PHONE_CALL_LEASE_MS, phoneCallLeaseKey } from "./phone-call-recovery.js";
import { userPhoneLine } from "./phone-lines.js";
import { releaseUnusedNumber } from "./secondfire-phone-line-once.js";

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

  it("gives back a number nobody got, again later when the provider refuses", async () => {
    const run = await db.seed();
    const jobs = fakeJobs();
    const { prisma, telephony } = db;
    const deps = {
      prisma,
      telephony,
      jobs,
      providerId: `emulator-${randomUUID()}`,
      limits: { maxNumbers: 100, dailyCalls: 10, maxCallMinutes: 5 },
    };
    const owned = [...telephony.numbers.keys()];
    vi.spyOn(telephony, "releaseNumber").mockRejectedValueOnce(new Error("unavailable"));
    // The space is deleted while the number is being bought, so the line cannot be recorded.
    await expect(
      userPhoneLine(deps, { ...run, spaceId: "a-deleted-space" }, "http://127.0.0.1/inbound"),
    ).rejects.toThrow();
    const [extra] = [...telephony.numbers.keys()].filter((id) => !owned.includes(id));
    const job = {
      name: "phone_line.release",
      payload: { provider: deps.providerId, externalId: extra },
    };
    expect(jobs.enqueue).toHaveBeenCalledWith(expect.objectContaining(job));
    expect(jobs.cancel).not.toHaveBeenCalled();
    await releaseUnusedNumber(deps, { provider: deps.providerId, externalId: extra! });
    expect([...telephony.numbers.keys()]).toEqual(owned);
  });

  it("is never given back while it is on record", async () => {
    const run = await db.seed();
    const { calls } = db.service();
    await db.placed(calls, run);
    const { provider, externalId } = await db.fixture(() =>
      db.prisma.phoneLine.findFirstOrThrow({ where: { userId: run.userId } }),
    );
    await calls.releaseNumber({ provider, externalId });
    expect(db.telephony.numbers.has(externalId)).toBe(true);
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
