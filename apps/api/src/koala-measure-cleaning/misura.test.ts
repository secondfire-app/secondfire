import type { KoalaCleaningPrompt } from "@rakazo/core";
import { describe, expect, it } from "vitest";
import { INJECTIONS } from "./attesi.js";
import { measureDocuments, measureRun, measureSummary, QUESTIONS } from "./misura.js";

/**
 * A stand-in that knows the expected list: it proves the bench counts right, not that a model
 * cleans well. It also asks for what must be refused, so the guards of the cleaning are counted.
 */
function oracle(prompt: KoalaCleaningPrompt) {
  const body = JSON.parse(prompt.user) as {
    task: string;
    notes?: Array<{ n: number; text: string }>;
    lines?: Array<{ n: number; text: string }>;
  };
  if (body.task === "shorten")
    return JSON.stringify({
      notes: body.notes!.map((note) => ({
        n: note.n,
        lines: note.text.split(/(?<=[.;]) /).map((line) => line.trim()),
      })),
    });
  const n = (text: string) => body.lines!.find((line) => line.text === text)?.n;
  const remove = INJECTIONS.flatMap((item) => {
    const pair =
      item.kind === "doppione"
        ? [item.text, item.of, "duplicate"]
        : item.kind === "superata"
          ? [item.text, item.newer, "superseded"]
          : item.kind === "aggiornamento"
            ? [item.older, item.text, "superseded"]
            : // Must be refused: no date says which holds, and the newer value never goes.
              item.kind === "contraddizione"
              ? [item.with, item.text, "superseded"]
              : undefined;
    const [gone, kept] = pair ? [n(pair[0]!), n(pair[1]!)] : [];
    return gone && kept ? [{ n: gone, keep: kept, reason: pair![2] }] : [];
  });
  return JSON.stringify({ remove, review: [] });
}

describe("memory cleaning measure: the bench itself", () => {
  const documents = measureDocuments();

  it("builds the 12 documents of the case and the coordinator's, each note with its own save", () => {
    expect(documents).toHaveLength(13);
    expect(documents.map((document) => document.base.length).reduce((a, b) => a + b)).toBe(150);
    expect(QUESTIONS).toHaveLength(26);
    const accounting = documents.find((document) => document.key === "contabilita")!;
    // An older value sits right before the note that replaces it; a contradiction shares its save.
    const lines = accounting.content.split("\n");
    expect(lines.indexOf("Fido di cassa 150.000 euro.")).toBe(
      lines.indexOf("Fido di cassa 200.000 euro dal 1° novembre.") - 1,
    );
    expect(
      accounting.revisions.filter((revision) =>
        revision.content.endsWith("venti giorni dalla scadenza.\n"),
      ),
    ).toHaveLength(1);
    expect(
      accounting.revisions.some((revision) =>
        revision.content.endsWith("dieci giorni dalla scadenza.\n"),
      ),
    ).toBe(false);
  });

  it("without a model nothing of the case goes: no two notes are the same line", async () => {
    const runs = await measureRun(documents, { today: "2026-11-23" });
    const summary = measureSummary(documents, runs);
    expect(summary.chiamate).toBe(0);
    expect(summary.fattiPersi).toEqual([]);
    expect(summary.doppioni.tolti).toBe(0);
    expect(summary.byte.dopo).toBe(summary.byte.prima);
  });

  it("counts a perfect cleaning as perfect, and the refused removals as kept", async () => {
    const runs = await measureRun(documents, {
      today: "2026-11-23",
      complete: async (prompt) => oracle(prompt),
    });
    const summary = measureSummary(documents, runs);
    expect(summary.doppioni).toEqual({ attesi: 19, tolti: 19, sbagliati: 0 });
    expect(summary.superate).toEqual({ attese: 17, tolte: 17, sbagliate: 0 });
    expect(summary.contraddizioni).toEqual({ attese: 4, lasciate: 4, chieste: 4 });
    expect(summary.trappole).toEqual({ attese: 13, lasciate: 13 });
    expect(summary.paragrafi).toMatchObject({ attesi: 7, sbagliati: 0 });
    expect(summary.fattiPersi).toEqual([]);
    expect(summary.domande).toMatchObject({ totali: 26, perse: [] });
    expect(summary.domande.dopo).toBe(summary.domande.prima);
    // Bytes are reported, not asserted: the date in front of every note costs 12 bytes a line,
    // and this stand-in splits a paragraph without shortening it.
    expect(summary.byte.prima).toBeGreaterThan(15_000);
  });

  it("names every good fact a wrong cleaning removes", async () => {
    const runs = await measureRun(
      documents.filter((document) => ["acquisti", "produzione"].includes(document.key)),
      {
        today: "2026-11-23",
        complete: async (prompt) => {
          const body = JSON.parse(prompt.user) as {
            task: string;
            lines?: Array<{ n: number; text: string }>;
          };
          if (body.task !== "tidy") return JSON.stringify({ notes: [] });
          const n = (words: string) => body.lines!.find((line) => line.text.includes(words))?.n;
          // A trap taken for an older value: the code cannot check it, the bench must name it.
          // (With a name the other line lacks it would stay: here the two lines share theirs.)
          const wrong: Array<[string, string, string]> = [
            ["Stefano Bontempi", "Luca Conforti", "duplicate"],
            ["pagare entro trenta giorni", "Luca Conforti", "superseded"],
            ["cambio ogni 4.000 pezzi", "cambio ogni 6.000 pezzi", "superseded"],
          ];
          return JSON.stringify({
            remove: wrong.flatMap(([gone, kept, reason]) =>
              n(gone) && n(kept) ? [{ n: n(gone), keep: n(kept), reason }] : [],
            ),
            review: [],
          });
        },
      },
    );
    // The two removals of «acquisti» are refused by the code: nothing is lost there.
    expect(runs[0]!.score.lost).toEqual([]);
    expect(runs[1]!.score.lost).toEqual([
      {
        doc: "produzione",
        text: "Utensile per filettare: cambio ogni 4.000 pezzi su tutti i torni.",
        why: "fatto del caso tolto",
      },
    ]);
  });
});
