import type { MeasureBlindDraft } from "./cieche.js";
import { CIECHE2_DIVERSE, CIECHE2_SENZA, CIECHE2_TEMPO } from "./cieche-2-domande.js";

/**
 * Koala fork, misura della memoria (23/11/2026): the second set of blind questions, for the
 * written answer with its check. Another agent wrote them, seeing only the invented case and
 * the existing questions, never the product's code or any result (cieche-2-domande.ts: what
 * the coordinator delivered, copied after the commit of the version they measure, ea73db9e0,
 * identical byte for byte). They are asked once: they are the proof. Nothing is aligned here:
 * the questions without an answer already name «non ne abbiamo parlato».
 */
export const CIECHE_2: readonly MeasureBlindDraft[] = [
  ...CIECHE2_DIVERSE.map((draft) => ({ ...draft, type: "diversa" as const })),
  ...CIECHE2_SENZA.map((draft) => ({ ...draft, type: "senza" as const })),
  ...CIECHE2_TEMPO.map((draft) => ({ ...draft, type: "tempo" as const })),
];
