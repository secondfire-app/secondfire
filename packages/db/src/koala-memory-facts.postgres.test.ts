import { randomUUID } from "node:crypto";
import { koalaSourceText } from "@rakazo/core";
import { INVENTED_MIME, inventedDocx, inventedPdf } from "@rakazo/core/koala-sources-fixtures";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createDb } from "./database/client.js";
import { runAsSystem, runAsTenant } from "./database/row-security.js";
import {
  addKoalaDerivation,
  koalaMemoryRetentionCandidates,
  listKoalaDerivations,
  revokeKoalaMemory,
} from "./koala-memory-derivations.js";
import type { KoalaFactView } from "./koala-memory-facts.js";
import {
  confirmKoalaFact,
  correctKoalaFact,
  getKoalaFact,
  koalaCurrentFacts,
  koalaFactsKnownAt,
  listKoalaConflicts,
  listKoalaFacts,
  proposeKoalaFact,
  rejectKoalaFact,
} from "./koala-memory-facts.js";
import {
  addKoalaPracticePerson,
  createKoalaPractice,
  KoalaPracticeError,
} from "./koala-practices.js";
import type { KoalaPracticeCompany, KoalaPracticePerson } from "./koala-practices.test-support.js";
import { seedKoalaPracticeCompany } from "./koala-practices.test-support.js";
import type { KoalaSourceVersionAdded } from "./koala-sources.js";
import { addKoalaSourceVersion, openKoalaCitation } from "./koala-sources.js";

