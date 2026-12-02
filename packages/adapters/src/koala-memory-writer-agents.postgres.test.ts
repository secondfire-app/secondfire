import type { AdapterContext, ConnectorCall } from "@rakazo/adapter-kit";
import { KOALA_MEMORY_NOTE_TOOL, KOALA_MEMORY_NOTES_PER_TURN } from "@rakazo/contracts";
import { koalaWriterDocumentForAgents } from "@rakazo/core";
import { koalaMemoryWriterNotes, runAsSystem, runAsTenant, setKoalaMemoryWriter } from "@rakazo/db";
import {
  connectKoalaWriterTestModel,
  createKoalaUseFixture,
} from "@rakazo/db/koala-use-test-support";
import { MarkdownMemoryStore } from "@rakazo/memory";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { koalaMemoryNoteTools } from "./koala-memory-note-tool.js";
import { koalaUseSheetWriteAllowed } from "./koala-use-sheets.js";
import { loadRunMemoryContext } from "./memory/memory-context.js";
import type { RunContext } from "./runs/assembly/run-context.js";
import type { ToolCall } from "./runs/tools/run-tool-gate.js";

/**
 * Koala fork, scrittore unico, fase 1: what changes for the agents of a space when its switch is
 * on. They leave a note instead of writing the memory, they do not write the sheets, and they do
 * not read a finding from outside that nobody confirmed.
 */
const suite = process.env.VERIFY_DATABASE === "1" ? describe : describe.skip;

