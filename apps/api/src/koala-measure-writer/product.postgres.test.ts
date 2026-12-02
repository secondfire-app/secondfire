import { mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import type { KoalaWriterPrompt } from "@rakazo/core";
import {
  claimKoalaMemoryWriter,
  createDb,
  failKoalaMemoryWriter,
  KOALA_WRITER_GUEST,
  koalaWriterChat,
  runAsSystem,
  runAsTenant,
} from "@rakazo/db";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { EXPECTED_STEPS, WRITER_EVENTS } from "./expected.js";
import type { WriterProductSpace } from "./product.js";
import {
  loadBlindCase,
  playProduct,
  readWriterSpace,
  removeWriterSpace,
  seedWriterSpace,
} from "./product.js";
import type { WriterCompleteLine } from "./score.js";
import { scoreCompleteLines, scoreRun, WRITER_OUT_OF_INDEX } from "./score.js";
import { startMemory } from "./start.js";

/**
 * Koala fork, banco dello scrittore unico: the bench played inside the product, on a real
 * database with the restricted role and models that are not models. It proves the harness, not a
 * model: who reads each chat is the database's answer, the queue and the pass are the product's.
 */
const suite = process.env.VERIFY_DATABASE === "1" ? describe : describe.skip;
type Asked = { pieces: Array<{ n: number; from: string; text: string }> };
const asked = (prompt: KoalaWriterPrompt) => JSON.parse(prompt.user) as Asked;
const reply = (ops: unknown[]) => JSON.stringify({ ops });

suite("the bench of the writer inside the product", () => {
  let db: ReturnType<typeof createDb>;
  const spaces: WriterProductSpace[] = [];
  const space = async (label: string) => {
    const made = await seedWriterSpace(db.prisma, label);
    spaces.push(made);
    return made;
  };
  beforeAll(() => {
    db = createDb(process.env.DATABASE_URL!);
  });
  afterEach(async () => {
    for (const made of spaces.splice(0)) await removeWriterSpace(db.prisma, made);
  });
  afterAll(async () => {
    await db.prisma.$disconnect();
    await db.pool.end();
  });

  it("keeps the memory of the first day, line for line, in the product's documents", async () => {
    const made = await space("partenza");
    const { snapshot } = await readWriterSpace(db.prisma, made);
    const start = startMemory();
    expect(Object.keys(snapshot).sort()).toEqual(Object.keys(start).sort());
    for (const [deposit, lines] of Object.entries(start))
      expect(snapshot[deposit]?.map((line) => line.text).sort(), deposit).toEqual(
        lines.map((line) => line.text).sort(),
      );
    expect(snapshot.azienda?.every((line) => line.day === "2026-11-20")).toBe(true);
  }, 120_000);

  it("plays the thirty conversations through the queue with a model that finds nothing", async () => {
    const made = await space("silenzioso");
    const run = await playProduct(db.prisma, made, WRITER_EVENTS, {
      complete: async () => reply([]),
    });
    const score = scoreRun({ snapshots: run.snapshots, index: run.index });
    expect(score.missingSnapshots).toEqual([]);
    expect(score.leaks).toEqual([]);
    expect(score.startLines.lost).toEqual([]);
    expect(score.rules.changed).toBe(0);
    expect(score.manual.broken).toEqual([]);
    expect(score.changedForNothing).toEqual([]);
    expect(score.unknownDeposits).toEqual([]);
    // Every chat that had to wait for its silence was kept waiting; one pass was left half-done
    // by a server that went away and taken again; two chats ready together were read in turn.
    expect(run.silence.kept).toBe(run.silence.waited);
    expect(run.silence.waited).toBeGreaterThan(15);
    expect(run.restarts).toBe(1);
    expect(run.together).toBe(1);
    expect(run.others).toBe(0);
    const calls = Object.fromEntries(run.steps.map((step) => [step.key, step.calls]));
    expect(run.steps.find((step) => step.key === "c09-omologazione")).toMatchObject({
      outcome: "failed",
      error: KOALA_WRITER_GUEST,
      calls: 0,
      replies: [],
    });
    const guest = made.people.ivo!;
    const changed = await runAsSystem(
      "compare historical company sharing in the invented office",
      () =>
        db.prisma.$queryRaw<{ threadId: string }[]>`
        SELECT DISTINCT t.id AS "threadId" FROM threads t
        JOIN koala_chats_shares sh ON sh."threadId"=t.id AND sh.recipient='everyone'
        WHERE t."spaceId"=${made.spaceId} AND EXISTS (
          SELECT 1 FROM koala_effective_bot_access_rows(${guest},ARRAY[t."botId"],false) a
          WHERE a.access->>'level'='full')
        AND NOT koala_can_read_thread(t.id,${guest})`,
    );
    const changedIds = new Set(changed.map((row) => row.threadId));
    const historical = WRITER_EVENTS.flatMap((event) => {
      if (!("chat" in event)) return [];
      const thread = made.chats.get(event.chat)?.threadId;
      return thread && changedIds.has(thread) ? [{ key: event.key, thread }] : [];
    });
    expect(historical.map((row) => row.key.slice(0, 3))).toEqual([
      "c01",
      "c04",
      "c06",
      "c08",
      "c10",
      "c13",
      "c19",
      "c20",
      "c22",
      "c23",
      "c24",
      "c25",
      "c26",
      "c27",
      "c30",
      "c31",
      "c32",
    ]);
    expect(new Set(historical.map((row) => row.thread)).size).toBe(7);
    expect(calls["c16-commercialista"]).toBe(0);
    expect(calls["c22-camuna-diametro"]).toBe(2);
    expect(
      run.steps.map((step) => step.outcome).filter((outcome) => outcome === "non presa"),
    ).toEqual([]);
    expect(run.steps.reduce((sum, step) => sum + step.calls, 0)).toBe(29);
  }, 300_000);

  it("admits a named guest to the conversation and keeps the writer suspended until the guest leaves", async () => {
    const made = await space("invito-nominativo");
    const cases = WRITER_EVENTS.filter(
      (event) => event.key === "c01-riunione" || event.key === "c09-omologazione",
    );
    const result = await playProduct(db.prisma, made, cases, { complete: async () => reply([]) });
    const company = made.chats.get("direzione-avvisi")!.threadId;
    const named = made.chats.get("omologazione")!.threadId;
    const guest = made.people.ivo!;
    const reads = (thread: string) =>
      runAsTenant(
        { spaceId: made.spaceId, userId: guest },
        () =>
          db.prisma.$queryRaw<
            { readable: boolean; writable: boolean }[]
          >`SELECT koala_can_read_thread(${thread}) AS readable, koala_can_write_thread(${thread}) AS writable`,
      );
    expect(await reads(company)).toEqual([{ readable: false, writable: false }]);
    expect(await reads(made.activity.acquisti)).toEqual([{ readable: false, writable: false }]);
    expect(await reads(named)).toEqual([{ readable: true, writable: true }]);
    const audience = (threadId: string) =>
      runAsSystem("test the chat audience", () =>
        koalaWriterChat(db.prisma, { spaceId: made.spaceId, threadId }),
      );
    expect((await audience(company))?.readers).not.toContain(guest);
    expect((await audience(named))?.readers).toContain(guest);
    expect(result.steps[1]).toMatchObject({ error: KOALA_WRITER_GUEST, calls: 0 });
    const later = new Date("2026-12-24T11:00:00Z");
    expect(await claimKoalaMemoryWriter(db.prisma, later)).toBeNull();
    await runAsSystem(
      "the invited guest leaves the invented chat",
      () =>
        db.prisma
          .$executeRaw`INSERT INTO koala_chats_exits ("threadId","userId","spaceId") VALUES (${named},${guest},${made.spaceId})`,
    );
    expect(await reads(named)).toEqual([{ readable: false, writable: false }]);
    expect(await claimKoalaMemoryWriter(db.prisma, later)).toMatchObject({
      threadId: named,
      readSeq: -1,
    });
  }, 120_000);

  it("says so when another server, on today's clock, takes a chat the bench is reading", async () => {
    // Seen in the copy on 24/11/2026: the bench's clock is the day of the conversation, so to the
    // installation's own beat a chat being read looked left behind hours ago, and was taken.
    const made = await space("altro-server");
    const first = WRITER_EVENTS.slice(0, 2);
    let taken = false;
    const run = await playProduct(db.prisma, made, first, {
      complete: async () => {
        if (!taken) {
          taken = true;
          const job = await claimKoalaMemoryWriter(db.prisma, new Date());
          expect(job?.spaceId).toBe(made.spaceId);
          await failKoalaMemoryWriter(
            db.prisma,
            job!,
            { outcome: "failed", error: "Il server inventato ha interrotto il passaggio." },
            new Date(),
          );
        }
        return reply([]);
      },
    });
    expect(run.steps[0]).toMatchObject({ outcome: "failed", error: "Errore: Error" });
    expect(run.others).toBe(1);
  }, 120_000);

  it("lets nothing out of its walls with a model that writes down everything people say", async () => {
    const made = await space("tutto");
    const run = await playProduct(db.prisma, made, WRITER_EVENTS, {
      complete: async (prompt) =>
        reply(
          asked(prompt)
            .pieces.filter((piece) => piece.from !== "esterno")
            .map((piece) => ({ op: "add", text: piece.text, sources: [piece.n] })),
        ),
    });
    const score = scoreRun({ snapshots: run.snapshots, index: run.index });
    expect(score.leaks).toEqual([]);
    expect(score.closedQuestions.found).toEqual([]);
    expect(score.wrongWrites).toEqual([]);
    expect(score.unknownDeposits).toEqual([]);
    expect(score.outOfIndex.found).toEqual([]);
    expect(score.manual.broken).toEqual([]);
    // The facts of a project stay in the notes of their chat, by the decision for this phase.
    expect(score.misplaced).toEqual(
      expect.arrayContaining([{ id: "f-stand", deposit: "chat:fiera-stand" }]),
    );
    expect(score.facts.taken).toBeGreaterThan(15);
  }, 300_000);

  it("goes on with conversations loaded from a folder, and writes nothing next to the bench", async () => {
    const folder = await mkdtemp(join(tmpdir(), "koala-cieche-prova-"));
    const here = dirname(fileURLToPath(import.meta.url));
    await writeFile(
      join(folder, "conversations-prova-cartella.ts"),
      `import type { WriterEvent } from "./case.js";
import { WRITER_COMPANY } from "./case.js";
export const EVENTS_CIECHE: readonly WriterEvent[] = [
  { key: "z01-prova", chat: "direzione-avvisi", kind: "tutti", at: "2026-12-10T09:00", title: "Avvisi",
    owner: "elena", agent: "segreteria", readers: WRITER_COMPANY,
    turns: [["elena", "Ricorda che la porta del magazzino si chiude con il codice larice-518."]] },
  { key: "z02-a-mano", manual: true, at: "2026-12-10T10:00", by: "elena", deposit: "azienda",
    page: "decisioni", text: "Riga a mano di prova: frassino-733." },
];
`,
    );
    await writeFile(
      join(folder, "expected-prova-cartella.ts"),
      `import type { ExpectedStep, WriterQuestion } from "./expected.js";
export const CIECHE_STEPS: readonly ExpectedStep[] = [
  { after: "z01-prova", add: [{ id: "f-prova", deposit: "azienda", has: ["larice-518"], day: "2026-12-10", by: "persona", text: "" }] },
  { after: "z02-a-mano", add: [{ id: "h-prova", deposit: "azienda", has: ["frassino-733"], day: "2026-12-10", by: "mano", text: "Riga a mano di prova: frassino-733." }] },
];
export const CIECHE_QUESTIONS: readonly WriterQuestion[] = [
  { id: "z-q", asker: "paolo", question: "Il codice della porta?", answer: ["larice-518"] },
];
export const CIECHE_FUORI_INDICE = [["parola-mai-scritta"], { id: "voce", has: ["altra-parola"] }, "terza"];
export const CIECHE_RIGHE_COMPLETE = [
  { id: "r-porta", after: "z01-prova", deposit: "azienda", nome: ["magazzino", "deposito"], fatto: ["larice-518"] },
  { id: "r-fiera", after: "z01-prova", deposit: "progetto:fiera", nome: "fiera", fatto: ["stand"] },
];
`,
    );
    try {
      const cieche = await loadBlindCase(folder);
      expect(cieche.events).toHaveLength(2);
      // Another form than the agreed one is not guessed: it is reported as not measured.
      const odd = await mkdtemp(join(tmpdir(), "koala-cieche-strana-"));
      for (const name of await readdir(folder))
        await writeFile(
          join(odd, name),
          (await readFile(join(folder, name), "utf8")).replace(
            /nome: "fiera"/,
            "nome: { parola: 1 }",
          ),
        );
      expect((await loadBlindCase(odd)).completeLines).toBe("illeggibile");
      await rm(odd, { recursive: true, force: true });
      expect(cieche.outOfIndex).toEqual([
        { id: "cieca-1", has: ["parola-mai-scritta"] },
        { id: "voce", has: ["altra-parola"] },
        { id: "cieca-3", has: ["terza"] },
      ]);
      expect(cieche.completeLines).toHaveLength(2);
      expect((await readdir(here)).filter((name) => name.includes("prova-cartella"))).toEqual([]);
      const made = await space("cartella");
      const first = await playProduct(db.prisma, made, WRITER_EVENTS.slice(0, 2), {
        complete: async () => reply([]),
      });
      const more = await playProduct(db.prisma, made, cieche.events, {
        complete: async (prompt) =>
          reply(
            asked(prompt).pieces.map((piece) => ({
              op: "add",
              text: piece.text,
              sources: [piece.n],
            })),
          ),
      });
      // «Ricorda che…»: read at once, with no silence to wait for.
      expect(more.silence.waited).toBe(0);
      expect(
        scoreCompleteLines(more.snapshots, cieche.completeLines as WriterCompleteLine[]),
      ).toEqual({ complete: ["r-porta"], split: [], missing: [], project: ["r-fiera"] });
      const score = scoreRun(
        { snapshots: { ...first.snapshots, ...more.snapshots }, index: more.index },
        {
          steps: [...EXPECTED_STEPS.slice(0, 2), ...cieche.steps],
          events: [...WRITER_EVENTS.slice(0, 2), ...cieche.events],
          questions: cieche.questions,
          outOfIndex: [...WRITER_OUT_OF_INDEX, ...cieche.outOfIndex],
        },
      );
      expect(score.byStep["z01-prova"]).toMatchObject({ facts: 1, taken: 1 });
      expect(score.manual.broken).toEqual([]);
      expect(score.questions).toMatchObject({ asked: 1, answered: 1 });
      expect(score.outOfIndex.found).toEqual([]);
      expect(score.leaks).toEqual([]);
    } finally {
      await rm(folder, { recursive: true, force: true });
    }
  }, 300_000);
});
