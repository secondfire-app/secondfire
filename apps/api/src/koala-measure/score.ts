import type { KoalaExamLogRecord, KoalaExamPassageRef } from "@rakazo/core";
import type { MeasureQuestion, MeasureQuestionType } from "./questions/index.js";
import { MEASURE_QUESTION_TYPES } from "./questions/index.js";

/**
 * Koala fork, misura della memoria: the count, written in code like the exam's. Same log, same
 * numbers: a line of `registro.jsonl` is an exam log line (`KoalaExamLogRecord`) with what a
 * search adds (how sure the arm was, the question's type, whether it was kept apart).
 */
export type MeasureRecord = KoalaExamLogRecord & {
  type: MeasureQuestionType;
  holdout: boolean;
  /** The arm's own measure of how strong its best place is. */
  confidence: number;
};

const same = (a: KoalaExamPassageRef, b: KoalaExamPassageRef) =>
  a.source === b.source && a.version === b.version && a.locator === b.locator;

/** The 1-based position of the first place that is one of `wanted`, or null. */
export function measureFirstRank(
  found: readonly KoalaExamPassageRef[],
  wanted: readonly KoalaExamPassageRef[],
): number | null {
  const index = found.findIndex((ref) => wanted.some((expected) => same(expected, ref)));
  return index < 0 ? null : index + 1;
}

export type MeasureTypeScore = {
  questions: number;
  /** The right source at the first place, in the first 5, in the first 20: shares of the questions. */
  first: number;
  top5: number;
  top20: number;
  /** Questions where a place that says an older value came before any right one. */
  supersededFirst: number;
  /** Questions the arm answered «non ne abbiamo parlato» to, although an answer exists. */
  wronglySilent: number;
};
export type MeasureScore = {
  byType: Record<Exclude<MeasureQuestionType, "senza">, MeasureTypeScore>;
  all: MeasureTypeScore;
  /** «Senza risposta»: how many, and the share the arm rightly said nothing to. */
  unanswerable: { questions: number; silent: number };
  ms: { median: number; p95: number };
  modelCallsPerQuestion: number;
};

const share = (count: number, total: number) => (total ? count / total : 0);
function percentile(values: readonly number[], fraction: number) {
  if (!values.length) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.min(sorted.length - 1, Math.ceil(fraction * sorted.length) - 1)]!;
}

/**
 * Whether the arm says «non ne abbiamo parlato»: nothing came back, or its best place is
 * weaker than the threshold. Arms without a score have threshold 0: silent only when empty.
 */
export const measureSilent = (record: MeasureRecord, threshold: number) =>
  record.evidence.citations.length === 0 || record.confidence < threshold;

function typeScore(
  questions: readonly MeasureQuestion[],
  records: ReadonlyMap<string, MeasureRecord>,
  threshold: number,
): MeasureTypeScore {
  let first = 0;
  let top5 = 0;
  let top20 = 0;
  let supersededFirst = 0;
  let wronglySilent = 0;
  for (const question of questions) {
    const record = records.get(question.id);
    if (!record) continue;
    const found = record.evidence.citations;
    const rank = measureFirstRank(found, question.expected.citations);
    if (rank === 1) first++;
    if (rank !== null && rank <= 5) top5++;
    if (rank !== null && rank <= 20) top20++;
    const old = measureFirstRank(found, question.expected.superseded);
    if (old !== null && old <= 5 && (rank === null || old < rank)) supersededFirst++;
    if (measureSilent(record, threshold)) wronglySilent++;
  }
  const total = questions.length;
  return {
    questions: total,
    first: share(first, total),
    top5: share(top5, total),
    top20: share(top20, total),
    supersededFirst,
    wronglySilent: share(wronglySilent, total),
  };
}

/** The numbers of one arm over a set of questions (all, the kept-apart ones, or the others). */
export function scoreMeasure(
  questions: readonly MeasureQuestion[],
  records: readonly MeasureRecord[],
  threshold: number,
): MeasureScore {
  const byId = new Map(records.map((record) => [record.questionId, record]));
  const answerable = questions.filter((question) => question.type !== "senza");
  const unanswerable = questions.filter((question) => question.type === "senza");
  const times = questions.flatMap((question) => {
    const record = byId.get(question.id);
    return record ? [record.trajectory.ms] : [];
  });
  const calls = questions.reduce(
    (sum, question) => sum + (byId.get(question.id)?.trajectory.modelCalls ?? 0),
    0,
  );
  return {
    byType: Object.fromEntries(
      MEASURE_QUESTION_TYPES.filter((type) => type !== "senza").map((type) => [
        type,
        typeScore(
          answerable.filter((question) => question.type === type),
          byId,
          threshold,
        ),
      ]),
    ) as MeasureScore["byType"],
    all: typeScore(answerable, byId, threshold),
    unanswerable: {
      questions: unanswerable.length,
      silent: share(
        unanswerable.filter((question) => {
          const record = byId.get(question.id);
          return record ? measureSilent(record, threshold) : false;
        }).length,
        unanswerable.length,
      ),
    },
    ms: { median: percentile(times, 0.5), p95: percentile(times, 0.95) },
    modelCallsPerQuestion: share(calls, questions.length),
  };
}

/**
 * The threshold under which an arm says «non ne abbiamo parlato», chosen only on the questions
 * that are not kept apart: the value that best separates the questions without an answer from
 * the others (the mean of «rightly silent» and «rightly not silent»). Ties take the lowest.
 */
export function measureThreshold(
  questions: readonly MeasureQuestion[],
  records: readonly MeasureRecord[],
): number {
  const open = questions.filter((question) => !question.holdout);
  const byId = new Map(records.map((record) => [record.questionId, record]));
  const rows = open.flatMap((question) => {
    const record = byId.get(question.id);
    return record ? [{ silentIsRight: question.type === "senza", record }] : [];
  });
  const none = rows.filter((row) => row.silentIsRight);
  const some = rows.filter((row) => !row.silentIsRight);
  const candidates = [0, ...new Set(rows.map((row) => row.record.confidence))].sort(
    (a, b) => a - b,
  );
  let best = { threshold: 0, value: -1 };
  for (const candidate of candidates) {
    // Just above the candidate: a record with exactly this confidence becomes silent.
    const threshold = candidate === 0 ? 0 : candidate + Number.EPSILON * Math.max(1, candidate) * 4;
    const value =
      (share(none.filter((row) => measureSilent(row.record, threshold)).length, none.length) +
        share(some.filter((row) => !measureSilent(row.record, threshold)).length, some.length)) /
      2;
    if (value > best.value) best = { threshold, value };
  }
  return best.threshold;
}
