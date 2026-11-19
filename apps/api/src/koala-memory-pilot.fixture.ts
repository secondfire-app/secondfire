/**
 * Koala fork, memoria fase 2 blocco E: the invented pilot case. Every name, text and number is
 * invented. Jack and the owner will write the real case: replace this file and
 * docs/koala/memoria/esame/domande-esempio.json; the pilot test stays the same.
 */
export const KOALA_PILOT = {
  practices: {
    officine: {
      client: "Officine Inventate S.r.l.",
      title: "Contratto di manutenzione inventato 2026",
    },
    panificio: {
      client: "Panificio Immaginario",
      title: "Fornitura di farine inventata",
    },
  },
  /** Words that exist only in this case, to look for them where they must not be. */
  markers: {
    officine: "KOALAPILOTAOFFICINE7Q2",
    panificio: "KOALAPILOTAPANE3X",
  },
  contract: {
    title: "Contratto di manutenzione",
    /** First draft, a PDF of two pages, dated 15 January 2026. */
    first: {
      fileName: "contratto-KOALAPILOTAOFFICINE7Q2-v1.pdf",
      documentDate: "2026-01-15",
      pages: [
        [
          "Contratto inventato di manutenzione tra Officine Inventate S.r.l. e Studio Prova.",
          "Art. 1 - Durata: dodici mesi dalla firma.",
          "Art. 2 - Canone: 1.200 euro al mese.",
        ],
        [
          "Art. 3 - Preavviso di disdetta: sessanta giorni.",
          "Art. 4 - Foro competente: Tribunale di Città Inventata.",
          "Codice inventato: KOALAPILOTAOFFICINE7Q2.",
        ],
      ],
    },
    /** Second draft, a Word document dated 1 March 2026, that contradicts the first. */
    second: {
      fileName: "contratto-KOALAPILOTAOFFICINE7Q2-v2.docx",
      documentDate: "2026-03-01",
      paragraphs: [
        "Contratto inventato di manutenzione tra Officine Inventate S.r.l. e Studio Prova, seconda stesura.",
        "Art. 1 - Durata: ventiquattro mesi dalla firma.",
        "Art. 2 - Canone: 1.200 euro al mese.",
        "Art. 3 - Preavviso di disdetta: trenta giorni.",
        "Art. 4 - Foro competente: Tribunale di Città Inventata.",
        "Codice inventato: KOALAPILOTAOFFICINE7Q2.",
      ],
    },
  },
  /** What a person records and confirms from the first draft. */
  firstFacts: [
    {
      subject: "contratto.durata",
      statement: "La durata del contratto è di 12 mesi dalla firma.",
      value: "12 mesi",
      locator: "pagina 1, passaggio 2",
    },
    {
      subject: "contratto.canone",
      statement: "Il canone è di 1.200 euro al mese.",
      value: "1.200 euro al mese",
      locator: "pagina 1, passaggio 3",
    },
    {
      subject: "contratto.preavviso",
      statement: "Il preavviso di disdetta è di 60 giorni.",
      value: "60 giorni",
      locator: "pagina 2, passaggio 1",
    },
    {
      subject: "contratto.foro",
      statement: "Il foro competente è il Tribunale di Città Inventata.",
      value: "Tribunale di Città Inventata",
      locator: "pagina 2, passaggio 2",
    },
  ],
  validFrom: "2026-02-01T00:00:00.000Z",
  /** The person's corrections after the agent's comparison. */
  corrections: [
    {
      subject: "contratto.durata",
      statement: "La durata valida è di 24 mesi dalla firma, dalla seconda stesura.",
      value: "24 mesi",
      locator: "paragrafo 2",
      validFrom: "2026-03-01T00:00:00.000Z",
    },
    {
      subject: "contratto.preavviso",
      statement: "Il preavviso di disdetta valido è di 30 giorni, dalla seconda stesura.",
      value: "30 giorni",
      locator: "paragrafo 4",
      validFrom: "2026-03-01T00:00:00.000Z",
    },
  ],
  /** The other client's own source, which nobody of the first practice may see. */
  otherSource: {
    fileName: "ordine-KOALAPILOTAPANE3X.txt",
    text: "Ordine inventato KOALAPILOTAPANE3X.\n\nFornitore inventato di farine: Mulino Fantasia.",
  },
  /** Labels of the invented contract's articles, as the fake model reads them. */
  subjects: {
    Durata: "contratto.durata",
    Canone: "contratto.canone",
    "Preavviso di disdetta": "contratto.preavviso",
    "Foro competente": "contratto.foro",
  } as Record<string, string>,
} as const;
