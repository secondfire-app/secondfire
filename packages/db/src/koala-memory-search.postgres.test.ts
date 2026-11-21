import { randomBytes, randomUUID } from "node:crypto";
import { koalaSourceText } from "@rakazo/core";
import { INVENTED_MIME, inventedDocx, inventedPdf } from "@rakazo/core/koala-sources-fixtures";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createDb } from "./database/client.js";
import { runAsSystem, runAsTenant } from "./database/row-security.js";
import { LocalKeyProvider } from "./encryption/content-keys.js";
import { revokeKoalaMemory } from "./koala-memory-derivations.js";
import { recordKoalaEpisode } from "./koala-memory-episodes.js";
import type { KoalaFactView } from "./koala-memory-facts.js";
import { confirmKoalaFact, correctKoalaFact, proposeKoalaFact } from "./koala-memory-facts.js";
import type { KoalaSearchResult } from "./koala-memory-search.js";
import { searchKoalaPracticeMemory } from "./koala-memory-search.js";
import { indexKoalaMemoryWords } from "./koala-memory-words.js";
import { addKoalaPracticePerson, createKoalaPractice } from "./koala-practices.js";
import type { KoalaPracticeCompany, KoalaPracticePerson } from "./koala-practices.test-support.js";
import { seedKoalaPracticeCompany } from "./koala-practices.test-support.js";
import type { KoalaSourceVersionAdded } from "./koala-sources.js";
import { addKoalaSourceVersion } from "./koala-sources.js";

type Db = ReturnType<typeof createDb>;
type Scope = { spaceId: string; userId: string };

function people(company: KoalaPracticeCompany) {
  return <T>(
    person: KoalaPracticePerson,
    work: (scope: Scope) => Promise<T>,
    workPractices?: string[],
  ) => {
    const scope = { spaceId: company.spaceId, userId: company.people[person] };
    return runAsTenant({ ...scope, workPractices }, () => work(scope));
  };
}

async function source(
  db: Db,
  scope: Scope,
  practiceId: string,
  file: { bytes: Uint8Array; mimeType: string; name: string },
  sourceId?: string,
): Promise<KoalaSourceVersionAdded> {
  return addKoalaSourceVersion(db.prisma, scope, {
    practiceId,
    sourceId,
    title: "Contratto inventato",
    file: { ...file, storageKey: randomUUID() },
    channel: "upload",
    origin: "person",
    broughtByName: "Persona inventata",
    extraction: "done",
    passages: koalaSourceText(file.bytes, file.mimeType, file.name).passages,
  });
}

const pdf = (lines: string[]) => ({
  bytes: inventedPdf([lines]),
  mimeType: INVENTED_MIME.pdf,
  name: "v1.pdf",
});
const docx = (lines: string[]) => ({
  bytes: inventedDocx(lines),
  mimeType: INVENTED_MIME.docx,
  name: "v2.docx",
});
const passage = (version: KoalaSourceVersionAdded, word: RegExp, texts: Map<string, string>) =>
  version.passages.find((ref) => word.test(texts.get(ref.id) ?? ""))!.id;

/** Proposes as a person and confirms: an active fact citing `citations`. */
async function activeFact(
  db: Db,
  scope: Scope,
  input: {
    practiceId: string;
    subject: string;
    statement: string;
    value: string;
    citations: string[];
  },
): Promise<KoalaFactView> {
  const { fact } = await proposeKoalaFact(db.prisma, scope, { ...input, origin: "person" });
  return confirmKoalaFact(db.prisma, scope, fact.id);
}

const texts = (result: KoalaSearchResult) =>
  result.hits.map((hit) =>
    hit.kind === "fact"
      ? hit.fact.value
      : hit.kind === "passage"
        ? hit.passage.text
        : hit.episode.title,
  );

