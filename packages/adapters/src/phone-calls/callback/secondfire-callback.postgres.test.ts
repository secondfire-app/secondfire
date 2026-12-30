import { randomUUID } from "node:crypto";
import {
  ciphertextKeyId,
  contentEncryptionOf,
  decryptText,
  migrateContent,
  withLease,
} from "@secondfire/db";
import { afterAll, describe, expect, it, vi } from "vitest";
import { PHONE_CALL_INPUT, phoneCallFixture, postgresOnly } from "../phone-call.test-support.js";
import { PHONE_CALL_LEASE_MS, phoneCallLeaseKey } from "../phone-call-recovery.js";
import { slotInfo } from "./plan.js";
import { openCallback } from "./session.js";
import {
  blockedCall,
  callbackStore,
  reviewLostHandover,
  unblockNumber,
  withoutClaims,
} from "./store.js";

describe.runIf(postgresOnly)("callback persistence with the phone emulator", () => {
  const db = phoneCallFixture();
  afterAll(() => db.close());
  it.each(["live", "handover"])(
    "signals the whole Space only after a %s refusal is visible to another connection",
    async (stage) => {
      const owner = await db.seed();
      const { calls } = db.service();
      const id = await db.placed(calls, owner);
      const visible: boolean[] = [];
      const publishSpaceChange = vi.fn(async (spaceId: string, _kind: string) => {
        visible.push(
          Boolean(await db.fixture(() => blockedCall(db.prisma, spaceId, PHONE_CALL_INPUT.to))),
        );
      });
      const events = { publishSpaceChange, notify: vi.fn(async () => {}) };
      if (stage === "live") {
        await db.fixture(() =>
          withLease(
            db.prisma,
            phoneCallLeaseKey(id),
            { ttlMs: PHONE_CALL_LEASE_MS },
            async (lease) => {
              const session = openCallback(
                { prisma: db.prisma, events },
                { ...owner, id, facts: [] },
                lease,
                new AbortController().signal,
                vi.fn(),
              );
              expect(await session.handle("stop_callbacks", {})).toBe("blocked");
            },
          ),
        );
      } else {
        await calls.finish(id, { reason: "failed" });
        await db.fixture(() =>
          db.prisma.phoneCall.update({
            where: { id },
            data: { transcript: [{ speaker: "party", atMs: 200, text: "No further calls." }] },
          }),
        );
        await reviewLostHandover({ prisma: db.prisma, events, review: async () => "block" }, id);
      }
      expect(
        await db.fixture(() => blockedCall(db.prisma, owner.spaceId, PHONE_CALL_INPUT.to)),
      ).toHaveProperty("error");
      expect(publishSpaceChange.mock.calls).toEqual([[owner.spaceId, "phoneBlocks"]]);
      expect(visible).toEqual([true]);
    },
  );

  it("blocks ordinary calls throughout one Space even after hangup", async () => {
    const owner = await db.seed(),
      other = await db.seed();
    const { calls } = db.service();
    const id = await db.placed(calls, owner);
    await db.fixture(() =>
      withLease(db.prisma, phoneCallLeaseKey(id), { ttlMs: PHONE_CALL_LEASE_MS }, async (lease) => {
        expect(await callbackStore(db.prisma, id, lease, {})({ kind: "stop" })).toBe(true);
      }),
    );
    expect(
      await db.fixture(() => blockedCall(db.prisma, owner.spaceId, PHONE_CALL_INPUT.to)),
    ).toEqual({ error: "This number is blocked in this Space." });
    expect(
      await db.fixture(() => blockedCall(db.prisma, other.spaceId, PHONE_CALL_INPUT.to)),
    ).toBeUndefined();
    expect(await calls.readForBot(owner, id)).toMatchObject({ callback: { doNotCall: true } });
    await db.fixture(async () => {
      const [row] = await db.prisma.$queryRaw<
        { destination: string; details: string; origin: string; created_at: Date }[]
      >`SELECT * FROM phone_callback_blocks WHERE "spaceId"=${owner.spaceId}`;
      expect(row?.origin).toBe("caller");
      expect(row?.created_at).toBeInstanceOf(Date);
      expect(row?.details).not.toContain(PHONE_CALL_INPUT.to);
      const ring = contentEncryptionOf(db.prisma)!.ring;
      const key = await ring.current(owner.spaceId);
      await ring.rotate(owner.spaceId);
      expect(await blockedCall(db.prisma, owner.spaceId, PHONE_CALL_INPUT.to)).toHaveProperty(
        "error",
      );
      expect(
        JSON.parse(
          decryptText(
            await ring.byId(key.id),
            {
              table: "phone_callback_blocks",
              column: "details",
              owner: owner.spaceId,
              rowId: row!.destination,
            },
            row!.details,
          ),
        ),
      ).toEqual({ number: PHONE_CALL_INPUT.to, name: PHONE_CALL_INPUT.name });
      expect(await unblockNumber(db.prisma, other.spaceId, PHONE_CALL_INPUT.to, other.userId)).toBe(
        false,
      );
      expect(await unblockNumber(db.prisma, owner.spaceId, PHONE_CALL_INPUT.to, owner.userId)).toBe(
        true,
      );
      expect(await blockedCall(db.prisma, owner.spaceId, PHONE_CALL_INPUT.to)).toBeUndefined();
      const audit = await db.prisma.auditEvent.findMany({
        where: { spaceId: owner.spaceId, action: "phone.unblocked" },
      });
      expect(audit).toHaveLength(1);
      expect(audit[0]).toMatchObject({ actorId: owner.userId, createdAt: expect.any(Date) });
      expect(JSON.stringify(audit)).not.toContain(PHONE_CALL_INPUT.to);
    });
  });
  it("reseals private contacts on rotation while keeping the lookup stable", async () => {
    const owner = await db.seed();
    const id = await db.placed(db.service().calls, owner);
    await db.fixture(async () => {
      await withLease(
        db.prisma,
        phoneCallLeaseKey(id),
        { ttlMs: PHONE_CALL_LEASE_MS },
        async (lease) => callbackStore(db.prisma, id, lease, {})({ kind: "stop" }),
      );
      const key = await contentEncryptionOf(db.prisma)!.ring.rotate(owner.spaceId);
      const read = async () =>
        (
          await db.prisma.$queryRaw<
            { details: string; destination: string }[]
          >`SELECT details,destination FROM phone_callback_blocks WHERE "spaceId"=${owner.spaceId}`
        )[0]!;
      const before = await read();
      await migrateContent(db.prisma, { mode: "reencrypt", dryRun: true });
      expect(await read()).toEqual(before);
      await migrateContent(db.prisma, { mode: "reencrypt" });
      const after = await read();
      expect(ciphertextKeyId(after.details)).toBe(key.id);
      expect(after.destination).toBe(before.destination);
      expect(
        JSON.parse(
          decryptText(
            key,
            {
              table: "phone_callback_blocks",
              column: "details",
              owner: owner.spaceId,
              rowId: after.destination,
            },
            after.details,
          ),
        ),
      ).toEqual({ number: PHONE_CALL_INPUT.to, name: PHONE_CALL_INPUT.name });
    });
  });
  it("fences competing writes, reads sealed answers and blocks a later ordinary call", async () => {
    vi.stubEnv("SECONDFIRE_PHONE_CALLBACKS", "1");
    const owner = await db.seed();
    const { calls, telephony } = db.service();
    const dial = vi.spyOn(telephony, "placeCall");
    const schedule = {
      calendar: { source: "connected" as const, accountId: "account", calendarId: "work" },
      timeZone: "UTC",
      minutes: 30,
      starts: ["2090-05-01T10:00:00Z"],
    };
    const callback = {
      fields: [{ name: "Count", type: "number" as const }],
      schedule,
      binding: randomUUID().replaceAll("-", "").repeat(2),
    };
    const slot = slotInfo(schedule, schedule.starts[0]!);
    const place = async () => {
      const result = await db.fixture(() =>
        calls.place(owner, { ...PHONE_CALL_INPUT, callback }, randomUUID(), {}),
      );
      if ("error" in result) throw new Error(result.error);
      await calls.answered({ ...owner, id: result.callId });
      return result.callId;
    };
    const first = await place(),
      second = await place();
    const claim = (id: string) =>
      db.fixture(() =>
        withLease(
          db.prisma,
          phoneCallLeaseKey(id),
          { ttlMs: PHONE_CALL_LEASE_MS },
          async (lease) => {
            const save = callbackStore(db.prisma, id, lease, {});
            await save({ kind: "answer", index: 0, value: 3 });
            return save({ kind: "claim", slot });
          },
        ),
      );
    const claims = await Promise.all([claim(first), claim(second)]);
    const winner = claims[0] ? first : second;
    expect(claims.sort()).toEqual([false, true]);
    await db.fixture(() =>
      withLease(
        db.prisma,
        phoneCallLeaseKey(winner),
        { ttlMs: PHONE_CALL_LEASE_MS },
        async (lease) => {
          const save = callbackStore(db.prisma, winner, lease, {});
          expect(await save({ kind: "change_requested" })).toBe(false);
          expect(await save({ kind: "check_booking" })).toBe(true);
          expect(await calls.readForBot(owner, winner)).toMatchObject({
            callback: { booking: { status: "uncertain", needsReview: true } },
          });
          expect(await save({ kind: "booked", slot })).toBe(true);
          expect(await save({ kind: "check_booking" })).toBe(true);
          expect(await calls.readForBot(owner, winner)).toMatchObject({
            callback: { booking: { status: "booked", needsReview: true } },
          });
          expect(await save({ kind: "change_requested" })).toBe(true);
        },
      ),
    );
    expect(await calls.readForBot(owner, winner)).toMatchObject({
      callback: { humanRequested: true, booking: { status: "booked", changeRequested: true } },
    });
    expect(await withoutClaims(db.prisma, callback.binding, [slot])).toEqual([]);
    await db.fixture(() =>
      withLease(
        db.prisma,
        phoneCallLeaseKey(first),
        { ttlMs: PHONE_CALL_LEASE_MS },
        async (lease) => {
          const save = callbackStore(db.prisma, first, lease, {});
          expect(await save({ kind: "claim", slot })).toBe(false);
          expect(await save({ kind: "stop" })).toBe(true);
        },
      ),
    );
    expect(await calls.readForBot(owner, first)).toMatchObject({
      callback: { answers: [{ name: "Count", value: 3 }], doNotCall: true },
    });
    expect(await db.place(calls, owner)).toHaveProperty("error");
    expect(dial).toHaveBeenCalledTimes(2);
    vi.unstubAllEnvs();
  });
});
