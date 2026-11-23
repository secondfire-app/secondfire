import { describe, expect, it } from "vitest";
import type { KoalaCleaningPrompt } from "./cleaning.js";
import {
  koalaCleanDocument,
  koalaCleaningDated,
  koalaCleaningEntries,
  koalaCleaningShortened,
} from "./cleaning.js";

const at = (day: number, hour = 10) =>
  `2026-11-${String(day).padStart(2, "0")}T${String(hour).padStart(2, "0")}:00:00.000Z`;

/** A history where each line was added by one save, in order, on the given day. */
function history(title: string, lines: Array<[day: number, text: string, hour?: number]>) {
  let content = `${title}\n\n`;
  const revisions = [{ content, createdAt: at(1) }];
  for (const [day, text, hour] of lines) {
    content += `${text}\n`;
    revisions.push({ content, createdAt: at(day, hour) });
  }
  return { content, revisions, updatedAt: at(lines.at(-1)?.[0] ?? 1) };
}

/** A scripted model: answers by task, and records what it was asked. */
function scripted(answers: { shorten?: unknown; tidy?: unknown }) {
  const prompts: KoalaCleaningPrompt[] = [];
  return {
    prompts,
    complete: async (prompt: KoalaCleaningPrompt) => {
      prompts.push(prompt);
      const task = (JSON.parse(prompt.user) as { task: "shorten" | "tidy" }).task;
      return JSON.stringify(answers[task] ?? { remove: [], review: [], notes: [] });
    },
  };
}

describe("memory cleaning: entries", () => {
  it("reads plain lines and bullets, never structure, and dates each from its first save", () => {
    const content = [
      "# Luca",
      "",
      "Il cliente Bianchi paga a 30 giorni.",
      "- 2026-11-05: Il preventivo Rossi vale 4.200 euro.",
      "",
      "## Procedura",
      "1. Apri il gestionale.",
      "| campo | valore |",
      "```",
      "riga di codice",
      "```",
      "  riga rientrata",
      "> citazione",
      "21/11/2026: Scadenza IVA il 16 dicembre.",
    ].join("\n");
    const entries = koalaCleaningEntries(
      content,
      [
        { content: "# Luca\n\nIl cliente Bianchi paga a 30 giorni.\n", createdAt: at(3) },
        { content, createdAt: at(21) },
      ],
      at(21),
    );
    expect(entries.map((entry) => [entry.text, entry.section, entry.day, entry.dated])).toEqual([
      ["Il cliente Bianchi paga a 30 giorni.", "Luca", "2026-11-03", false],
      ["- 2026-11-05: Il preventivo Rossi vale 4.200 euro.", "Luca", "2026-11-05", true],
      ["21/11/2026: Scadenza IVA il 16 dicembre.", "Procedura", "2026-11-21", true],
    ]);
  });

  it("puts the day in front after the bullet and leaves a dated line alone", () => {
    expect(koalaCleaningDated("- Paga a 30 giorni.", "2026-11-03")).toBe(
      "- 2026-11-03: Paga a 30 giorni.",
    );
    expect(koalaCleaningDated("2026-11-05: Vale 4.200 euro.", "2026-11-09")).toBe(
      "2026-11-05: Vale 4.200 euro.",
    );
  });
});

