import type { Row } from "./practice-rows-contract.js";
import { DRAFT_ROWS, SIGNED_ROWS } from "./practice-rows-contract.js";
import { OTHER_ROWS } from "./practice-rows-other.js";
import { PRACTICE_SOURCES } from "./practice-sources.js";
import type { MeasureFact, MeasurePractice } from "./types.js";

/**
 * The practice: the 2027 frame contract for brass bars with the main supplier. A draft and a
 * signed version, the quality schedule, the surcharges, the letter that raised the price, the
 * minutes of the meeting and the competitor's offer. Eighty facts read from them: ten were
 * corrected when the signed version replaced the draft, one is an agent's proposal that
 * disagrees with a confirmed fact. Invented.
 */
const fact = ([label, subject, statement, value, source, version, start, replaces]: Row) =>
  ({ label, subject, statement, value, from: [source, version, start], replaces }) as MeasureFact;

const FACTS: readonly MeasureFact[] = [
  ...DRAFT_ROWS.map(fact),
  ...SIGNED_ROWS.map(fact),
  ...OTHER_ROWS.map(fact),
  // An agent read the minutes and proposed a wider tolerance; nobody confirmed it. The
  // confirmed fact of the quality schedule says 0,05: an open conflict.
  {
    label: "f-tolleranza-proposta",
    subject: "capitolato.tolleranza-diametro",
    statement: "Sul diametro 28 la tolleranza garantita è di più o meno 0,08 millimetri.",
    value: "0,08 millimetri",
    from: ["verbale-incontro", 1, "Albertini dichiara"],
    proposedOnly: true,
  },
];

export const PRACTICE: MeasurePractice = {
  key: "contratto-barre-2027",
  client: "Metalli Brennero S.p.A.",
  title: "Contratto quadro barre 2027",
  sources: PRACTICE_SOURCES,
  facts: FACTS,
  episodes: [
    {
      label: "e-lettera-ricevuta",
      day: "2026-09-24",
      text: "Ricevuta la lettera di aumento di Metalli Brennero: da 6,80 a 7,35 dal 1° ottobre.",
    },
    {
      label: "e-ordine-anticipato",
      day: "2026-09-29",
      text: "Fatto un ordine anticipato di 8 tonnellate al prezzo vecchio, prima dell'aumento.",
    },
    {
      label: "e-offerta-camuna",
      day: "2026-10-12",
      text: "Arrivata l'offerta di Trafilerie Camuna, chiesta per avere un'alternativa.",
    },
    {
      label: "e-prova-campione",
      day: "2026-10-23",
      text: "Provato il campione di Trafilerie Camuna: composizione nei limiti, barre un po' storte.",
    },
    {
      label: "e-bozza-ricevuta",
      day: "2026-10-20",
      text: "Brennero manda la prima bozza del contratto quadro, con il prezzo a 7,20 e il foro a Bolzano.",
    },
    {
      label: "e-incontro",
      day: "2026-10-27",
      text: "Incontro da noi con Conforti e Albertini: si chiude a 7,10 con l'impegno sui volumi.",
    },
    {
      label: "e-firma",
      day: "2026-10-30",
      text: "Firmato il contratto quadro. Il foro è Brescia, come chiedevamo noi.",
    },
    {
      label: "e-prima-consegna",
      day: "2026-11-09",
      text: "Prima consegna al prezzo nuovo: 4 tonnellate di barre da 22, arrivate in sette giorni lavorativi.",
    },
  ],
};
