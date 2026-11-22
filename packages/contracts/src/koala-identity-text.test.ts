import { describe, expect, it } from "vitest";
import {
  KOALA_IDENTITY_NOT_A_PERSON,
  koalaIdentityName,
  koalaIdentitySignatureRule,
  koalaWithoutIdentityInstruction,
} from "./koala-identity-text.js";

/**
 * Koala fork, barra dell'owner (22/11/2026). The sidebar showed, as an agent's last message, the
 * English lines of its system context: «Your name is Giulia and your role is Designer. You are an
 * AI assistant, not a person…». A model had answered with them. Those lines are never shown as a
 * message nor as a preview.
 */
describe("koalaWithoutIdentityInstruction", () => {
  const lines = [
    koalaIdentityName("Giulia", "Designer"),
    KOALA_IDENTITY_NOT_A_PERSON,
    koalaIdentitySignatureRule("Giulia, assistente AI di Ferramenta Lucciola"),
  ].join(" ");

  it("takes the whole instruction out of a text", () => {
    expect(koalaWithoutIdentityInstruction(lines)).toBe("");
    expect(koalaWithoutIdentityInstruction(`Ecco il piano.\n\n${lines}\n\nA domani.`)).toBe(
      "Ecco il piano.\n\nA domani.",
    );
  });

  it("takes out each line on its own, with or without a role", () => {
    expect(
      koalaWithoutIdentityInstruction(
        `${koalaIdentityName("Koala Manager", "")} ${KOALA_IDENTITY_NOT_A_PERSON} Ciao!`,
      ),
    ).toBe("Ciao!");
    expect(
      koalaWithoutIdentityInstruction(
        `Regola: ${koalaIdentitySignatureRule("Mario, assistente AI")}`,
      ),
    ).toBe("Regola:");
    expect(koalaWithoutIdentityInstruction(`${koalaIdentityName("Mario", "Legale")} Fatto.`)).toBe(
      "Fatto.",
    );
  });

  it("leaves what an agent may really say", () => {
    for (const text of [
      "Your name is John, right?",
      "Your name is on the list.",
      "Sono Giulia, assistente AI di Ferramenta Lucciola.",
      "",
    ])
      expect(koalaWithoutIdentityInstruction(text)).toBe(text);
  });
});
