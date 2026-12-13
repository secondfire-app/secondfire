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
  expect(text).not.toContain("KOALA_PILOT");
  expect(text.toLowerCase()).not.toContain("preset");
});

it("explains calls, voice notes, tool search, page routines and memory archives", () => {
  expect(text).toContain("la cornetta avvia una chiamata");
  expect(text).toContain("Impostazioni → Messaggistica");
  expect(text).toContain("non va a un servizio esterno");
  expect(text).toContain("elenco pubblico online");
  expect(text).toContain("spenta finché l’installazione non la accende");
  expect(text).toContain("mostra sempre una conferma");
  expect(text).toContain("Impostazioni → Generale → Privacy della memoria");
  expect(text).toContain("gli viene rifiutato");
  expect(text).not.toMatch(/rakazo|originale/i);
});

it("explains new bot computers, guest skills and reserved chats", () => {
  expect(text).toContain("Impostazioni → Computer");
  expect(text).toContain("computer di squadra");
  expect(text).toContain("Proprio computer");
  expect(text).toContain("Competenze");
  expect(text).toContain("Nuova skill");
  expect(text).toContain("Modelli di bot");
  expect(text).toContain("Aggiornamento della chat");
  expect(text).toContain("Al lavoro");
  expect(text).toContain("Esci dallo spazio");
  expect(text).toContain("gli appunti non si salvano");
});
