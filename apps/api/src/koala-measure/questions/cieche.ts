import { CIECHE_DIVERSE, CIECHE_SENZA, CIECHE_TEMPO } from "./cieche-domande.js";
import type { MeasureQuestionDraft } from "./types.js";

/**
 * Koala fork, misura della memoria (23/11/2026): the blind questions. Written by another agent
 * that saw only the invented case and the existing questions, never the product's code or any
 * result (cieche-domande.ts: what the coordinator delivered, copied after the commit of the
 * version they measure, a40312fe6; only the project's formatter touched it, and the three lists
 * were compared with the delivered file: identical). They are asked once: they are the proof,
 * the other runs are checks that the corrections work.
 *
 * One alignment, asked by the coordinator: a question without an answer comes with no expected
 * words, while the other questions of this bench name «non ne abbiamo parlato». It changes no
 * count of the rule: whether the agent is silent is read from the sources it cites.
 */
export type MeasureBlindDraft = MeasureQuestionDraft & { type: "diversa" | "senza" | "tempo" };

const NOT_FOUND = ["non ne abbiamo parlato"] as const;

export const CIECHE: readonly MeasureBlindDraft[] = [
  ...CIECHE_DIVERSE.map((draft) => ({ ...draft, type: "diversa" as const })),
  ...CIECHE_SENZA.map((draft) => ({
    ...draft,
    type: "senza" as const,
    answerIncludes: draft.answerIncludes.length ? draft.answerIncludes : NOT_FOUND,
  })),
  ...CIECHE_TEMPO.map((draft) => ({ ...draft, type: "tempo" as const })),
];
