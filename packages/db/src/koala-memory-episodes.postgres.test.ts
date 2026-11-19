import { randomUUID } from "node:crypto";
import { koalaSourceText } from "@rakazo/core";
import { INVENTED_MIME, inventedPdf } from "@rakazo/core/koala-sources-fixtures";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createDb } from "./database/client.js";
import { runAsSystem, runAsTenant } from "./database/row-security.js";
import { revokeKoalaMemory } from "./koala-memory-derivations.js";
import type { KoalaEpisodeView } from "./koala-memory-episodes.js";
import {
  koalaEpisodeFromAction,
  koalaEpisodeFromReceipt,
  listKoalaEpisodes,
  recordKoalaEpisode,
} from "./koala-memory-episodes.js";
import {
  addKoalaPracticePerson,
  bindKoalaPracticeWork,
  createKoalaPractice,
} from "./koala-practices.js";
import type { KoalaPracticeCompany, KoalaPracticePerson } from "./koala-practices.test-support.js";
import { seedKoalaPracticeCompany } from "./koala-practices.test-support.js";
import type { KoalaSourceVersionAdded } from "./koala-sources.js";
import { addKoalaSourceVersion } from "./koala-sources.js";

describe.skipIf(process.env.VERIFY_DATABASE !== "1")("Koala episodes on PostgreSQL", () => {
  let db: ReturnType<typeof createDb>;
  let company: KoalaPracticeCompany;
  let practiceId: string;
  let source: KoalaSourceVersionAdded;
  let effectId: string;
  let receiptId: string;
  let fromAction: KoalaEpisodeView[];
  let decision: KoalaEpisodeView;
  const secret = `invented-payload-${randomUUID()}`;
  const as = <T>(
    person: KoalaPracticePerson,
    work: (scope: { spaceId: string; userId: string }) => Promise<T>,
    workPractices?: string[],
  ) => {
    const scope = { spaceId: company.spaceId, userId: company.people[person] };
    return runAsTenant({ ...scope, workPractices }, () => work(scope));
  };
  // The agent's run acts for the owner, in the owner's chat with the agent.
  const agent = <T>(work: (scope: { spaceId: string; userId: string }) => Promise<T>) =>
    as("owner", work, [practiceId]);
  const seen = async (person: KoalaPracticePerson) =>
    (await as(person, (scope) => listKoalaEpisodes(db.prisma, scope, practiceId))).map(
      (episode) => episode.title,
    );

  beforeAll(async () => {
    db = createDb(process.env.DATABASE_URL!);
    company = await seedKoalaPracticeCompany(db.prisma, "episodi");
    practiceId = (
      await as("owner", (scope) =>
        createKoalaPractice(db.prisma, scope, { clientName: "Cliente Episodi", title: "Episodi" }),
      )
    ).id;
    await as("owner", (scope) =>
      addKoalaPracticePerson(db.prisma, scope, {
        practiceId,
        userId: company.people.memberB,
        role: "member",
      }),
    );
    await as("owner", (scope) =>
      bindKoalaPracticeWork(db.prisma, scope, { practiceId, threadId: company.threadId }),
    );
    const bytes = inventedPdf([["Accordo inventato: inviare la diffida entro il 10 marzo."]]);
    source = await as("owner", (scope) =>
      addKoalaSourceVersion(db.prisma, scope, {
        practiceId,
        title: "Accordo inventato",
        file: { name: "accordo.pdf", mimeType: INVENTED_MIME.pdf, bytes, storageKey: randomUUID() },
        channel: "upload",
        origin: "person",
        broughtByName: "Titolare inventato",
        extraction: "done",
        passages: koalaSourceText(bytes, INVENTED_MIME.pdf).passages,
      }),
    );
    ({ effectId, receiptId } = await runAsSystem(
      "test fixture: an action and a receipt",
      async () => {
        const scope = {
          spaceId: company.spaceId,
          botId: company.botId,
          threadId: company.threadId,
          userId: company.people.owner,
        };
        const task = await db.prisma.task.create({
          data: { ...scope, prompt: "Invented task", status: "completed" },
        });
        const run = await db.prisma.run.create({
          data: { ...scope, taskId: task.id, status: "completed", trigger: "message" },
        });
        const effect = await db.prisma.externalEffect.create({
          data: {
            spaceId: company.spaceId,
            runId: run.id,
            kind: "email.send",
            idempotencyKey: randomUUID(),
            status: "completed",
            request: { body: secret },
            result: { body: secret },
          },
        });
        const receipt = randomUUID();
        await db.prisma.$executeRaw`INSERT INTO koala_memory_receipts
        (id,"spaceId",path,"botId","userId","runId","toolName","startedByPerson")
        VALUES (${receipt},${company.spaceId},'clienti/episodi.md',${company.botId},${company.people.owner},${run.id},'memory_write',false)`;
        return { effectId: effect.id, receiptId: receipt };
      },
    ));
  });
  afterAll(async () => {
    await db?.pool.end();
  });

  it("turns an action of the log into an action and its outcome, with citations", async () => {
    fromAction = await agent((scope) =>
      koalaEpisodeFromAction(db.prisma, scope, {
        practiceId,
        externalEffectId: effectId,
        title: "Diffida inviata al cliente inventato",
        summary: "L’agente ha inviato la diffida prevista dall’accordo.",
        origin: "agent",
        citations: [source.passages[0]!.id],
      }),
    );
    expect(fromAction.map((e) => [e.kind, e.title])).toEqual([
      ["action", "Diffida inviata al cliente inventato"],
      ["outcome", "Esito: completata"],
    ]);
    expect(fromAction[0]!.citations.map((c) => c.locator)).toEqual(["pagina 1, passaggio 1"]);
    expect(fromAction[1]).toMatchObject({
      outcomeOfId: fromAction[0]!.id,
      from: [{ kind: "episode", id: fromAction[0]!.id }],
    });
    // A record, never a transcript: payloads of the action are not copied.
    expect(JSON.stringify(fromAction)).not.toContain(secret);
    await expect(
      agent((scope) =>
        koalaEpisodeFromAction(db.prisma, scope, {
          practiceId,
          externalEffectId: effectId,
          title: "Ancora",
          summary: "Ancora",
          origin: "agent",
        }),
      ),
    ).rejects.toMatchObject({ code: "BAD_REQUEST" });
  });

  it("records a memory receipt and a person's decision in the practice", async () => {
    const fromReceipt = await agent((scope) =>
      koalaEpisodeFromReceipt(db.prisma, scope, {
        practiceId,
        receiptId,
        summary: "Aggiornata la scheda del cliente inventato.",
        origin: "agent",
      }),
    );
    expect(fromReceipt).toMatchObject({
      kind: "action",
      title: "Memoria aggiornata: clienti/episodi.md",
      receiptId,
    });
    decision = await as("memberB", (scope) =>
      recordKoalaEpisode(db.prisma, scope, {
        practiceId,
        kind: "decision",
        title: "Decisione inventata: attendere la risposta",
        summary: "Si attende la risposta del cliente prima di procedere.",
        origin: "person",
        citations: [source.passages[0]!.id],
      }),
    );
    expect(decision.origin).toBe("person");
    await expect(
      agent((scope) =>
        recordKoalaEpisode(db.prisma, scope, {
          practiceId,
          kind: "decision",
          title: "Finta decisione di una persona",
          summary: "Un agente non parla per una persona.",
          origin: "person",
        }),
      ),
    ).rejects.toMatchObject({ code: "FORBIDDEN" });
  });

  it("shows episodes only to the people of the practice", async () => {
    for (const person of ["owner", "memberB"] as const)
      expect((await seen(person)).sort()).toEqual(
        [
          "Diffida inviata al cliente inventato",
          "Esito: completata",
          "Memoria aggiornata: clienti/episodi.md",
          "Decisione inventata: attendere la risposta",
        ].sort(),
      );
    for (const person of ["memberA", "otherGuest", "otherConsultant"] as const)
      expect(await seen(person)).toEqual([]);
    await expect(
      runAsSystem(
        "test: an episode is written once",
        () =>
          db.prisma
            .$executeRaw`UPDATE koala_memory_episodes SET summary = 'altro' WHERE id = ${decision.id}`,
      ),
    ).rejects.toThrow(/written once/);
  });

  it("revokes, with the source, the episodes that cite it and the outcomes that follow", async () => {
    const revoked = await as("owner", (scope) =>
      revokeKoalaMemory(db.prisma, scope, {
        kind: "source",
        id: source.sourceId,
        reason: "Accordo inventato ritirato",
      }),
    );
    expect(revoked).toEqual(
      expect.arrayContaining([
        { kind: "episode", id: fromAction[0]!.id },
        { kind: "episode", id: fromAction[1]!.id },
        { kind: "episode", id: decision.id },
      ]),
    );
    expect(await seen("owner")).toEqual(["Memoria aggiornata: clienti/episodi.md"]);
  });
});
