import { randomUUID } from "node:crypto";
import type { KoalaEvidenceCitation, KoalaRetrievalDeps } from "@rakazo/adapters";
import {
  KOALA_EVIDENCE_ANSWER_PURPOSE,
  KOALA_NO_EVIDENCE_ANSWER,
  KOALA_REREAD_PURPOSE,
  KoalaModelGateway,
  koalaAnswerFromEvidence,
  koalaAuditStore,
  koalaPracticeEvidence,
  koalaUnclassifiedRule,
} from "@rakazo/adapters";
import {
  createDb,
  koalaWorkPractices,
  openKoalaCitation,
  runAsSystem,
  runAsTenant,
} from "@rakazo/db";
import type { KoalaPracticePerson } from "@rakazo/db/koala-practices-test-support";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import type { KoalaCase } from "./koala-memory-case.test-support.js";
import {
  koalaCaseModel,
  koalaCasePeople,
  seedKoalaCase,
} from "./koala-memory-case.test-support.js";

const FAKE = "koala-finto";
const endpoint = "http://127.0.0.1:9/v1";

describe.skipIf(process.env.VERIFY_DATABASE !== "1")(
  "Koala practice search chain on PostgreSQL",
  () => {
    let db: ReturnType<typeof createDb>;
    let c: KoalaCase;
    const calls: Array<{ user: string; reply: string }> = [];
    const saved = {
      models: process.env.RAKAZO_LOCAL_MODELS,
      url: process.env.RAKAZO_LOCAL_MODELS_URL,
    };
    const deps = (extra: Partial<KoalaRetrievalDeps> = {}): KoalaRetrievalDeps => ({
      prisma: db.prisma,
      gateway: new KoalaModelGateway(koalaAuditStore(db.prisma), koalaUnclassifiedRule),
      model: koalaCaseModel(endpoint, FAKE, calls),
      ...extra,
    });
    const chain = async (
      person: KoalaPracticePerson,
      question: string,
      options: { knownAt?: Date; reread?: boolean; work?: string[]; practice?: string } = {},
    ) =>
      koalaCasePeople(c.company)(
        person,
        async (scope) => {
          const using = deps();
          const pack = await koalaPracticeEvidence(using, scope, {
            practiceId: options.practice ?? c.practices.officine,
            question,
            knownAt: options.knownAt,
            reread: options.reread ?? true,
          });
          return { pack, answer: await koalaAnswerFromEvidence(using, scope, pack) };
        },
        options.work,
      );
    const ref = (citation: KoalaEvidenceCitation) =>
      `${c.sourceKeys.get(citation.sourceId)} v${citation.version}, ${citation.locator}`;

    beforeAll(async () => {
      process.env.RAKAZO_LOCAL_MODELS = FAKE;
      process.env.RAKAZO_LOCAL_MODELS_URL = endpoint;
      db = createDb(process.env.DATABASE_URL!, { encryptContent: false });
      c = await seedKoalaCase(db.prisma, `catena-${randomUUID().slice(0, 8)}`);
    });
    afterAll(async () => {
      process.env.RAKAZO_LOCAL_MODELS = saved.models;
      process.env.RAKAZO_LOCAL_MODELS_URL = saved.url;
      await db?.pool.end();
    });

    it("answers with the valid version, citations to reopen and what it left out", async () => {
      for (const reread of [false, true]) {
        const { pack, answer } = await chain("memberA", "Qual è la durata del contratto?", {
          reread,
        });
        expect(answer.answer).toContain("24 mesi");
        expect(answer.answer).not.toMatch(/12 mesi|dodici|sei mesi|36 mesi/);
        expect(answer.citations.map(ref)).toEqual(["contratto v2, paragrafo 2"]);
        expect(pack.excluded).toEqual(
          expect.arrayContaining([
            expect.objectContaining({ kind: "fact", reason: "superato da una versione più nuova" }),
            expect.objectContaining({ kind: "passage", reason: "versione superata dalla v2" }),
          ]),
        );
        expect(pack.trajectory).toMatchObject({ searched: true, modelCalls: reread ? 1 : 0 });
        expect(answer.modelCalls).toBe(1);
        // Each citation reopens the passage of that version, unchanged.
        for (const citation of answer.citations) {
          const reopened = await koalaCasePeople(c.company)("memberB", (scope) =>
            openKoalaCitation(db.prisma, scope, citation.passageId),
          );
          expect(reopened).toMatchObject({
            version: citation.version,
            textSha256: citation.textSha256,
          });
        }
      }
    });

    it("answers «cosa sapevamo il <data>?» with the version and the citation of then", async () => {
      const { answer, pack } = await chain("memberA", "Qual era la durata del contratto?", {
        knownAt: c.beforeCorrection,
      });
      expect(answer.answer).toContain("12 mesi");
      expect(answer.answer).not.toContain("24 mesi");
      expect(answer.citations.map(ref)).toEqual(["contratto v1, pagina 1, passaggio 2"]);
      expect(pack.knownAt).toBe(c.beforeCorrection.toISOString());
    });

    it("reports an open conflict with both sides and their sources, never silently", async () => {
      const { pack, answer } = await chain("memberA", "Qual è il foro competente?");
      expect(pack.conflicts).toHaveLength(1);
      expect(pack.conflicts[0]!.facts.map((fact) => [fact.value, fact.citations.map(ref)])).toEqual(
        expect.arrayContaining([
          ["Tribunale di Città Inventata", ["contratto v1, pagina 2, passaggio 2"]],
          ["Tribunale di Milano Inventata", ["lettera v1, paragrafo 2"]],
        ]),
      );
      expect(answer.answer).toContain("conflitto aperto su contratto.foro");
      expect(answer.answer).toMatch(
        /Città Inventata[\s\S]*Milano Inventata|Milano Inventata[\s\S]*Città Inventata/,
      );
      expect(answer.citations.map(ref).sort()).toEqual([
        "contratto v1, pagina 2, passaggio 2",
        "lettera v1, paragrafo 2",
      ]);
      // An invited consultant does not see the agent's side, and is still told about the conflict.
      const consultant = await chain("consultant", "Qual è il foro competente?");
      expect(consultant.pack.conflicts[0]).toMatchObject({ hiddenSides: 1 });
      expect(consultant.answer.answer).toContain("1 versione non visibile qui");
      expect(consultant.answer.answer).not.toContain("Milano");
    });

    it("keeps a revoked fact and what was made from it out of every step", async () => {
      calls.length = 0;
      for (const reread of [false, true]) {
        const { pack, answer } = await chain("memberA", "Qual è il codice riservato ZETA?", {
          reread,
        });
        expect(JSON.stringify(pack)).not.toContain("ZETA-77");
        expect(pack.excluded.map((row) => row.label).join(" ")).not.toContain("cliente.codice");
        expect(answer.answer).toBe(KOALA_NO_EVIDENCE_ANSWER);
      }
      expect(calls.map((call) => call.user).join(" ")).not.toContain("ZETA-77");
    });

    it("returns nothing of another practice, client or company, to anyone", async () => {
      for (const question of [
        "Chi è il fornitore delle farine?",
        "Qual è l'importo del preventivo?",
      ]) {
        const { pack, answer } = await chain("memberA", question);
        expect(answer.answer).not.toMatch(/Mulino|8\.000/);
        expect(JSON.stringify(pack)).not.toMatch(/Mulino|8\.000|trentasei|sei mesi/);
      }
      for (const person of ["otherGuest", "otherConsultant"] as const)
        await expect(chain(person, "Qual è la durata del contratto?")).rejects.toMatchObject({
          code: "NOT_FOUND",
        });
      const outsider = { spaceId: c.company.spaceId, userId: c.elsewhere.people.memberA };
      await expect(
        runAsTenant(outsider, () =>
          koalaPracticeEvidence(deps(), outsider, {
            practiceId: c.practices.officine,
            question: "durata",
          }),
        ),
      ).rejects.toMatchObject({ code: "NOT_FOUND" });
    });

    it("lets helpers and background work see only the practices of their assignment", async () => {
      const helper = await koalaWorkPractices(db.prisma, { runId: c.runs.helper });
      expect(helper).toEqual([c.practices.officine]);
      const { answer } = await chain("memberA", "Qual è la durata del contratto?", {
        work: helper,
      });
      expect(answer.answer).toContain("24 mesi");
      const unbound = await koalaWorkPractices(db.prisma, { runId: c.runs.unboundHelper });
      expect(unbound).toEqual([]);
      await expect(chain("memberA", "durata", { work: unbound })).rejects.toMatchObject({
        code: "NOT_FOUND",
      });
      await expect(
        chain("memberA", "durata", { work: [c.practices.panificio] }),
      ).rejects.toMatchObject({ code: "NOT_FOUND" });
    });

    it("leaves meetings, their shared transcripts and the space's memory out of the chain", async () => {
      // Upstream meetings (19/11 merge) are not practice memory: nothing of them is searched.
      const marker = "RIUNIONEINVENTATA99";
      await runAsSystem("koala chain test: a meeting and the space's memory", async () => {
        const meeting = randomUUID();
        await db.prisma.$executeRaw`INSERT INTO meeting_sessions
          (id, "spaceId", "botId", "userId", provider, platform, status, transcript, "shareTranscript",
           "closedAt", "expiresAt")
        VALUES (${meeting}, ${c.company.spaceId}, ${c.company.botId}, ${c.company.people.memberA},
          'inventato', 'inventata', 'ready',
          ${`Riunione inventata: la durata del contratto sarà di ${marker} mesi.`}, true, now(),
          now() + interval '1 day')`;
        await db.prisma.$executeRaw`INSERT INTO artifacts
          (id, "spaceId", "userId", name, "mimeType", size, hash, "storageKey", "meetingSessionId")
        VALUES (${randomUUID()}, ${c.company.spaceId}, ${c.company.people.memberA}, 'trascrizione.txt',
          'text/plain', 10, ${"0".repeat(64)}, ${randomUUID()}, ${meeting})`;
        await db.prisma.$executeRaw`INSERT INTO memory_documents
          (id, "spaceId", "userId", scope, path, content, "updatedAt")
        VALUES (${randomUUID()}, ${c.company.spaceId}, ${c.company.people.memberA}, 'space',
          ${`koala-chain-${randomUUID()}.md`}, ${`Regola inventata: la durata è di ${marker} mesi.`}, now())`;
      });
      for (const reread of [false, true]) {
        const { pack, answer } = await chain(
          "memberA",
          `Qual è la durata ${marker} del contratto?`,
          {
            reread,
          },
        );
        expect(JSON.stringify(pack.facts) + JSON.stringify(pack.passages)).not.toContain(marker);
        expect(JSON.stringify(pack.episodes) + JSON.stringify(pack.excluded)).not.toContain(marker);
        expect(answer.answer).not.toContain(marker);
        expect(answer.answer).toContain("24 mesi");
      }
    });

    it("keeps the space rules layer off and sends every model call through the gateway", async () => {
      const count = () =>
        runAsSystem("koala chain test", async () =>
          Number(
            (
              await db.prisma.$queryRaw<
                { n: bigint }[]
              >`SELECT count(*) AS n FROM koala_model_decisions
              WHERE "spaceId" = ${c.company.spaceId} AND purpose IN (${KOALA_REREAD_PURPOSE}, ${KOALA_EVIDENCE_ANSWER_PURPOSE})`
            )[0]!.n,
          ),
        );
      const before = await count();
      const spaceRules = vi.fn(async () => [{ path: "MEMORY.md", text: "Regola inventata" }]);
      const result = await koalaCasePeople(c.company)("memberA", async (scope) => {
        const using = deps({ spaceRules });
        const pack = await koalaPracticeEvidence(using, scope, {
          practiceId: c.practices.officine,
          question: "Qual è il preavviso di disdetta?",
          reread: true,
        });
        return { pack, answer: await koalaAnswerFromEvidence(using, scope, pack) };
      });
      expect(spaceRules).not.toHaveBeenCalled();
      expect(result.pack.spaceRules.enabled).toBe(false);
      expect(result.answer.answer).toContain("30 giorni");
      expect((await count()) - before).toBe(
        result.pack.trajectory.modelCalls + result.answer.modelCalls,
      );
    });
  },
);
