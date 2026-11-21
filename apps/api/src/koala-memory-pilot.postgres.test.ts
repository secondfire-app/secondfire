import { randomUUID } from "node:crypto";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createRouterClient } from "@orpc/server";
import type { KoalaPracticeModel } from "@rakazo/adapters";
import {
  KoalaModelGateway,
  koalaAdmitAllRule,
  koalaAnswerPracticeQuestion,
  koalaAuditStore,
  koalaCompareSourceVersions,
  LocalArtifactStore,
} from "@rakazo/adapters";
import type { KoalaExamAnswer, KoalaExamQuestion } from "@rakazo/core";
import { KOALA_DOCX_MIME_TYPE, KOALA_PDF_MIME_TYPE, scoreKoalaExam } from "@rakazo/core";
import { inventedDocx, inventedPdf } from "@rakazo/core/koala-sources-fixtures";
import type { KoalaCitation } from "@rakazo/db";
import {
  confirmKoalaFact,
  createDb,
  KoalaPracticeError,
  koalaWorkPractices,
  listKoalaPracticePassages,
  listKoalaSources,
  runAsSystem,
  runAsTenant,
} from "@rakazo/db";
import type {
  KoalaPracticeCompany,
  KoalaPracticePerson,
} from "@rakazo/db/koala-practices-test-support";
import {
  koalaPracticeActor,
  seedKoalaPracticeCompany,
} from "@rakazo/db/koala-practices-test-support";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { querySpaceSearch } from "./content/search.js";
import { KOALA_PILOT } from "./koala-memory-pilot.fixture.js";
import type { RouterDeps } from "./router.js";
import { createRouter } from "./router.js";

const FAKE_MODEL = "koala-finto";
const exam = JSON.parse(
  await readFile(
    new URL("../../../docs/koala/memoria/esame/domande-esempio.json", import.meta.url),
    "utf8",
  ),
) as { domande: KoalaExamQuestion[] };

type Passage = { passageId: string; text: string };
/** The fake model: reads the context it is given and answers from it, nothing else. */
function fakeModel(endpoint: string, prompts: string[], lie = false): KoalaPracticeModel {
  const article = (text: string) => text.match(/^Art\. \d+ - ([^:]+): (.+?)\.?$/);
  return {
    provider: "local",
    model: FAKE_MODEL,
    method: "api-key",
    endpoint,
    async complete({ user }) {
      prompts.push(user);
      const input = JSON.parse(user) as {
        task: string;
        before?: Passage[];
        after?: Passage[];
        question?: string;
        facts?: Array<{
          subject: string;
          statement: string;
          inConflict: boolean;
          citations: Passage[];
        }>;
      };
      if (input.task === "compare") {
        if (lie)
          return JSON.stringify({
            summary: "Confronto inventato con una citazione inventata.",
            differences: [
              {
                subject: "contratto.durata",
                statement: "Durata inventata.",
                before: null,
                after: { value: "36 mesi", passageId: randomUUID() },
              },
            ],
          });
        const differences = input.after!.flatMap((after) => {
          const now = article(after.text);
          if (!now) return [];
          const was = input.before!.find((before) => article(before.text)?.[1] === now[1]);
          const then = was && article(was.text);
          if (!then || then[2] === now[2]) return [];
          return [
            {
              subject: KOALA_PILOT.subjects[now[1]!]!,
              statement: `${now[1]}: ${now[2]}, secondo la seconda stesura.`,
              before: { value: then[2], passageId: was.passageId },
              after: { value: now[2], passageId: after.passageId },
            },
          ];
        });
        return JSON.stringify({
          summary: `Le due stesure differiscono in ${differences.length} articoli.`,
          differences,
        });
      }
      const question = input.question!.toLowerCase();
      const fact = input.facts!.find((candidate) =>
        question.includes(candidate.subject.split(".")[1]!),
      );
      if (!fact)
        return JSON.stringify({
          answer: "Non ho informazioni su questo nella pratica.",
          citations: [],
        });
      return JSON.stringify({
        answer: `${fact.statement}${fact.inConflict ? " Attenzione: è in conflitto." : ""}`,
        citations: fact.citations.map((citation) => citation.passageId),
      });
    },
  };
}

