import { describe, expect, it } from "vitest";
import { koalaItalianTerms } from "./italian.js";
import { koalaKeywordScores } from "./keyword.js";
import {
  KOALA_FINGERPRINT_PASSAGE_PREFIX,
  KOALA_FINGERPRINT_QUERY_PREFIX,
  koalaDecodeFingerprint,
  koalaEncodeFingerprint,
  koalaFingerprintInputsPrefixed,
  koalaFingerprintPassage,
  koalaFingerprintQuestion,
  koalaMemoryNoteLines,
  koalaMemoryPieces,
} from "./memory-pieces.js";
import {
  koalaMemoryFuse,
  koalaMemoryMeaningRank,
  koalaMemoryWordsRank,
  koalaNormalizeFingerprint,
} from "./memory-rank.js";

describe("memory search: the pieces of a text", () => {
  it("keeps a short text whole and cuts a long one under the word limit", () => {
    expect(koalaMemoryPieces("Il prezzo è 7,10.")).toEqual(["Il prezzo è 7,10."]);
    const paragraph = (name: string) => `${name} ${"parola ".repeat(50).trim()}.`;
    const long = `## Primo\n${paragraph("uno")}\n\n## Secondo\n${paragraph("due")}`;
    const pieces = koalaMemoryPieces(long);
    expect(pieces).toHaveLength(2);
    // A heading stays with the paragraph under it.
    expect(pieces[0]).toMatch(/^## Primo\nuno/);
    expect(pieces[1]).toMatch(/^## Secondo\ndue/);
    for (const piece of pieces) expect(piece.split(/\s+/).length).toBeLessThanOrEqual(90);
  });

  it("reads an agent's notes one line at a time, without headings and empty lines", () => {
    expect(koalaMemoryNoteLines("# Appunti\n\n- Brennero: barre a 7,10.\n---\nSecondo turno.")).toEqual(
      [
        { line: 3, text: "Brennero: barre a 7,10." },
        { line: 5, text: "Secondo turno." },
      ],
    );
  });
});

describe("memory search: what the fingerprint model receives", () => {
  it("puts «query: » in front of a question and «passage: » in front of a text", () => {
    expect(koalaFingerprintQuestion("quanto costa?")).toBe("query: quanto costa?");
    expect(koalaFingerprintPassage("costa 7,10")).toBe("passage: costa 7,10");
    expect(KOALA_FINGERPRINT_QUERY_PREFIX).toBe("query: ");
    expect(KOALA_FINGERPRINT_PASSAGE_PREFIX).toBe("passage: ");
  });

  it("fails the check when a text reaches the model without its prefix", () => {
    expect(
      koalaFingerprintInputsPrefixed([
        koalaFingerprintQuestion("a"),
        koalaFingerprintPassage("b"),
      ]),
    ).toBe(true);
    expect(koalaFingerprintInputsPrefixed([koalaFingerprintPassage("b"), "senza prefisso"])).toBe(
      false,
    );
    // The prefix is the model's own word, with its space: a look-alike does not pass.
    expect(koalaFingerprintInputsPrefixed(["query:senza spazio"])).toBe(false);
  });

  it("stores a fingerprint and reads it back", () => {
    const vector = [0.25, -0.5, 0.125, 1];
    expect([...koalaDecodeFingerprint(koalaEncodeFingerprint(vector))]).toEqual(vector);
    expect(() => koalaDecodeFingerprint(btoa("abc"))).toThrow(/wrong length/);
  });
});

describe("memory search: the order of the places", () => {
  const texts = [
    ["a", "Il prezzo delle barre di ottone è 7,10 euro al chilo."],
    ["b", "Prezzo?"],
    ["c", "La verifica ISO è spostata al 14 gennaio."],
    ["d", "Le barre di ottone arrivano in otto giorni."],
  ] as const;
  const pieces = texts.map(([place, text]) => ({ place, terms: koalaItalianTerms(text) }));

  it("gives by words the same order and scores as the practice search", () => {
    const question = "prezzo delle barre di ottone";
    const product = koalaMemoryWordsRank(question, pieces);
    const practice = koalaKeywordScores(
      question,
      texts.map(([id, text]) => ({ id, text })),
    );
    expect(product.map((hit) => hit.place)).toEqual(practice.map((hit) => hit.id));
    for (const [index, hit] of product.entries())
      expect(hit.score).toBeCloseTo(practice[index]!.score, 10);
  });

  it("lets the best piece speak for its place", () => {
    const twice = [...pieces, { place: "c", terms: koalaItalianTerms("prezzo barre ottone") }];
    const places = koalaMemoryWordsRank("prezzo barre ottone", twice).map((hit) => hit.place);
    expect(new Set(places).size).toBe(places.length);
    expect(places).toContain("c");
  });

  it("orders by meaning with the cosine and skips pieces without a fingerprint", () => {
    const question = koalaNormalizeFingerprint([1, 0]);
    const ranked = koalaMemoryMeaningRank(question, [
      { place: "vicino", terms: [], vector: koalaNormalizeFingerprint([0.9, 0.1]) },
      { place: "lontano", terms: [], vector: koalaNormalizeFingerprint([0, 5]) },
      { place: "senza", terms: [] },
    ]);
    expect(ranked.map((hit) => hit.place)).toEqual(["vicino", "lontano"]);
    expect(ranked[0]!.score).toBeGreaterThan(0.99);
    expect(ranked[1]!.score).toBeCloseTo(0, 6);
  });

  it("joins the two lists by weight: 0,3 to the words, 0,7 to the meaning", () => {
    const fused = koalaMemoryFuse(
      [
        { place: "parole", score: 10 },
        { place: "entrambi", score: 5 },
      ],
      [
        { place: "significato", score: 0.9 },
        { place: "entrambi", score: 0.8 },
        { place: "ultimo", score: 0.1 },
      ],
    );
    expect(fused.map((hit) => hit.place)).toEqual(["significato", "entrambi", "parole", "ultimo"]);
    expect(fused[0]!.score).toBeCloseTo(0.7, 10);
    expect(fused[2]!.score).toBeCloseTo(0.3, 10);
  });
});
