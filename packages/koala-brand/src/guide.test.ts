import { expect, it } from "vitest";
import { guide } from "./guide.js";

const text = guide.map((chapter) => chapter[2]).join("\n");
const memory = guide.find((chapter) => chapter[0] === "memoria");

it("explains bot notes without Arkbrain and the Memory page with it", () => {
  expect(memory?.[1]).toBe("Memoria");
  expect(memory?.[2]).toContain("Impostazioni → Memoria");
  expect(memory?.[2]).toContain("Senza Arkbrain");
  expect(memory?.[2]).toContain("Con Arkbrain collegato");
  expect(memory?.[2]).toContain("fogli, ricerca e regole");
  expect(memory?.[2]).toContain("non legge né scrive la memoria");
});

it("does not use the internal word pilota", () => {
  expect(text.toLowerCase()).not.toContain("pilota");
});
