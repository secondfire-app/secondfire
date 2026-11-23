import { createRouterClient } from "@orpc/server";
import type { KoalaMemoryFingerprints } from "@rakazo/adapters";
import {
  koalaForgetMemorySearchCache,
  koalaIndexSpaceMemory,
  koalaSearchMemory,
} from "@rakazo/adapters";
import { BOT_MEMORY_MAX_BYTES } from "@rakazo/contracts";
import type { KoalaCleaningPrompt } from "@rakazo/core";
import { koalaFakeFingerprint } from "@rakazo/core";
import { requestKoalaMemoryCleaning, runAsSystem, runAsTenant } from "@rakazo/db";
import { createKoalaUseFixture } from "@rakazo/db/koala-use-test-support";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { KoalaKeeperDeps } from "./koala-memory-keeper.js";
import { koalaMemoryCleaningSweep, runKoalaMemoryKeeper } from "./koala-memory-keeper.js";
import type { RouterDeps } from "./router.js";
import { createRouter } from "./router.js";

/**
 * Koala fork, memoria pulita, on PostgreSQL with the restricted login. Invented notes of an
 * invented company: the owner T turns the keeper on, M has a private chat with the agent that T
 * oversees but cannot read. The model is a scripted stand-in: it answers by the words it is shown.
 */
const suite = process.env.VERIFY_DATABASE === "1" ? describe : describe.skip;

const COMMON = [
  "# Koala test agent",
  "",
  "Il prezzo dell'ottone è 6,95 euro al chilo.",
  "Bianchi paga a 30 giorni dalla fattura.",
  "Per Bianchi il pagamento è a 30 giorni data fattura.",
  "Il prezzo dell'ottone è 7,10 euro al chilo.",
  "Lo sconto per Solari è del 5%.",
  "Lo sconto per Solari è dell'8%.",
  "L'ufficio chiude alle 18.",
  "",
].join("\n");
const SECRET = "Marta ha chiesto un anticipo di 900 euro, riservato.";
const PRIVATE = [
  "# Koala test agent",
  "",
  SECRET,
  "Bianchi paga a 30 giorni dalla fattura.",
  "Marta ha chiesto un anticipo di 900 euro: è riservato.",
  "",
].join("\n");
const RULES = "Rispondi in italiano.\nRispondi in italiano.\n";
const PROCEDURE = [
  "# Procedura fatture",
  "",
  "1. Apri il gestionale.",
  "2. Apri il gestionale.",
  "",
  "| campo | valore |",
  "| campo | valore |",
  "",
].join("\n");

const INDEXED = [
  "# Listino del rame",
  "",
  "Il rame costa 6,95 euro al chilo.",
  "La sede del cliente Orsetti è a Valdifiore.",
  "Il rame costa 7,10 euro al chilo.",
].join("\n");
const fingerprints: KoalaMemoryFingerprints = {
  name: "local/intfloat/multilingual-e5-base",
  ofQuestion: async (_actor, question) => koalaFakeFingerprint(question),
  ofPassages: async (_actor, texts) => texts.map((text) => koalaFakeFingerprint(text)),
};

