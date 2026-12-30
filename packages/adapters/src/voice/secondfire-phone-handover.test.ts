import { expect, it } from "vitest";
import { lineChange } from "./secondfire-phone-handover.js";

it.each([
  "Le passo il collega.",
  "Un attimo, glielo passo.",
  "Attenda.",
  "Attenda in linea, per favore.",
  "Resti in linea.",
  "Aspetti un attimo in linea.",
  "Chiamo il collega.",
  "Le chiamo subito il responsabile.",
  "Vado a chiamare mia moglie.",
  "Provo a passarle l'ufficio tecnico.",
  "Trasferisco la chiamata.",
  "La metto in attesa.",
  "Guardi, non sono io. Le passo la mia collega.",
  "I'll put you through.",
  "Hold on, please.",
  "Please hold the line.",
  "Let me transfer you to sales.",
  "I'll get my colleague.",
  "I'm handing you over to the manager.",
])("hears that somebody else is coming: %s", (text) => {
  expect(lineChange(text)).toEqual({ kind: "leaving" });
});

it.each([
  ["Pronto?"],
  ["Pronto, chi parla?"],
  ["Sì, pronto?"],
  ["Sì?"],
  ["Ufficio, dica."],
  ["Ufficio tecnico, buongiorno."],
  ["Buongiorno, ufficio tecnico."],
  ["Rossi, mi dica."],
  ["Con chi parlo?"],
  ["Le passo il collega. Pronto?"],
  ["Hello?"],
  ["Who is this?"],
  ["Sales department."],
  ["Marketing, how can I help you?"],
  ["Sono Luca.", "luca"],
  ["Sono il responsabile.", "il responsabile"],
  ["Buongiorno, sono Luca Prova, mi dica.", "luca"],
  ["Buongiorno. Sono Luca.", "luca"],
  ["Pronto, sono Luca.", "luca"],
  ["sono luca dell'ufficio tecnico", "luca dell"],
  ["Hi, this is Luca.", "luca"],
  ["Luca speaking."],
])("hears somebody answer: %s", (text, name = undefined) => {
  expect(lineChange(text)).toEqual({ kind: "arrived", name });
});

it.each(["Buongiorno.", "Buonasera.", "Good morning."])("hears a greeting: %s", (text) => {
  expect(lineChange(text)).toEqual({ kind: "hello" });
});

it.each([
  "Sì, mi dica.",
  "Mi dica pure.",
  "Buongiorno, sì, mi dica.",
  "Buonasera a lei.",
  "Allora, dica.",
  "Sì, sono io, mi dica.",
  "Sono libero martedì.",
  "Sono un po' occupato.",
  "Sono d'accordo.",
  "Sono le tre.",
  "Sono sicuro di sì.",
  "Sono tre scrivanie.",
  "Il preventivo è pronto.",
  "Pronto per martedì.",
  "Cerco l'agenda.",
  "Mi chiamo Marta.",
  "La chiamo domani.",
  "Grazie, buonasera.",
  "Va bene, martedì alle tre.",
  "Non chiamate più.",
  "Yes, go ahead.",
  "This is fine.",
  "Speaking.",
  "Call me tomorrow.",
])("takes the same person's words for what they are: %s", (text) => {
  expect(lineChange(text)).toBeUndefined();
});
