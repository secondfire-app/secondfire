import { readFileSync } from "node:fs";
import { i18n } from "@lingui/core";
import { formatter } from "@lingui/format-po";
import { expect, it } from "vitest";
import { koalaApprovalSummaryText, koalaApprovalSummaryTitle } from "./koala-approval-summary.js";

it("labels every email field and localizes email and deletion titles", async () => {
  const filename = new URL("../locales/it/messages.po", import.meta.url);
  const catalog = await formatter().parse(readFileSync(filename, "utf8"), {
    locale: "it",
    sourceLocale: "en",
    filename: filename.pathname,
  });
  i18n.load(
    "it",
    Object.fromEntries(Object.entries(catalog).map(([id, entry]) => [id, entry.translation ?? ""])),
  );
  i18n.activate("it");
  try {
    const email = {
      version: 2 as const,
      kind: "email" as const,
      target: "anna@example.test",
      cc: "luca@example.test",
      subject: "Domani",
      preview: "Ciao Oggetto: testo",
    };
    expect(koalaApprovalSummaryText(email)).toBe(
      "Invia un'email a anna@example.test\nA: anna@example.test\nCc: luca@example.test\nOggetto: Domani\nTesto: Ciao Oggetto: testo",
    );
    expect(koalaApprovalSummaryTitle(email)).toBe("Controlla prima di inviare");
    expect(koalaApprovalSummaryTitle({ version: 2, kind: "delete", target: "mail-1" })).toBe(
      "Controlla prima di cancellare",
    );
    expect(
      koalaApprovalSummaryText({ ...email, preview: "Inizio", omittedCharacters: 42 }),
    ).toContain("Testo: Inizio… (42 caratteri omessi dal riassunto)");
    expect(
      koalaApprovalSummaryText({ ...email, preview: "Inizio", omittedCharacters: 1 }),
    ).toContain("Testo: Inizio… (1 carattere omesso dal riassunto)");
    expect(koalaApprovalSummaryText({ ...email, preview: "Fine…" })).toContain("Testo: Fine…");
    expect(koalaApprovalSummaryText({ ...email, preview: "Fine…" })).not.toContain(
      "caratteri sotto",
    );
  } finally {
    i18n.activate("en");
  }
});
it.each([
  { version: 2 as const, kind: "tool" as const, target: "b__c", server: "a" },
  { kind: "email" as const, target: "inferred", preview: "untrusted\ntext" },
  { kind: "delete" as const, target: "inferred" },
  { kind: "request" as const, target: "site" },
  { kind: "service" as const, target: "service" },
  { kind: "tool" as const, target: "write", server: "guessed", arguments: ["partial"] },
])("hides persisted legacy summaries: $kind", (summary) => {
  expect(koalaApprovalSummaryText(summary)).toBeUndefined();
  expect(koalaApprovalSummaryTitle(summary)).toBeUndefined();
});
