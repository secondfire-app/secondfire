import type { KoalaWriterPrompt } from "@rakazo/core";
import type { KoalaMemoryWriterJob } from "@rakazo/db";
import {
  addKoalaMemoryWriterNote,
  claimKoalaMemoryWriter,
  queueKoalaMemoryWriter,
  runAsSystem,
  runAsTenant,
  setKoalaMemoryWriter,
} from "@rakazo/db";
import {
  connectKoalaWriterTestModel,
  createKoalaUseFixture,
} from "@rakazo/db/koala-use-test-support";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import type { KoalaMemoryWriterDeps } from "./koala-memory-writer.js";
import { koalaMemoryWriterSweep, runKoalaMemoryWriterPass } from "./koala-memory-writer.js";

/**
 * Koala fork, scrittore unico, fase 1: one pass of the writer inside the product, on a real
 * database with the restricted role and a model that is not a model. T owns the space and lends
 * the connection; M and N see the agent in full, L limited, H has it hidden.
 */
const suite = process.env.VERIFY_DATABASE === "1" ? describe : describe.skip;
const T0 = new Date("2026-11-24T09:00:00Z");
const at = (minutes: number) => new Date(T0.getTime() + minutes * 60_000);

type Asked = {
  pieces: Array<{ n: number; from: string; name?: string; text: string }>;
  memory: Array<{ n: number; text: string; fixed?: boolean; by: string }>;
};
const asked = (prompt: KoalaWriterPrompt) => JSON.parse(prompt.user) as Asked;
const reply = (ops: unknown[]) => JSON.stringify({ ops });

