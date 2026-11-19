import { randomUUID } from "node:crypto";
import { koalaSourceText } from "@rakazo/core";
import { INVENTED_MIME, inventedDocx, inventedPdf } from "@rakazo/core/koala-sources-fixtures";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createDb } from "./database/client.js";
import { runAsSystem, runAsTenant } from "./database/row-security.js";
import { addKoalaPracticePerson, createKoalaPractice } from "./koala-practices.js";
import type { KoalaPracticeCompany, KoalaPracticePerson } from "./koala-practices.test-support.js";
import { seedKoalaPracticeCompany } from "./koala-practices.test-support.js";
import type { KoalaSourceVersionAdded } from "./koala-sources.js";
import {
  addKoalaSourceVersion,
  koalaSourceFile,
  listKoalaPassages,
  listKoalaSources,
  openKoalaCitation,
} from "./koala-sources.js";

describe.skipIf(process.env.VERIFY_DATABASE !== "1")("Koala sources on PostgreSQL", () => {
  let db: ReturnType<typeof createDb>;
  let company: KoalaPracticeCompany;
  let practiceId: string;
  let first: KoalaSourceVersionAdded;
  let second: KoalaSourceVersionAdded;
  const as = <T>(
    person: KoalaPracticePerson,
    work: (scope: { spaceId: string; userId: string }) => Promise<T>,
    workPractices?: string[],
  ) => {
    const scope = { spaceId: company.spaceId, userId: company.people[person] };
    return runAsTenant({ ...scope, workPractices }, () => work(scope));
  };
  const pdf = inventedPdf([
    ["Contratto inventato di fornitura.", "Art. 1 - Durata: dodici mesi."],
    ["Art. 2 - Prezzo: 1.000 euro al mese."],
  ]);
  const docx = inventedDocx([
    "Contratto inventato di fornitura, seconda stesura.",
    "Art. 1 - Durata: ventiquattro mesi.",
    "Art. 2 - Prezzo: 1.000 euro al mese.",
  ]);
  const version = (
    bytes: Uint8Array,
    mimeType: string,
    name: string,
    extra: { sourceId?: string; origin?: "person" | "agent" | "external" } = {},
  ) => {
    const text = koalaSourceText(bytes, mimeType, name);
    return {
      practiceId,
      sourceId: extra.sourceId,
      title: "Contratto di fornitura inventato",
      file: { name, mimeType, bytes, storageKey: randomUUID() },
      documentDate: "2026-01-15",
      channel: "upload" as const,
      origin: extra.origin ?? ("person" as const),
      broughtByName: "Persona inventata",
      extraction: text.status === "done" ? ("done" as const) : ("unsupported" as const),
      passages: text.passages,
    };
  };

  beforeAll(async () => {
    db = createDb(process.env.DATABASE_URL!);
    company = await seedKoalaPracticeCompany(db.prisma, "fonti");
    practiceId = (
      await as("memberA", (scope) =>
        createKoalaPractice(db.prisma, scope, {
          clientName: "Cliente Fonti",
          title: "Pratica con fonti",
        }),
      )
    ).id;
    for (const [person, role] of [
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
  });
  afterAll(async () => {
    await db?.pool.end();
  });

  it("adds a PDF as a source with version, date and who brought it", async () => {
    first = await as("memberA", (scope) =>
      addKoalaSourceVersion(db.prisma, scope, version(pdf, INVENTED_MIME.pdf, "contratto.pdf")),
    );
    expect(first.version).toBe(1);
    expect(first.passages.map((p) => p.locator)).toEqual([
      "pagina 1, passaggio 1",
      "pagina 1, passaggio 2",
      "pagina 2, passaggio 1",
    ]);
    const [source] = await as("consultant", (scope) =>
      listKoalaSources(db.prisma, scope, practiceId),
    );
    expect(source).toMatchObject({
      id: first.sourceId,
      title: "Contratto di fornitura inventato",
      versions: [
        {
          version: 1,
          documentDate: "2026-01-15",
          broughtByName: "Persona inventata",
          origin: "person",
          extraction: "done",
          passageCount: 3,
        },
      ],
    });
  });

  it("keeps the old version when a new one arrives, and reopens each citation exactly", async () => {
    second = await as("memberA", (scope) =>
      addKoalaSourceVersion(
        db.prisma,
        scope,
        version(docx, INVENTED_MIME.docx, "contratto-v2.docx", { sourceId: first.sourceId }),
      ),
    );
    expect(second).toMatchObject({ sourceId: first.sourceId, version: 2 });
    const [source] = await as("memberA", (scope) => listKoalaSources(db.prisma, scope, practiceId));
    expect(source!.versions.map((v) => v.version)).toEqual([1, 2]);
    const old = await as("guest", (scope) =>
      openKoalaCitation(db.prisma, scope, first.passages[1]!.id),
    );
    expect(old).toMatchObject({
      versionId: first.versionId,
      version: 1,
      locator: "pagina 1, passaggio 2",
      text: "Art. 1 - Durata: dodici mesi.",
    });
    const current = await as("guest", (scope) =>
      listKoalaPassages(db.prisma, scope, second.versionId),
    );
    expect(current.map((p) => p.text)).toContain("Art. 1 - Durata: ventiquattro mesi.");
  });

  it("shows nothing, file included, to people outside the practice", async () => {
    for (const person of ["memberB", "otherGuest", "otherConsultant"] as const) {
      expect(await as(person, (scope) => listKoalaSources(db.prisma, scope, practiceId))).toEqual(
        [],
      );
      expect(
        await as(person, (scope) => openKoalaCitation(db.prisma, scope, first.passages[0]!.id)),
      ).toBeNull();
      expect(await as(person, (scope) => koalaSourceFile(db.prisma, scope, first.versionId))).toBe(
        null,
      );
      expect(
        await as(
          person,
          () =>
            db.prisma.$queryRaw<
              { id: string }[]
            >`SELECT id FROM artifacts WHERE id IN (${first.artifactId}, ${second.artifactId})`,
        ),
      ).toEqual([]);
    }
    expect(
      await as("memberA", (scope) => koalaSourceFile(db.prisma, scope, first.versionId)),
    ).toMatchObject({ fileName: "contratto.pdf", mimeType: INVENTED_MIME.pdf });
    // Even the practice's own people reach the file only through the source service.
    expect(
      await as(
        "memberA",
        () =>
          db.prisma.$queryRaw<
            { id: string }[]
          >`SELECT id FROM artifacts WHERE id = ${first.artifactId}`,
      ),
    ).toEqual([]);
    // Background work without the practice sees nothing either.
    expect(
      await as("memberA", (scope) => listKoalaSources(db.prisma, scope, practiceId), []),
    ).toEqual([]);
  });

  it("lets only contributors add, and never lets background work claim a person", async () => {
    for (const person of ["guest", "consultant", "memberB"] as const)
      await expect(
        as(person, (scope) =>
          addKoalaSourceVersion(db.prisma, scope, version(pdf, INVENTED_MIME.pdf, "altro.pdf")),
        ),
      ).rejects.toMatchObject({ code: "FORBIDDEN" });
    await expect(
      as(
        "memberA",
        (scope) =>
          addKoalaSourceVersion(db.prisma, scope, version(pdf, INVENTED_MIME.pdf, "mail.pdf")),
        [practiceId],
      ),
    ).rejects.toMatchObject({ code: "FORBIDDEN" });
    const fromMail = await as(
      "memberA",
      (scope) =>
        addKoalaSourceVersion(
          db.prisma,
          scope,
          version(pdf, INVENTED_MIME.pdf, "mail.pdf", { origin: "external" }),
        ),
      [practiceId],
    );
    expect(fromMail.version).toBe(1);
  });

  it("never rewrites what a version or passage says", async () => {
    // A person reaches no passage to rewrite; the system is stopped by the trigger.
    await expect(
      as(
        "owner",
        () =>
          db.prisma
            .$executeRaw`UPDATE koala_source_passages SET locator = 'altro' WHERE id = ${first.passages[0]!.id}`,
      ),
    ).resolves.toBe(0);
    await expect(
      runAsSystem(
        "test: even the system cannot rewrite a passage",
        () =>
          db.prisma
            .$executeRaw`UPDATE koala_source_passages SET locator = 'altro' WHERE id = ${first.passages[0]!.id}`,
      ),
    ).rejects.toThrow(/immutable/);
    await expect(
      runAsSystem(
        "test: even the system cannot rewrite a version",
        () =>
          db.prisma
            .$executeRaw`UPDATE koala_source_versions SET "fileName" = 'altro.pdf' WHERE id = ${first.versionId}`,
      ),
    ).rejects.toThrow(/immutable/);
    await expect(
      runAsSystem(
        "test: a version's file cannot be deleted",
        () => db.prisma.$executeRaw`DELETE FROM artifacts WHERE id = ${first.artifactId}`,
      ),
    ).rejects.toThrow();
  });
});
