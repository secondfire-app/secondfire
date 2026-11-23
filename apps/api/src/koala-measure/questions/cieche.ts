import type { MeasureQuestionDraft } from "./types.js";

/**
 * Koala fork, misura della memoria (23/11/2026): the blind questions. Written by another agent
 * that saw only the invented case and the existing questions, never the product's code or any
 * result. They are copied here unchanged, after the commit of the version they measure, and
 * asked once: they are the proof, the other runs are checks that the corrections work.
 * Empty until they arrive.
 */
export type MeasureBlindDraft = MeasureQuestionDraft & { type: "diversa" | "senza" | "tempo" };

export const CIECHE: readonly MeasureBlindDraft[] = [];
