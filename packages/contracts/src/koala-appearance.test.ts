import { describe, expect, it } from "vitest";
import * as contracts from "./index.js";

describe("Koala appearance", () => {
  it("starts classic and cycles forty distinct ear/nose pairs", () => {
    expect(contracts.koalaAppearanceForIndex(0)).toEqual({ ears: "classiche", nose: "classico" });
    expect(contracts.koalaAppearanceForIndex(5)).toEqual({ ears: "classiche", nose: "esagono" });
    expect(contracts.koalaAppearanceForIndex(8)).toEqual({ ears: "grandi", nose: "classico" });
    const pairs = Array.from({ length: 40 }, (_, n) => contracts.koalaAppearanceForIndex(n));
    expect(new Set(pairs.map((pair) => JSON.stringify(pair))).size).toBe(40);
    expect(contracts.koalaAppearanceForIndex(40)).toEqual(pairs[0]);
  });

  it("rejects invalid or incomplete saved pairs at every API write boundary", () => {
    for (const koalaAppearance of [
      { ears: "round", nose: "classico" },
      { ears: "classiche", nose: "hex" },
      { ears: "punta" },
      null,
      "punta/rombo",
    ]) {
      expect(contracts.CreateBotInput.safeParse({ name: "Prova", koalaAppearance }).success).toBe(
        false,
      );
      expect(contracts.UpdateBotInput.safeParse({ botId: "bot-1", koalaAppearance }).success).toBe(
        false,
      );
    }
    const koalaAppearance = { ears: "punta", nose: "rombo" };
    expect(contracts.UpdateBotInput.parse({ botId: "bot-1", koalaAppearance })).toMatchObject({
      koalaAppearance,
    });
  });
});
