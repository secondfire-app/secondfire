import { readFileSync } from "node:fs";
import { i18n } from "@lingui/core";
import { formatter } from "@lingui/format-po";
import { beforeAll, describe, expect, it } from "vitest";
import { koalaApprovalCardTitle } from "./koala-approval-summary.js";

/**
 * Koala fork, revisione della chat del Coordinatore (21/11/2026): «Review before web_fetch →
 * sintra.ai» and the other confirmation cards stayed in English on an Italian screen.
 */
describe("confirmation card titles in Italian", () => {
  beforeAll(async () => {
    const filename = new URL("../locales/it/messages.po", import.meta.url);
    const catalog = await formatter().parse(readFileSync(filename, "utf8"), {
      locale: "it",
      sourceLocale: "en",
      filename: filename.pathname,
    });
    i18n.load(
      "it",
      Object.fromEntries(
        Object.entries(catalog).map(([id, entry]) => [id, entry.translation ?? ""]),
      ),
    );
    i18n.activate("it");
  });

  const labels: Record<string, string> = {
    web_fetch: "Leggere una pagina dal web",
    remember: "Ricordare",
    archive_bot: "Archiviare un agente",
  };
  const label = (tool: string) => labels[tool] ?? tool;

  it.each([
    [
      "Review before web_fetch → sintra.ai",
      "Controlla prima: Leggere una pagina dal web · sintra.ai",
    ],
    ["Review before remember", "Controlla prima: Ricordare"],
    ["Review before archive bot (Legale)", "Controlla prima: Archiviare un agente (Legale)"],
    ["Run on your computer?", "Eseguire sul tuo computer?"],
    ["Use Finder on your computer?", "Usare Finder sul tuo computer?"],
    ["Create group “Sito\\_web”?", "Creare il gruppo «Sito_web»?"],
    ["Create space “Clienti”?", "Creare lo spazio «Clienti»?"],
    ["Create group “Sito”?", "Creare il gruppo «Sito»?"],
    ["Update group “Sito”?", "Cambiare il gruppo «Sito»?"],
    ["Change the model of Legale?", "Cambiare il modello di Legale?"],
    ["Schedule “Riepilogo” for Legale?", "Programmare «Riepilogo» per Legale?"],
    ["Replace the instructions of Legale?", "Sostituire le istruzioni di Legale?"],
    ["Update shared page “Prezzi”?", "Cambiare la pagina condivisa «Prezzi»?"],
    ["Complete a payment on this page?", "Completare un pagamento su questa pagina?"],
    ["Pay on shop.example?", "Pagare su shop.example?"],
    ["Sign in to shop.example with Lavoro?", "Accedere a shop.example con Lavoro?"],
    ["Pay with Visa ••42 on shop.example?", "Pagare con Visa ••42 su shop.example?"],
  ])("%s", (english, italian) => {
    expect(koalaApprovalCardTitle(english, label)).toBe(italian);
  });

  it("leaves other text as it is", () => {
    expect(koalaApprovalCardTitle("Chiamare Johnny?", label)).toBeUndefined();
    expect(koalaApprovalCardTitle(undefined, label)).toBeUndefined();
  });
});
