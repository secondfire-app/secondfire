import { koalaWithoutIdentityInstruction } from "@rakazo/contracts";
import { describe, expect, it } from "vitest";
import { koalaIdentityInstruction, koalaSignature } from "./koala-identity.prompt.js";
import { redactBlocks } from "./runs/assembly/run-messages.js";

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

  // Barra dell'owner (22/11/2026): what the filter of messages and previews takes out is this
  // instruction, whatever the name, the role and the company.
  it("is exactly what messages and previews never show", () => {
    for (const [bot, company] of [
      [{ name: "Giulia", koalaRole: "Designer" }, "Ferramenta Lucciola"],
      [{ name: "Koala Manager", koalaRole: "" }, ""],
      [{ name: "Maestro Shifu", koalaRole: "Coordinatore" }, "Spazio di prova"],
    ] as const)
      expect(koalaWithoutIdentityInstruction(koalaIdentityInstruction(bot, company))).toBe("");
  });

  it("is taken out of what an agent's message stores, and nothing else", () => {
    const leaked = koalaIdentityInstruction({ name: "Giulia", koalaRole: "Designer" }, "Lucciola");
    expect(
      redactBlocks(
        [
          { kind: "text", text: `${leaked}\n\nEcco la bozza.` },
          { kind: "text", text: leaked },
          { kind: "text", text: "Your name is John, right?" },
        ],
        [],
      ),
    ).toEqual([
      { kind: "text", text: "Ecco la bozza." },
      { kind: "text", text: "" },
      { kind: "text", text: "Your name is John, right?" },
    ]);
  });

  it("signs as the owner asked", () => {
    expect(koalaSignature(" Mario ", " Acme ")).toBe("Mario, assistente AI di Acme");
  });
});
