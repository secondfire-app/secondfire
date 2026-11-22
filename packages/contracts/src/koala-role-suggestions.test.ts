import { describe, expect, it } from "vitest";
import { KOALA_ROLE_CHOICES } from "./koala-agent-names.js";
import {
  KOALA_ROLE_KEYWORDS,
  koalaAgentLacksPersonName,
  suggestKoalaRoles,
} from "./koala-role-suggestions.js";

describe("suggestKoalaRoles", () => {
  it("reads the role from the description, in Italian and in English", () => {
    const cases: Array<[string, string]> = [
      ["Coordina il team del sito e assegna i compiti", "Coordinatore"],
      ["Disegna loghi e impagina le brochure", "Designer"],
      ["Sviluppa il backend e corregge i bug", "Sviluppatore"],
      ["Scrive gli articoli del blog e la newsletter", "Redattore"],
      ["Controlla i contratti e le clausole sulla privacy", "Legale"],
      ["Segue le fatture dei fornitori e i pagamenti", "Amministrazione"],
      ["Tiene la contabilità, il bilancio e l'IVA", "Contabilità"],
      ["Prepara i preventivi e segue le trattative di vendita", "Commerciale"],
      ["Cura le campagne sui social e la SEO", "Marketing"],
      ["Risponde ai ticket e ai reclami dei clienti", "Assistenza clienti"],
      ["Fa ricerche di mercato e analizza i concorrenti", "Ricerca"],
      ["Tiene l'agenda, fissa gli appuntamenti e le riunioni", "Segreteria"],
      ["Reviews contracts and checks compliance", "Legale"],
      ["Writes blog articles and proofreads content", "Redattore"],
      ["Handles customer support tickets and refunds", "Assistenza clienti"],
      ["Sends invoices and chases payments", "Amministrazione"],
      ["Plans sales outreach and follows the leads in the CRM", "Commerciale"],
      ["A personal assistant for everyday things", "Assistente"],
    ];
    for (const [description, role] of cases)
      expect(suggestKoalaRoles({ description })[0], description).toBe(role);
  });

  it("proposes nothing when no word of the table is found", () => {
    expect(suggestKoalaRoles({})).toEqual([]);
    expect(suggestKoalaRoles({ name: "Giulia", description: "", instructions: "" })).toEqual([]);
    expect(suggestKoalaRoles({ description: "Fa compagnia e racconta storie" })).toEqual([]);
  });

  it("proposes three roles at most, the strongest first", () => {
    // Four roles with one word each: the first three, in the order of the common roles.
    expect(
      suggestKoalaRoles({
        description:
          "Scrive gli articoli, controlla i contratti, cura le campagne, tiene la contabilità",
      }),
    ).toEqual(["Redattore", "Legale", "Contabilità"]);
    expect(
      suggestKoalaRoles({
        description: "Contratti, contratti e clausole. Ogni tanto un articolo.",
      }),
    ).toEqual(["Legale", "Redattore"]);
    // A role far weaker than the strongest is not proposed beside it.
    expect(
      suggestKoalaRoles({
        description:
          "Coordina e organizza il team, assegna i compiti e le priorità. Ogni tanto un articolo.",
      }),
    ).toEqual(["Coordinatore"]);
  });

  it("weighs the description more than the instructions, and one word there is not enough", () => {
    expect(suggestKoalaRoles({ instructions: "Quando serve apri un ticket." })).toEqual([]);
    expect(
      suggestKoalaRoles({ instructions: "Rispondi ai ticket e ai reclami con gentilezza." }),
    ).toEqual(["Assistenza clienti"]);
    const roles = suggestKoalaRoles({
      description: "Designer del sito",
      instructions: "Ogni lunedì manda la newsletter. Controlla la newsletter prima di inviarla.",
    });
    expect(roles[0]).toBe("Designer");
  });

  it("reads the name too: «Coordinatore sito web» is a coordinator", () => {
    expect(suggestKoalaRoles({ name: "Coordinatore sito web" })).toEqual([
      "Coordinatore",
      "Sviluppatore",
    ]);
  });

  it("never proposes the role the agent already has", () => {
    const input = { description: "Disegna loghi e scrive gli articoli del blog" };
    expect(suggestKoalaRoles(input)).toContain("Designer");
    expect(suggestKoalaRoles({ ...input, current: " designer " })).not.toContain("Designer");
    expect(
      suggestKoalaRoles({ description: "Tiene la contabilità", current: "Contabilita" }),
    ).toEqual([]);
  });

  it("matches whole words, with or without accents, and not the inside of another word", () => {
    // «api» is not in «terapia», «ui» is not in «guida», «tax» is not in «taxi».
    expect(suggestKoalaRoles({ description: "Una guida per la terapia, in taxi" })).toEqual([]);
    expect(suggestKoalaRoles({ description: "Contabilita e conformità" })).toEqual([
      "Legale",
      "Contabilità",
    ]);
  });

  it("has words for every common role, without doubles inside a role", () => {
    expect(Object.keys(KOALA_ROLE_KEYWORDS).sort()).toEqual([...KOALA_ROLE_CHOICES].sort());
    for (const role of KOALA_ROLE_CHOICES) {
      const words = KOALA_ROLE_KEYWORDS[role];
      expect(words.length, role).toBeGreaterThanOrEqual(8);
      expect(new Set(words).size, role).toBe(words.length);
      // Each role is found by its own name.
      expect(suggestKoalaRoles({ description: role })[0], role).toBe(role);
    }
  });
});

describe("koalaAgentLacksPersonName", () => {
  it("is true for a name that says a job or «an agent»", () => {
    for (const name of [
      "Coordinatore sito web",
      "Legale",
      "Assistente vendite",
      "Marketing",
      "Agente 3",
      "Nuovo bot",
      "Customer support",
    ])
      expect(koalaAgentLacksPersonName(name), name).toBe(true);
  });

  it("is false for a person's name, of the list or not", () => {
    for (const name of ["Giulia", "mario", "Sara Bianchi", "Jack", "Johnny", "Koala", "", "  "])
      expect(koalaAgentLacksPersonName(name), name).toBe(false);
  });
});