describe.skipIf(process.env.VERIFY_DATABASE !== "1")(
  "Koala practice memory search on PostgreSQL",
  () => {
    describe.each(["in chiaro", "cifrata"] as const)("memoria %s", (mode) => {
      const sealed = mode === "cifrata";
      let db: Db;
      let company: KoalaPracticeCompany;
      let elsewhere: KoalaPracticeCompany;
      let as: ReturnType<typeof people>;
      let practiceId: string;
      let siblingId: string;
      let otherClientId: string;
      let v1: KoalaSourceVersionAdded;
      let v2: KoalaSourceVersionAdded;
      let durata1: KoalaFactView;
      let durata2: KoalaFactView;
      let knownBeforeCorrection: Date;
      const passageText = new Map<string, string>();
      const search = (
        person: KoalaPracticePerson,
        query: string,
        extra: { knownAt?: Date } = {},
        work?: string[],
      ) =>
        as(
          person,
          (scope) => searchKoalaPracticeMemory(db.prisma, scope, { practiceId, query, ...extra }),
          work,
        );

      beforeAll(async () => {
        db = createDb(
          process.env.DATABASE_URL!,
          sealed
            ? {
                keyProvider: new LocalKeyProvider([
                  { id: `invented-search-${randomUUID()}`, key: randomBytes(32) },
                ]),
                encryptContent: true,
              }
            : { encryptContent: false },
        );
        const label = `ricerca-${sealed ? "cifrata" : "chiaro"}-${randomUUID().slice(0, 8)}`;
        company = await seedKoalaPracticeCompany(db.prisma, label);
        elsewhere = await seedKoalaPracticeCompany(db.prisma, `${label}-altra`);
        as = people(company);
        const practice = await as("memberA", (scope) =>
          createKoalaPractice(db.prisma, scope, {
            clientName: "Officine Inventate",
            title: "Contratto fornitura",
          }),
        );
        practiceId = practice.id;
        siblingId = (
          await as("memberA", (scope) =>
            createKoalaPractice(db.prisma, scope, {
              // Koala fork, progetti: the client is optional; this one has it.
              clientId: practice.clientId ?? undefined,
              title: "Altra pratica",
            }),
          )
        ).id;
        otherClientId = (
          await as("memberA", (scope) =>
            createKoalaPractice(db.prisma, scope, {
              clientName: "Panificio Immaginario",
              title: "Affitto",
            }),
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
        const v1Lines = [
          "Contratto inventato.",
          "Art. 1 - Durata: dodici mesi.",
          "Art. 2 - Preavviso: sessanta giorni.",
        ];
        v1 = await as("memberA", (scope) => source(db, scope, practiceId, pdf(v1Lines)));
        for (const [index, ref] of v1.passages.entries()) passageText.set(ref.id, v1Lines[index]!);
        durata1 = await as("memberA", (scope) =>
          activeFact(db, scope, {
            practiceId,
            subject: "contratto.durata",
            statement: "La durata del contratto è di dodici mesi.",
            value: "12 mesi",
            citations: [passage(v1, /Durata/, passageText)],
          }),
        );
        await new Promise((resolve) => setTimeout(resolve, 20));
        // The database's clock writes the facts' dates; this process's clock may differ.
        knownBeforeCorrection = (
          await db.prisma.$queryRaw<[{ now: Date }]>`SELECT clock_timestamp() AS now`
        )[0].now;
        await new Promise((resolve) => setTimeout(resolve, 20));
        const v2Lines = [
          "Contratto inventato.",
          "Art. 1 - Durata: ventiquattro mesi.",
          "Art. 2 - Preavviso: trenta giorni.",
        ];
        v2 = await as("memberA", (scope) =>
          source(db, scope, practiceId, docx(v2Lines), v1.sourceId),
        );
        for (const [index, ref] of v2.passages.entries()) passageText.set(ref.id, v2Lines[index]!);
        durata2 = (
          await as("memberA", (scope) =>
            correctKoalaFact(db.prisma, scope, {
              factId: durata1.id,
              statement: "La durata del contratto è di ventiquattro mesi.",
              value: "24 mesi",
              citations: [passage(v2, /Durata/, passageText)],
            }),
          )
        ).fact;
        // A secret fact and an episode made from it: both revoked before any search.
        const secret = await as("memberA", (scope) =>
          activeFact(db, scope, {
            practiceId,
            subject: "cliente.codice",
            statement: "Il codice riservato del cliente è ZETA-77.",
            value: "ZETA-77",
            citations: [],
          }),
        );
        await as("memberA", (scope) =>
          recordKoalaEpisode(db.prisma, scope, {
            practiceId,
            kind: "decision",
            title: "Uso del codice ZETA-77",
            summary: "Deciso di usare il codice ZETA-77 nelle fatture.",
            origin: "person",
            derivesFrom: [{ kind: "fact", id: secret.id }],
          }),
        );
        await as("memberA", (scope) =>
          revokeKoalaMemory(db.prisma, scope, {
            kind: "fact",
            id: secret.id,
            reason: "Inventato per la prova",
          }),
        );
        await as("memberA", (scope) =>
          recordKoalaEpisode(db.prisma, scope, {
            practiceId,
            kind: "action",
            title: "Telefonata sul rinnovo del contratto",
            summary: "Il cliente chiede di discutere il rinnovo e la durata.",
            origin: "person",
          }),
        );
        // The same words, elsewhere: another practice of the client, another client, another company.
        await as("memberA", (scope) =>
          source(
            db,
            scope,
            siblingId,
            pdf(["Durata: trentasei mesi.", "Fornitura di cartone ondulato."]),
          ),
        );
        await as("memberA", (scope) =>
          source(
            db,
            scope,
            otherClientId,
            pdf(["Durata: quarantotto mesi.", "Affitto del forno a legna."]),
          ),
        );
        await people(elsewhere)("memberA", async (scope) => {
          const other = await createKoalaPractice(db.prisma, scope, {
            clientName: "Officine Inventate",
            title: "Contratto fornitura",
          });
          await source(
            db,
            scope,
            other.id,
            pdf(["Durata: sei mesi.", "Clausola segreta altrove."]),
          );
        });
      });
      afterAll(async () => {
        await db?.pool.end();
      });

      it("finds the facts in force and the newest passages, and lists what it left out and why", async () => {
        const result = await search("memberA", "Qual è la durata del contratto?");
        expect(texts(result)).toContain("24 mesi");
        expect(texts(result)).toContain("Art. 1 - Durata: ventiquattro mesi.");
        expect(texts(result).join(" ")).not.toMatch(/dodici|trentasei|quarantotto|sei mesi/);
        expect(
          result.hits.every(
            (hit) =>
              (hit.kind === "fact"
                ? hit.fact.practiceId
                : hit.kind === "passage"
                  ? hit.passage.practiceId
                  : hit.episode.practiceId) === practiceId,
          ),
        ).toBe(true);
        expect(result.excluded).toEqual(
          expect.arrayContaining([
            expect.objectContaining({
              kind: "fact",
              id: durata1.id,
              reason: "superato da una versione più nuova",
            }),
            expect.objectContaining({ kind: "passage", reason: "versione superata dalla v2" }),
          ]),
        );
        // The fact in force cites the passage of its own version.
        const fact = result.hits.find((hit) => hit.kind === "fact" && hit.id === durata2.id);
        expect(
          fact?.kind === "fact" && fact.fact.citations.map((c) => [c.version, c.text]),
        ).toEqual([[2, "Art. 1 - Durata: ventiquattro mesi."]]);
        expect(texts(await search("memberA", "telefonata rinnovo"))).toEqual([
          "Telefonata sul rinnovo del contratto",
        ]);
      });

      it("answers «cosa sapevamo» with the version of then and its citation", async () => {
        const result = await search("memberA", "durata contratto", {
          knownAt: knownBeforeCorrection,
        });
        expect(texts(result)).toContain("12 mesi");
        expect(texts(result)).toContain("Art. 1 - Durata: dodici mesi.");
        expect(texts(result).join(" ")).not.toMatch(/ventiquattro|24 mesi/);
        const fact = result.hits.find((hit) => hit.kind === "fact");
        expect(fact?.kind === "fact" && fact.fact.citations.map((c) => c.version)).toEqual([1]);
        expect(result.excluded).toEqual(
          expect.arrayContaining([expect.objectContaining({ kind: "fact", id: durata2.id })]),
        );
      });

      it("never shows a revoked fact or what was made from it, not even as excluded", async () => {
        for (const person of ["memberA", "memberB", "owner"] as const) {
          const result = await search(person, "codice ZETA");
          expect(result.hits).toEqual([]);
          expect(result.excluded).toEqual([]);
        }
      });

      it("returns nothing of another practice, client or company, to anyone", async () => {
        for (const query of ["cartone ondulato", "quarantotto", "forno legna", "clausola segreta"])
          expect((await search("memberA", query)).hits).toEqual([]);
        // Not invited, or another company's person with this company's id: the practice is not there.
        for (const person of ["otherGuest", "otherConsultant"] as const)
          await expect(search(person, "durata")).rejects.toMatchObject({ code: "NOT_FOUND" });
        await expect(
          runAsTenant({ spaceId: company.spaceId, userId: elsewhere.people.memberA }, () =>
            searchKoalaPracticeMemory(
              db.prisma,
              { spaceId: company.spaceId, userId: elsewhere.people.memberA },
              {
                practiceId,
                query: "durata",
              },
            ),
          ),
        ).rejects.toMatchObject({ code: "NOT_FOUND" });
        // Background work and helpers see only the practices of their assignment.
        await expect(search("memberA", "durata", {}, [siblingId])).rejects.toMatchObject({
          code: "NOT_FOUND",
        });
        await expect(search("memberA", "durata", {}, [])).rejects.toMatchObject({
          code: "NOT_FOUND",
        });
        expect(texts(await search("memberA", "durata", {}, [practiceId]))).toContain("24 mesi");
        // Invited guest and consultant search the practice they are in.
        for (const person of ["guest", "consultant"] as const)
          expect(texts(await search(person, "durata"))).toContain(
            "Art. 1 - Durata: ventiquattro mesi.",
          );
      });

      it(
        sealed
          ? "keeps sealed words blind, per company, and readable only with their row"
          : "writes no blind index for plaintext rows",
        async () => {
          const counted = (person: KoalaPracticePerson) =>
            as(person, async () =>
              Number(
                (
                  await db.prisma.$queryRaw<
                    { n: bigint }[]
                  >`SELECT count(*) AS n FROM koala_memory_search_terms
                WHERE "practiceId" = ${practiceId}`
                )[0]!.n,
              ),
            );
          if (!sealed) {
            expect(await runAsSystem("koala search test", () => counted("owner"))).toBe(0);
            return;
          }
          const stored = await runAsSystem(
            "koala search test",
            () =>
              db.prisma.$queryRaw<
                { text: string }[]
              >`SELECT text FROM koala_source_passages WHERE "practiceId" = ${practiceId}`,
          );
          expect(stored.length).toBeGreaterThan(0);
          expect(stored.every((row) => row.text.startsWith("rkz1:"))).toBe(true);
          expect(await counted("memberA")).toBeGreaterThan(0);
          expect(await counted("otherGuest")).toBe(0);
          // The same root in two companies gives unrelated tokens.
          const tokens = await runAsSystem(
            "koala search test",
            () =>
              db.prisma.$queryRaw<
                { spaceId: string; tokens: number[] }[]
              >`SELECT t."spaceId", t.tokens
          FROM koala_memory_search_terms t WHERE t.kind = 'passage' AND t."spaceId" IN (${company.spaceId}, ${elsewhere.spaceId})`,
          );
          const mine = new Set(
            tokens.filter((row) => row.spaceId === company.spaceId).flatMap((row) => row.tokens),
          );
          const theirs = tokens
            .filter((row) => row.spaceId === elsewhere.spaceId)
            .flatMap((row) => row.tokens);
          expect(theirs.length).toBeGreaterThan(0);
          expect(theirs.filter((token) => mine.has(token))).toEqual([]);
        },
      );

      it.runIf(sealed)(
        "gives words to rows sealed before they existed, with a dry run first",
        async () => {
          // As before this phase: the sealed rows of the practice have no words. A fact's subject
          // stays plaintext and PostgreSQL still finds it, so the check uses a sealed word.
          await runAsSystem(
            "koala search test",
            () =>
              db.prisma
                .$executeRaw`DELETE FROM koala_memory_search_terms WHERE "practiceId" = ${practiceId}`,
          );
          expect((await search("memberA", "ventiquattro")).hits).toEqual([]);
          const dry = await runAsSystem("koala search test", () =>
            indexKoalaMemoryWords(db.prisma, { dryRun: true, spaceId: company.spaceId }),
          );
          const missing = Object.fromEntries(dry.map((row) => [row.table, row.missing]));
          expect(missing.koala_source_passages).toBeGreaterThanOrEqual(6);
          expect(missing.koala_memory_facts).toBeGreaterThanOrEqual(2);
          expect(dry.every((row) => row.indexed === 0)).toBe(true);
          expect((await search("memberA", "ventiquattro")).hits).toEqual([]);
          const run = await runAsSystem("koala search test", () =>
            indexKoalaMemoryWords(db.prisma, { spaceId: company.spaceId }),
          );
          expect(run.map((row) => row.indexed)).toEqual(dry.map((row) => row.missing));
          const again = await runAsSystem("koala search test", () =>
            indexKoalaMemoryWords(db.prisma, { dryRun: true, spaceId: company.spaceId }),
          );
          expect(again.every((row) => row.missing === 0)).toBe(true);
          expect(texts(await search("memberA", "ventiquattro"))).toEqual(
            expect.arrayContaining(["24 mesi", "Art. 1 - Durata: ventiquattro mesi."]),
          );
          // Revoked memory stays without words and out of every search.
          expect((await search("memberA", "codice ZETA")).hits).toEqual([]);
        },
      );
    });
  },
);
