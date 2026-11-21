import { describe, expect, it } from "vitest";
import { KOALA_CATALOG_TRANSLATED, koalaCatalogDescription } from "./koala-catalog-it";

// Koala fork, collaudo 21/11/2026: Competenze and Collegamenti showed the catalog in English.
describe("koalaCatalogDescription", () => {
  const stripe =
    "Stripe development plugin for Grok Build: best practices, API/SDK upgrade guidance, and the Stripe MCP server.";

  it("gives the Italian description of an entry the catalog shows", () => {
    expect(koalaCatalogDescription(stripe, "it")).toBe(
      "Plugin di sviluppo Stripe per Grok Build: buone pratiche, guida all'aggiornamento di API e SDK, e il server MCP di Stripe.",
    );
    expect(
      koalaCatalogDescription(
        "Adversarial review of a diff/PR/plan. Review only; never applies fixes.",
        "it-IT",
      ),
    ).toBe(
      "Revisione critica di un diff, di una PR o di un piano. Solo revisione: non applica mai correzioni.",
    );
  });

  it("leaves other languages, unknown or changed descriptions and empty ones as they came", () => {
    expect(koalaCatalogDescription(stripe, "en")).toBe(stripe);
    expect(koalaCatalogDescription(`${stripe} Now with more.`, "it")).toBe(
      `${stripe} Now with more.`,
    );
    expect(koalaCatalogDescription("Descrizione scritta da una persona.", "it")).toBe(
      "Descrizione scritta da una persona.",
    );
    expect(koalaCatalogDescription(undefined, "it")).toBeUndefined();
    expect(koalaCatalogDescription("", "it")).toBe("");
  });

  it("translates every entry it knows into a different, non-empty Italian text", () => {
    expect(KOALA_CATALOG_TRANSLATED.length).toBeGreaterThanOrEqual(125);
    for (const english of KOALA_CATALOG_TRANSLATED) {
      const italian = koalaCatalogDescription(english, "it");
      expect(italian.trim().length, english).toBeGreaterThan(0);
      expect(italian, english).not.toBe(english);
    }
  });
});