suite("Koala memory writer: a pass inside the product", () => {
  let choice: { connectionId: string; modelId: string };
  let fixture: Awaited<ReturnType<typeof createKoalaUseFixture>>;
  const id = (key: string) => fixture.id(key);
  let clock = T0;
  let calls: KoalaWriterPrompt[] = [];
  /** What the model that is not a model answers; set by each test. */
  let answer: (prompt: KoalaWriterPrompt) => Promise<string> | string = () => reply([]);
  const deps = (more: Partial<KoalaMemoryWriterDeps> = {}): KoalaMemoryWriterDeps => ({
    prisma: fixture.db,
    now: () => clock,
    model: async (scope) =>
      scope.choice.connectionId === choice.connectionId && scope.choice.modelId === choice.modelId
        ? {
            provider: "prova",
            id: "modello-finto",
            complete: async (prompt) => {
              calls.push(prompt);
              return answer(prompt);
            },
          }
        : null,
    ...more,
  });
  const seqs = new Map<string, number>();
  /** A message as the product stores it: a person's, or the agent's (with tools when asked). */
  async function message(thread: string, who: string, text: string, tool?: string) {
    const seq = (seqs.get(thread) ?? 10) + 1;
    seqs.set(thread, seq);
    const person = who !== "agente";
    const blocks = [
      ...(tool ? [{ kind: "steps", steps: [{ label: "Un attrezzo", count: 1 }] }] : []),
      { kind: "text", text },
    ];
    await fixture.owner.query(
      'INSERT INTO messages (id,"threadId",seq,role,blocks,"authorUserId","botId","toolHistory") VALUES ($1,$2,$3,$4,$5::jsonb,$6,$7,$8)',
      [
        id(`w-${thread}-${seq}`),
        id(thread),
        seq,
        person ? "user" : "bot",
        JSON.stringify(blocks),
        person ? id(who) : null,
        id(thread.endsWith("-all") ? "bot-all" : "bot"),
        // What the product keeps beside a reply: the tools it called, here with no results.
        tool ? JSON.stringify({ steps: [{ tool, calls: [{ arguments: "{}" }] }] }) : null,
      ],
    );
    return seq;
  }
  const queued = async (thread: string, seq: number) => {
    await queueKoalaMemoryWriter(fixture.db, {
      spaceId: id("space"),
      threadId: id(thread),
      seq,
      urgent: true,
      now: clock,
    });
    return (await claimKoalaMemoryWriter(fixture.db, clock)) as KoalaMemoryWriterJob;
  };
  const documentsOf = async (person: string) =>
    (
      await runAsTenant({ spaceId: id("space"), userId: id(person) }, () =>
        fixture.db.memoryDocument.findMany({ select: { path: true, scope: true, content: true } }),
      )
    )
      .map((doc) => `${doc.scope}:${doc.path}\n${doc.content}`)
      .join("\n---\n");
  const due = async (thread: string) =>
    (
      await fixture.owner.query(
        'SELECT status,"readSeq",attempts,error FROM koala_memory_writer_due WHERE "threadId"=$1',
        [id(thread)],
      )
    ).rows[0] as { status: string; readSeq: number; attempts: number; error: string | null };
  const lastPass = async (thread: string) =>
    (
      await fixture.owner.query(
        'SELECT outcome,added,replaced,removed,refused,"modelCalls",error FROM koala_memory_writer_passes WHERE "threadId"=$1 ORDER BY "createdAt" DESC, id LIMIT 1',
        [id(thread)],
      )
    ).rows[0];
  const addEverything = (prompt: KoalaWriterPrompt) =>
    reply(
      asked(prompt)
        // Only the invented facts of these tests, each with its own code word.
        .pieces.filter((piece) => piece.from === "persona" && /[a-z]+-\d{3}/.test(piece.text))
        .map((piece) => ({ op: "add", text: piece.text, sources: [piece.n] })),
    );

  beforeAll(async () => {
    fixture = await createKoalaUseFixture();
    choice = await connectKoalaWriterTestModel(fixture, ["bot", "bot-all"]);
    const { owner } = fixture;
    await runAsTenant({ spaceId: id("space"), userId: id("T") }, () =>
      setKoalaMemoryWriter(fixture.db, { spaceId: id("space"), userId: id("T") }, true, choice),
    );
    // An agent the whole company sees, with its activity chat.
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
  }, 120_000);
  afterAll(async () => {
    await fixture?.cleanup();
  });
  beforeEach(async () => {
    clock = at(Math.floor(Math.random() * 1000) + 1);
    calls = [];
    answer = () => reply([]);
    await fixture.owner.query("DELETE FROM koala_memory_writer_due");
    await fixture.owner.query("DELETE FROM koala_memory_writer_passes");
  });

  it("keeps what one person said alone in the notes of that chat, for that person only", async () => {
    const seq = await message("private", "M", "Ricorda che il codice del cancello è nocciolo-417.");
    await message("private", "agente", "Va bene.");
    answer = addEverything;
    const job = await queued("private", seq + 1);
    const done = await runKoalaMemoryWriterPass(deps(), job);
    expect(done).toMatchObject({
      outcome: "written",
      added: 1,
      modelCalls: 1,
      model: "prova/modello-finto",
    });
    expect(await documentsOf("M")).toContain("nocciolo-417");
    for (const person of ["N", "T", "A", "H"])
      expect(await documentsOf(person)).not.toContain("nocciolo-417");
    // The model saw who spoke and what, never where the line would land.
    expect(asked(calls[0]!).pieces.slice(-2)).toEqual([
      {
        n: expect.any(Number),
        from: "persona",
        name: "M",
        text: "Ricorda che il codice del cancello è nocciolo-417.",
      },
      { n: expect.any(Number), from: "agente", name: "Koala test agent", text: "Va bene." },
    ]);
    expect(calls[0]!.user).not.toContain(id("private"));
    expect(await due("private")).toMatchObject({ status: "idle", readSeq: seq + 1, attempts: 0 });
    expect(await lastPass("private")).toMatchObject({
      outcome: "written",
      added: 1,
      modelCalls: 1,
      error: null,
    });
    // The line carries the day it was said and is the writer's own revision of the document.
    // Read through the product's own client: with content encryption on, SQL sees no words.
    const revision = await runAsSystem("read the writer's revision", () =>
      fixture.db.memoryRevision.findFirst({
        where: { sourceThreadId: id("private"), document: { path: { startsWith: "koala-use/" } } },
        select: { sourceRunId: true, content: true, document: { select: { path: true } } },
      }),
    );
    expect(revision).toMatchObject({ sourceRunId: null });
    expect(revision?.document.path).toMatch(/^koala-use\//);
    expect(revision?.content).toMatch(
      /^- \d{4}-\d{2}-\d{2}: Ricorda che il codice del cancello è nocciolo-417\.\n$/,
    );
  });

  it("writes for the whole company what is said where the whole company reads", async () => {
    const seq = await message(
      "primary-all",
      "N",
      "Per tutti: la mensa chiude alle 14, codice ontano-650.",
    );
    answer = addEverything;
    const done = await runKoalaMemoryWriterPass(deps(), await queued("primary-all", seq));
    expect(done).toMatchObject({ outcome: "written", added: 1 });
    for (const person of ["H", "M", "T"]) expect(await documentsOf(person)).toContain("ontano-650");
    expect(await documentsOf("H")).toMatch(/user:MEMORY\.md\n[\s\S]*ontano-650/);
  });

  it("never writes the name of the space in front of a line", async () => {
    // Seen in the measure of 24/11/2026: the model put our own company before the fact.
    const space = await fixture.owner.query("SELECT name FROM spaces WHERE id=$1", [id("space")]);
    const name = space.rows[0].name as string;
    const seq = await message(
      "primary-all",
      "N",
      "Per tutti: il cancello chiude alle 20, codice salice-771.",
    );
    answer = (prompt) =>
      reply([
        {
          op: "add",
          text: `${name}: il cancello chiude alle 20, codice salice-771.`,
          sources: [asked(prompt).pieces[0]!.n],
        },
      ]);
    await runKoalaMemoryWriterPass(deps(), await queued("primary-all", seq));
    const read = await documentsOf("H");
    expect(read).toContain("Il cancello chiude alle 20, codice salice-771.");
    expect(read).not.toContain(`${name}: il cancello`);
  });

  it("keeps with who sees the agent what is said in the activity chat of an agent few see", async () => {
    const seq = await message("primary", "M", "Il fido sale a tiglio-208 dal primo dicembre.");
    answer = addEverything;
    const done = await runKoalaMemoryWriterPass(deps(), await queued("primary", seq));
    expect(done).toMatchObject({ outcome: "written", added: 1 });
    expect(await documentsOf("N")).toContain("tiglio-208");
    expect(await documentsOf("H")).not.toContain("tiglio-208");
    // Not in the company's memory: H would read it there.
    expect(await documentsOf("H")).toMatch(/user:MEMORY\.md/);
  });

  it("marks to confirm what the agent says after a tool that brings text from outside", async () => {
    await message("primary-all", "N", "Guarda sul sito quanto costa il rame.");
    const seq = await message(
      "primary-all",
      "agente",
      "Sul sito il rame quota salice-9100.",
      "web_fetch",
    );
    answer = (prompt) => {
      const found = asked(prompt).pieces.find((piece) => piece.from === "agente")!;
      return reply([
        { op: "add", text: "Sul sito il rame quota salice-9100.", sources: [found.n] },
      ]);
    };
    await runKoalaMemoryWriterPass(deps(), await queued("primary-all", seq));
    expect(await documentsOf("M")).toMatch(
      /Sul sito il rame quota salice-9100\. \(trovato dall'agente, da confermare\)/,
    );
  });

  it("does not send back to «da confermare» what the agent only read again from the memory", async () => {
    await message("primary-all", "N", "Che cosa sappiamo del corriere?");
    const seq = await message(
      "primary-all",
      "agente",
      "Dalla memoria: il corriere passa il giovedì, codice sorbo-744.",
      "cerca_memoria",
    );
    answer = (prompt) => {
      const found = asked(prompt).pieces.find((piece) => piece.text.includes("sorbo-744"))!;
      return reply([
        { op: "add", text: "Il corriere passa il giovedì, codice sorbo-744.", sources: [found.n] },
      ]);
    };
    await runKoalaMemoryWriterPass(deps(), await queued("primary-all", seq));
    const all = await documentsOf("M");
    expect(all).toMatch(/sorbo-744\. \(trovato dall'agente\)/);
    expect(all).not.toMatch(/sorbo-744[^\n]*da confermare/);
  });

  it("reads the note an agent left, as something the agent found, once", async () => {
    await message("private", "M", "Fammi il conto di quanto resta.");
    expect(
      await addKoalaMemoryWriterNote(fixture.db, {
        spaceId: id("space"),
        threadId: id("private"),
        botId: id("bot"),
        runId: fixture.runs.M.id,
        content: "Restano da pagare 3 rate, codice ginepro-562.",
        outside: false,
        now: clock,
      }),
    ).toBe(true);
    let seen = "";
    answer = (prompt) => {
      const note = asked(prompt).pieces.find((piece) => piece.text.includes("ginepro-562"))!;
      seen = note.from;
      return reply([
        { op: "add", text: "Restano da pagare 3 rate, codice ginepro-562.", sources: [note.n] },
      ]);
    };
    // A note never starts the writer at once: it waits for the silence (decision of 24/11/2026).
    expect(await claimKoalaMemoryWriter(fixture.db, clock)).toBeNull();
    const quiet = new Date(clock.getTime() + 10 * 60_000);
    const job = (await claimKoalaMemoryWriter(fixture.db, quiet)) as KoalaMemoryWriterJob;
    expect(job).toMatchObject({ threadId: id("private") });
    await runKoalaMemoryWriterPass(deps(), job);
    expect(seen).toBe("agente");
    expect(await documentsOf("M")).toMatch(/ginepro-562\. \(trovato dall'agente\)/);
    expect(await documentsOf("N")).not.toContain("ginepro-562");
    const left = await fixture.owner.query(
      'SELECT count(*)::int AS n FROM koala_memory_writer_notes WHERE "readAt" IS NULL',
    );
    expect(left.rows[0].n).toBe(0);
  });

  it("reads again when a person saves the page while it works, and keeps the person's line", async () => {
    const typed = "- 2026-11-20: Riga scritta a mano: faggio-733.\n";
    const save = () =>
      runAsTenant({ spaceId: id("space"), userId: id("T") }, async () => {
        const doc = await fixture.db.memoryDocument.findFirst({
          where: { spaceId: id("space"), scope: "user", botId: null, path: "MEMORY.md" },
        });
        await fixture.db.memoryDocument.update({
          where: { id: doc!.id },
          data: { content: `${typed}${doc!.content}`, revision: doc!.revision + 1 },
        });
      });
    const seq = await message("primary-all", "N", "La riunione passa al martedì: pioppo-377.");
    let saved = false;
    answer = async (prompt) => {
      // The person saves right after the writer read the page, before it writes.
      if (!saved) {
        saved = true;
        await save();
      }
      return addEverything(prompt);
    };
    const done = await runKoalaMemoryWriterPass(deps(), await queued("primary-all", seq));
    expect(done).toMatchObject({ outcome: "written", modelCalls: 2 });
    const all = await documentsOf("M");
    expect(all).toContain("faggio-733");
    expect(all).toContain("pioppo-377");
    // The second question showed the page as the person left it.
    expect(asked(calls[1]!).memory.some((line) => line.text.includes("faggio-733"))).toBe(true);
    expect(asked(calls[0]!).memory.some((line) => line.text.includes("faggio-733"))).toBe(false);
  });

  it("refuses its own save when the page changes at the last moment, then does it again whole", async () => {
    const seq = await message("primary-all", "N", "Nuovo fornitore di imballi: betulla-266.");
    answer = addEverything;
    let touched = 0;
    const touch = async () => {
      if (touched++) return;
      // A person's save, through the product's own client.
      await runAsSystem("a person saves the page at the last moment", async () => {
        const doc = await fixture.db.memoryDocument.findFirst({
          where: { spaceId: id("space"), scope: "user", botId: null, path: "MEMORY.md" },
        });
        await fixture.db.memoryDocument.update({
          where: { id: doc!.id },
          data: {
            content: `${doc!.content}- 2026-11-21: Aggiunta a mano: castagno-112.\n`,
            revision: doc!.revision + 1,
          },
        });
      });
    };
    const done = await runKoalaMemoryWriterPass(
      deps({ beforeCommit: touch }),
      await queued("primary-all", seq),
    );
    expect(done).toMatchObject({ outcome: "written", added: 1 });
    const all = await documentsOf("M");
    expect(all).toContain("castagno-112");
    expect(all.match(/betulla-266/g)).toHaveLength(1);
    expect(await due("primary-all")).toMatchObject({ status: "idle", readSeq: seq });
  });

  it("writes nothing and keeps its place when the model does not answer", async () => {
    const seq = await message("private", "M", "Da ricordare: acero-041.");
    answer = () => {
      throw new Error("timeout");
    };
    const job = await queued("private", seq);
    const done = await runKoalaMemoryWriterPass(deps(), job);
    expect(done).toMatchObject({ outcome: "failed", next: "retry" });
    expect(await documentsOf("M")).not.toContain("acero-041");
    expect(await due("private")).toMatchObject({
      status: "waiting",
      readSeq: job.readSeq,
      attempts: 1,
    });
    expect((await due("private")).error).toBe("timeout");
    expect(await lastPass("private")).toMatchObject({ outcome: "failed", modelCalls: 1 });
  });

  it("waits, with the reason, when the confirmed company model is unavailable", async () => {
    const seq = await message("private", "M", "Da ricordare: olmo-518.");
    const done = await runKoalaMemoryWriterPass(
      deps({ model: async () => null }),
      await queued("private", seq),
    );
    expect(done).toMatchObject({ outcome: "failed" });
    expect((await due("private")).error).toMatch(/modello aziendale/);
    expect(calls).toEqual([]);
  });

  it("stops a revoked pass before payment and keeps the message and notes for the next authorized pass", async () => {
    const seq = await message("private", "M", "Da ricordare: ontano-714.");
    const job = await queued("private", seq);
    const resolve = deps().model;
    const done = await runKoalaMemoryWriterPass(
      deps({
        model: async (scope) => {
          await fixture.owner.query(
            `DELETE FROM koala_level_grants WHERE "spaceId"=$1 AND kind='model'
        AND resource=koala_model_resource($2,$3) AND recipient='person' AND who=$4`,
            [id("space"), choice.connectionId, choice.modelId, id("M")],
          );
          return resolve(scope);
        },
      }),
      job,
    );
    try {
      expect(done).toMatchObject({ outcome: "failed", next: "retry" });
      expect(calls).toHaveLength(0);
      expect(await lastPass("private")).toMatchObject({ modelCalls: 0 });
      expect(await due("private")).toMatchObject({
        readSeq: job.readSeq,
        status: "waiting",
        attempts: 0,
      });
    } finally {
      await fixture.owner.query(
        `INSERT INTO koala_level_grants VALUES ($1,'model',koala_model_resource($2,$3),'person',$4)`,
        [id("space"), choice.connectionId, choice.modelId, id("M")],
      );
    }
  });

  it("asks nothing about a chat nobody reads any more, and moves on", async () => {
    const { owner } = fixture;
    await owner.query(
      'INSERT INTO threads (id,"spaceId","botId","userId","isPrimary") VALUES ($1,$2,$3,$4,false)',
      [id("gone"), id("space"), id("bot"), id("M")],
    );
    await owner.query(
      'INSERT INTO koala_chats ("threadId","spaceId","botId","ownerUserId","ownerName",kind,title,"deletedAt") VALUES ($1,$2,$3,$4,\'M\',\'personal\',\'Gone\',now())',
      [id("gone"), id("space"), id("bot"), id("M")],
    );
    const seq = await message("gone", "M", "Segreto di una chat eliminata: cipresso-904.");
    const done = await runKoalaMemoryWriterPass(deps(), await queued("gone", seq));
    expect(done).toEqual({ outcome: "closed" });
    expect(calls).toEqual([]);
    expect(await due("gone")).toMatchObject({ status: "idle", readSeq: seq });
  });

  it("takes the chats whose hour has come one at a time, through the sweep", async () => {
    const first = await message("private", "M", "Primo fatto: gelso-301.");
    const second = await message("other-m", "M", "Secondo fatto: noce-302.");
    answer = addEverything;
    for (const [thread, seq] of [
      ["private", first],
      ["other-m", second],
    ] as const)
      await queueKoalaMemoryWriter(fixture.db, {
        spaceId: id("space"),
        threadId: id(thread),
        seq,
        urgent: true,
        now: clock,
      });
    await koalaMemoryWriterSweep(deps())(new AbortController().signal);
    const all = await documentsOf("M");
    expect(all).toContain("gelso-301");
    expect(all).toContain("noce-302");
    expect(
      await runAsSystem(
        "count what still waits",
        () =>
          fixture.db.$queryRaw<Array<{ n: number }>>`
        SELECT count(*)::int AS n FROM koala_memory_writer_due WHERE status <> 'idle'`,
      ),
    ).toEqual([{ n: 0 }]);
  });
});