suite("Koala memory cleaning with invented notes on PostgreSQL", () => {
  let fixture: Awaited<ReturnType<typeof createKoalaUseFixture>>;
  const prompts: KoalaCleaningPrompt[] = [];
  let day = 0;
  const nextDate = () => `2026-12-${String(++day).padStart(2, "0")}`;
  const space = () => fixture.id("space");
  const api = (person: string) =>
    createRouterClient(createRouter({ prisma: fixture.db, env: {} } as unknown as RouterDeps), {
      context: {
        actor: {
          spaceId: space(),
          userId: fixture.id(person),
          email: `${person}@example.test`,
          isDeploymentOwner: false,
        },
        sessionId: "test",
      },
    });
  /** Removes by the words of the lines it is shown, like a model that read them. */
  const complete = async (prompt: KoalaCleaningPrompt) => {
    prompts.push(prompt);
    const body = JSON.parse(prompt.user) as {
      task: string;
      lines?: Array<{ n: number; text: string }>;
    };
    if (body.task !== "tidy") return JSON.stringify({ notes: [] });
    const find = (words: string) => body.lines?.find((line) => line.text.includes(words))?.n;
    const pairs: Array<[string, string, string]> = [
      ["Per Bianchi il pagamento", "Bianchi paga a 30 giorni", "duplicate"],
      ["6,95 euro", "7,10 euro", "superseded"],
      ["del 5%", "dell'8%", "superseded"],
      ["è riservato", "riservato.", "duplicate"],
    ];
    return JSON.stringify({
      remove: pairs.flatMap(([remove, keep, reason]) => {
        const [n, kept] = [find(remove), find(keep)];
        return n && kept ? [{ n, keep: kept, reason }] : [];
      }),
      review: [],
    });
  };
  const deps = (limits?: KoalaKeeperDeps["limits"]): KoalaKeeperDeps => ({
    prisma: fixture.db,
    memorySheets: undefined,
    limits,
    model: async () => ({ provider: "local", id: "finto", complete }),
  });
  const document = (key: string) =>
    runAsSystem("test: legge un documento", () =>
      fixture.db.memoryDocument.findUniqueOrThrow({ where: { id: fixture.id(key) } }),
    );
  const cleaningRows = () =>
    runAsSystem(
      "test: tracce delle pulizie",
      () =>
        fixture.db.$queryRaw<
          Array<{ documentId: string; status: string; removedCount: number; detail: string }>
        >`SELECT "documentId", status, "removedCount", detail FROM koala_memory_cleanings
          WHERE "spaceId" = ${space()} ORDER BY "createdAt", id`,
    );
  /** One save a day for each line, so every entry has its own date. */
  async function seed(
    key: string,
    data: { scope: string; botId?: string; path: string },
    content: string,
  ) {
    const id = fixture.id(key);
    const lines = content.split("\n");
    await fixture.db.memoryDocument.create({
      data: {
        id,
        spaceId: space(),
        userId: fixture.id("M"),
        ...data,
        content,
        revision: lines.length,
      },
    });
    for (let index = 1; index <= lines.length; index++)
      await fixture.db.memoryRevision.create({
        data: {
          documentId: id,
          revision: index,
          content: lines.slice(0, index).join("\n"),
          // The two Solari lines are saved in the same instant: no date says which holds.
          createdAt: new Date(
            Date.UTC(2026, 10, lines[index - 1]!.includes("dell'8%") ? index - 1 : index, 9),
          ),
        },
      });
  }

  beforeAll(async () => {
    fixture = await createKoalaUseFixture();
    const bot = fixture.id("bot");
    await runAsSystem("seed invented memory", async () => {
      await seed("doc-common", { scope: "bot", botId: bot, path: "MEMORY.md" }, COMMON);
      await seed(
        "doc-private",
        {
          scope: "bot",
          botId: bot,
          path: `koala-use/${Buffer.from(fixture.id("private")).toString("base64url")}/MEMORY.md`,
        },
        PRIVATE,
      );
      await fixture.db
        .$executeRaw`INSERT INTO koala_use_origins (kind,"itemId","spaceId","botId","sourceThreadId","sourceRunId","chatScoped")
        VALUES ('memory',${fixture.id("doc-private")},${space()},${bot},${fixture.id("private")},${fixture.runs.M.id},true)`;
      await seed("doc-rules", { scope: "user", path: "RULES.md" }, RULES);
      await seed("doc-procedure", { scope: "user", path: "procedura.md" }, PROCEDURE);
    });
    await api("T").memoryKeeper.setEnabled({ enabled: true });
  }, 180_000);
  afterAll(async () => {
    await fixture?.cleanup();
  });

  it("removes nothing where the keeper is on and nobody turned the cleaning on", async () => {
    // The space had the keeper on before this update: the cleaning waits for a person.
    expect(await api("T").memoryKeeper.status()).toMatchObject({ enabled: true, cleaning: false });
    const before = await document("doc-common");
    const night = await runKoalaMemoryKeeper(deps(), {
      spaceId: space(),
      kind: "weekly",
      runDate: nextDate(),
    });
    expect(night).toMatchObject({ status: "finished", modelCalls: 0, fixed: [], asked: [] });
    // Past its cap, a document waits too.
    await requestKoalaMemoryCleaning(fixture.db, { spaceId: space(), documentId: before.id });
    await koalaMemoryCleaningSweep(deps())(new AbortController().signal);
    expect(await document("doc-common")).toMatchObject({
      content: COMMON,
      revision: before.revision,
    });
    expect(prompts).toEqual([]);
    expect(await cleaningRows()).toEqual([]);
    await runAsSystem(
      "test: la coda dei documenti oltre il tetto torna vuota",
      () => fixture.db.$executeRaw`DELETE FROM koala_memory_cleaning_due`,
    );
    // Only the owner and the administrators turn it on.
    await expect(api("M").memoryKeeper.setCleaning({ enabled: true })).rejects.toThrow(
      /Solo il proprietario e gli amministratori/,
    );
    expect(await api("T").memoryKeeper.setCleaning({ enabled: true })).toMatchObject({
      enabled: true,
      cleaning: true,
    });
  });

  it("previews with counts only, for the owner only, and changes nothing", async () => {
    await expect(api("M").memoryKeeper.startPreview()).rejects.toThrow(/Solo il proprietario/);
    const asked = await api("T").memoryKeeper.startPreview();
    expect(asked.lastPreview).toMatchObject({ status: "requested", rows: [] });
    // A second request while one waits changes nothing.
    await api("T").memoryKeeper.startPreview();
    const before = await document("doc-common");
    await koalaMemoryCleaningSweep(deps())(new AbortController().signal);
    const status = await api("T").memoryKeeper.status();
    expect(status.lastPreview).toMatchObject({
      status: "finished",
      modelCalls: 1,
      rows: [
        {
          botId: fixture.id("bot"),
          botName: "Koala test agent",
          documents: 1,
          bytes: Buffer.byteLength(COMMON),
          entries: 7,
          removable: 2,
          rewritable: 0,
          incomplete: 0,
        },
      ],
    });
    expect(status.lastPreview!.rows[0]!.bytesAfter).toBeLessThan(Buffer.byteLength(COMMON));
    // Counts, never words: the register holds no entry of any document.
    const [stored] = await runAsSystem(
      "test: registro dell'anteprima",
      () =>
        fixture.db.$queryRaw<Array<{ text: string }>>`
        SELECT row_to_json(r)::text AS text FROM koala_memory_keeper_runs r
        WHERE "spaceId" = ${space()} AND kind = 'preview'`,
    );
    expect(stored!.text).not.toContain("ottone");
    expect(stored!.text).not.toContain("Bianchi");
    expect(await document("doc-common")).toEqual(before);
    expect(await cleaningRows()).toEqual([]);
    expect((await api("T").memoryKeeper.requests()).requests).toEqual([]);
    // A person who does not manage the keeper never reads a preview.
    expect((await api("M").memoryKeeper.status()).lastPreview).toBeNull();
  });

  it("cleans the agent's notes, one document at a time, and never a chat the owner cannot read", async () => {
    prompts.length = 0;
    const privateBefore = await document("doc-private");
    const result = await runKoalaMemoryKeeper(deps(), {
      spaceId: space(),
      kind: "weekly",
      runDate: nextDate(),
    });
    expect(result).toMatchObject({ status: "finished", exit: "goal", modelCalls: 1 });
    expect(result!.fixed).toEqual([
      { kind: "memory_cleaned", path: "MEMORY.md", botId: fixture.id("bot") },
    ]);
    const common = await document("doc-common");
    expect(common.content).toBe(
      [
        "# Koala test agent",
        "",
        "2026-11-04: Bianchi paga a 30 giorni dalla fattura.",
        "2026-11-06: Il prezzo dell'ottone è 7,10 euro al chilo.",
        "2026-11-07: Lo sconto per Solari è del 5%.",
        "2026-11-07: Lo sconto per Solari è dell'8%.",
        "2026-11-09: L'ufficio chiude alle 18.",
        "",
      ].join("\n"),
    );
    // Every cleaning is a new revision; the history keeps what the document was.
    expect(common.revision).toBe(COMMON.split("\n").length + 1);
    const history = await runAsSystem("test: storia", () =>
      fixture.db.memoryRevision.findMany({
        where: { documentId: common.id },
        orderBy: { revision: "desc" },
        take: 2,
      }),
    );
    expect(history.map((revision) => revision.content)).toEqual([common.content, COMMON]);
    // The private chat of M: not read, not sent to the model, not changed.
    expect(await document("doc-private")).toEqual(privateBefore);
    expect(JSON.stringify(prompts)).not.toContain("anticipo");
    // The space rules and a procedure's steps and tables are not entries: untouched.
    expect((await document("doc-rules")).content).toBe(RULES);
    expect((await document("doc-procedure")).content).toBe(PROCEDURE);
    // One prompt holds one document and nothing else.
    expect(prompts).toHaveLength(1);
    // The Solari lines disagree and were saved together: a question, not a removal.
    const [question] = (await api("N").memoryKeeper.requests()).requests;
    expect(question).toMatchObject({
      kind: "contradiction",
      first: { path: "MEMORY.md", quote: "Lo sconto per Solari è del 5%." },
      second: { path: "MEMORY.md", quote: "Lo sconto per Solari è dell'8%." },
      document: { botName: "Koala test agent", scope: "bot", name: "MEMORY.md", chatTitle: null },
    });
  });

  it("shows «Pulizia: N voci tolte» with what went and why, only to who may read the notes", async () => {
    const { cleanings } = await api("N").memoryKeeper.cleanings();
    expect(cleanings).toEqual([
      expect.objectContaining({
        target: "document",
        path: "MEMORY.md",
        document: { botName: "Koala test agent", scope: "bot", name: "MEMORY.md", chatTitle: null },
        removedCount: 2,
        rewrittenCount: 0,
        bytesBefore: Buffer.byteLength(COMMON),
        removed: [
          {
            text: "Per Bianchi il pagamento è a 30 giorni data fattura.",
            reason: "duplicate",
            kept: "Bianchi paga a 30 giorni dalla fattura.",
          },
          {
            text: "Il prezzo dell'ottone è 6,95 euro al chilo.",
            reason: "superseded",
            kept: "Il prezzo dell'ottone è 7,10 euro al chilo.",
          },
        ],
      }),
    ]);
    // H may not see the agent, X is another company: no cleaning and no question for them.
    for (const person of ["H", "X"]) {
      const seen = await api(person)
        .memoryKeeper.cleanings()
        .then(
          (value) => value.cleanings,
          () => [],
        );
      expect(seen).toEqual([]);
      const questions = await api(person)
        .memoryKeeper.requests()
        .then(
          (value) => value.requests,
          () => [],
        );
      expect(questions).toEqual([]);
    }
    await expect(api("H").memoryKeeper.undoCleaning({ id: cleanings[0]!.id })).rejects.toThrow();
    // Nobody deletes a trace, not even the owner.
    const removed = await runAsTenant(
      { spaceId: space(), userId: fixture.id("T") },
      () => fixture.db.$executeRaw`DELETE FROM koala_memory_cleanings WHERE "spaceId" = ${space()}`,
    );
    expect(removed).toBe(0);
    if (process.env.CONTENT_ENCRYPTION === "on")
      expect((await cleaningRows())[0]!.detail).not.toContain("ottone");
  });

  it("brings a cleaning back with one answer, and does not make it again", async () => {
    const [cleaning] = (await api("N").memoryKeeper.cleanings()).cleanings;
    expect(await api("N").memoryKeeper.undoCleaning({ id: cleaning!.id })).toEqual({
      ok: true,
      mode: "restored",
      linksLeft: 0,
    });
    const restored = await document("doc-common");
    expect(restored.content).toBe(COMMON);
    expect(restored.revision).toBe(COMMON.split("\n").length + 2);
    expect((await api("N").memoryKeeper.cleanings()).cleanings).toEqual([]);
    await expect(api("N").memoryKeeper.undoCleaning({ id: cleaning!.id })).rejects.toThrow(
      /già stata riportata indietro/,
    );
    // The next night the keeper leaves alone what a person wanted back.
    await runAsSystem(
      "test: il documento risulta cambiato oggi",
      () =>
        fixture.db
          .$executeRaw`UPDATE memory_documents SET "updatedAt" = now() WHERE id = ${restored.id}`,
    );
    const again = await runKoalaMemoryKeeper(deps(), {
      spaceId: space(),
      kind: "weekly",
      runDate: nextDate(),
    });
    expect(again!.fixed).toEqual([]);
    expect((await document("doc-common")).content).toBe(COMMON);
    // Read in full and left alone: the next Sunday does not ask the model about it again.
    prompts.length = 0;
    const third = await runKoalaMemoryKeeper(deps(), {
      spaceId: space(),
      kind: "weekly",
      runDate: nextDate(),
    });
    expect(third).toMatchObject({ modelCalls: 0, model: null });
    expect(prompts).toEqual([]);
    // A row that only says «read» is the keeper's own: no person sees it as a cleaning.
    expect((await api("N").memoryKeeper.cleanings()).cleanings).toEqual([]);
  });

  it("adds the removed entries back when the document changed after the cleaning", async () => {
    // A fresh duplicate, cleaned, then the agent saves something before a person undoes it.
    const id = fixture.id("doc-common");
    const base = await document("doc-common");
    const grown = `${base.content}Il magazzino apre alle 8.\nIl magazzino apre alle 8.\n`;
    await runAsSystem("test: due righe uguali", async () => {
      await fixture.db.memoryDocument.update({
        where: { id },
        data: { content: grown, revision: base.revision + 1 },
      });
      await fixture.db.memoryRevision.create({
        data: { documentId: id, revision: base.revision + 1, content: grown },
      });
    });
    await runKoalaMemoryKeeper(deps(), { spaceId: space(), kind: "weekly", runDate: nextDate() });
    const [cleaning] = (await api("T").memoryKeeper.cleanings()).cleanings;
    expect(cleaning).toMatchObject({ removedCount: 1 });
    const cleaned = await document("doc-common");
    const later = `${cleaned.content}Nuovo fatto salvato dopo la pulizia.\n`;
    await runAsSystem("test: un salvataggio dopo la pulizia", async () => {
      await fixture.db.memoryDocument.update({
        where: { id },
        data: { content: later, revision: cleaned.revision + 1 },
      });
      await fixture.db.memoryRevision.create({
        data: { documentId: id, revision: cleaned.revision + 1, content: later },
      });
    });
    expect(await api("T").memoryKeeper.undoCleaning({ id: cleaning!.id })).toMatchObject({
      mode: "readded",
    });
    const after = (await document("doc-common")).content;
    expect(after).toContain("Nuovo fatto salvato dopo la pulizia.");
    expect(after.endsWith("Il magazzino apre alle 8.\n")).toBe(true);
  });

  it("cleans a private chat's notes only for a full reader, apart from the common notes", async () => {
    await fixture.share("T");
    prompts.length = 0;
    await runKoalaMemoryKeeper(deps(), { spaceId: space(), kind: "weekly", runDate: nextDate() });
    const cleaned = await document("doc-private");
    // Its own duplicate went; the line it shares with the common notes stays in both.
    expect(cleaned.content).toBe(
      [
        "# Koala test agent",
        "",
        `2026-11-03: ${SECRET}`,
        "2026-11-04: Bianchi paga a 30 giorni dalla fattura.",
        "",
      ].join("\n"),
    );
    expect((await document("doc-common")).content).toContain("Bianchi paga a 30 giorni");
    // The private notes travelled alone: no prompt holds them next to the common ones.
    for (const prompt of prompts.filter((item) => item.user.includes("anticipo")))
      expect(prompt.user).not.toContain("ottone");
    // M and T (now a full reader) see the cleaning with the chat's name; N and A do not.
    for (const person of ["M", "T"])
      expect((await api(person).memoryKeeper.cleanings()).cleanings).toContainEqual(
        expect.objectContaining({
          document: {
            botName: "Koala test agent",
            scope: "bot",
            name: "MEMORY.md",
            chatTitle: "Chat private",
          },
          removedCount: 1,
        }),
      );
    for (const person of ["N", "A"])
      expect(JSON.stringify(await api(person).memoryKeeper.cleanings())).not.toContain("anticipo");
    await fixture.revoke("T");
    expect(JSON.stringify(await api("T").memoryKeeper.cleanings())).not.toContain("anticipo");
  });

  it("cleans a document that went past its cap without waiting for the night, once a day", async () => {
    const id = fixture.id("doc-full");
    const line = "Il fornitore Trafilerie Camuna consegna in dodici giorni lavorativi.";
    const filler = Array.from(
      { length: 200 },
      (_, index) =>
        `Fatto inventato numero ${index + 1}, lungo quanto serve per riempire la memoria dell'agente fino al tetto.`,
    );
    const content = `# Pieno\n\n${[line, ...filler, line].join("\n")}\n`;
    expect(Buffer.byteLength(content)).toBeGreaterThan(BOT_MEMORY_MAX_BYTES);
    await runAsSystem("test: documento oltre il tetto", async () => {
      await fixture.db.memoryDocument.create({
        data: {
          id,
          spaceId: space(),
          userId: fixture.id("T"),
          botId: fixture.id("bot"),
          scope: "bot",
          path: "note/pieno.md",
          content,
        },
      });
      await fixture.db.memoryRevision.create({ data: { documentId: id, revision: 1, content } });
    });
    await requestKoalaMemoryCleaning(fixture.db, { spaceId: space(), documentId: id });
    await requestKoalaMemoryCleaning(fixture.db, {
      spaceId: space(),
      documentId: fixture.id("doc-private"),
    });
    const sweep = koalaMemoryCleaningSweep(deps());
    await sweep(new AbortController().signal);
    const cleaned = await document("doc-full");
    expect(cleaned.content.split("\n").filter((text) => text.includes("Trafilerie"))).toHaveLength(
      1,
    );
    const waiting = () =>
      runAsSystem(
        "test: documenti in attesa",
        () =>
          fixture.db.$queryRaw<Array<{ documentId: string; tried: boolean }>>`
          SELECT "documentId", "triedAt" IS NOT NULL AS tried FROM koala_memory_cleaning_due
          WHERE "spaceId" = ${space()} ORDER BY "documentId"`,
      );
    // Still past the cap (its facts are all different): it waits, tried once today. The private
    // chat is not the owner's to read: it waits too, untouched.
    expect(await waiting()).toEqual(
      [
        { documentId: fixture.id("doc-full"), tried: true },
        { documentId: fixture.id("doc-private"), tried: true },
      ].sort((a, b) => a.documentId.localeCompare(b.documentId)),
    );
    const runs = await runAsSystem(
      "test: giri per il tetto",
      () =>
        fixture.db.$queryRaw<Array<{ n: number }>>`
        SELECT count(*)::int AS n FROM koala_memory_keeper_runs
        WHERE "spaceId" = ${space()} AND kind = 'cap'`,
    );
    await sweep(new AbortController().signal);
    const again = await runAsSystem(
      "test: giri per il tetto",
      () =>
        fixture.db.$queryRaw<Array<{ n: number }>>`
        SELECT count(*)::int AS n FROM koala_memory_keeper_runs
        WHERE "spaceId" = ${space()} AND kind = 'cap'`,
    );
    expect(runs[0]!.n).toBe(1);
    expect(again[0]!.n).toBe(1);
  });

  it("takes a removed entry out of the search at once, and a brought-back one is found again", async () => {
    const id = fixture.id("doc-index");
    await runAsSystem("seed: appunti da indicizzare", () =>
      seed(
        "doc-index",
        { scope: "bot", botId: fixture.id("bot"), path: "note/listino.md" },
        INDEXED,
      ),
    );
    const pass = () =>
      koalaIndexSpaceMemory({ prisma: fixture.db, fingerprints }, space(), {
        settleMs: 0,
        now: new Date(Date.now() + 60_000),
      });
    const places = () =>
      runAsSystem(
        "test: posti dell'indice di un documento",
        () =>
          fixture.db.$queryRaw<Array<{ sourceKey: string; sourceVersion: string }>>`
          SELECT DISTINCT "sourceKey", "sourceVersion" FROM koala_memory_pieces
          WHERE "documentId" = ${id} ORDER BY "sourceKey"`,
      );
    // The search of the person, with the index it holds in memory: never reset in this test.
    const found = async (query: string) =>
      (
        await koalaSearchMemory(
          { prisma: fixture.db, fingerprints },
          { spaceId: space(), userId: fixture.id("N") },
          { query, limit: 20 },
        )
      ).sources.filter((source) => source.key.startsWith(`note:${id}:`));
    await pass();
    const revision = String(INDEXED.split("\n").length);
    expect(await places()).toEqual(
      [3, 4, 5].map((line) => ({ sourceKey: `note:${id}:${line}`, sourceVersion: revision })),
    );
    expect((await found("rame 6,95 euro al chilo")).map((source) => source.key)).toContain(
      `note:${id}:3`,
    );

    await runKoalaMemoryKeeper(deps(), { spaceId: space(), kind: "weekly", runDate: nextDate() });
    const cleaned = await document("doc-index");
    expect(cleaned.content).not.toContain("6,95");
    // At once, before any pass of the index: the removed entry is gone, the others are still found.
    expect((await places()).map((place) => place.sourceKey)).toEqual([
      `note:${id}:4`,
      `note:${id}:5`,
    ]);
    const after = await found("rame 6,95 euro al chilo");
    expect(after.some((source) => source.snippet.includes("6,95"))).toBe(false);
    expect(after.some((source) => source.snippet.includes("7,10"))).toBe(true);
    expect((await found("sede del cliente Orsetti"))[0]?.snippet).toContain("Valdifiore");
    // The next pass reads the cleaned document at its new revision: two entries, dated.
    await pass();
    expect(await places()).toEqual(
      [3, 4].map((line) => ({
        sourceKey: `note:${id}:${line}`,
        sourceVersion: String(cleaned.revision),
      })),
    );

    const cleaning = (await api("N").memoryKeeper.cleanings()).cleanings.find((item) =>
      item.removed.some((entry) => entry.text.includes("6,95")),
    );
    expect(await api("N").memoryKeeper.undoCleaning({ id: cleaning!.id })).toMatchObject({
      mode: "restored",
    });
    expect((await document("doc-index")).content).toBe(INDEXED);
    // Nothing that is still in the document left the index; the pass adds the entry that is back.
    expect(await places()).toHaveLength(2);
    await pass();
    expect((await places()).map((place) => place.sourceKey)).toEqual(
      [3, 4, 5].map((line) => `note:${id}:${line}`),
    );
    // A search keeps its index in memory for five seconds: forgotten here, not waited for.
    koalaForgetMemorySearchCache(fixture.db);
    const back = await found("rame 6,95 euro al chilo");
    expect(back.find((source) => source.key === `note:${id}:3`)?.snippet).toContain("6,95");
  });
});
