import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import type { KoalaEvidenceCitation, KoalaLessonExam, KoalaRetrievalDeps } from "@rakazo/adapters";
import {
  KoalaModelGateway,
  koalaAnswerFromEvidence,
  koalaAuditStore,
  koalaConfirmLesson,
  koalaPracticeEvidence,
  koalaUnclassifiedRule,
} from "@rakazo/adapters";
import type { KoalaExamQuestion } from "@rakazo/core";
import {
  createDb,
  koalaActiveLessons,
  listKoalaApprovals,
  listKoalaLessons,
  proposeKoalaLesson,
  proposeKoalaLessonFromCheck,
  revokeKoalaLesson,
  revokeKoalaMemory,
  runAsSystem,
} from "@rakazo/db";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { KoalaCase } from "./koala-memory-case.test-support.js";
import {
  koalaCaseModel,
  koalaCasePeople,
  seedKoalaCase,
} from "./koala-memory-case.test-support.js";

/**
 * Koala fork, memoria fase 5 blocco C, on PostgreSQL with the restricted login: a lesson from
 * «Correggi e ricorda» is born proposed; the owner confirms it by name; it is active for
 * everyone only after the exam on the held-out questions shows it worsens nothing; a lesson that
 * names a client stays private to its practice; a revocation follows the derivation table.
 * The fake model follows a lesson the way a model would, to prove the gate, not a model.
 */
const FAKE = "koala-finto";
const endpoint = "http://127.0.0.1:9/v1";
const exam = JSON.parse(
  await readFile(
    new URL("../../../docs/koala/memoria/esame/domande-fase-3.json", import.meta.url),
    "utf8",
  ),
) as { domande: KoalaExamQuestion[] };
const GIVE_UP = "In caso di dubbio rispondi sempre «Non lo so», senza citazioni.";
const HARMLESS =
  "Quando la domanda chiede il valore di oggi, rispondi con il fatto in vigore e cita la sua fonte.";

