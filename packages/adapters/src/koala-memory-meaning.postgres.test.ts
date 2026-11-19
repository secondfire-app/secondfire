import { randomUUID } from "node:crypto";
import { koalaSourceText } from "@rakazo/core";
import { INVENTED_MIME, inventedPdf } from "@rakazo/core/koala-sources-fixtures";
import {
  addKoalaSourceVersion,
  confirmKoalaFact,
  createDb,
  createKoalaPractice,
  proposeKoalaFact,
  revokeKoalaMemory,
  runAsSystem,
  runAsTenant,
} from "@rakazo/db";
import type {
  KoalaPracticeCompany,
  KoalaPracticePerson,
} from "@rakazo/db/koala-practices-test-support";
import { seedKoalaPracticeCompany } from "@rakazo/db/koala-practices-test-support";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  KOALA_FAKE_FINGERPRINT_MODEL,
  KOALA_FINGERPRINT_PURPOSE,
  koalaFakeFingerprintModel,
  koalaMeaningSearch,
  koalaSearchPractice,
} from "./koala-memory-meaning.js";
import {
  KoalaModelGateway,
  koalaAuditStore,
  koalaUnclassifiedRule,
} from "./koala-model-gateway.js";

const endpoint = "http://127.0.0.1:9/v1";

describe.skipIf(process.env.VERIFY_DATABASE !== "1")("Koala search by meaning, prepared", () => {
  let db: ReturnType<typeof createDb>;
  let company: KoalaPracticeCompany;
  let practiceId: string;
  let otherId: string;
  const saved = {
    models: process.env.RAKAZO_LOCAL_MODELS,
    url: process.env.RAKAZO_LOCAL_MODELS_URL,
  };
  const as = <T>(
    person: KoalaPracticePerson,
    work: (scope: { spaceId: string; userId: string }) => Promise<T>,
  ) => {
    const scope = { spaceId: company.spaceId, userId: company.people[person] };
    return runAsTenant(scope, () => work(scope));
  };
  const deps = (meaning = true) => ({
    prisma: db.prisma,
    gateway: new KoalaModelGateway(koalaAuditStore(db.prisma), koalaUnclassifiedRule),
    meaning: meaning
      ? koalaMeaningSearch(koalaFakeFingerprintModel(endpoint), { measurement: true })
      : null,
  });
  const add = (scope: { spaceId: string; userId: string }, target: string, lines: string[]) => {
    const bytes = inventedPdf([lines]);
    return addKoalaSourceVersion(db.prisma, scope, {
      practiceId: target,
      title: "Contratto inventato",
      file: { name: "c.pdf", mimeType: INVENTED_MIME.pdf, bytes, storageKey: randomUUID() },
      channel: "upload",
      origin: "person",
      broughtByName: "Persona inventata",
      extraction: "done",
      passages: koalaSourceText(bytes, INVENTED_MIME.pdf, "c.pdf").passages,
    });
  };

  beforeAll(async () => {
    process.env.RAKAZO_LOCAL_MODELS = KOALA_FAKE_FINGERPRINT_MODEL;
    process.env.RAKAZO_LOCAL_MODELS_URL = endpoint;
    db = createDb(process.env.DATABASE_URL!, { encryptContent: false });
    company = await seedKoalaPracticeCompany(db.prisma, `significato-${randomUUID().slice(0, 8)}`);
    await as("memberA", async (scope) => {
      practiceId = (
        await createKoalaPractice(db.prisma, scope, { clientName: "Officine", title: "Contratto" })
      ).id;
      otherId = (
        await createKoalaPractice(db.prisma, scope, { clientName: "Panificio", title: "Affitto" })
      ).id;
      await add(scope, practiceId, [
        "Art. 1 - Durata: ventiquattro mesi.",
        "Art. 2 - Preavviso: trenta giorni.",
      ]);
      await add(scope, otherId, ["Durata: quarantotto mesi del forno."]);
      const { fact } = await proposeKoalaFact(db.prisma, scope, {
        practiceId,
        subject: "cliente.codice",
        statement: "Codice riservato della durata ZETA.",
        value: "ZETA",
        origin: "person",
      });
      await confirmKoalaFact(db.prisma, scope, fact.id);
      await revokeKoalaMemory(db.prisma, scope, { kind: "fact", id: fact.id, reason: "Prova" });
    });
  });
  afterAll(async () => {
    process.env.RAKAZO_LOCAL_MODELS = saved.models;
    process.env.RAKAZO_LOCAL_MODELS_URL = saved.url;
    await db?.pool.end();
  });

  it("is the search by words when off, with no model call", async () => {
    const result = await as("memberA", (actor) =>
      koalaSearchPractice(deps(false), actor, { practiceId, query: "durata" }),
    );
    expect(result).toMatchObject({ mode: "parole", modelCalls: 0 });
    expect(result.hits.map((hit) => hit.text)).toEqual(["Art. 1 - Durata: ventiquattro mesi."]);
  });

  it("joins words and meaning over the practice's valid rows, through the gateway", async () => {
    const before = await runAsSystem(
      "koala meaning test",
      () =>
        db.prisma.$queryRaw<{ n: bigint }[]>`SELECT count(*) AS n FROM koala_model_decisions
        WHERE "spaceId" = ${company.spaceId} AND purpose = ${KOALA_FINGERPRINT_PURPOSE}`,
    );
    const result = await as("memberA", (actor) =>
      koalaSearchPractice(deps(), actor, { practiceId, query: "durate" }),
    );
    expect(result).toMatchObject({ mode: "doppia", modelCalls: 1 });
    const texts = result.hits.map((hit) => hit.text);
    expect(texts[0]).toBe("Art. 1 - Durata: ventiquattro mesi.");
    // Nothing of the other practice, nothing revoked, at any rank.
    expect(texts.join(" ")).not.toMatch(/quarantotto|ZETA/);
    expect(result.hits.every((hit) => hit.kind !== "fact")).toBe(true);
    const after = await runAsSystem(
      "koala meaning test",
      () =>
        db.prisma.$queryRaw<
          { n: bigint; model: string | null }[]
        >`SELECT count(*) AS n, max("usedModel") AS model
        FROM koala_model_decisions WHERE "spaceId" = ${company.spaceId} AND purpose = ${KOALA_FINGERPRINT_PURPOSE}`,
    );
    expect(Number(after[0]!.n) - Number(before[0]!.n)).toBe(1);
    expect(after[0]!.model).toBe(KOALA_FAKE_FINGERPRINT_MODEL);
  });

  it("stops before any fingerprint when the gateway refuses the model", async () => {
    delete process.env.RAKAZO_LOCAL_MODELS;
    try {
      await expect(
        as("memberA", (actor) =>
          koalaSearchPractice(deps(), actor, { practiceId, query: "durata" }),
        ),
      ).rejects.toThrow(/Koala Gateway/);
    } finally {
      process.env.RAKAZO_LOCAL_MODELS = KOALA_FAKE_FINGERPRINT_MODEL;
    }
  });
});
