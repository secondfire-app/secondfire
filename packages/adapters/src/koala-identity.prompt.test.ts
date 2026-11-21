import { describe, expect, it } from "vitest";
import { koalaIdentityInstruction, koalaSignature } from "./koala-identity.prompt.js";

/** Koala fork, nome e ruolo: the system context says the name, the role and the signature. */
describe("koalaIdentityInstruction", () => {
  it("says the name, the role and the signature for the company", () => {
    const text = koalaIdentityInstruction(
      { name: "Giulia", koalaRole: "Designer" },
      "Ferramenta Lucciola",
    );
    expect(text).toContain("Your name is Giulia and your role is Designer.");
    expect(text).toContain("«Giulia, assistente AI di Ferramenta Lucciola»");
    expect(text).toContain("never say or suggest that you are a human being");
  });

  it("works for an agent without a role or a company", () => {
    const text = koalaIdentityInstruction({ name: "Koala Manager", koalaRole: "" }, "");
    expect(text).toContain("Your name is Koala Manager.");
    expect(text).not.toContain("your role is");
    expect(text).toContain("«Koala Manager, assistente AI»");
  });

  it("signs as the owner asked", () => {
    expect(koalaSignature(" Mario ", " Acme ")).toBe("Mario, assistente AI di Acme");
  });
});
