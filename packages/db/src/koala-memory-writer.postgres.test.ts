import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { runAsSystem, runAsTenant } from "./database/row-security.js";
import type { KoalaMemoryWriterJob } from "./koala-memory-writer.js";
import {
  claimKoalaMemoryWriter,
  failKoalaMemoryWriter,
  finishKoalaMemoryWriter,
  KOALA_WRITER_NEEDS_MODEL,
  KOALA_WRITER_NO_MODEL,
  KOALA_WRITER_RETRY_MINUTES,
  koalaMemoryWriterEnabled,
  koalaMemoryWriterSetting,
  koalaMemoryWriterStopped,
  queueKoalaMemoryWriter,
  setKoalaMemoryWriter,
} from "./koala-memory-writer.js";
import {
  connectKoalaTestModel,
  connectKoalaWriterTestModel,
  createKoalaUseFixture,
} from "./koala-use.test-support.js";

/**
 * Koala fork, scrittore unico, fase 1: the space switch and the queue, on a real database with
 * the restricted role. T owns the space, A administers it, M is a member; X is of another space.
 */
const suite = process.env.VERIFY_DATABASE === "1" ? describe : describe.skip;
const T0 = new Date("2026-11-24T09:00:00Z");
const at = (minutes: number) => new Date(T0.getTime() + minutes * 60_000);

