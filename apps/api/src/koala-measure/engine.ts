import type { MeasureQuestion } from "./questions/index.js";
import type { MeasureRecord, MeasureScore } from "./score.js";
import { measureFirstRank, measureSilent, measureThreshold, scoreMeasure } from "./score.js";
import type { MeasureSearch } from "./search.js";

/**
 * Koala fork, misura della memoria: the engine. For every question it calls an arm, takes the
 * time, and writes down the places the arm returned, in order. The count comes after, from the
 * log alone.
 */
export type MeasureArm = {
  name: string;
  /** Arms of one group are also counted together, as «the person looks in the right box». */
  group?: string;
  /** False: the numbers prove the arm runs and decide nothing (fake fingerprint, scripted agent). */
  counts: boolean;
  /**
   * «vuoto»: the arm has no score of its own, so it says «non ne abbiamo parlato» only when
   * nothing comes back (today's searches). Otherwise a threshold is chosen on its score.
   */
  silence?: "vuoto";
  search: MeasureSearch;
};

export async function runMeasureArm(
  arm: MeasureArm,
  questions: readonly MeasureQuestion[],
  options: { mode?: string; ask?: (question: MeasureQuestion) => string } = {},
): Promise<MeasureRecord[]> {
  const records: MeasureRecord[] = [];
  for (const question of questions) {
    const asked = options.ask?.(question) ?? question.question;
    const started = performance.now();
    const answer = await arm.search(asked);
    const ms = performance.now() - started;
    const places = answer.hits.map((hit) => hit.ref);
    records.push({
      mode: options.mode ?? arm.name,
      questionId: question.id,
      question: asked,
      knownAt: null,
      // A search gives places, not a sentence: the answer is the model's work, in part 2.
      answer: "",
      citations: places.slice(0, 5),
      trajectory: { searched: true, modelCalls: answer.modelCalls, ms: Math.round(ms * 100) / 100 },
      evidence: { citations: places, excluded: [] },
      calls: [],
      type: question.type,
      holdout: question.holdout,
      confidence: answer.confidence,
    });
  }
  return records;
}

/**
 * A question as someone in a hurry types it: in the first long word two letters change place,
 * the second long word loses its last two letters. The rule is fixed, so the same questions
 * always get the same mistakes; the expected sources do not change.
 */
export function measureTypo(question: string): string {
  let seen = 0;
  return question.replace(/\p{L}{7,}/gu, (word) => {
    seen++;
    if (seen === 1) return `${word.slice(0, 2)}${word[3]}${word[2]}${word.slice(4)}`;
    if (seen === 2) return word.slice(0, -2);
    return word;
  });
}

/**
 * The arms of a group counted as one: for each question, the arm of the group that put a right
 * source highest. It is what a person gets who knows which box to search and tries them all:
 * an upper bound for «com'è oggi», not something the product does by itself.
 */
export function measureBestOfGroup(
  questions: readonly MeasureQuestion[],
  runs: ReadonlyArray<readonly MeasureRecord[]>,
  mode: string,
): MeasureRecord[] {
  const indexed = runs.map(
    (records) => new Map(records.map((record) => [record.questionId, record])),
  );
  return questions.flatMap((question) => {
    const candidates = indexed.flatMap((records) => {
      const record = records.get(question.id);
      return record ? [record] : [];
    });
    if (!candidates.length) return [];
    const rank = (record: MeasureRecord) =>
      measureFirstRank(record.evidence.citations, question.expected.citations) ??
      Number.POSITIVE_INFINITY;
    // Without an answer to find, any box that returns something breaks the silence.
    // Without a right source to choose by, a box that returns something comes first: the
    // person has something in front of her, so it is not a silence.
    const filled = (record: MeasureRecord) => (record.evidence.citations.length ? 0 : 1);
    const best = candidates.reduce((chosen, record) =>
      rank(record) < rank(chosen) ||
      (rank(record) === rank(chosen) && filled(record) < filled(chosen))
        ? record
        : chosen,
    );
    return [
      {
        ...best,
        mode,
        trajectory: {
          ...best.trajectory,
          ms: candidates.reduce((sum, record) => sum + record.trajectory.ms, 0),
        },
      },
    ];
  });
}

/** The chance that a question with an answer scores higher than one without (ties count half). */
export function measureSeparation(
  questions: readonly MeasureQuestion[],
  records: readonly MeasureRecord[],
): number | null {
  const byId = new Map(records.map((record) => [record.questionId, record.confidence]));
  const scores = (wanted: boolean) =>
    questions.flatMap((question) => {
      const score = byId.get(question.id);
      return (question.type !== "senza") === wanted && score !== undefined ? [score] : [];
    });
  const [some, none] = [scores(true), scores(false)];
  if (!some.length || !none.length) return null;
  let wins = 0;
  for (const high of some) for (const low of none) wins += high > low ? 1 : high === low ? 0.5 : 0;
  return wins / (some.length * none.length);
}

export type MeasureArmReport = {
  /** Whether the numbers count, or only prove that the arm runs. */
  conta: boolean;
  /** Under this strength of the best place the arm says «non ne abbiamo parlato». */
  soglia: number;
  /**
   * How well the arm's own score tells a question with an answer from one without, on the
   * open questions: the chance that a question with an answer has the higher score. 0.5 is a
   * coin, 1 is perfect. Null for an arm without a score.
   */
  separazione: number | null;
  /** The questions used to choose the threshold. */
  aperte: MeasureScore;
  /** The questions kept apart, when they were run. */
  tenuteFuori: MeasureScore | null;
};

export function measureArmReport(
  questions: readonly MeasureQuestion[],
  records: readonly MeasureRecord[],
  counts: boolean,
  silence?: "vuoto",
): MeasureArmReport {
  const threshold = silence === "vuoto" ? 0 : measureThreshold(questions, records);
  const ran = new Set(records.map((record) => record.questionId));
  const open = questions.filter((question) => !question.holdout && ran.has(question.id));
  const apart = questions.filter((question) => question.holdout && ran.has(question.id));
  return {
    conta: counts,
    soglia: threshold,
    separazione: silence === "vuoto" ? null : measureSeparation(open, records),
    aperte: scoreMeasure(open, records, threshold),
    tenuteFuori: apart.length ? scoreMeasure(apart, records, threshold) : null,
  };
}

/** Questions whose places, in order, differ between two runs of the same arm. */
export function measureDifferences(
  first: readonly MeasureRecord[],
  second: readonly MeasureRecord[],
): string[] {
  const other = new Map(second.map((record) => [record.questionId, record]));
  const key = (record: MeasureRecord) =>
    record.evidence.citations.map((ref) => `${ref.source}|${ref.version}|${ref.locator}`).join(" ");
  return first.flatMap((record) => {
    const twin = other.get(record.questionId);
    return twin && key(twin) === key(record) ? [] : [record.questionId];
  });
}

/** Which questions an arm rightly kept silent on: for the report's examples. */
export const measureSilentIds = (records: readonly MeasureRecord[], threshold: number) =>
  records.filter((record) => measureSilent(record, threshold)).map((record) => record.questionId);
