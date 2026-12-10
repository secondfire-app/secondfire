import { expect, it } from "vitest";
import { memoryDocumentLabel } from "./SharedNotesSettings";

const labels = {
  main: "Memoria principale",
  archive: "Archivia",
  archivedBots: "Bot archiviati",
};

it("shows an archived bot memory with the Italian prefix", () => {
  expect(memoryDocumentLabel("Archived bots/Ricercatore (bot-1)", labels)).toBe(
    "Bot archiviati/Ricercatore (bot-1)",
  );
  expect(memoryDocumentLabel("Archived bots/Ricercatore (bot-1)/MEMORY.md", labels)).toBe(
    "Bot archiviati/Ricercatore (bot-1)/MEMORY",
  );
});

it("keeps the stored English path when the archived label is absent", () => {
  expect(
    memoryDocumentLabel("Archived bots/Ricercatore (bot-1)", {
      main: labels.main,
      archive: labels.archive,
    }),
  ).toBe("Archived bots/Ricercatore (bot-1)");
});
