import { describe, expect, it } from "vitest";
import {
  koalaItalianStem,
  koalaItalianTermSet,
  koalaItalianTerms,
  koalaItalianWords,
} from "./italian.js";
import { koalaKeywordScores } from "./keyword.js";
import { koalaCosine, koalaFakeFingerprint, koalaFuseRanks } from "./meaning.js";

describe("koala Italian words", () => {
  it("drops accents, case and punctuation, and keeps numbers whole", () => {
    expect(koalaItalianWords("Città, PERCHÉ 24 mesi; 2026-01-15")).toEqual([
      "citta",
      "perche",
      "24",
      "mesi",
      "2026",
      "01",
      "15",
    ]);
  });

  it("joins singular and plural, masculine and feminine", () => {
    expect(koalaItalianStem("contratto")).toBe(koalaItalianStem("contratti"));
    expect(koalaItalianStem("durata")).toBe(koalaItalianStem("durate"));
    expect(koalaItalianStem("banca")).toBe(koalaItalianStem("banche"));
    expect(koalaItalianStem("mese")).toBe(koalaItalianStem("mesi"));
    expect(koalaItalianStem("24")).toBe("24");
    expect(koalaItalianStem("iva")).toBe("iva");
  });

  it("leaves out words that find everything", () => {
    expect(koalaItalianTerms("Qual è la durata del contratto con il fornitore?")).toEqual([
      "durat",
      "contratt",
      "fornitor",
    ]);
    expect(koalaItalianTermSet("mesi mese mesi")).toEqual(["mes"]);
    expect(koalaItalianTerms("l'importo di S.r.l. al 5%")).toEqual(["import", "5"]);
  });
});

describe("koala keyword scores", () => {
  const items = [
    { id: "durata", text: "Durata del contratto: 24 mesi dalla firma." },
    { id: "preavviso", text: "Preavviso di disdetta: 30 giorni." },
    { id: "foro", text: "Foro competente: Torino. Il contratto è regolato dalla legge italiana." },
  ];

  it("ranks the passage with the rarer matching words first and leaves out the rest", () => {
    const scores = koalaKeywordScores("durata contratto", items);
    expect(scores.map((score) => score.id)).toEqual(["durata", "foro"]);
    expect(koalaKeywordScores("preavviso disdetta", items).map((score) => score.id)).toEqual([
      "preavviso",
    ]);
  });

  it("finds nothing for stop words alone or an empty list", () => {
    expect(koalaKeywordScores("il della con", items)).toEqual([]);
    expect(koalaKeywordScores("durata", [])).toEqual([]);
  });

  it("applies a boost", () => {
    const boosted = koalaKeywordScores("contratto", [
      { id: "a", text: "contratto" },
      { id: "b", text: "contratto", boost: 2 },
    ]);
    expect(boosted[0]!.id).toBe("b");
  });
});

describe("koala meaning search, prepared", () => {
  it("gives the same fake fingerprint to the same roots and a unit length", () => {
    const a = koalaFakeFingerprint("durata del contratto");
    expect(a).toEqual(koalaFakeFingerprint("Durate dei contratti"));
    expect(Math.hypot(...a)).toBeCloseTo(1, 10);
    expect(koalaCosine(a, a)).toBeCloseTo(1, 10);
    expect(koalaFakeFingerprint("il della")).toEqual(new Array(64).fill(0));
  });

  it("fuses two rank lists, rewarding what both put high", () => {
    expect(
      koalaFuseRanks([
        ["a", "b", "c"],
        ["c", "a", "d"],
      ]).map((row) => row.id),
    ).toEqual(["a", "c", "b", "d"]);
    expect(koalaFuseRanks([["x"], []]).map((row) => row.id)).toEqual(["x"]);
  });
});
