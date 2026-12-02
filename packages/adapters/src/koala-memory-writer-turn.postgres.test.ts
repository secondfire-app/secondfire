import { runAsTenant, setKoalaMemoryWriter } from "@rakazo/db";
import {
  connectKoalaWriterTestModel,
  createKoalaUseFixture,
} from "@rakazo/db/koala-use-test-support";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { koalaMemoryWriterAfterTurn } from "./koala-memory-writer-turn.js";
import type { RunContext } from "./runs/assembly/run-context.js";

/**
 * Koala fork, scrittore unico, fase 1: when a chat enters the writer's queue. The end of a turn
 * queues it, in a space whose switch is on; the hour is ten minutes of silence away, or now when
 * a person asked to remember or the turn was a routine's.
 */
const suite = process.env.VERIFY_DATABASE === "1" ? describe : describe.skip;

suite("Koala memory writer: the end of a turn queues the chat", () => {
  let choice: { connectionId: string; modelId: string };
  let fixture: Awaited<ReturnType<typeof createKoalaUseFixture>>;
  type Run = Awaited<ReturnType<typeof createKoalaUseFixture>>["runs"]["M"];
  const id = (key: string) => fixture.id(key);
  const turn = (run: Run, helperBotId: string | null = null) =>
    koalaMemoryWriterAfterTurn({
      deps: { prisma: fixture.db },
      run,
      thread: { id: run.threadId, helperBotId },
    } as unknown as RunContext);
  const row = async (thread: string) =>
    (
      await fixture.owner.query(
        `SELECT status,urgent,"queuedSeq","readSeq",
           round(extract(epoch FROM ("dueAt"-"updatedAt"))/60)::int AS minutes
         FROM koala_memory_writer_due WHERE "threadId"=$1`,
        [id(thread)],
      )
    ).rows[0];
  const say = (run: Run, text: string) =>
    fixture.owner.query("UPDATE messages SET blocks=$1::jsonb WHERE id=$2", [
      JSON.stringify([{ kind: "text", text }]),
      run.sourceMessageId,
    ]);
  const switchTo = (enabled: boolean) =>
    runAsTenant({ spaceId: id("space"), userId: id("T") }, () =>
      setKoalaMemoryWriter(fixture.db, { spaceId: id("space"), userId: id("T") }, enabled, choice),
    );

  beforeAll(async () => {
    fixture = await createKoalaUseFixture();
    choice = await connectKoalaWriterTestModel(fixture);
  }, 120_000);
  afterAll(async () => {
    await fixture?.cleanup();
  });
  beforeEach(async () => {
    await fixture.owner.query("DELETE FROM koala_memory_writer_due");
  });

  it("does nothing in a space whose switch is off", async () => {
    await turn(fixture.runs.M);
    expect(await row("private")).toBeUndefined();
  });

  it("queues the chat for after ten minutes of silence, up to its last message", async () => {
    await switchTo(true);
    await turn(fixture.runs.M);
    expect(await row("private")).toEqual({
      status: "waiting",
      urgent: false,
      queuedSeq: 1,
      readSeq: -1,
      minutes: 10,
    });
  });

  it("queues it for now when the person asked to remember", async () => {
    await say(fixture.runs.M2, "Ricorda che il fornitore nuovo è Ferri.");
    await turn(fixture.runs.M2);
    expect(await row("other-m")).toMatchObject({ status: "waiting", urgent: true, minutes: 0 });
  });

  it("queues it for now when the turn was a routine's", async () => {
    await turn(fixture.runs.automatic);
    expect(await row("primary")).toMatchObject({ status: "waiting", urgent: true, minutes: 0 });
  });

  it("leaves a helper's working thread out", async () => {
    await turn(fixture.runs.N, id("bot"));
    expect(await row("other-n")).toBeUndefined();
  });

  it("never fails the turn, whatever happens to the queue", async () => {
    await expect(
      koalaMemoryWriterAfterTurn({
        deps: { prisma: { $queryRaw: () => Promise.reject(new Error("database away")) } },
        run: fixture.runs.M,
        thread: { id: fixture.runs.M.threadId, helperBotId: null },
      } as unknown as RunContext),
    ).resolves.toBeUndefined();
  });
});