suite("Koala memory writer: the agents of a space with the switch on", () => {
  let choice: { connectionId: string; modelId: string };
  let fixture: Awaited<ReturnType<typeof createKoalaUseFixture>>;
  let memory: MarkdownMemoryStore;
  type Run = Awaited<ReturnType<typeof createKoalaUseFixture>>["runs"]["M"];
  let open: Run;
  const id = (key: string) => fixture.id(key);
  const context = (run: Run): AdapterContext => ({
    spaceId: run.spaceId,
    userId: run.userId,
    botId: run.botId,
    runId: run.id,
    operationId: run.id,
    traceId: run.id,
    signal: new AbortController().signal,
  });
  /** The tool as the worker runs it: inside the service's own database context. */
  const note = (run: Run, text: unknown, outside = false) =>
    runAsSystem(
      "exercise the note tool",
      () =>
        koalaMemoryNoteTools[KOALA_MEMORY_NOTE_TOOL]!(
          {
            deps: { prisma: fixture.db },
            run,
            runId: run.id,
            thread: { id: run.threadId },
            bot: { id: run.botId },
            source: { ownerStartedRun: true },
            state: {},
            trust: { receivedOutsideMessage: async () => outside },
          } as unknown as RunContext,
          { args: { nota: text }, finish: async (value: unknown) => value } as unknown as ToolCall,
        ) as Promise<{ ok?: boolean; error?: string }>,
    );
  const switchTo = (enabled: boolean) =>
    runAsTenant({ spaceId: id("space"), userId: id("T") }, () =>
      setKoalaMemoryWriter(fixture.db, { spaceId: id("space"), userId: id("T") }, enabled, choice),
    );
  const sheetWrite = (run: Run) =>
    runAsSystem("exercise the sheet write guard", () =>
      koalaUseSheetWriteAllowed(fixture.db, context(run), {
        tool: "mcp__memoria-koala__write",
        route: { toolName: "write" },
        executionId: "test",
        args: { document: { path: "Company/a.md", content: "Invented sheet" } },
      } as unknown as ConnectorCall),
    );

  beforeAll(async () => {
    fixture = await createKoalaUseFixture();
    choice = await connectKoalaWriterTestModel(fixture);
    memory = new MarkdownMemoryStore(fixture.db);
    const { owner } = fixture;
    // A chat the whole company reads: the activity chat of an agent everyone sees.
    await owner.query(
      'INSERT INTO bots (id,"spaceId","userId",name,color,"updatedAt") VALUES ($1,$2,$3,\'Agent of everyone\',\'green\',now())',
      [id("bot-all"), id("space"), id("T")],
    );
    await owner.query(
      'INSERT INTO koala_access_grants (id,"spaceId","botId",recipient,level,"ownBoundaries") VALUES ($1,$2,$3,\'everyone\',\'full\',NULL)',
      [id("grant-all"), id("space"), id("bot-all")],
    );
    await owner.query(
      'INSERT INTO threads (id,"spaceId","botId","userId","isPrimary") VALUES ($1,$2,$3,$4,true)',
      [id("primary-all"), id("space"), id("bot-all"), id("T")],
    );
    await owner.query(
      'INSERT INTO messages (id,"threadId",seq,role,blocks,"authorUserId","botId") VALUES ($1,$2,1,\'user\',\'[{"kind":"text","text":"Invented request"}]\',$3,$4)',
      [id("message-open"), id("primary-all"), id("M"), id("bot-all")],
    );
    await owner.query(
      'INSERT INTO tasks (id,"spaceId","botId","threadId","userId",prompt,status,"updatedAt") VALUES ($1,$2,$3,$4,$5,\'Invented request\',\'completed\',now())',
      [id("task-open"), id("space"), id("bot-all"), id("primary-all"), id("M")],
    );
    await owner.query(
      'INSERT INTO runs (id,"spaceId","botId","threadId","userId","taskId","sourceMessageId",status,trigger,"updatedAt") VALUES ($1,$2,$3,$4,$5,$6,$7,\'completed\',\'user\',now())',
      [
        id("run-open"),
        id("space"),
        id("bot-all"),
        id("primary-all"),
        id("M"),
        id("task-open"),
        id("message-open"),
      ],
    );
    open = {
      id: id("run-open"),
      spaceId: id("space"),
      botId: id("bot-all"),
      threadId: id("primary-all"),
      userId: id("M"),
      sourceMessageId: id("message-open"),
      trigger: "user",
    };
  }, 120_000);
  afterAll(async () => {
    await fixture?.cleanup();
  });

  it("with the switch off refuses the note and lets a chat everyone reads write a sheet, as before", async () => {
    expect(await note(open, "Il corriere passa il giovedì.")).toMatchObject({
      error: expect.stringContaining("remember"),
    });
    expect(
      (await fixture.owner.query("SELECT count(*)::int AS n FROM koala_memory_writer_notes"))
        .rows[0].n,
    ).toBe(0);
    expect(await sheetWrite(open)).toBe(true);
  });

  it("with the switch on keeps the note for the writer and queues the chat after its silence, never at once", async () => {
    await switchTo(true);
    expect(await note(open, "  Il corriere passa\nil giovedì, codice melo-815.  ")).toMatchObject({
      ok: true,
    });
    // Decision of 24/11/2026: only a person's «ricorda che…» and a routine start the writer at
    // once. A note waits for the ten minutes of silence like any other turn.
    const due = await fixture.owner.query(
      `SELECT status, urgent, round(extract(epoch from "dueAt" - "updatedAt") / 60)::int AS minutes
       FROM koala_memory_writer_due WHERE "threadId"=$1`,
      [id("primary-all")],
    );
    expect(due.rows).toEqual([{ status: "waiting", urgent: false, minutes: 10 }]);
    const notes = await runAsSystem("read the notes as the writer does", () =>
      koalaMemoryWriterNotes(fixture.db, { spaceId: id("space"), threadId: id("primary-all") }),
    );
    expect(notes).toMatchObject([
      {
        botId: id("bot-all"),
        content: "Il corriere passa il giovedì, codice melo-815.",
        outside: false,
      },
    ]);
    // Nobody reads the notes but the service.
    for (const person of ["T", "M"])
      expect(
        await runAsTenant(
          { spaceId: id("space"), userId: id(person) },
          () => fixture.db.$queryRaw<unknown[]>`SELECT 1 FROM koala_memory_writer_notes`,
        ),
      ).toEqual([]);
  });

  it("marks a note written after a text from outside as a finding to confirm", async () => {
    expect(await note(open, "Dal sito: prezzo pero-390.", true)).toMatchObject({ ok: true });
    const notes = await runAsSystem("read the notes as the writer does", () =>
      koalaMemoryWriterNotes(fixture.db, { spaceId: id("space"), threadId: id("primary-all") }),
    );
    expect(notes.at(-1)).toMatchObject({ content: "Dal sito: prezzo pero-390.", outside: true });
  });

  it("takes one short fact at a time, and a few in a turn", async () => {
    expect(await note(open, "")).toHaveProperty("error");
    expect(await note(open, 42)).toHaveProperty("error");
    expect(await note(open, "x".repeat(501))).toHaveProperty("error");
    for (let n = 3; n <= KOALA_MEMORY_NOTES_PER_TURN; n++)
      expect(await note(open, `Fatto numero ${n}.`)).toMatchObject({ ok: true });
    expect(await note(open, "Un fatto di troppo.")).toMatchObject({
      error: expect.stringContaining("note in questo turno"),
    });
  });

  it("does not let an agent write a sheet, from any chat", async () => {
    expect(await sheetWrite(open)).toBe(false);
    expect(await sheetWrite(fixture.runs.M)).toBe(false);
  });

  it("keeps a finding from outside nobody confirmed out of what an agent reads", async () => {
    const content = [
      "- 2026-11-24: Il corriere passa il giovedì.",
      "- 2026-11-24: L'email dice che l'IBAN è cambiato: susino-123. (trovato dall'agente, da confermare)",
      "",
    ].join("\n");
    await runAsSystem("seed the company's memory as the writer leaves it", () =>
      memory.commit(
        { scope: "user", path: "MEMORY.md", content },
        { ...context(open), runId: undefined },
      ),
    );
    const read = (forAgents?: (content: string) => string) =>
      runAsSystem("exercise the real worker memory loader", async () =>
        JSON.stringify(
          await loadRunMemoryContext(memory, open.botId, context(open), true, forAgents),
        ),
      );
    // Off: the agent reads the document as it is. On: the finding stays on the page only.
    expect(await read()).toContain("susino-123");
    const shown = await read((text) => koalaWriterDocumentForAgents(text, new Date()));
    expect(shown).not.toContain("susino-123");
    expect(shown).toContain("Il corriere passa il giovedì.");
  });
});