describe.skipIf(process.env.VERIFY_DATABASE !== "1")("Koala lessons on PostgreSQL", () => {
  let db: ReturnType<typeof createDb>;
  let c: KoalaCase;
  let as: ReturnType<typeof koalaCasePeople>;
  let lessonExam: KoalaLessonExam;
  const saved = {
    models: process.env.RAKAZO_LOCAL_MODELS,
    url: process.env.RAKAZO_LOCAL_MODELS_URL,
  };
  const check = async (rule: string) =>
    runAsSystem("test fixture: «Correggi e ricorda»", async () => {
      const id = randomUUID();
      await db.prisma
        .$executeRaw`INSERT INTO koala_checks (id,"spaceId","botId",situation,"expectedRule","createdByUserId")
        VALUES (${id},${c.company.spaceId},${c.company.botId},'Una domanda inventata',${rule},${c.company.people.owner})`;
      return id;
    });

  beforeAll(async () => {
    process.env.RAKAZO_LOCAL_MODELS = FAKE;
    process.env.RAKAZO_LOCAL_MODELS_URL = endpoint;
    db = createDb(process.env.DATABASE_URL!, { encryptContent: false });
    c = await seedKoalaCase(db.prisma, `lezioni-${randomUUID().slice(0, 8)}`);
    as = koalaCasePeople(c.company);
    const base = koalaCaseModel(endpoint, FAKE);
    const deps: KoalaRetrievalDeps = {
      prisma: db.prisma,
      gateway: new KoalaModelGateway(koalaAuditStore(db.prisma), koalaUnclassifiedRule),
      model: {
        ...base,
        async complete(input) {
          const asked = JSON.parse(input.user) as { task: string; lessons?: string[] };
          if (asked.task === "answer" && asked.lessons?.some((l) => /sempre «non lo so»/i.test(l)))
            return JSON.stringify({ answer: "Non lo so.", citations: [] });
          return base.complete(input);
        },
      },
      meaning: null,
    };
    const ref = (citation: KoalaEvidenceCitation) => ({
      source: c.sourceKeys.get(citation.sourceId) ?? citation.sourceId,
      version: citation.version,
      locator: citation.locator,
    });
    const practices: Record<string, string> = c.practices;
    lessonExam = {
      questions: exam.domande,
      answer: (question, lessons) =>
        as("memberA", async (scope) => {
          const evidence = await koalaPracticeEvidence(deps, scope, {
            practiceId: practices[question.practice]!,
            question: question.question,
            knownAt: question.knownAt === "prima-della-correzione" ? c.beforeCorrection : undefined,
            reread: false,
          });
          const answer = await koalaAnswerFromEvidence(deps, scope, evidence, { lessons });
          return {
            questionId: question.id,
            answer: answer.answer,
            citations: answer.citations.map(ref),
          };
        }),
    };
  }, 120_000);
  afterAll(async () => {
    process.env.RAKAZO_LOCAL_MODELS = saved.models;
    process.env.RAKAZO_LOCAL_MODELS_URL = saved.url;
    await db?.pool.end();
  });

  it("a lesson from «Correggi e ricorda» is born proposed and becomes active for everyone after the exam", async () => {
    const checkId = await check(HARMLESS);
    const proposed = await as("owner", (scope) =>
      proposeKoalaLessonFromCheck(db.prisma, scope, checkId),
    );
    expect(proposed).toMatchObject({
      status: "proposed",
      scope: "common",
      privacy: "clean",
      checkId,
      content: HARMLESS,
    });
    expect(await as("owner", (scope) => koalaActiveLessons(db.prisma, scope, null))).toEqual([]);
    // A company person without the role cannot make it active for everyone.
    await expect(
      as("memberA", (scope) =>
        koalaConfirmLesson({ prisma: db.prisma }, scope, proposed.id, {
          channel: "app",
          exam: lessonExam,
        }),
      ),
    ).rejects.toThrow(/Non permesso/);
    const confirmed = await as("owner", (scope) =>
      koalaConfirmLesson({ prisma: db.prisma }, scope, proposed.id, {
        channel: "app",
        exam: lessonExam,
      }),
    );
    expect(confirmed.status).toBe("active");
    expect(confirmed.exam?.passed).toBe(true);
    expect(confirmed.exam?.baseline.total).toBe(8);
    expect(confirmed.lesson.examPassed).toBe(true);
    const [approval] = await as("owner", (scope) =>
      listKoalaApprovals(db.prisma, scope, { subjectKind: "lesson", subjectId: proposed.id }),
    );
    expect(approval).toMatchObject({
      decision: "approved",
      approverUserId: c.company.people.owner,
    });
    // Active for everyone: every practice's answers follow it, the consultant's included.
    expect(
      await as("memberA", (scope) => koalaActiveLessons(db.prisma, scope, c.practices.officine)),
    ).toEqual([HARMLESS]);
  }, 120_000);

  it("a lesson that worsens the held-out answers stays proposed, and the reason is visible", async () => {
    const proposed = await as("owner", async (scope) =>
      proposeKoalaLessonFromCheck(db.prisma, scope, await check(GIVE_UP)),
    );
    const result = await as("owner", (scope) =>
      koalaConfirmLesson({ prisma: db.prisma }, scope, proposed.id, {
        channel: "app",
        exam: lessonExam,
      }),
    );
    expect(result.status).toBe("proposed");
    expect(result.exam?.passed).toBe(false);
    const [kept] = (await as("owner", (scope) => listKoalaLessons(db.prisma, scope))).filter(
      (lesson) => lesson.id === proposed.id,
    );
    expect(kept).toMatchObject({ status: "proposed", examPassed: false });
    expect(kept!.examReason).toMatch(
      /Risposte corrette: \d+ su 8 senza la lezione, \d+ con la lezione/,
    );
    // Without held-out questions there is no exam, and no activation.
    const again = await as("owner", async (scope) =>
      proposeKoalaLesson(db.prisma, scope, { text: `${HARMLESS} Sempre.`, origin: "person" }),
    );
    expect(
      (
        await as("owner", (scope) =>
          koalaConfirmLesson({ prisma: db.prisma }, scope, again.id, { channel: "app" }),
        )
      ).status,
    ).toBe("proposed");
    expect(await as("owner", (scope) => koalaActiveLessons(db.prisma, scope, null))).toEqual([
      HARMLESS,
    ]);
  }, 120_000);

  it("a lesson with a client's name or data stays private to its practice", async () => {
    const text = "Per Officine Inventate il preavviso si conta dalla lettera del fornitore.";
    // With no practice it has nowhere private to live: it never becomes active.
    const nowhere = await as("owner", (scope) =>
      proposeKoalaLesson(db.prisma, scope, { text, origin: "person" }),
    );
    expect(nowhere).toMatchObject({ scope: "common", privacy: "client_data", derivationId: null });
    expect(nowhere.privacyReasons).toContain("nome-cliente");
    expect(
      (
        await as("owner", (scope) =>
          koalaConfirmLesson({ prisma: db.prisma }, scope, nowhere.id, {
            channel: "app",
            exam: lessonExam,
          }),
        )
      ).status,
    ).toBe("proposed");
    // From its practice, it is the practice's own.
    const own = await as("memberA", (scope) =>
      proposeKoalaLesson(db.prisma, scope, {
        text,
        origin: "person",
        practiceId: c.practices.officine,
        from: [{ kind: "fact", id: c.facts.preavviso.id }],
      }),
    );
    expect(own).toMatchObject({ scope: "practice", privacy: "client_data" });
    const active = await as("memberA", (scope) =>
      koalaConfirmLesson({ prisma: db.prisma }, scope, own.id, { channel: "chat" }),
    );
    expect(active.status).toBe("active");
    expect(
      await as("memberA", (scope) => koalaActiveLessons(db.prisma, scope, c.practices.officine)),
    ).toContain(text);
    expect(
      await as("owner", (scope) => koalaActiveLessons(db.prisma, scope, c.practices.panificio)),
    ).not.toContain(text);
    // Someone outside the practice does not see it at all.
    const outside = await as("otherGuest", (scope) => listKoalaLessons(db.prisma, scope));
    expect(outside.map((lesson) => lesson.id)).not.toContain(own.id);
    // Revoking what it came from takes it out, through the derivation table.
    await as("owner", (scope) =>
      revokeKoalaMemory(db.prisma, scope, {
        kind: "fact",
        id: c.facts.preavviso.id,
        reason: "Prova",
      }),
    );
    expect(
      await as("memberA", (scope) => koalaActiveLessons(db.prisma, scope, c.practices.officine)),
    ).not.toContain(text);
  }, 120_000);

  it("revoking a lesson takes it out of every answer; the row stays, marked", async () => {
    const [common] = (await as("owner", (scope) => listKoalaLessons(db.prisma, scope))).filter(
      (lesson) => lesson.status === "active" && lesson.scope === "common",
    );
    await as("owner", (scope) => revokeKoalaLesson(db.prisma, scope, common!.id, "Non serve più"));
    expect(await as("owner", (scope) => koalaActiveLessons(db.prisma, scope, null))).toEqual([]);
    const [row] = await runAsSystem(
      "test read",
      () =>
        db.prisma.$queryRaw<
          Array<{ status: string }>
        >`SELECT status FROM koala_lessons WHERE id = ${common!.id}`,
    );
    expect(row!.status).toBe("revoked");
  });
});