suite("Koala memory writer: the switch and the queue", () => {
  let choice: { connectionId: string; modelId: string };
  let fixture: Awaited<ReturnType<typeof createKoalaUseFixture>>;
  const id = (key: string) => fixture.id(key);
  const as = <T>(person: string, action: () => Promise<T>, space = "space") =>
    runAsTenant({ spaceId: id(space), userId: id(person) }, action);
  const queue = (thread: string, seq: number, now: Date, urgent = false, space = "space") =>
    queueKoalaMemoryWriter(fixture.db, {
      spaceId: id(space),
      threadId: id(thread),
      seq,
      urgent,
      now,
    });
  const claim = (now: Date) => claimKoalaMemoryWriter(fixture.db, now);
  const finish = (job: KoalaMemoryWriterJob, now: Date) =>
    runAsSystem("finish a pass in its own transaction", () =>
      fixture.db.$transaction((tx) =>
        finishKoalaMemoryWriter(tx, job, { outcome: "written", added: 1, modelCalls: 1 }, now),
      ),
    );
  const row = async (thread: string) =>
    (
      await fixture.owner.query(
        'SELECT status,"readSeq","queuedSeq",urgent,attempts,error,"dueAt","firstAt" FROM koala_memory_writer_due WHERE "threadId"=$1',
        [id(thread)],
      )
    ).rows[0] as
      | {
          status: string;
          readSeq: number;
          queuedSeq: number;
          urgent: boolean;
          attempts: number;
          error: string | null;
          dueAt: Date | null;
          firstAt: Date | null;
        }
      | undefined;
  const clear = async () => {
    await fixture.owner.query("DELETE FROM koala_memory_writer_due");
    await fixture.owner.query("DELETE FROM koala_memory_writer_passes");
  };

  beforeAll(async () => {
    fixture = await createKoalaUseFixture();
    choice = await connectKoalaWriterTestModel(fixture);
    for (const person of ["T", "A"]) await connectKoalaTestModel(fixture.owner, fixture.id(person));
  }, 120_000);
  afterAll(async () => {
    await fixture?.cleanup();
  });

  describe("the switch", () => {
    it("is off in a space nobody touched, and then nothing is queued", async () => {
      expect(await koalaMemoryWriterEnabled(fixture.db, id("space"))).toBe(false);
      expect(await queue("private", 3, T0)).toBe(false);
      expect(await row("private")).toBeUndefined();
      expect(await claim(at(60))).toBeNull();
    });

    it("is refused to a member, by the app and by the database itself", async () => {
      await expect(
        as("M", () =>
          setKoalaMemoryWriter(fixture.db, { spaceId: id("space"), userId: id("M") }, true),
        ),
      ).rejects.toThrow(/proprietario/);
      await expect(
        as(
          "M",
          () =>
            fixture.db
              .$executeRaw`INSERT INTO koala_memory_writer_settings ("spaceId",enabled,"updatedByUserId")
            VALUES (${id("space")},true,${id("M")})`,
        ),
      ).rejects.toThrow();
      expect(await koalaMemoryWriterEnabled(fixture.db, id("space"))).toBe(false);
    });

    it("requires explicit company confirmation even when a personal connection exists", async () => {
      // Seen live on 24/11/2026: turned on without a model, the agents stopped writing the memory
      // and the writer wrote nothing.
      await connectKoalaTestModel(fixture.owner, id("A"));
      await expect(
        as("A", () =>
          setKoalaMemoryWriter(fixture.db, { spaceId: id("space"), userId: id("A") }, true),
        ),
      ).rejects.toMatchObject({
        code: KOALA_WRITER_NEEDS_MODEL,
        message: expect.stringContaining("modello aziendale"),
      });
      await expect(
        as(
          "A",
          () =>
            fixture.db.$executeRaw`INSERT INTO koala_memory_writer_settings
              ("spaceId", enabled, "modelUserId", "updatedByUserId")
            VALUES (${id("space")}, true, ${id("A")}, ${id("A")})`,
        ),
      ).rejects.toThrow(/koala_memory_writer_needs_model/);
      expect(await koalaMemoryWriterEnabled(fixture.db, id("space"))).toBe(false);
      await connectKoalaTestModel(fixture.owner, id("A"));
    });

    it("suspends when the exact company model is removed until an administrator confirms a new assignment", async () => {
      await as("T", () =>
        setKoalaMemoryWriter(fixture.db, { spaceId: id("space"), userId: id("T") }, true, choice),
      );
      expect(await koalaMemoryWriterStopped(fixture.db, id("space"))).toBe(false);
      await fixture.owner.query("DELETE FROM organization_model_connections WHERE id=$1", [
        choice.connectionId,
      ]);
      expect(
        (await koalaMemoryWriterSetting(fixture.db, id("space"))).companyConnectionId,
      ).toBeNull();
      expect(await koalaMemoryWriterStopped(fixture.db, id("space"))).toBe(true);
      choice = await connectKoalaWriterTestModel(fixture);
      await as("A", () =>
        setKoalaMemoryWriter(fixture.db, { spaceId: id("space"), userId: id("A") }, true, choice),
      );
      expect(await koalaMemoryWriterSetting(fixture.db, id("space"))).toMatchObject({
        enabled: true,
        modelUserId: id("A"),
      });
      expect(await koalaMemoryWriterStopped(fixture.db, id("space"))).toBe(false);
      // A connection that is there but reaches no model: the last pass says so.
      await fixture.owner.query(
        `INSERT INTO koala_memory_writer_passes (id, "spaceId", "threadId", "fromSeq", "throughSeq", outcome, error)
         VALUES ('prova-fermo', $1, $2, 0, 0, 'failed', $3)`,
        [id("space"), id("private"), KOALA_WRITER_NO_MODEL],
      );
      expect(await koalaMemoryWriterStopped(fixture.db, id("space"))).toBe(true);
      await fixture.owner.query("DELETE FROM koala_memory_writer_passes WHERE id='prova-fermo'");

      await as("A", () =>
        setKoalaMemoryWriter(fixture.db, { spaceId: id("space"), userId: id("A") }, false),
      );
      expect(await koalaMemoryWriterStopped(fixture.db, id("space"))).toBe(false);
    });

    it("lets the owner and an administrator change it, and records who confirmed the named company model", async () => {
      await as("T", () =>
        setKoalaMemoryWriter(fixture.db, { spaceId: id("space"), userId: id("T") }, true, choice),
      );
      expect(await koalaMemoryWriterSetting(fixture.db, id("space"))).toMatchObject({
        enabled: true,
        modelUserId: id("T"),
      });
      // Switching off clears the assignment.
      await as("A", () =>
        setKoalaMemoryWriter(fixture.db, { spaceId: id("space"), userId: id("A") }, false),
      );
      expect(await koalaMemoryWriterSetting(fixture.db, id("space"))).toMatchObject({
        enabled: false,
        modelUserId: null,
      });
      // The second confirmation keeps its own audit identity.
      await as("A", () =>
        setKoalaMemoryWriter(fixture.db, { spaceId: id("space"), userId: id("A") }, true, choice),
      );
      expect((await koalaMemoryWriterSetting(fixture.db, id("space"))).modelUserId).toBe(id("A"));
      // The database protects the identity of the manager who confirms.
      await expect(
        as(
          "A",
          () =>
            fixture.db.$executeRaw`UPDATE koala_memory_writer_settings
            SET "modelUserId"=${id("T")},"updatedByUserId"=${id("A")} WHERE "spaceId"=${id("space")}`,
        ),
      ).rejects.toThrow();
    });

    it("is read by the company's people, and the queue by nobody", async () => {
      const seen = await as(
        "M",
        () =>
          fixture.db.$queryRaw<Array<{ enabled: boolean }>>`
          SELECT enabled FROM koala_memory_writer_settings`,
      );
      expect(seen).toEqual([{ enabled: true }]);
      const other = await as(
        "X",
        () => fixture.db.$queryRaw<unknown[]>`SELECT enabled FROM koala_memory_writer_settings`,
        "other",
      );
      expect(other).toEqual([]);
      await queue("private", 1, T0);
      for (const person of ["T", "M"]) {
        expect(
          await as(
            person,
            () => fixture.db.$queryRaw<unknown[]>`SELECT 1 FROM koala_memory_writer_due`,
          ),
        ).toEqual([]);
        expect(
          await as(
            person,
            () => fixture.db.$queryRaw<unknown[]>`SELECT 1 FROM koala_memory_writer_passes`,
          ),
        ).toEqual([]);
      }
      await clear();
    });
  });

  describe("the hour of a pass", () => {
    it("waits for ten minutes of silence, and a new turn moves the hour", async () => {
      expect(await queue("private", 2, T0)).toBe(true);
      expect((await row("private"))?.dueAt).toEqual(at(10));
      expect(await claim(at(9))).toBeNull();
      await queue("private", 4, at(8));
      expect(await row("private")).toMatchObject({ dueAt: at(18), queuedSeq: 4, firstAt: T0 });
      expect(await claim(at(17))).toBeNull();
      expect(await claim(at(18))).toMatchObject({
        threadId: id("private"),
        readSeq: -1,
        queuedSeq: 4,
      });
      await clear();
    });

    it("never waits more than thirty minutes from the first message still to read", async () => {
      await queue("private", 1, T0);
      for (let minute = 5; minute <= 40; minute += 5) await queue("private", minute, at(minute));
      expect((await row("private"))?.dueAt).toEqual(at(30));
      expect(await claim(at(30))).toMatchObject({ queuedSeq: 40 });
      await clear();
    });

    it("starts at once when a person asks to remember, and stays urgent", async () => {
      await queue("private", 1, T0);
      await queue("private", 2, at(1), true);
      expect(await row("private")).toMatchObject({ dueAt: at(1), urgent: true });
      // An ordinary turn after it does not push the hour away again.
      await queue("private", 3, at(2));
      expect((await row("private"))?.dueAt).toEqual(at(1));
      expect(await claim(at(2))).toMatchObject({ queuedSeq: 3 });
      await clear();
    });

    it("reads a chat from its very first message, which is number 0", async () => {
      expect(await queue("private", 0, T0)).toBe(true);
      expect(await claim(at(10))).toMatchObject({ readSeq: -1, queuedSeq: 0 });
      await clear();
    });

    it("ignores a turn the writer has already read", async () => {
      await queue("private", 5, T0);
      const job = (await claim(at(10)))!;
      await finish(job, at(10));
      expect(await row("private")).toMatchObject({ status: "idle", readSeq: 5, dueAt: null });
      expect(await queue("private", 5, at(11))).toBe(false);
      expect(await claim(at(60))).toBeNull();
      await clear();
    });
  });

  describe("a note left by an agent", () => {
    it("queues the chat also when every message was read, and waits for the silence like any turn", async () => {
      await clear();
      await queue("private", 4, T0);
      await finish((await claim(at(10))) as KoalaMemoryWriterJob, at(10));
      // No new message: a plain turn is ignored, a note is not.
      expect(await queue("private", 4, at(20))).toBe(false);
      expect(
        await queueKoalaMemoryWriter(fixture.db, {
          spaceId: id("space"),
          threadId: id("private"),
          seq: 4,
          note: true,
          now: at(20),
        }),
      ).toBe(true);
      expect(await row("private")).toMatchObject({ status: "waiting", urgent: false });
      expect(await claim(at(29))).toBeNull();
      expect((await claim(at(30)))?.threadId).toBe(id("private"));
      await clear();
    });
  });

  describe("one writer at a time in a space", () => {
    it("reads two chats that went quiet in the same minute one after the other", async () => {
      await queue("private", 1, T0);
      await queue("other-m", 1, T0);
      const first = (await claim(at(10)))!;
      expect([id("private"), id("other-m")]).toContain(first.threadId);
      // The second chat is ready too, but the space already has its writer at work.
      expect(await claim(at(10))).toBeNull();
      await expect(
        fixture.owner.query(
          `UPDATE koala_memory_writer_due SET status='running',"startedAt"=now(),"dueAt"=NULL WHERE "threadId"<>$1`,
          [first.threadId],
        ),
      ).rejects.toThrow(/one_running/);
      await finish(first, at(11));
      const second = (await claim(at(11)))!;
      expect(second.threadId).not.toBe(first.threadId);
      await finish(second, at(12));
      expect(await claim(at(60))).toBeNull();
      const passes = await fixture.owner.query(
        'SELECT outcome,"fromSeq","throughSeq",added,"modelCalls" FROM koala_memory_writer_passes ORDER BY "createdAt"',
      );
      expect(passes.rows).toEqual([
        { outcome: "written", fromSeq: -1, throughSeq: 1, added: 1, modelCalls: 1 },
        { outcome: "written", fromSeq: -1, throughSeq: 1, added: 1, modelCalls: 1 },
      ]);
      await clear();
    });

    it("queues again what arrived while it was reading, after a new silence", async () => {
      await queue("private", 2, T0);
      const job = (await claim(at(10)))!;
      await queue("private", 6, at(10));
      expect(await row("private")).toMatchObject({ status: "running", queuedSeq: 6, dueAt: null });
      await finish(job, at(11));
      expect(await row("private")).toMatchObject({
        status: "waiting",
        readSeq: 2,
        queuedSeq: 6,
        dueAt: at(21),
      });
      expect(await claim(at(21))).toMatchObject({ readSeq: 2, queuedSeq: 6 });
      await clear();
    });
  });

  describe("when a pass does not end well", () => {
    it("tries again after 2, 10 and 60 minutes, then leaves the row failed with its reason", async () => {
      await queue("private", 3, T0);
      let now = at(10);
      const waits: number[] = [];
      for (;;) {
        const job = (await claim(now))!;
        expect(job).toMatchObject({ readSeq: -1, queuedSeq: 3 });
        const outcome = await failKoalaMemoryWriter(
          fixture.db,
          job,
          { outcome: "failed", modelCalls: 1, error: "Il modello non ha risposto" },
          now,
        );
        if (outcome === "failed") break;
        const due = (await row("private"))!.dueAt!;
        waits.push((due.getTime() - now.getTime()) / 60_000);
        // Not a minute before its hour.
        expect(await claim(new Date(due.getTime() - 60_000))).toBeNull();
        now = due;
      }
      expect(waits).toEqual([...KOALA_WRITER_RETRY_MINUTES]);
      expect(await row("private")).toMatchObject({
        status: "failed",
        readSeq: -1,
        attempts: 4,
        error: "Il modello non ha risposto",
        dueAt: null,
      });
      expect(await claim(at(10_000))).toBeNull();
      // The chat moves again: another round of tries, from the same message as before.
      await queue("private", 4, at(10_001), true);
      expect(await claim(at(10_001))).toMatchObject({ readSeq: -1, queuedSeq: 4, attempts: 1 });
      await clear();
    });

    it("takes back a pass left running by a server that went away, and never lets it write late", async () => {
      await queue("private", 3, T0);
      const lost = (await claim(at(10)))!;
      // The server restarts: fourteen minutes later the row is still the lost pass's.
      expect(await claim(at(24))).toBeNull();
      const again = (await claim(at(26)))!;
      expect(again).toMatchObject({
        threadId: lost.threadId,
        readSeq: -1,
        queuedSeq: 3,
        attempts: 2,
      });
      await finish(again, at(27));
      // The lost pass wakes up: its write is refused, with whatever it saved in the same transaction.
      await expect(finish(lost, at(28))).rejects.toThrow(/no longer owns/);
      expect(await row("private")).toMatchObject({ status: "idle", readSeq: 3 });
      const passes = await fixture.owner.query(
        "SELECT count(*)::int AS n FROM koala_memory_writer_passes",
      );
      expect(passes.rows[0].n).toBe(1);
      await clear();
    });
  });

  it("cannot be pointed at something that is not a chat, nor at another space's chat", async () => {
    expect(await queue("no-such-thread", 1, T0)).toBe(false);
    expect(await queue("private", 1, T0, false, "other")).toBe(false);
    await expect(
      fixture.owner.query(
        `INSERT INTO koala_memory_writer_due ("threadId","spaceId") VALUES ('a-practice-id',$1)`,
        [id("space")],
      ),
    ).rejects.toThrow(/foreign key/);
  });

  it("stops taking chats the moment the switch goes off, and keeps the queue", async () => {
    await queue("private", 2, T0, true);
    await as("T", () =>
      setKoalaMemoryWriter(fixture.db, { spaceId: id("space"), userId: id("T") }, false),
    );
    expect(await claim(at(60))).toBeNull();
    expect(await queue("other-m", 2, at(1))).toBe(false);
    expect(await row("private")).toMatchObject({ status: "waiting", queuedSeq: 2 });
  });
});