describe("memory cleaning: one document", () => {
  it("without a model removes only identical lines, and keeps the first", async () => {
    const doc = history("# Luca", [
      [3, "Il cliente Bianchi paga a 30 giorni."],
      [4, "L'ufficio chiude alle 18."],
      [9, "- il cliente «Bianchi» paga a 30 giorni"],
    ]);
    const result = await koalaCleanDocument({ ...doc, today: "2026-11-23" });
    expect(result.removed).toEqual([
      {
        text: "- il cliente «Bianchi» paga a 30 giorni",
        reason: "duplicate",
        kept: "Il cliente Bianchi paga a 30 giorni.",
      },
    ]);
    expect(result.modelCalls).toBe(0);
    expect(result.content).toBe(
      "# Luca\n\n2026-11-03: Il cliente Bianchi paga a 30 giorni.\n2026-11-04: L'ufficio chiude alle 18.\n",
    );
  });

  it("removes a duplicate in other words and a value written later, with the trace", async () => {
    const doc = history("# Luca", [
      [3, "Il prezzo dell'ottone è 6,95 euro al chilo."],
      [4, "Bianchi paga a 30 giorni dalla fattura."],
      [10, "Per Bianchi il pagamento è a 30 giorni data fattura."],
      [19, "Il prezzo dell'ottone è 7,10 euro al chilo."],
    ]);
    const model = scripted({
      tidy: {
        remove: [
          { n: 3, keep: 2, reason: "duplicate" },
          { n: 1, keep: 4, reason: "superseded" },
        ],
        review: [],
      },
    });
    const result = await koalaCleanDocument({
      ...doc,
      today: "2026-11-23",
      complete: model.complete,
    });
    expect(result.removed).toEqual([
      {
        text: "Per Bianchi il pagamento è a 30 giorni data fattura.",
        reason: "duplicate",
        kept: "Bianchi paga a 30 giorni dalla fattura.",
      },
      {
        text: "Il prezzo dell'ottone è 6,95 euro al chilo.",
        reason: "superseded",
        kept: "Il prezzo dell'ottone è 7,10 euro al chilo.",
      },
    ]);
    expect(result.content).toBe(
      "# Luca\n\n2026-11-04: Bianchi paga a 30 giorni dalla fattura.\n2026-11-19: Il prezzo dell'ottone è 7,10 euro al chilo.\n",
    );
    expect(result.modelCalls).toBe(1);
    // The model sees the dates and never the document's path or another document.
    expect(JSON.parse(model.prompts[0]!.user).lines[0]).toEqual({
      n: 1,
      date: "2026-11-03",
      section: "Luca",
      text: "Il prezzo dell'ottone è 6,95 euro al chilo.",
    });
  });

  it("asks a person instead of removing when the code cannot check the removal", async () => {
    const doc = history("# Luca", [
      [3, "Lo sconto per Solari è del 5%."],
      [3, "Lo sconto per Solari è del 8%.", 10],
      [5, "Il prezzo dell'ottone è 7,10 euro al chilo."],
      [9, "Il prezzo dell'ottone è 6,95 euro al chilo."],
      [12, "Ottone a 6,90 al chilo."],
    ]);
    // Both Solari lines were saved in the same instant: no date says which holds.
    doc.revisions.splice(1, 1);
    const model = scripted({
      tidy: {
        remove: [
          { n: 1, keep: 2, reason: "superseded" },
          // The model wants the newer price gone: the kept line is older, so it is refused.
          { n: 4, keep: 3, reason: "superseded" },
          // «Duplicate» with another value is not a duplicate.
          { n: 5, keep: 4, reason: "duplicate" },
          { n: 9, keep: 1, reason: "duplicate" },
        ],
        // The model also asks about a pair the code already asks about: its words are used.
        review: [{ a: 4, b: 3, question: "Quale prezzo dell'ottone vale oggi?" }],
      },
    });
    const result = await koalaCleanDocument({
      ...doc,
      today: "2026-11-23",
      complete: model.complete,
    });
    expect(result.removed).toEqual([]);
    expect(result.content).toBe(doc.content);
    expect(result.review.map((item) => [item.first, item.second])).toEqual([
      ["Lo sconto per Solari è del 5%.", "Lo sconto per Solari è del 8%."],
      [
        "Il prezzo dell'ottone è 7,10 euro al chilo.",
        "Il prezzo dell'ottone è 6,95 euro al chilo.",
      ],
      ["Il prezzo dell'ottone è 6,95 euro al chilo.", "Ottone a 6,90 al chilo."],
    ]);
    expect(result.review.map((item) => item.question)).toEqual([
      "Questi due appunti dicono cose diverse: quale vale?",
      "Quale prezzo dell'ottone vale oggi?",
      "Questi due appunti sembrano lo stesso fatto con valori diversi: quale vale?",
    ]);
  });

  it("never removes across two sections, and follows a chain to the line that stays", async () => {
    const content = [
      "# Clienti",
      "",
      "## Rossi",
      "Paga a 30 giorni.",
      "Pagamento a 30 giorni.",
      "Il pagamento è a 30 giorni.",
      "",
      "## Bianchi",
      "Paga a 30 giorni.",
      "",
    ].join("\n");
    const model = scripted({
      tidy: {
        remove: [
          { n: 4, keep: 1, reason: "duplicate" },
          { n: 2, keep: 3, reason: "duplicate" },
          { n: 3, keep: 1, reason: "duplicate" },
        ],
        review: [],
      },
    });
    const result = await koalaCleanDocument({
      content,
      revisions: [{ content, createdAt: at(8) }],
      updatedAt: at(8),
      today: "2026-11-23",
      complete: model.complete,
    });
    expect(result.removed.map((item) => [item.text, item.kept])).toEqual([
      ["Pagamento a 30 giorni.", "Paga a 30 giorni."],
      ["Il pagamento è a 30 giorni.", "Paga a 30 giorni."],
    ]);
    expect(result.content).toBe(
      "# Clienti\n\n## Rossi\n2026-11-08: Paga a 30 giorni.\n\n## Bianchi\n2026-11-08: Paga a 30 giorni.\n",
    );
  });

  it("splits a paragraph into dated facts only when no number or name is lost", async () => {
    const paragraph =
      "Oggi ho parlato con Marta Carraro della fornitura: mi ha detto che la Trafilerie Camuna consegna le barre di ottone in 12 giorni lavorativi, che il prezzo concordato è 7,10 euro al chilo e che la fattura numero FT-2291 va pagata entro il 30/11/2026, come sempre e come già sapevamo da tempo.";
    const other =
      "Riunione lunga con Solari, tante parole e pochi fatti, ma alla fine abbiamo deciso che la spedizione parte in un colpo solo il 2 dicembre con Trasporti Gardesana e che il costo è di 480 euro, da confermare per iscritto entro venerdì.";
    const doc = history("# Luca", [
      [20, paragraph],
      [21, other],
    ]);
    const model = scripted({
      shorten: {
        notes: [
          {
            n: 1,
            lines: [
              "Trafilerie Camuna consegna le barre di ottone in 12 giorni lavorativi (Marta Carraro).",
              "Prezzo concordato dell'ottone: 7,10 euro al chilo.",
              "Fattura FT-2291 da pagare entro il 30/11/2026.",
            ],
          },
          // Loses the amount: refused, the paragraph stays as it was.
          {
            n: 2,
            lines: ["Spedizione Solari in un colpo solo il 2 dicembre con Trasporti Gardesana."],
          },
        ],
      },
    });
    const result = await koalaCleanDocument({
      ...doc,
      today: "2026-11-23",
      complete: model.complete,
    });
    expect(result.rewritten).toHaveLength(1);
    expect(result.removed).toEqual([]);
    expect(result.content).toBe(
      [
        "# Luca",
        "",
        "2026-11-20: Trafilerie Camuna consegna le barre di ottone in 12 giorni lavorativi (Marta Carraro).",
        "2026-11-20: Prezzo concordato dell'ottone: 7,10 euro al chilo.",
        "2026-11-20: Fattura FT-2291 da pagare entro il 30/11/2026.",
        `2026-11-21: ${other}`,
        "",
      ].join("\n"),
    );
    expect(result.modelCalls).toBe(2);
  });

  it("refuses a rewrite that adds a number, grows, or drops a link", () => {
    const note =
      "Il contratto con Lorenzon è in [[clienti/lorenzon]] e la persona da sentire è Paola, scrivendo a paola@lorenzon.example entro 3 giorni.";
    expect(
      koalaCleaningShortened(note, [
        "Contratto Lorenzon in [[clienti/lorenzon]]; sentire Paola a paola@lorenzon.example entro 3 giorni.",
      ]),
    ).toHaveLength(1);
    expect(
      koalaCleaningShortened(note, ["Contratto Lorenzon: sentire Paola entro 3 giorni."]),
    ).toBe(undefined);
    expect(
      koalaCleaningShortened(note, [
        "Contratto Lorenzon in [[clienti/lorenzon]]; Paola a paola@lorenzon.example entro 3 giorni, sconto 5%.",
      ]),
    ).toBe(undefined);
    expect(koalaCleaningShortened(note, [`${note} ${note}`])).toBe(undefined);
    expect(koalaCleaningShortened(note, [])).toBe(undefined);
  });

  it("stops at the budget and says the cleaning is incomplete, changing nothing by guess", async () => {
    const doc = history("# Luca", [
      [3, "Il prezzo dell'ottone è 6,95 euro al chilo."],
      [19, "Il prezzo dell'ottone è 7,10 euro al chilo."],
    ]);
    const model = scripted({ tidy: { remove: [{ n: 1, keep: 2, reason: "superseded" }] } });
    const refused = await koalaCleanDocument({
      ...doc,
      today: "2026-11-23",
      complete: model.complete,
      take: () => false,
    });
    expect(refused).toMatchObject({ content: doc.content, incomplete: true, modelCalls: 0 });
    const garbled = await koalaCleanDocument({
      ...doc,
      today: "2026-11-23",
      complete: async () => "non lo so",
    });
    expect(garbled).toMatchObject({ content: doc.content, incomplete: true, removed: [] });
    const failed = await koalaCleanDocument({
      ...doc,
      today: "2026-11-23",
      complete: async () => {
        throw new Error("rete");
      },
    });
    expect(failed).toMatchObject({ content: doc.content, incomplete: true });
  });

  // Found by the trial run in the test copy (23/11/2026): the model called a paragraph a
  // duplicate of a short line that held only its first fact, and two facts went with it.
  it("never removes a paragraph, nor a line that says more than the other", async () => {
    const paragraph =
      "Oggi Dario mi ha chiamato dopo la riunione con la direzione e mi ha ripetuto che Metalli Brennero chiude per ferie dal 7 al 23 agosto e che gli ordini estivi vanno fatti entro il 20 luglio; poi ha aggiunto che la Cartotecnica Pieve consegna solo il martedì e che la referente nuova è Ornella Bassi.";
    const doc = history("# Acquisti", [
      [
        3,
        "Metalli Brennero chiude per ferie dal 7 al 23 agosto: ordini estivi entro il 20 luglio.",
      ],
      [5, paragraph],
      [7, "La Cartotecnica Pieve consegna il martedì."],
      [9, "Consegne di Pieve il martedì, referente Ornella Bassi."],
      [11, "Le scatole arrivano il martedì."],
      [12, "Il martedì arrivano le scatole, sempre al mattino presto, e vanno contate subito."],
    ]);
    const replies: Array<[string, string]> = [];
    const model = scripted({
      // The rewrite drops who is the new contact: refused, the paragraph stays whole.
      shorten: { notes: [{ n: 2, lines: ["Metalli Brennero chiude dal 7 al 23 agosto."] }] },
      tidy: {
        remove: [
          { n: 2, keep: 1, reason: "duplicate" },
          { n: 2, keep: 1, reason: "superseded" },
          { n: 4, keep: 3, reason: "duplicate" },
          { n: 6, keep: 5, reason: "duplicate" },
        ],
        review: [],
      },
    });
    const result = await koalaCleanDocument({
      ...doc,
      today: "2026-11-23",
      complete: model.complete,
      onReply: (step, reply) => replies.push([step, reply]),
    });
    // A paragraph is shortened or left: never removed. A name only the removed line has, or a
    // line twice as long as the one that stays, is a detail that would be lost. Where all of the
    // shorter line is in the longer one, the shorter is the duplicate and the longer stays.
    expect(result.removed.map((item) => [item.text, item.kept])).toEqual([
      [doc.content.split("\n")[2], paragraph],
      [
        "Le scatole arrivano il martedì.",
        "Il martedì arrivano le scatole, sempre al mattino presto, e vanno contate subito.",
      ],
    ]);
    expect(result.review).toEqual([]);
    expect(result.rewritten).toEqual([]);
    expect(result.content.split("\n").slice(2, -1)).toEqual([
      `2026-11-05: ${paragraph}`,
      "2026-11-07: La Cartotecnica Pieve consegna il martedì.",
      "2026-11-09: Consegne di Pieve il martedì, referente Ornella Bassi.",
      "2026-11-12: Il martedì arrivano le scatole, sempre al mattino presto, e vanno contate subito.",
    ]);
    expect(replies.map(([step]) => step)).toEqual(["shorten", "tidy"]);
  });

  // Found reading the removals of the second full run in the test copy (23/11/2026): the older
  // line also said why the date mattered, and that went with the old date.
  it("asks instead of removing an older value whose line says more than the newer one", async () => {
    const doc = history("# Sito", [
      [
        2,
        "Elena ha deciso che il sito deve essere pronto per la Fiera di Milano; consegna il 1° marzo 2027.",
      ],
      [4, "Davide Corti ha comunicato che la consegna slitta dal 1° marzo al 15 marzo 2027."],
      [6, "Fido di cassa 150.000 euro."],
      [8, "Fido di cassa 200.000 euro dal 1° novembre."],
      [10, "Utensileria Bresciana: buono dell'1% sopra 15.000 euro l'anno."],
      [12, "Utensileria Bresciana: buono del 2% sopra 15.000 euro l'anno."],
    ]);
    const model = scripted({
      tidy: {
        remove: [
          { n: 1, keep: 2, reason: "superseded" },
          { n: 3, keep: 4, reason: "superseded" },
          { n: 5, keep: 6, reason: "superseded" },
        ],
        review: [],
      },
    });
    const result = await koalaCleanDocument({
      ...doc,
      today: "2026-11-23",
      complete: model.complete,
    });
    // «dell'1%» is an article and a number: not a name the newer line lacks.
    expect(result.removed.map((item) => item.text)).toEqual([
      "Fido di cassa 150.000 euro.",
      "Utensileria Bresciana: buono dell'1% sopra 15.000 euro l'anno.",
    ]);
    expect(result.review.map((item) => item.first)).toEqual([
      "Elena ha deciso che il sito deve essere pronto per la Fiera di Milano; consegna il 1° marzo 2027.",
    ]);
    expect(result.content).toContain("Fiera di Milano");
  });
});