describe.skipIf(process.env.VERIFY_DATABASE !== "1")("Koala facts on PostgreSQL", () => {
  let db: ReturnType<typeof createDb>;
  let company: KoalaPracticeCompany;
  let practiceId: string;
  let v1: KoalaSourceVersionAdded;
  let v2: KoalaSourceVersionAdded;
  let old: KoalaFactView;
  let proposal: KoalaFactView;
  let correction: KoalaFactView;
  let beforeCorrection: Date;
  let summaryId: string;
  const as = <T>(
    person: KoalaPracticePerson,
    work: (scope: { spaceId: string; userId: string }) => Promise<T>,
    workPractices?: string[],
  ) => {
    const scope = { spaceId: company.spaceId, userId: company.people[person] };
    return runAsTenant({ ...scope, workPractices }, () => work(scope));
  };
  // learnedAt, activatedAt and supersededAt come from the database clock, which in a container
  // can drift from the test's own: the moments the test asks about come from the same clock.
  const databaseNow = async () =>
    (await db.pool.query<{ now: Date }>("SELECT clock_timestamp() AS now")).rows[0]!.now;
  const agent = <T>(work: (scope: { spaceId: string; userId: string }) => Promise<T>) =>
    as("memberA", work, [practiceId]);
  const durata = (version: KoalaSourceVersionAdded, locator: string) =>
    version.passages.find((passage) => passage.locator === locator)!.id;
  const add = (bytes: Uint8Array, mimeType: string, name: string, sourceId?: string) => {
    const text = koalaSourceText(bytes, mimeType, name);
    return as("memberA", (scope) =>
      addKoalaSourceVersion(db.prisma, scope, {
        practiceId,
        sourceId,
        title: "Contratto inventato",
        file: { name, mimeType, bytes, storageKey: randomUUID() },
        channel: "upload",
        origin: "person",
        broughtByName: "Persona inventata",
        extraction: "done",
        passages: text.passages,
      }),
    );
  };

  beforeAll(async () => {
    db = createDb(process.env.DATABASE_URL!);
    company = await seedKoalaPracticeCompany(db.prisma, "fatti");
    practiceId = (
      await as("memberA", (scope) =>
        createKoalaPractice(db.prisma, scope, { clientName: "Cliente Fatti", title: "Fatti" }),
      )
    ).id;
    for (const [person, role] of [
      ["memberB", "member"],
      ["guest", "guest"],
      ["consultant", "consultant"],
    ] as const)
      await as("memberA", (scope) =>
        addKoalaPracticePerson(db.prisma, scope, {
          practiceId,
          userId: company.people[person],
          role,
        }),
      );
    v1 = await add(
      inventedPdf([["Contratto inventato.", "Art. 1 - Durata: dodici mesi."]]),
      INVENTED_MIME.pdf,
      "v1.pdf",
    );
    v2 = await add(
      inventedDocx(["Contratto inventato.", "Art. 1 - Durata: ventiquattro mesi."]),
      INVENTED_MIME.docx,
      "v2.docx",
      v1.sourceId,
    );
  });
  afterAll(async () => {
    await db?.pool.end();
  });

  it("lets an agent only propose, and only an authorized person confirm", async () => {
    ({ fact: old } = await agent((scope) =>
      proposeKoalaFact(db.prisma, scope, {
        practiceId,
        subject: "contratto.durata",
        statement: "La durata del contratto è di dodici mesi.",
        value: "12 mesi",
        validFrom: new Date("2026-02-01T00:00:00Z"),
        origin: "agent",
        botId: company.botId,
        citations: [durata(v1, "pagina 1, passaggio 2")],
      }),
    ));
    expect(old).toMatchObject({ status: "proposed", origin: "agent", version: 1 });
    expect(old.citations.map((c) => c.text)).toEqual(["Art. 1 - Durata: dodici mesi."]);
    // The agent, outside content, a guest and a consultant cannot confirm.
    await expect(
      agent((scope) => confirmKoalaFact(db.prisma, scope, old.id)),
    ).rejects.toMatchObject({
      code: "FORBIDDEN",
    });
    // An invited guest may not confirm; an invited consultant does not even see an agent's fact.
    for (const person of ["guest", "consultant"] as const)
      await expect(
        as(person, (scope) => confirmKoalaFact(db.prisma, scope, old.id)),
      ).rejects.toBeInstanceOf(KoalaPracticeError);
    await expect(
      runAsSystem(
        "test: the system cannot confirm either",
        () =>
          db.prisma
            .$executeRaw`UPDATE koala_memory_facts SET status = 'confirmed' WHERE id = ${old.id}`,
      ),
    ).rejects.toThrow(/authorized person/);
    await expect(
      agent(
        (scope) =>
          db.prisma
            .$executeRaw`INSERT INTO koala_memory_facts (id,"spaceId","practiceId","lineageId",version,subject,statement,origin,status,"confirmedByUserId")
          VALUES (${randomUUID()},${scope.spaceId},${practiceId},${randomUUID()},1,'contratto.prezzo','Mille euro.','external','active',${scope.userId})`,
      ),
    ).rejects.toThrow(/starts as proposed/);
    old = await as("memberB", (scope) => confirmKoalaFact(db.prisma, scope, old.id));
    expect(old.status).toBe("active");
    const events = await runAsSystem(
      "test assertion: life cycle events",
      () =>
        db.prisma.$queryRaw<{ toStatus: string; byPerson: boolean }[]>`
        SELECT "toStatus", "byPerson" FROM koala_memory_fact_events WHERE "factId" = ${old.id} ORDER BY "at"`,
    );
    expect(events).toEqual([
      { toStatus: "proposed", byPerson: false },
      { toStatus: "confirmed", byPerson: true },
      { toStatus: "active", byPerson: true },
    ]);
  });

  it("keeps both dates: true in the world from validFrom, known from learnedAt", async () => {
    expect(old.learnedAt.getTime()).toBeLessThanOrEqual((await databaseNow()).getTime());
    const today = await as("memberB", (scope) =>
      koalaCurrentFacts(db.prisma, scope, {
        practiceId,
        subject: "contratto.durata",
        at: new Date("2026-03-15T00:00:00Z"),
      }),
    );
    expect(today.map((f) => f.value)).toEqual(["12 mesi"]);
    expect(
      await as("memberB", (scope) =>
        koalaCurrentFacts(db.prisma, scope, { practiceId, at: new Date("2026-01-15T00:00:00Z") }),
      ),
    ).toEqual([]);
  });

  it("keeps two sources that disagree in one open conflict; the newer does not win alone", async () => {
    const proposed = await agent((scope) =>
      proposeKoalaFact(db.prisma, scope, {
        practiceId,
        subject: "contratto.durata",
        statement: "La durata del contratto è di ventiquattro mesi.",
        value: "24 Mesi",
        validFrom: new Date("2026-03-01T00:00:00Z"),
        origin: "agent",
        botId: company.botId,
        citations: [durata(v2, "paragrafo 2")],
        supersedesId: old.id,
      }),
    );
    proposal = proposed.fact;
    expect(proposed.conflictId).toBeTruthy();
    expect(proposal).toMatchObject({ status: "proposed", version: 2, lineageId: old.lineageId });
    const [conflict] = await as("memberB", (scope) =>
      listKoalaConflicts(db.prisma, scope, { practiceId }),
    );
    expect(conflict).toMatchObject({ subject: "contratto.durata", status: "open" });
    expect(conflict!.factIds.sort()).toEqual([old.id, proposal.id].sort());
    // Confirming one side of a conflict does not make it active.
    proposal = await as("memberA", (scope) => confirmKoalaFact(db.prisma, scope, proposal.id));
    expect(proposal.status).toBe("confirmed");
    expect(
      (
        await as("memberA", (scope) =>
          koalaCurrentFacts(db.prisma, scope, { practiceId, subject: "contratto.durata" }),
        )
      ).map((f) => [f.value, Boolean(f.openConflictId)]),
    ).toEqual([["12 mesi", true]]);
  });

  it("applies a person's correction: the old fact is superseded, not deleted", async () => {
    beforeCorrection = await databaseNow();
    await new Promise((resolve) => setTimeout(resolve, 20));
    const corrected = await as("memberB", (scope) =>
      correctKoalaFact(db.prisma, scope, {
        factId: old.id,
        statement: "La durata valida è di ventiquattro mesi dal 1° marzo 2026.",
        value: "24 mesi",
        validFrom: new Date("2026-03-01T00:00:00Z"),
        citations: [durata(v2, "paragrafo 2")],
      }),
    );
    correction = corrected.fact;
    expect(corrected.resolvedConflictId).toBeTruthy();
    expect(correction).toMatchObject({ status: "active", origin: "person", version: 3 });
    expect((await as("memberB", (scope) => getKoalaFact(db.prisma, scope, old.id))).status).toBe(
      "superseded",
    );
    expect(
      (await as("memberB", (scope) => getKoalaFact(db.prisma, scope, proposal.id))).status,
    ).toBe("rejected");
    expect(
      await as("memberB", (scope) => listKoalaConflicts(db.prisma, scope, { practiceId })),
    ).toEqual([]);
    const today = await as("memberB", (scope) =>
      koalaCurrentFacts(db.prisma, scope, { practiceId, subject: "contratto.durata" }),
    );
    expect(today.map((f) => [f.value, f.citations.map((c) => c.version)])).toEqual([
      ["24 mesi", [2]],
    ]);
    const then = await as("memberB", (scope) =>
      koalaFactsKnownAt(db.prisma, scope, { practiceId, knownAt: beforeCorrection }),
    );
    expect(then.map((f) => f.value)).toEqual(["12 mesi"]);
    const afterCorrection = await databaseNow();
    const now = await as("memberB", (scope) =>
      koalaFactsKnownAt(db.prisma, scope, { practiceId, knownAt: afterCorrection }),
    );
    expect(now.map((f) => f.value)).toEqual(["24 mesi"]);
    const kept = await runAsSystem(
      "test assertion: nothing deleted",
      () =>
        db.prisma.$queryRaw<{ n: number }[]>`SELECT count(*)::int AS n FROM koala_memory_facts
        WHERE "lineageId" = ${old.lineageId}`,
    );
    expect(kept[0]!.n).toBe(3);
  });

  it("shows derivations only to who sees the source, and revokes them with it", async () => {
    const summary = await agent((scope) =>
      addKoalaDerivation(db.prisma, scope, {
        practiceId,
        kind: "summary",
        content: "Riassunto inventato della prima stesura.",
        botId: company.botId,
        from: [{ kind: "version", id: v1.versionId }],
      }),
    );
    summaryId = summary.id;
    const lesson = await agent((scope) =>
      addKoalaDerivation(db.prisma, scope, {
        practiceId,
        kind: "lesson",
        content: "Lezione inventata: controllare la durata a ogni stesura.",
        from: [{ kind: "derivation", id: summary.id }],
      }),
    );
    expect(
      (await as("memberB", (scope) => listKoalaDerivations(db.prisma, scope, { practiceId }))).map(
        (d) => d.kind,
      ),
    ).toEqual(["summary", "lesson"]);
    // The agent barrier still applies inside a practice: a consultant sees no agent, so the
    // invited consultant sees only what no agent made. The guest sees agents shared with everyone.
    expect(
      (await as("guest", (scope) => listKoalaDerivations(db.prisma, scope, { practiceId }))).map(
        (d) => d.kind,
      ),
    ).toEqual(["summary", "lesson"]);
    expect(
      (
        await as("consultant", (scope) => listKoalaDerivations(db.prisma, scope, { practiceId }))
      ).map((d) => d.kind),
    ).toEqual(["lesson"]);
    for (const person of ["otherGuest", "otherConsultant", "owner"] as const) {
      const seen = await as(person, (scope) =>
        listKoalaDerivations(db.prisma, scope, { practiceId }),
      );
      // The owner sees the practice; the others see nothing.
      expect(seen.length).toBe(person === "owner" ? 2 : 0);
    }
    for (const person of ["guest", "consultant"] as const)
      await expect(
        as(person, (scope) =>
          revokeKoalaMemory(db.prisma, scope, { kind: "version", id: v1.versionId, reason: "x" }),
        ),
      ).rejects.toMatchObject({ code: "FORBIDDEN" });
    await expect(
      agent((scope) =>
        revokeKoalaMemory(db.prisma, scope, { kind: "version", id: v1.versionId, reason: "x" }),
      ),
    ).rejects.toMatchObject({ code: "FORBIDDEN" });
    const revoked = await as("memberA", (scope) =>
      revokeKoalaMemory(db.prisma, scope, {
        kind: "version",
        id: v1.versionId,
        reason: "Stesura inventata ritirata",
      }),
    );
    expect(revoked).toEqual(
      expect.arrayContaining([
        { kind: "version", id: v1.versionId },
        { kind: "fact", id: old.id },
        { kind: "derivation", id: summary.id },
        { kind: "derivation", id: lesson.id },
      ]),
    );
    expect(revoked.map((r) => r.id)).not.toContain(correction.id);
    expect(
      await as("memberA", (scope) => listKoalaDerivations(db.prisma, scope, { practiceId })),
    ).toEqual([]);
    expect(
      await as("memberA", (scope) => openKoalaCitation(db.prisma, scope, v1.passages[0]!.id)),
    ).toBeNull();
    // What we knew before the correction no longer brings back the revoked fact.
    expect(
      await as("memberA", (scope) =>
        koalaFactsKnownAt(db.prisma, scope, { practiceId, knownAt: beforeCorrection }),
      ),
    ).toEqual([]);
    expect(
      (
        await as("memberA", (scope) =>
          koalaCurrentFacts(db.prisma, scope, { practiceId, subject: "contratto.durata" }),
        )
      ).map((f) => f.id),
    ).toEqual([correction.id]);
    // Marked, not deleted: the retention point lists them, nothing removes them.
    const candidates = await koalaMemoryRetentionCandidates(db.prisma, company.spaceId);
    expect(candidates.map((c) => c.id)).toEqual(
      expect.arrayContaining([v1.versionId, old.id, summaryId, lesson.id]),
    );
  });

  it("keeps space-level facts for the company's people, outside any practice", async () => {
    const { fact } = await as("memberB", (scope) =>
      proposeKoalaFact(db.prisma, scope, {
        practiceId: null,
        subject: "azienda.orari",
        statement: "L'ufficio inventato apre alle 9.",
        value: "9:00",
        origin: "person",
      }),
    );
    expect(fact).toMatchObject({ practiceId: null, clientId: null, status: "proposed" });
    await as("owner", (scope) => rejectKoalaFact(db.prisma, scope, fact.id));
    expect(
      (await as("memberA", (scope) => listKoalaFacts(db.prisma, scope, { practiceId: null }))).map(
        (f) => [f.id, f.status],
      ),
    ).toEqual([[fact.id, "rejected"]]);
    for (const person of ["guest", "consultant"] as const)
      expect(
        await as(person, (scope) => listKoalaFacts(db.prisma, scope, { practiceId: null })),
      ).toEqual([]);
  });
});
