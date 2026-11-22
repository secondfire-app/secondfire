import type { KoalaExamPassageRef } from "@rakazo/core";

/**
 * Koala fork, misura della memoria: the 150 questions, written as the owner would from his
 * phone. Each names the places that answer it by the labels of the case, and the words a
 * right answer contains. They were written, with their sources, before any search ran.
 */
export const MEASURE_QUESTION_TYPES = ["esatta", "diversa", "vaga", "tempo", "senza"] as const;
export type MeasureQuestionType = (typeof MEASURE_QUESTION_TYPES)[number];

export type MeasureQuestionDraft = {
  id: string;
  question: string;
  /** Labels of the places that answer it: finding any one of them is finding the source. */
  sources: readonly string[];
  answerIncludes: readonly string[];
  /** Labels of places that say an older value: returned before a right one, a mistake. */
  superseded: readonly string[];
};

export function q(
  id: string,
  question: string,
  sources: readonly string[],
  answerIncludes: readonly string[],
  superseded: readonly string[] = [],
): MeasureQuestionDraft {
  return { id, question, sources, answerIncludes, superseded };
}

export type MeasureQuestion = {
  id: string;
  type: MeasureQuestionType;
  question: string;
  /** Kept apart: nothing is tuned on it, it runs only at the end. */
  holdout: boolean;
  expected: {
    answerIncludes: readonly string[];
    /** Empty when the right answer is «non ne abbiamo parlato». */
    citations: KoalaExamPassageRef[];
    superseded: KoalaExamPassageRef[];
  };
  /** The labels as written, for the report. */
  labels: { sources: readonly string[]; superseded: readonly string[] };
};
