import type { PilotFacts, PilotGesture } from "@rakazo/contracts";
import { expect, it } from "vitest";
import { hasCardNumber, pilotTargetName, pilotVerdict } from "./secondfire-pilot-gesture.js";

const click: PilotGesture = { kind: "click", x: 1, y: 1 };
const press = (key: string) => ({ kind: "press", key }) as PilotGesture;
const type = (text: string): PilotGesture => ({ kind: "type", text });
const named = (text: string, more: Partial<PilotFacts> = {}): PilotFacts => ({
  role: "button",
  text,
  words: [text].filter(Boolean),
  ...more,
});
const on = (text: string, more?: Partial<PilotFacts>, gesture: PilotGesture = click) =>
  pilotVerdict(gesture, named(text, more));
const page = (path: string) => ({ role: "link", link: { to: "page" as const, path } });
const field = (name: string, more: Partial<PilotFacts> = {}): PilotFacts => ({
  role: "field",
  text: "",
  words: name ? [name] : [],
  editable: true,
  input: "text",
  ...more,
});

it("presses a button only when everything it says is in the closed list", () => {
  for (const name of ["Apri", "Apri scheda D14", "Vedi dettagli", "Filtra", "Indietro", "2"])
    expect(on(name), name).toBe("go");
  for (const name of ["OK", "Avanti", "Sì", "Continua", "Valuta", "Apri scheda cliente Rossi"])
    expect(on(name), name).toBe("unsure");
  for (const name of ["Invia", "Paga ora", "Elimina", "Accedi", "Firma", "Pubblica", "Place order"])
    expect(on(name), name).toBe("delicate");
  // A harmless face on something that says otherwise elsewhere.
  expect(on("Apri", { words: ["Apri", "Elimina la scheda"] })).toBe("delicate");
  expect(on("Apri", { nested: true })).toBe("unsure");
  expect(on("Apri", { purchase: true })).toBe("delicate");
});

it("asks about whatever has no readable name", () => {
  expect(on("")).toBe("unsure");
  // An icon named for screen readers only: the person would not find that name on the screen.
  expect(on("", { words: ["Apri"] })).toBe("unsure");
  for (const role of ["drawn", "frame", "none", "other", "slider"])
    expect(on("Apri", { role }), role).toBe("unsure");
});

it("asks before a form is sent, by its button or with Enter", () => {
  expect(on("Cerca", { submits: true })).toBe("unsure");
  expect(on("Invia", { submits: true })).toBe("delicate");
  expect(on("Apri", { resets: true })).toBe("unsure");
  expect(pilotVerdict(press("enter"), field("Cerca"))).toBe("unsure");
  expect(pilotVerdict(press("enter"), field("Messaggio", { lines: true }))).toBe("unsure");
  expect(on("Invia", {}, press("enter"))).toBe("delicate");
  expect(on("Elimina", {}, press("space"))).toBe("delicate");
  expect(on("Apri", {}, press("enter"))).toBe("go");
});

it("follows a link that only opens a page of the same site", () => {
  expect(on("Magazzino", page("/magazzino"))).toBe("go");
  expect(on("Ordini", page("/orders/12"))).toBe("go");
  expect(on("Magazzino", page("/orders/12?action=delete"))).toBe("unsure");
  expect(on("Magazzino", page("/account/log-out"))).toBe("unsure");
  expect(on("Esci", page("/"))).toBe("delicate");
  expect(on("Avanti", page("/2"))).toBe("unsure");
  expect(on("Оplata", page("/x"))).toBe("unsure");
  for (const to of ["site", "download", "script"] as const)
    expect(on("Magazzino", { role: "link", link: { to } }), to).toBe("unsure");
  expect(on("Magazzino", { role: "tab" })).toBe("go");
  expect(on("Azioni", { shows: true })).toBe("go");
  expect(on("Elimina", { shows: true })).toBe("delicate");
});

it("leaves passwords, cards and what it cannot see into to the person", () => {
  for (const secret of ["password", "card"] as const) {
    expect(pilotVerdict(click, field("x", { secret }))).toBe("person");
    expect(pilotVerdict(type("a"), field("x", { secret }))).toBe("person");
    expect(pilotVerdict(press("control+a"), field("x", { secret }))).toBe("person");
    expect(pilotVerdict(press("tab"), field("x", { secret }))).toBe("go");
  }
  expect(on("", { role: "frame" }, type("a"))).toBe("person");
  expect(on("Allega", { role: "file" })).toBe("person");
  expect(hasCardNumber("la carta è 4242 4242 4242 4242")).toBe(true);
  expect(hasCardNumber("ordine 1234567890123")).toBe(false);
});

it("writes only in a field, and asks when the field has no name", () => {
  expect(pilotVerdict(type("Lampada"), field("Nome"))).toBe("go");
  expect(pilotVerdict(type("Lampada"), field(""))).toBe("unsure");
  expect(pilotVerdict(type("a\nb"), field("Nome"))).toBe("skip");
  expect(pilotVerdict(type("a\nb"), field("Note", { lines: true }))).toBe("go");
  expect(on("Apri", {}, type("a"))).toBe("skip");
  expect(pilotVerdict(type("a"), { role: "page", text: "", words: [] })).toBe("skip");
});

it("changes a choice alone only where a button still has to send it", () => {
  const tick = { role: "checkbox", words: ["Urgente"] };
  expect(on("", { ...tick, deferred: true })).toBe("go");
  expect(on("", tick)).toBe("unsure");
  expect(on("", { ...tick, deferred: true, words: ["Accetto le condizioni"] })).toBe("delicate");
  expect(on("", { role: "select", deferred: true }, press("down"))).toBe("go");
  expect(on("", { role: "select" }, press("down"))).toBe("unsure");
  expect(
    pilotVerdict({ kind: "scroll", x: 1, y: 1, dx: 0, dy: 9 }, field("Q", { input: "number" })),
  ).toBe("skip");
  expect(on("", { role: "page" }, press("delete"))).toBe("unsure");
});

it("shows the person every different name of a control", () => {
  expect(pilotTargetName(named("Apri", { words: ["Apri", "Elimina la scheda", "Apri"] }))).toBe(
    "Apri · Elimina la scheda",
  );
  expect(pilotTargetName(named("", { words: [] }))).toBe("");
  const long = pilotTargetName(named("a".repeat(300)));
  expect(long).toHaveLength(240);
  expect(long.endsWith("…")).toBe(true);
});
