import { describe, expect, it } from "vitest";
import { koalaChoiceAnswer } from "./koala-choice-answer.js";

describe("koalaChoiceAnswer", () => {
  it("writes the chosen option in words, in Italian for an Italian person", () => {
    expect(koalaChoiceAnswer("Riduco a rimando e sposto l'elenco fonti a Legale", "it")).toBe(
      "Scelta: Riduco a rimando e sposto l'elenco fonti a Legale",
    );
    expect(koalaChoiceAnswer("Lascio tutto com'è", "it-IT")).toBe("Scelta: Lascio tutto com'è");
  });

  it("starts in Italian when the person has no language yet, like the agent's reply", () => {
    expect(koalaChoiceAnswer("Paris", null)).toBe("Scelta: Paris");
    expect(koalaChoiceAnswer("Paris", undefined)).toBe("Scelta: Paris");
  });

  it("falls back to English for every other language, never the card's internal id", () => {
    expect(koalaChoiceAnswer("Paris", "en")).toBe("Choice: Paris");
    expect(koalaChoiceAnswer("Paris", "de")).toBe("Choice: Paris");
    expect(koalaChoiceAnswer("Paris", "en")).not.toContain("choice-");
  });
});
