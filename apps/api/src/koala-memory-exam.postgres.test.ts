import { randomBytes, randomUUID } from "node:crypto";
import { mkdtemp, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { KoalaEvidenceCitation, KoalaRetrievalDeps } from "@rakazo/adapters";
import {
  KOALA_EVIDENCE_ANSWER_PURPOSE,
  KOALA_FAKE_FINGERPRINT_MODEL,
  KOALA_REREAD_PURPOSE,
  KoalaModelGateway,
  koalaAnswerFromEvidence,
  koalaAuditStore,
  koalaFakeFingerprintModel,
  koalaMeaningSearch,
  koalaPracticeEvidence,
  koalaUnclassifiedRule,
} from "@rakazo/adapters";
import type { KoalaExamLogRecord, KoalaExamQuestion, KoalaExamResult } from "@rakazo/core";
import { rescoreKoalaExamLog, scoreKoalaExam } from "@rakazo/core";
import { createDb, LocalKeyProvider } from "@rakazo/db";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { KoalaCase } from "./koala-memory-case.test-support.js";
import {
  koalaCaseModel,
  koalaCasePeople,
  seedKoalaCase,
} from "./koala-memory-case.test-support.js";

/**
 * Koala fork, memoria fase 3 blocco D: the measure. The 30 invented questions of the extended
 * case go through the whole chain in five ways; a checker written in code scores them and says
 * why for each one. Everything is logged, so a failed question is reread without new model
 * calls. The fake models prove the mechanism: these numbers do not decide anything.
 */
const FAKE = "koala-finto";
const endpoint = "http://127.0.0.1:9/v1";
const exam = JSON.parse(
  await readFile(
    new URL("../../../docs/koala/memoria/esame/domande-fase-3.json", import.meta.url),
    "utf8",
  ),
) as { domande: KoalaExamQuestion[] };
const MODES = [
  { name: "parole", reread: false, meaning: false, sealed: false },
  { name: "parole + rilettura", reread: true, meaning: false, sealed: false },
  { name: "parole, memoria cifrata", reread: false, meaning: false, sealed: true },
  { name: "doppia (impronta finta)", reread: false, meaning: true, sealed: false },
  { name: "doppia (impronta finta) + rilettura", reread: true, meaning: true, sealed: false },
] as const;

describe.skipIf(process.env.VERIFY_DATABASE !== "1")("Koala memory exam, fase 3 measure", () => {
  const dbs: Record<"plain" | "sealed", ReturnType<typeof createDb> | undefined> = {
    plain: undefined,
    sealed: undefined,
  };
  const cases: Record<"plain" | "sealed", KoalaCase | undefined> = {
    plain: undefined,
    sealed: undefined,
  };
  const saved = {
    models: process.env.RAKAZO_LOCAL_MODELS,
    url: process.env.RAKAZO_LOCAL_MODELS_URL,
  };
  const log: KoalaExamLogRecord[] = [];
  const results = new Map<string, KoalaExamResult>();
  let out: string;

  beforeAll(async () => {
    process.env.RAKAZO_LOCAL_MODELS = `${FAKE},${KOALA_FAKE_FINGERPRINT_MODEL}`;
    process.env.RAKAZO_LOCAL_MODELS_URL = endpoint;
    out = process.env.KOALA_EXAM_OUT || (await mkdtemp(join(tmpdir(), "koala-esame-")));
    dbs.plain = createDb(process.env.DATABASE_URL!, { encryptContent: false });
    dbs.sealed = createDb(process.env.DATABASE_URL!, {
      keyProvider: new LocalKeyProvider([
        { id: `invented-exam-${randomUUID()}`, key: randomBytes(32) },
      ]),
      encryptContent: true,
    });
    const label = `esame-${randomUUID().slice(0, 8)}`;
    cases.plain = await seedKoalaCase(dbs.plain.prisma, label);
    cases.sealed = await seedKoalaCase(dbs.sealed.prisma, `${label}-cifrato`);
  }, 120_000);
  afterAll(async () => {
    process.env.RAKAZO_LOCAL_MODELS = saved.models;
    process.env.RAKAZO_LOCAL_MODELS_URL = saved.url;
    await dbs.plain?.pool.end();
    await dbs.sealed?.pool.end();
  });

  it("runs the 30 questions through the chain in five ways and logs every step", async () => {
    for (const mode of MODES) {
      const db = (mode.sealed ? dbs.sealed : dbs.plain)!;
      const c = (mode.sealed ? cases.sealed : cases.plain)!;
      const ref = (citation: KoalaEvidenceCitation) => ({
        source: c.sourceKeys.get(citation.sourceId) ?? citation.sourceId,
        version: citation.version,
        locator: citation.locator,
      });
      const practices: Record<string, string> = c.practices;
      for (const question of exam.domande) {
        const calls: Array<{ user: string; reply: string }> = [];
        const deps: KoalaRetrievalDeps = {
          prisma: db.prisma,
          gateway: new KoalaModelGateway(koalaAuditStore(db.prisma), koalaUnclassifiedRule),
          model: koalaCaseModel(endpoint, FAKE, calls),
          meaning: mode.meaning
            ? koalaMeaningSearch(koalaFakeFingerprintModel(endpoint), { measurement: true })
            : null,
        };
        const started = performance.now();
        const { pack, answer } = await koalaCasePeople(c.company)("memberA", async (scope) => {
          const evidence = await koalaPracticeEvidence(deps, scope, {
            practiceId: practices[question.practice]!,
            question: question.question,
            knownAt: question.knownAt === "prima-della-correzione" ? c.beforeCorrection : undefined,
            reread: mode.reread,
          });
          return { pack: evidence, answer: await koalaAnswerFromEvidence(deps, scope, evidence) };
        });
        log.push({
          mode: mode.name,
          questionId: question.id,
          question: question.question,
          knownAt: pack.knownAt,
          answer: answer.answer,
          citations: answer.citations.map(ref),
          trajectory: {
            searched: pack.trajectory.searched,
            modelCalls: pack.trajectory.modelCalls + answer.modelCalls,
            ms: Math.round(performance.now() - started),
          },
          evidence: {
            citations: pack.citations.map(ref),
            excluded: pack.excluded.map(({ label, reason }) => ({ label, reason })),
          },
          calls: calls.map((call) => {
            const task = (JSON.parse(call.user) as { task: string }).task;
            return {
              purpose: task === "reread" ? KOALA_REREAD_PURPOSE : KOALA_EVIDENCE_ANSWER_PURPOSE,
              prompt: call.user,
              reply: call.reply,
            };
          }),
        });
      }
      const mine = log.filter((record) => record.mode === mode.name);
      const result = scoreKoalaExam(
        exam.domande,
        mine.map(({ questionId, answer, citations, trajectory }) => ({
          questionId,
          answer,
          citations,
          trajectory,
        })),
      );
      results.set(mode.name, result);
      expect(result.answered).toBe(exam.domande.length);
      expect(mine.every((record) => record.trajectory.searched)).toBe(true);
    }
    await writeFile(
      join(out, "registro.jsonl"),
      `${log.map((record) => JSON.stringify(record)).join("\n")}\n`,
    );
    const summary = Object.fromEntries(
      [...results].map(([name, result]) => [
        name,
        {
          domande: result.total,
          corrette: result.correct,
          successo: result.successRate,
          precisioneCitazioni: result.citationPrecision,
          erroriGravi: result.seriousErrors.length,
          erroriGraviPerTipo: result.seriousErrors.reduce<Record<string, number>>(
            (count, error) => {
              count[error.kind] = (count[error.kind] ?? 0) + 1;
              return count;
            },
            {},
          ),
          tenuteDaParte: result.holdout,
          msPerDomanda: result.averages?.ms ?? null,
          chiamatePerDomanda: result.averages?.modelCalls ?? null,
          fallite: result.perQuestion.filter((row) => !row.correct),
          gravi: result.seriousErrors,
        },
      ]),
    );
    await writeFile(join(out, "misura.json"), `${JSON.stringify(summary, null, 2)}\n`);
  }, 600_000);

  it("scores every way again from the log alone, with the same verdict", () => {
    for (const mode of MODES) {
      const again = rescoreKoalaExamLog(exam.domande, log, mode.name);
      const live = results.get(mode.name)!;
      expect(again.perQuestion).toEqual(live.perQuestion);
      expect(again.seriousErrors).toEqual(live.seriousErrors);
      expect(again.citationPrecision).toBe(live.citationPrecision);
    }
  });

  it("makes no serious error in any way: no old fact as current, no other client, no silent conflict", () => {
    for (const [name, result] of results)
      expect({ name, serious: result.seriousErrors }).toEqual({ name, serious: [] });
  });

  it("finds the same answers with the memory sealed as in plaintext", () => {
    // The same verdict and the same reasons; the order of equal-score citations may differ.
    const verdicts = (name: string) =>
      results.get(name)!.perQuestion.map((row) => ({ ...row, reasons: [...row.reasons].sort() }));
    expect(verdicts("parole, memoria cifrata")).toEqual(verdicts("parole"));
  });
});
