import { describe, expect, it } from "vitest";
import {
  koalaWriterDocumentApply,
  koalaWriterDocumentForAgents,
  koalaWriterDocumentLine,
  koalaWriterDocumentLines,
} from "./document.js";

const SAVED = "2026-11-20T10:00:00Z";
const DOCUMENT = [
  "# Fornitori",
  "",
  "- 2026-11-18: Listino Verdi: 12 euro al pezzo.",
  "* Il magazzino chiude alle 18.",
  "- 2026-11-19: Sul sito di Rossi il referente è Luca Neri. (trovato dall'agente, da confermare)",
  "",
  "## Regole di lavoro",
  "",
  "| Giorno | Turno |",
  "| ------ | ----- |",
  "| lunedì | mattina |",
  "- 2026-11-19: Rame a 9.100 euro a tonnellata. (trovato dall'agente)",
  "- 2026-11-19: Forse si cambia corriere. (da confermare)",
  "",
].join("\n");

describe("the writer's lines inside a memory document", () => {
  it("reads each entry with its day, its marks and its heading, and nothing else", () => {
    const lines = koalaWriterDocumentLines(DOCUMENT, SAVED);
    expect(lines.map(({ line }) => line)).toEqual([
      {
        text: "Listino Verdi: 12 euro al pezzo.",
        day: "2026-11-18",
        by: "persona",
        page: "Fornitori",
      },
      { text: "Il magazzino chiude alle 18.", day: "2026-11-20", by: "persona", page: "Fornitori" },
      {
        text: "Sul sito di Rossi il referente è Luca Neri.",
        day: "2026-11-19",
        by: "agente",
        unsure: true,
        page: "Fornitori",
      },
      {
        text: "Rame a 9.100 euro a tonnellata.",
        day: "2026-11-19",
        by: "agente",
        page: "Regole di lavoro",
      },
      {
        text: "Forse si cambia corriere.",
        day: "2026-11-19",
        by: "persona",
        unsure: true,
        page: "Regole di lavoro",
      },
    ]);
    // The table is structure: not an entry.
    expect(lines.map(({ at }) => at)).toEqual([2, 3, 4, 11, 12]);
  });

  it("writes a line the way it reads it", () => {
    for (const { line } of koalaWriterDocumentLines(DOCUMENT, SAVED)) {
      // The heading is where the line is, not part of the line.
      const { page: _page, ...written } = line;
      expect(koalaWriterDocumentLines(koalaWriterDocumentLine(line), SAVED)[0]?.line).toEqual(
        written,
      );
    }
  });

  it("touches only the lines that changed", () => {
    const lines = koalaWriterDocumentLines(DOCUMENT, SAVED);
    const after = koalaWriterDocumentApply(DOCUMENT, lines, {
      set: [
        {
          at: 0,
          line: { text: "Listino Verdi: 13 euro al pezzo.", day: "2026-11-24", by: "persona" },
        },
      ],
      removed: [1],
      added: [{ text: "Nuovo cliente: Ferri.", day: "2026-11-24", by: "persona" }],
    });
    expect(after).toBe(
      [
        "# Fornitori",
        "",
        "- 2026-11-24: Listino Verdi: 13 euro al pezzo.",
        "- 2026-11-19: Sul sito di Rossi il referente è Luca Neri. (trovato dall'agente, da confermare)",
        "",
        "## Regole di lavoro",
        "",
        "| Giorno | Turno |",
        "| ------ | ----- |",
        "| lunedì | mattina |",
        "- 2026-11-19: Rame a 9.100 euro a tonnellata. (trovato dall'agente)",
        "- 2026-11-19: Forse si cambia corriere. (da confermare)",
        "- 2026-11-24: Nuovo cliente: Ferri.",
        "",
      ].join("\n"),
    );
    expect(koalaWriterDocumentApply(DOCUMENT, lines, { set: [], removed: [], added: [] })).toBe(
      DOCUMENT,
    );
  });

  it("starts an empty document with its first fact", () => {
    const first = {
      text: "Riunione il martedì alle 9.",
      day: "2026-11-24",
      by: "persona" as const,
    };
    expect(koalaWriterDocumentApply("", [], { set: [], removed: [], added: [first] })).toBe(
      "- 2026-11-24: Riunione il martedì alle 9.\n",
    );
  });

  it("keeps a finding from outside that nobody confirmed away from the agents, and only that", () => {
    const shown = koalaWriterDocumentForAgents(DOCUMENT, SAVED);
    expect(shown).not.toContain("Luca Neri");
    // A finding without the doubt, and a doubt between people, are still read.
    expect(shown).toContain("Rame a 9.100");
    expect(shown).toContain("Forse si cambia corriere");
    expect(shown.split("\n")).toHaveLength(DOCUMENT.split("\n").length - 1);
    const plain = "# Titolo\n- 2026-11-18: Un fatto.\n";
    expect(koalaWriterDocumentForAgents(plain, SAVED)).toBe(plain);
  });
});
