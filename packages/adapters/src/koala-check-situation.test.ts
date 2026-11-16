import { describe, expect, it } from "vitest";
import { koalaCheckSituation } from "./koala-check-situation.js";

const said = (role: string, text: string, authorUserId: string | null = "marta") => ({
  role,
  authorUserId,
  blocks: [{ kind: "text", text }],
});

describe("koala check situation", () => {
  it("in a group with two people, takes the request of the person who started the run", () => {
    expect(
      koalaCheckSituation({
        run: { userId: "marta", source: said("user", "Manda il sollecito a Gamma Srl.") },
      }),
    ).toBe("Manda il sollecito a Gamma Srl.");
    // A run whose source someone else wrote is not certain.
    expect(
      koalaCheckSituation({ run: { userId: "luca", source: said("user", "Domanda di Marta") } }),
    ).toBeNull();
  });

  it("takes the quoted question when the reply answers one asked earlier", () => {
    expect(
      koalaCheckSituation({
        quoted: said("user", "A chi mando la nota spese?"),
        run: { userId: "marta", source: said("user", "E le fatture di ottobre?") },
      }),
    ).toBe("A chi mando la nota spese?");
    expect(koalaCheckSituation({ quoted: said("bot", "Ho mandato tutto."), run: null })).toBeNull();
    expect(koalaCheckSituation({ quoted: null, run: null })).toBeNull();
  });

  it("stays empty after a handoff between agents or without a person's message", () => {
    expect(
      koalaCheckSituation({ run: { userId: "marta", source: said("bot", "Passo a te.", null) } }),
    ).toBeNull();
    expect(koalaCheckSituation({ run: { userId: "marta", source: null } })).toBeNull();
    expect(koalaCheckSituation({ run: null })).toBeNull();
  });
});
