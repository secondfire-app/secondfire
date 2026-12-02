import type { KoalaCleaningPrompt } from "@rakazo/core";
import {
  latestKoalaMemoryWriterPreview,
  requestKoalaMemoryWriterPreview,
  runAsSystem,
  runAsTenant,
  setKoalaMemoryWriter,
} from "@rakazo/db";
import {
  connectKoalaWriterTestModel,
  createKoalaUseFixture,
} from "@rakazo/db/koala-use-test-support";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  countKoalaMemoryWriterPassage,
  runKoalaMemoryWriterPreviews,
} from "./koala-memory-writer-preview.js";

/**
 * Koala fork, scrittore unico, fase 1: the count before the passage, on a real database with the
 * restricted role and a model that is not a model. Numbers only; nothing is written.
 */
const suite = process.env.VERIFY_DATABASE === "1" ? describe : describe.skip;

suite("Koala memory writer: the count before the passage", () => {
  let fixture: Awaited<ReturnType<typeof createKoalaUseFixture>>;
  const id = (key: string) => fixture.id(key);
  const as = <T>(person: string, action: () => Promise<T>) =>
    runAsTenant({ spaceId: id("space"), userId: id(person) }, action);
  let choice: { connectionId: string; modelId: string };
  let calls: KoalaCleaningPrompt[] = [];
  const deps = (model = true) => ({
    prisma: fixture.db,
    model: async (scope: { choice: { connectionId: string; modelId: string } }) =>
      model &&
      scope.choice.connectionId === choice.connectionId &&
      scope.choice.modelId === choice.modelId
        ? {
            provider: "prova",
            id: "modello-finto",
            complete: async (prompt: KoalaCleaningPrompt) => {
              calls.push(prompt);
              return JSON.stringify({ remove: [], review: [], notes: [] });
            },
          }
        : null,
  });
  const document = (scope: "bot" | "user", path: string, content: string) =>
    runAsSystem("seed invented memory", () =>
      fixture.db.memoryDocument.create({
        data: {
          spaceId: id("space"),
          userId: id("T"),
          scope,
          botId: scope === "bot" ? id("bot") : null,
          path,
          content,
        },
      }),
    );
  const snapshot = async () =>
    (
      await fixture.owner.query(
        'SELECT id,revision,content FROM memory_documents WHERE "spaceId"=$1 ORDER BY id',
        [id("space")],
      )
    ).rows;

  beforeAll(async () => {
    fixture = await createKoalaUseFixture();
    choice = await connectKoalaWriterTestModel(fixture);
    await as("T", () =>
      setKoalaMemoryWriter(fixture.db, { spaceId: id("space"), userId: id("T") }, true, choice),
    );
    await document(
      "bot",
      "MEMORY.md",
      [
        "- 2026-11-20: Il corriere passa il giovedì.",
        "- 2026-11-20: Il corriere passa il giovedì.",
        "- 2026-11-21: Listino Verdi: 12 euro.",
        "",
      ].join("\n"),
    );
    await document("user", "MEMORY.md", "- 2026-11-20: La mensa chiude alle 14.\n");
    // The notes of M's private chat: the owner cannot read them, the count still counts them.
    await document(
      "bot",
      `koala-use/${Buffer.from(id("private")).toString("base64url")}/MEMORY.md`,
      "- 2026-11-22: Segreto di M: betulla-266.\n- 2026-11-22: Segreto di M: betulla-266.\n",
    );
    await fixture.owner.query(
      `INSERT INTO koala_use_origins (kind,"itemId","spaceId","botId","sourceThreadId","sourceRunId","chatScoped")
       SELECT 'memory',d.id,d."spaceId",d."botId",$1,NULL,true FROM memory_documents d WHERE d.path LIKE 'koala-use/%'`,
      [id("private")],
    );
    await document(
      "user",
      "RULES.md",
      "- Mai telefonare dopo le 19.\n- Mai telefonare dopo le 19.\n",
    );
  }, 120_000);
  afterAll(async () => {
    await fixture?.cleanup();
  });

  it("counts every document of the space and writes nothing", async () => {
    const before = await snapshot();
    const counts = await countKoalaMemoryWriterPassage(deps(), {
      spaceId: id("space"),
      userId: id("T"),
      maxModelCalls: 10,
    });
    expect(counts).toMatchObject({
      documents: 3,
      agentDocuments: 1,
      chatDocuments: 1,
      companyDocuments: 1,
      lines: 6,
      merged: 2,
      kept: 4,
      superseded: 0,
      incomplete: 0,
      model: "prova/modello-finto",
    });
    expect(counts.bytesAfter).toBeLessThan(counts.bytesBefore);
    expect(counts.modelCalls).toBe(calls.length);
    // The rules are people's: not counted. Nothing changed, not even a revision.
    expect(await snapshot()).toEqual(before);
  });

  it("holds numbers only: never a word of a document, not even of one the asker cannot read", async () => {
    const counts = await countKoalaMemoryWriterPassage(deps(), {
      spaceId: id("space"),
      userId: id("T"),
      maxModelCalls: 10,
    });
    expect(
      Object.values(counts).every((value) => value === null || typeof value !== "object"),
    ).toBe(true);
    expect(JSON.stringify(counts)).not.toMatch(/betulla|corriere|mensa/);
    // T owns the space and still does not read M's chat notes.
    const read = await as("T", () =>
      fixture.db.memoryDocument.findMany({ select: { content: true } }),
    );
    expect(JSON.stringify(read)).not.toContain("betulla-266");
  });

  it("counts the identical lines also with no model connected, and stops at the ceiling of calls", async () => {
    calls = [];
    const none = await countKoalaMemoryWriterPassage(deps(false), {
      spaceId: id("space"),
      userId: id("T"),
      maxModelCalls: 10,
    });
    expect(none).toMatchObject({ merged: 2, modelCalls: 0, model: null });
    expect(calls).toEqual([]);
    const capped = await countKoalaMemoryWriterPassage(deps(), {
      spaceId: id("space"),
      userId: id("T"),
      maxModelCalls: 0,
    });
    expect(capped.modelCalls).toBe(0);
    expect(calls).toEqual([]);
  });

  it("is asked and read from the app by the owner and the administrators only", async () => {
    await expect(
      as("M", () =>
        requestKoalaMemoryWriterPreview(fixture.db, { spaceId: id("space"), userId: id("M") }),
      ),
    ).rejects.toThrow(/proprietario/);
    await expect(
      as(
        "M",
        () =>
          fixture.db
            .$executeRaw`INSERT INTO koala_memory_writer_previews (id,"spaceId","requestedByUserId")
          VALUES ('forced',${id("space")},${id("M")})`,
      ),
    ).rejects.toThrow();
    const asked = await as("A", () =>
      requestKoalaMemoryWriterPreview(fixture.db, { spaceId: id("space"), userId: id("A") }),
    );
    // Asking again while it waits gives the same one.
    expect(
      await as("T", () =>
        requestKoalaMemoryWriterPreview(fixture.db, { spaceId: id("space"), userId: id("T") }),
      ),
    ).toBe(asked);
    expect(
      await as("T", () => latestKoalaMemoryWriterPreview(fixture.db, id("space"))),
    ).toMatchObject({
      id: asked,
      status: "requested",
      counts: null,
    });
    expect(await as("M", () => latestKoalaMemoryWriterPreview(fixture.db, id("space")))).toBeNull();
    // Nobody writes a count by hand, not even who asked.
    await expect(
      as(
        "A",
        () =>
          fixture.db
            .$executeRaw`UPDATE koala_memory_writer_previews SET status='finished' WHERE id=${asked}`,
      ),
    ).resolves.toBe(0);
  });

  it("uses the writer's confirmed company model for either administrator and counts locally if it is unavailable", async () => {
    await as("A", () =>
      requestKoalaMemoryWriterPreview(fixture.db, { spaceId: id("space"), userId: id("A") }),
    );
    calls = [];
    await runKoalaMemoryWriterPreviews(deps(), new AbortController().signal);
    const done = await as("T", () => latestKoalaMemoryWriterPreview(fixture.db, id("space")));
    expect(done).toMatchObject({ status: "finished", error: null });
    expect(done?.counts).toMatchObject({
      documents: 3,
      merged: 2,
      model: "prova/modello-finto",
      modelCalls: calls.length,
    });
    expect(calls.length).toBeGreaterThan(0);
    expect(done?.finishedAt).not.toBeNull();
    // A new one can be asked now.
    const next = await as("T", () =>
      requestKoalaMemoryWriterPreview(fixture.db, { spaceId: id("space"), userId: id("T") }),
    );
    expect(next).not.toBe(done?.id);
    calls = [];
    await runKoalaMemoryWriterPreviews(deps(false), new AbortController().signal);
    expect(
      (await as("A", () => latestKoalaMemoryWriterPreview(fixture.db, id("space"))))?.counts,
    ).toMatchObject({ documents: 3, merged: 2, model: null, modelCalls: 0 });
    expect(calls).toEqual([]);
  });
});