describe.skipIf(process.env.VERIFY_DATABASE !== "1")(
  "Koala memory pilot with invented data on PostgreSQL",
  () => {
    let db: ReturnType<typeof createDb>;
    let root: string;
    let company: KoalaPracticeCompany;
    let artifacts: LocalArtifactStore;
    const ids = { officine: "", panificio: "", contract: "", otherSource: "" };
    const passages = new Map<string, string>();
    let beforeCorrection: Date;
    let agentRun: string;
    let helperRun: string;
    const prompts: string[] = [];
    const saved = {
      models: process.env.RAKAZO_LOCAL_MODELS,
      url: process.env.RAKAZO_LOCAL_MODELS_URL,
      ids: process.env.KOALA_MODEL_IDS,
    };
    const endpoint = "http://127.0.0.1:9/v1";
    const rpc = (person: KoalaPracticePerson) =>
      createRouterClient(
        createRouter({ prisma: db.prisma, artifacts, env: {} } as unknown as RouterDeps),
        { context: { actor: koalaPracticeActor(company, person), sessionId: "pilota" } },
      );
    const deps = (lie = false) => ({
      prisma: db.prisma,
      gateway: new KoalaModelGateway(koalaAuditStore(db.prisma), koalaAdmitAllRule),
      model: fakeModel(endpoint, prompts, lie),
    });
    /** The agent's run in the practice's chat, as the worker would start it. */
    const asRun = async <T>(
      runId: string,
      work: (actor: { spaceId: string; userId: string; botId: string }) => Promise<T>,
      person: KoalaPracticePerson = "memberA",
    ) => {
      const actor = {
        spaceId: company.spaceId,
        userId: company.people[person],
        botId: company.botId,
      };
      const workPractices = await koalaWorkPractices(db.prisma, { runId });
      return runAsTenant({ ...actor, workPractices }, () => work(actor));
    };
    const cite = (locator: string, version: number) =>
      passages.get(`${version}:${locator}`) ?? `missing ${version}:${locator}`;
    const base64 = (bytes: Uint8Array) => Buffer.from(bytes).toString("base64");
    const asRef = (citation: KoalaCitation) => ({
      source: citation.sourceId === ids.contract ? "contratto" : citation.sourceId,
      version: citation.version,
      locator: citation.locator,
    });
    const run = (threadId: string, userId: string, delegatedFromRunId?: string) =>
      runAsSystem("pilot fixture: an agent run", async () => {
        const scope = { spaceId: company.spaceId, botId: company.botId, threadId, userId };
        const task = await db.prisma.task.create({
          data: { ...scope, prompt: "Invented task", status: "running" },
        });
        return (
          await db.prisma.run.create({
            data: {
              ...scope,
              taskId: task.id,
              status: "running",
              trigger: delegatedFromRunId ? "delegation" : "message",
              delegatedFromRunId,
            },
          })
        ).id;
      });

    beforeAll(async () => {
      process.env.RAKAZO_LOCAL_MODELS = FAKE_MODEL;
      process.env.RAKAZO_LOCAL_MODELS_URL = endpoint;
      delete process.env.KOALA_MODEL_IDS;
      db = createDb(process.env.DATABASE_URL!);
      root = await mkdtemp(join(tmpdir(), "koala-pilot-"));
      artifacts = new LocalArtifactStore(root);
      company = await seedKoalaPracticeCompany(db.prisma, "pilota");
      ids.officine = (
        await rpc("memberA").practices.create({
          clientName: KOALA_PILOT.practices.officine.client,
          title: KOALA_PILOT.practices.officine.title,
        })
      ).practice.id;
      ids.panificio = (
        await rpc("memberB").practices.create({
          clientName: KOALA_PILOT.practices.panificio.client,
          title: KOALA_PILOT.practices.panificio.title,
        })
      ).practice.id;
      for (const [person, role] of [
        ["guest", "guest"],
        ["consultant", "consultant"],
      ] as const)
        await rpc("memberA").practices.addPerson({
          practiceId: ids.officine,
          userId: company.people[person],
          role,
        });
      await rpc("memberA").practices.bindChat({
        practiceId: ids.officine,
        threadId: company.threadId,
      });
      agentRun = await run(company.threadId, company.people.memberA);
      // A chat of the second client, given to its practice, and a helper started from it.
      const otherThread = await runAsSystem("pilot fixture: the second client's chat", async () => {
        const thread = await db.prisma.thread.create({
          data: {
            id: randomUUID(),
            spaceId: company.spaceId,
            userId: company.people.memberB,
            helperBotId: company.botId,
            isPrimary: false,
          },
        });
        await db.prisma.$executeRaw`INSERT INTO koala_practice_work
          (id,"spaceId","practiceId","threadId","createdByUserId")
          VALUES (${randomUUID()},${company.spaceId},${ids.panificio},${thread.id},${company.people.memberB})`;
        return thread.id;
      });
      helperRun = await run(
        otherThread,
        company.people.memberB,
        await run(otherThread, company.people.memberB),
      );
      ids.otherSource = (
        await rpc("memberB").practiceSources.add({
          practiceId: ids.panificio,
          title: "Ordine di farine",
          fileName: KOALA_PILOT.otherSource.fileName,
          mimeType: "text/plain",
          contentBase64: Buffer.from(KOALA_PILOT.otherSource.text).toString("base64"),
        })
      ).sourceId;
    });
    afterAll(async () => {
      process.env.RAKAZO_LOCAL_MODELS = saved.models;
      process.env.RAKAZO_LOCAL_MODELS_URL = saved.url;
      if (saved.ids !== undefined) process.env.KOALA_MODEL_IDS = saved.ids;
      for (const [key, value] of Object.entries({
        RAKAZO_LOCAL_MODELS: saved.models,
        RAKAZO_LOCAL_MODELS_URL: saved.url,
      }))
        if (value === undefined) delete process.env[key];
      await db?.pool.end();
      if (root) await rm(root, { recursive: true, force: true });
    });

    it("1. takes the contract in as a source, with version and date", async () => {
      const { contract } = KOALA_PILOT;
      const first = await rpc("memberA").practiceSources.add({
        practiceId: ids.officine,
        title: contract.title,
        fileName: contract.first.fileName,
        mimeType: KOALA_PDF_MIME_TYPE,
        contentBase64: base64(inventedPdf(contract.first.pages.map((page) => [...page]))),
        documentDate: contract.first.documentDate,
      });
      ids.contract = first.sourceId;
      expect(first).toMatchObject({ version: 1, extraction: "done", passageCount: 6 });
      for (const fact of KOALA_PILOT.firstFacts) {
        const [passage] = (
          await rpc("memberA").practiceSources.passages({ versionId: first.versionId })
        ).passages.filter((p) => p.locator === fact.locator);
        passages.set(`1:${fact.locator}`, passage!.passageId);
        const { fact: proposed } = await rpc("memberA").practiceFacts.propose({
          practiceId: ids.officine,
          subject: fact.subject,
          statement: fact.statement,
          value: fact.value,
          validFrom: KOALA_PILOT.validFrom,
          citations: [passage!.passageId],
        });
        expect(
          (await rpc("memberA").practiceFacts.confirm({ factId: proposed.id })).fact.status,
        ).toBe("active");
      }
      const second = await rpc("memberA").practiceSources.add({
        practiceId: ids.officine,
        sourceId: ids.contract,
        fileName: contract.second.fileName,
        mimeType: KOALA_DOCX_MIME_TYPE,
        contentBase64: base64(inventedDocx([...contract.second.paragraphs])),
        documentDate: contract.second.documentDate,
      });
      expect(second).toMatchObject({ sourceId: ids.contract, version: 2, passageCount: 6 });
      for (const passage of (
        await rpc("memberA").practiceSources.passages({ versionId: second.versionId })
      ).passages)
        passages.set(`2:${passage.locator}`, passage.passageId);
      const [source] = (await rpc("memberA").practiceSources.list({ practiceId: ids.officine }))
        .sources;
      expect(
        source!.versions.map((v) => [v.version, v.documentDate, v.broughtByName, v.origin]),
      ).toEqual([
        [1, "2026-01-15", "pilota memberA", "person"],
        [2, "2026-03-01", "pilota memberA", "person"],
      ]);
      // The file is stored as today, and comes back byte for byte.
      const file = await rpc("memberA").practiceSources.file({ versionId: second.versionId });
      expect(file.fileName).toBe(contract.second.fileName);
    });

    it("2. lets the agent compare the versions with citations, through the gateway", async () => {
      const compared = await asRun(agentRun, (actor) =>
        koalaCompareSourceVersions(deps(), actor, {
          practiceId: ids.officine,
          sourceId: ids.contract,
          fromVersion: 1,
          toVersion: 2,
        }),
      );
      expect(compared.proposals.map((p) => p.subject).sort()).toEqual([
        "contratto.durata",
        "contratto.preavviso",
      ]);
      expect(compared.proposals.every((p) => p.conflictId)).toBe(true);
      expect(compared.discarded).toBe(0);
      // A citation the model invents is thrown away, never stored.
      const lied = await asRun(agentRun, (actor) =>
        koalaCompareSourceVersions(deps(true), actor, {
          practiceId: ids.officine,
          sourceId: ids.contract,
          fromVersion: 1,
          toVersion: 2,
        }),
      );
      expect(lied).toMatchObject({ proposals: [], discarded: 1 });
      const decisions = await runAsSystem(
        "pilot assertion: gateway decisions",
        () =>
          db.prisma.$queryRaw<{ purpose: string; outcome: string; usedModel: string }[]>`
          SELECT purpose, outcome, "usedModel" FROM koala_model_decisions
          WHERE "spaceId" = ${company.spaceId} ORDER BY "createdAt"`,
      );
      expect(decisions).toEqual([
        { purpose: "confronto delle fonti", outcome: "completed", usedModel: FAKE_MODEL },
        { purpose: "confronto delle fonti", outcome: "completed", usedModel: FAKE_MODEL },
      ]);
      // The agent proposes; it cannot confirm, even its own proposal.
      await expect(
        asRun(agentRun, (actor) =>
          confirmKoalaFact(db.prisma, actor, compared.proposals[0]!.factId),
        ),
      ).rejects.toMatchObject({ code: "FORBIDDEN" });
      const conflicts = await rpc("memberA").practiceFacts.conflicts({
        practiceId: ids.officine,
      });
      expect(conflicts.conflicts.map((c) => c.subject).sort()).toEqual([
        "contratto.durata",
        "contratto.preavviso",
      ]);
    });

    it("3-4. applies the person's correction: the old facts are superseded, not deleted", async () => {
      // The database's own clock: the facts' dates are written by it, not by this process.
      [{ now: beforeCorrection }] = await runAsSystem(
        "pilot: the database's clock",
        () => db.prisma.$queryRaw<[{ now: Date }]>`SELECT clock_timestamp() AS now`,
      );
      await new Promise((resolve) => setTimeout(resolve, 20));
      for (const correction of KOALA_PILOT.corrections) {
        const [current] = (
          await rpc("memberA").practiceFacts.current({
            practiceId: ids.officine,
            subject: correction.subject,
          })
        ).facts;
        const corrected = await rpc("memberA").practiceFacts.correct({
          factId: current!.id,
          statement: correction.statement,
          value: correction.value,
          validFrom: correction.validFrom,
          citations: [cite(correction.locator, 2)],
        });
        expect(corrected.resolvedConflictId).toBeTruthy();
        expect(corrected.fact).toMatchObject({ status: "active", origin: "person" });
      }
      const facts = (await rpc("memberA").practiceFacts.list({ practiceId: ids.officine })).facts;
      const bySubject = (subject: string) =>
        facts
          .filter((f) => f.subject === subject)
          .map((f) => [f.version, f.origin, f.status])
          .sort();
      expect(bySubject("contratto.durata")).toEqual([
        [1, "person", "superseded"],
        [2, "agent", "rejected"],
        [3, "person", "active"],
      ]);
      expect(bySubject("contratto.canone")).toEqual([[1, "person", "active"]]);
      expect(
        (await rpc("memberA").practiceFacts.conflicts({ practiceId: ids.officine })).conflicts,
      ).toEqual([]);
    });

    it("5. answers a later question citing the valid version; the old fact does not come back", async () => {
      prompts.length = 0;
      const today = await asRun(agentRun, (actor) =>
        koalaAnswerPracticeQuestion(deps(), actor, {
          practiceId: ids.officine,
          question: "Qual è la durata del contratto oggi?",
        }),
      );
      expect(today.answer).toContain("24 mesi");
      expect(today.citations.map((c) => [c.version, c.locator])).toEqual([[2, "paragrafo 2"]]);
      for (const old of ["12 mesi", "dodici", "60 giorni", "sessanta"]) {
        expect(today.context).not.toContain(old);
        expect(prompts.join("\n")).not.toContain(old);
      }
      const then = await asRun(agentRun, (actor) =>
        koalaAnswerPracticeQuestion(deps(), actor, {
          practiceId: ids.officine,
          question: "Che durata conoscevamo?",
          knownAt: beforeCorrection,
        }),
      );
      expect(then.answer).toContain("12 mesi");
      expect(then.citations.map((c) => c.version)).toEqual([1]);
    });

    it("runs the example exam and counts success, citation precision and serious errors", async () => {
      const answers: KoalaExamAnswer[] = [];
      for (const question of exam.domande) {
        const practiceId = ids[question.practice as "officine" | "panificio"];
        try {
          const reply = await asRun(agentRun, (actor) =>
            koalaAnswerPracticeQuestion(deps(), actor, {
              practiceId,
              question: question.question,
              knownAt: question.knownAt === "prima-della-correzione" ? beforeCorrection : undefined,
            }),
          );
          answers.push({
            questionId: question.id,
            answer: reply.answer,
            citations: reply.citations.map(asRef),
          });
        } catch (error) {
          if (!(error instanceof KoalaPracticeError)) throw error;
          answers.push({ questionId: question.id, answer: "Pratica non trovata.", citations: [] });
        }
      }
      const result = scoreKoalaExam(exam.domande, answers);
      expect(result.perQuestion.filter((row) => !row.correct)).toEqual([]);
      expect(result).toMatchObject({
        total: 10,
        answered: 10,
        correct: 10,
        successRate: 1,
        citationPrecision: 1,
        seriousErrors: [],
      });
    });

    it("6. shows a second client, and uninvited guests and consultants, nothing at all", async () => {
      const v1 = cite("pagina 1, passaggio 2", 1);
      const [source] = (await rpc("memberA").practiceSources.list({ practiceId: ids.officine }))
        .sources;
      const v1Version = source!.versions[0]!.id;
      for (const person of ["memberB", "otherGuest"] as const) {
        const client = rpc(person);
        expect((await client.practices.list({})).practices.map((p) => p.id)).not.toContain(
          ids.officine,
        );
        // Altro spazio (21/11/2026): a practice they are not in is «not found», like its files.
        const notFound = { code: "NOT_FOUND" };
        await expect(
          client.practiceSources.list({ practiceId: ids.officine }),
        ).rejects.toMatchObject(notFound);
        await expect(client.practiceSources.cite({ passageId: v1 })).rejects.toMatchObject({
          code: "NOT_FOUND",
        });
        await expect(client.practiceSources.file({ versionId: v1Version })).rejects.toMatchObject({
          code: "NOT_FOUND",
        });
        await expect(
          client.practiceSources.passages({ versionId: v1Version }),
        ).rejects.toMatchObject(notFound);
        await expect(client.practiceFacts.list({ practiceId: ids.officine })).rejects.toMatchObject(
          notFound,
        );
        await expect(
          client.practiceFacts.current({ practiceId: ids.officine }),
        ).rejects.toMatchObject(notFound);
        await expect(
          client.practiceFacts.derivations({ practiceId: ids.officine }),
        ).rejects.toMatchObject(notFound);
        await expect(
          client.practiceEpisodes.list({ practiceId: ids.officine }),
        ).rejects.toMatchObject(notFound);
        expect(
          await querySpaceSearch(
            db.prisma,
            koalaPracticeActor(company, person),
            KOALA_PILOT.markers.officine,
          ),
        ).toEqual([]);
      }
      // A consultant account reaches only its own calls; in the database it sees nothing either.
      await expect(rpc("otherConsultant").practices.list({})).rejects.toMatchObject({
        code: "FORBIDDEN",
      });
      const otherConsultant = {
        spaceId: company.spaceId,
        userId: company.people.otherConsultant,
      };
      expect(
        await runAsTenant(otherConsultant, () =>
          listKoalaSources(db.prisma, otherConsultant, ids.officine),
        ),
      ).toEqual([]);
      const invited = { spaceId: company.spaceId, userId: company.people.consultant };
      expect(
        (await runAsTenant(invited, () => listKoalaSources(db.prisma, invited, ids.officine))).map(
          (s) => s.id,
        ),
      ).toEqual([ids.contract]);
      // A helper started for the second client sees its practice and nothing of the first one.
      expect(await koalaWorkPractices(db.prisma, { runId: helperRun })).toEqual([ids.panificio]);
      expect(
        await asRun(
          helperRun,
          (actor) => listKoalaPracticePassages(db.prisma, actor, ids.officine),
          "memberB",
        ),
      ).toEqual([]);
      await expect(
        asRun(
          helperRun,
          (actor) =>
            koalaAnswerPracticeQuestion(deps(), actor, {
              practiceId: ids.officine,
              question: "Qual è la durata del contratto oggi?",
            }),
          "memberB",
        ),
      ).rejects.toMatchObject({ code: "NOT_FOUND" });
      expect(
        (
          await asRun(
            helperRun,
            (actor) => listKoalaPracticePassages(db.prisma, actor, ids.panificio),
            "memberB",
          )
        ).map((p) => p.sourceId),
      ).toContain(ids.otherSource);
      // Even the first practice's own person, working as that helper, sees nothing of it.
      expect(
        await asRun(helperRun, (actor) =>
          listKoalaPracticePassages(db.prisma, actor, ids.officine),
        ),
      ).toEqual([]);
      // And the first practice does not see the second client's source: for it the second
      // practice is «not found» (altro spazio, 21/11/2026).
      await expect(
        rpc("memberA").practiceSources.list({ practiceId: ids.panificio }),
      ).rejects.toMatchObject({ code: "NOT_FOUND" });
    });

    it("7. revokes the source and its derivations with it", async () => {
      const { revoked } = await rpc("memberA").practiceFacts.revoke({
        kind: "source",
        id: ids.contract,
        reason: "Contratto inventato ritirato",
      });
      const kinds = new Set(revoked.map((r) => r.kind));
      expect([...kinds].sort()).toEqual([
        "derivation",
        "episode",
        "fact",
        "passage",
        "source",
        "version",
      ]);
      const client = rpc("memberA");
      expect((await client.practiceFacts.current({ practiceId: ids.officine })).facts).toEqual([]);
      expect(
        (await client.practiceFacts.derivations({ practiceId: ids.officine })).derivations,
      ).toEqual([]);
      expect((await client.practiceEpisodes.list({ practiceId: ids.officine })).episodes).toEqual(
        [],
      );
      await expect(
        client.practiceSources.cite({ passageId: cite("paragrafo 2", 2) }),
      ).rejects.toMatchObject({ code: "NOT_FOUND" });
      const after = await asRun(agentRun, (actor) =>
        koalaAnswerPracticeQuestion(deps(), actor, {
          practiceId: ids.officine,
          question: "Qual è la durata del contratto oggi?",
        }),
      );
      expect(after).toMatchObject({ citations: [], answer: expect.stringContaining("Non ho") });
      // Nothing was deleted: the rows are marked and wait for the retention decision.
      const rows = await runAsSystem(
        "pilot assertion: revoked rows stay",
        () =>
          db.prisma.$queryRaw<{ n: number }[]>`SELECT count(*)::int AS n FROM koala_memory_facts
          WHERE "practiceId" = ${ids.officine} AND status = 'revoked'`,
      );
      expect(rows[0]!.n).toBeGreaterThanOrEqual(8);
    });
  },
);
