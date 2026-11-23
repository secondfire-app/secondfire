import type { MeasureBlindDraft } from "./cieche.js";

/**
 * Koala fork, misura della memoria (23/11/2026): the second set of blind questions, for the
 * written answer with its check. Another agent writes them, seeing only the invented case and
 * the existing questions, never the product's code or any result. They arrive after the commit
 * of the version they measure; until then this list is empty, and nobody on this side has read
 * them. They are asked once: they are the proof.
 */
export const CIECHE_2: readonly MeasureBlindDraft[] = [];
