import { randomUUID } from "node:crypto";
import type { RealtimeFanout } from "@secondfire/adapter-kit";
import type { PhoneCallLine } from "@secondfire/contracts";
import type { ThreadEvents } from "@secondfire/db";
import { spaceChangesTopic, withLease } from "@secondfire/db";
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { PHONE_CALL_INPUT, phoneCallFixture, postgresOnly } from "../phone-call.test-support.js";
import { PHONE_CALL_LEASE_MS, phoneCallLeaseKey } from "../phone-call-recovery.js";
import type { PhoneCallService, PlaceCallRun } from "../phone-call-service.js";
import { blockedNumbers, changeBlock, showPhoneBlocks } from "./blocked-numbers.js";
import { callbackOutcome } from "./plan.js";
import type { Reviewer } from "./review.js";
import { openCallback } from "./session.js";
import { blockedCall, callbackStore } from "./store.js";

const WAITS = { error: expect.stringContaining("has not been checked yet") };
const BLOCKED = { error: "This number is blocked in this Space." };
const CALLED = expect.objectContaining({ ok: true });

describe.runIf(postgresOnly)("a number whose owner may have said not to call again", () => {
  const db = phoneCallFixture();
  afterEach(() => {
    vi.restoreAllMocks();
  });
  afterAll(() => db.close());

  /** What everybody could read about the number each time open pages were told to look again. */
  let told: unknown[] = [];
  beforeEach(() => {
    told = [];
  });
  const look = async (topic: string, kind: string) => {
    if (kind !== "phoneBlocks") return;
    const spaceId = topic.replace(spaceChangesTopic(""), "");
    const found = await db.fixture(() => blockedCall(db.prisma, spaceId, PHONE_CALL_INPUT.to));
    told.push(found ?? "free");
  };
  const realtime = { publish: look } as RealtimeFanout;

  /** A service whose check of a finished call gives these answers, in order. */
  function service(...answers: (string | Error)[]) {
    const { calls } = db.service();
    const review = vi.fn<Reviewer>(async () => {
      const answer = answers.shift() ?? "clear";
      if (answer instanceof Error) throw answer;
      return answer;
    });
    const { deps } = calls as unknown as {
      deps: { review?: Reviewer; events: Partial<ThreadEvents> };
    };
    deps.review = review;
    deps.events.publishSpaceChange = look;
    return { calls, review };
  }

  async function answered(calls: PhoneCallService, run: PlaceCallRun) {
    const id = await db.placed(calls, run);
    await calls.answered({ ...run, id });
    return { ...run, id, facts: [] };
  }

  const said = (text: string, speaker: PhoneCallLine["speaker"] = "party") => [
    { speaker, text, atMs: 1_000 },
  ];

  type Call = Awaited<ReturnType<typeof answered>>;
  /** As the process that carries the call does it, up to the check at its end or without it. */
  const carried = (
    calls: PhoneCallService,
    call: Call,
    lines: PhoneCallLine[],
    review?: Reviewer,
  ) =>
    db.fixture(() =>
      withLease(
        db.prisma,
        phoneCallLeaseKey(call.id),
        { ttlMs: PHONE_CALL_LEASE_MS },
        async (lease) => {
          await calls.addLines(call, lines, lease, randomUUID());
          if (!review) return;
          const session = openCallback(
            { prisma: db.prisma, connectors: [] as never, review, realtime },
            call,
            lease,
            lease.signal,
            () => {},
          );
          for (const { text } of lines) session.party(text);
          await session.finish();
        },
      ),
    );
  const over = async (calls: PhoneCallService, call: Call) =>
    calls.finish(call.id, { reason: "completed", wake: false });

  it("is not called from the moment their words are on record, in this Space only", async () => {
    const [run, other] = [await db.seed(), await db.seed()];
    const { calls } = service();
    const call = await answered(calls, run);
    await carried(calls, call, said("Hello", "agent"));
    await expect(db.place(calls, run)).resolves.toEqual(CALLED);
    await carried(calls, call, said("Non chiamate più"));
    const dial = vi.spyOn(db.telephony, "placeCall");
    await expect(db.place(calls, run)).resolves.toEqual(WAITS);
    await expect(calls.checkBlocked(run.spaceId, PHONE_CALL_INPUT.to)).resolves.toEqual(WAITS);
    expect(dial).not.toHaveBeenCalled();
    await expect(calls.checkBlocked(run.spaceId, "+14155550199")).resolves.toBeUndefined();
    await expect(db.place(calls, other)).resolves.toEqual(CALLED);
  });

  it.each([
    ["block", BLOCKED],
    ["clear", CALLED],
    // Without a personal model there is no check, only what the voice on the call decided.
    ["unchecked", CALLED],
  ])("is blocked or released by the check at the end: %s", async (verdict, then) => {
    const run = await db.seed();
    const { calls } = service();
    const call = await answered(calls, run);
    await carried(calls, call, said("Non chiamate più"), async () => verdict);
    await over(calls, call);
    await expect(db.place(calls, run)).resolves.toEqual(then);
  });

  it.each<[string, (string | Error)[], object]>([
    ["finds a request", ["block"], BLOCKED],
    ["finds none", ["clear"], CALLED],
    ["fails too", [new Error("away"), ""], WAITS],
  ])(
    "is checked before the next call when the server stopped first, and it %s",
    async (_, answers, then) => {
      const run = await db.seed();
      const { calls, review } = service(...answers);
      const call = await answered(calls, run);
      await carried(calls, call, said("Non chiamate più"));
      await over(calls, call);
      await expect(db.place(calls, run)).resolves.toEqual(then);
      expect(review.mock.calls[0]![1]).toMatchObject({
        kind: "suppression",
        answer: "Non chiamate più",
      });
      if (then === WAITS) {
        await expect(db.place(calls, run)).resolves.toEqual(WAITS);
        await expect(db.place(calls, run)).resolves.toEqual(CALLED);
      }
    },
  );

  it("stays so when the check at the end failed, until a later one can tell", async () => {
    const run = await db.seed();
    const { calls } = service("", "clear");
    const call = await answered(calls, run);
    await carried(calls, call, said("Boh"), async () => "");
    await over(calls, call);
    await expect(db.place(calls, run)).resolves.toEqual(WAITS);
    await expect(db.place(calls, run)).resolves.toEqual(CALLED);
  });

  it("tells open pages once each change is saved, during the call and after it", async () => {
    const run = await db.seed();
    const { calls } = service("clear", "block");
    const settled = () => vi.waitFor(() => expect(told).toHaveLength(2));
    const during = await answered(calls, run);
    await carried(calls, during, said("Hello", "agent"));
    expect(told).toEqual([]);
    await carried(calls, during, said("Pronto?"));
    await carried(calls, during, said("Chi parla?"), async () => "clear");
    await settled();
    expect(told).toEqual([WAITS, "free"]);
    await over(calls, during);

    for (const outcome of ["free", BLOCKED]) {
      told = [];
      const later = await answered(calls, run);
      await carried(calls, later, said("Pronto?"));
      await over(calls, later);
      await calls.checkBlocked(run.spaceId, PHONE_CALL_INPUT.to);
      await settled();
      expect(told).toEqual([WAITS, outcome]);
    }
  });

  /** Someone who may remove a block in the Space, or only one of its members. */
  const member = (spaceId: string, role: "owner" | "member") =>
    db.seed().then(({ userId }) => join(spaceId, userId, role));
  const join = (spaceId: string, userId: string, role: string) =>
    db.fixture(async () => {
      const { organizationId } = await db.prisma.space.findUniqueOrThrow({
        where: { id: spaceId },
      });
      const createdAt = new Date();
      const ids = { id: randomUUID(), userId, organizationId, createdAt };
      await db.prisma.member.create({ data: { ...ids, role: "member" } });
      await db.prisma.spaceMember.create({ data: { ...ids, spaceId, role } });
      return { spaceId, userId };
    });
  const list = (actor: { spaceId: string; userId: string }) =>
    db.fixture(() => blockedNumbers(db.prisma, actor)).then((found) => found!.checks!);

  it("waits in the list of blocks for as long as the check fails, for those who may see it", async () => {
    const run = await db.seed();
    const { calls } = service(...Array.from({ length: 10 }, () => new Error("away")));
    const [owner, peer] = [await member(run.spaceId, "owner"), await member(run.spaceId, "member")];
    await join(run.spaceId, run.userId, "member");
    expect(await list(owner)).toEqual([]);
    // Both calls are placed before either brings any words. The number is one row all the same.
    const both = [await answered(calls, run), await answered(calls, run)];
    for (const call of both) {
      await carried(calls, call, said("Boh"));
      await over(calls, call);
    }
    for (let i = 0; i < 5; i++) await expect(db.place(calls, run)).resolves.toEqual(WAITS);
    const row = {
      number: PHONE_CALL_INPUT.to,
      name: PHONE_CALL_INPUT.name,
      display: "+1 415 555 0100",
      version: expect.any(String),
      date: expect.any(String),
    };
    expect(await list(owner)).toEqual([row]);
    expect(await list(run)).toEqual([row]);
    expect(await list(peer)).toEqual([]);
    await expect(db.fixture(() => showPhoneBlocks(db.prisma, owner, false))).resolves.toBe(true);
  });

  it.each([
    ["confirm", BLOCKED, "phone.blocked"],
    ["release", CALLED, "phone.check_released"],
  ] as const)("is settled by whoever may remove a block: %s", async (action, then, kept) => {
    const run = await db.seed();
    const { calls } = service("", "", "", "");
    const [owner, peer] = [await member(run.spaceId, "owner"), await member(run.spaceId, "member")];
    const call = await answered(calls, run);
    await carried(calls, call, said("Boh"), async () => "");
    await over(calls, call);
    const decide = (actor: typeof owner, version: string) =>
      db.fixture(() =>
        changeBlock(db.prisma, actor, { action, number: PHONE_CALL_INPUT.to, version }),
      );
    const { version } = (await list(owner))[0]!;
    await expect(decide(peer, version)).rejects.toThrow();
    // What they saw is out of date: another call has brought new words.
    await expect(decide(owner, randomUUID())).resolves.toBe("unchanged");
    await expect(db.place(calls, run)).resolves.toEqual(WAITS);
    await expect(decide(owner, version)).resolves.toBe("changed");
    await expect(decide(owner, version)).resolves.toBe("unchanged");
    expect(await list(owner)).toEqual([]);
    await expect(db.place(calls, run)).resolves.toEqual(then);
    const audit = await db.fixture(() =>
      db.prisma.auditEvent.findMany({ where: { spaceId: run.spaceId, action: kept } }),
    );
    expect(audit).toEqual([expect.objectContaining({ actorId: owner.userId })]);
    const { facts } = await db.fixture(() =>
      db.prisma.phoneCall.findUniqueOrThrow({ where: { id: call.id }, select: { facts: true } }),
    );
    expect(callbackOutcome(facts) ?? "").not.toContain("couldn't check");
  });

  it("is looked at once more right before it is dialed", async () => {
    const run = await db.seed();
    const { calls } = service();
    const first = await answered(calls, run);
    const dial = vi.spyOn(db.telephony, "placeCall");
    const { deps } = calls as unknown as { deps: { events: { notify: () => Promise<void> } } };
    const block = async () => {
      deps.events.notify = async () => undefined;
      await over(calls, first);
      await callbackStore(db.prisma, first.id, "ended")({ kind: "stop" });
    };
    // The second call is already on record when the first one brings the request.
    deps.events.notify = block;
    await expect(db.place(calls, run)).resolves.toEqual(BLOCKED);
    expect(dial).not.toHaveBeenCalled();
    const [last] = await db.fixture(() =>
      db.prisma.phoneCall.findMany({
        where: { userId: run.userId, id: { not: first.id } },
        select: { status: true, endReason: true },
      }),
    );
    expect(last).toEqual({ status: "ended", endReason: "failed" });
  });

  it("is found in a conversation too long for one check", async () => {
    const run = await db.seed();
    const { calls, review } = service();
    review.mockImplementation(async (_, { answer }) =>
      answer!.includes("Non chiamate più") ? "block" : "clear",
    );
    const call = await answered(calls, run);
    const long = Array.from({ length: 40 }, () => said("Parole inventate. ".repeat(40))[0]!);
    await carried(calls, call, [...long, ...said("Non chiamate più")]);
    await over(calls, call);
    await expect(db.place(calls, run)).resolves.toEqual(BLOCKED);
    expect(review.mock.calls.length).toBeGreaterThan(1);
  });
});
