import { readFileSync } from "node:fs";
import type { PilotFacts, PilotGesture } from "@secondfire/contracts";
import { PilotPageReplySchema } from "@secondfire/contracts";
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
  // Only the number of a record may follow, never a word that looks like one.
  for (const name of ["Apri FT-2026/12", "Apri 14"]) expect(on(name), name).toBe("go");
  for (const name of ["Apri PAGA1", "Apri DEL1", "Apri P-A-G-A1"])
    expect(on(name), name).not.toBe("go");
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

it("follows a link of the same site only when its name surely shows something", () => {
  expect(on("Ordini", page("/orders/12"))).toBe("go");
  expect(on("Magazzino", page("/magazzino"))).toBe("go");
  expect(on("Apri scheda D14", page("/azione?id=14"))).toBe("go");
  // Opening an address can do these as well, and no list of words can hold them all.
  for (const name of [
    "Chiudi conto",
    "Rimborsa",
    "Bonifico",
    "Pagamento",
    "Addebita",
    "Carrello svuotato",
    "Bar Aurora",
  ])
    for (const more of [
      page("/x"),
      page("/azione-link?id=1"),
      { role: "checkbox", deferred: true },
    ])
      expect(on(name, more), name).not.toBe("go");
  expect(on("Ordini", page("/orders/12?action=delete"))).toBe("unsure");
  expect(on("Ordini", page("/account/log-out"))).toBe("unsure");
  expect(on("Esci", page("/"))).toBe("delicate");
  expect(on("Avanti", page("/2"))).toBe("unsure");
  expect(on("Оplata", page("/x"))).toBe("unsure");
  for (const to of ["site", "download", "script"] as const)
    for (const role of ["link", "button", "tab"])
      expect(on("Apri", { role, link: { to } }), to).toBe("unsure");
  // Without an address only a script knows what it does.
  expect(on("Apri", { role: "link" })).toBe("unsure");
  expect(on("Apri", { ...page("/ordini"), leads: "https://evil.example" })).toBe("unsure");
});

it("hears a word through everything that can hide it", () => {
  const hidden = `
    P\u034faga ora|El\ufe00imina|El\u0131mina|P\u0251\u0261\u0251|Pága|Ｐａｇａ|PayNow|PAYNow|P a g a|p.a.g.a|in-via|
    Inv\u034fia|pay2win|Αpri|c a n c e l l a r e|d.i.s.c.o.n.n.e.t.t.i.t.i|${"cancellare".split("").join("\u0301")}`;
  for (const name of hidden.split("|").map((text) => text.trim())) {
    expect(on(name, page("/x")), name).not.toBe("go");
    expect(on(name), name).not.toBe("go");
  }
});

it("asks about any word it does not know, whatever the page says the control is", () => {
  for (const name of [
    "Bezahlen",
    "Supprimer",
    "Chiudi conto",
    "Rimborsa",
    "Pagamento",
    "Magazzino",
  ])
    for (const role of ["button", "tab", "menuitem", "combobox"])
      expect(on(name, { role }), `${role} ${name}`).not.toBe("go");
  expect(on("Pagamenti", { role: "tab" })).toBe("go");
});

it("never goes on alone on a control of the pages that hide what they do", () => {
  // What the page helper reads there, on a real Chromium: test_pilot_hostile.py holds it to this.
  const file = "infra/sandboxes/computer/secondfire-freefall/tests/pilot_facts.json";
  const read = readFileSync(new URL(`../../../../${file}`, import.meta.url), "utf8");
  const digest = "a".repeat(64);
  const judged = Object.entries(JSON.parse(read)).map(([name, facts]) => {
    const target = { facts, seal: digest, site: "https://shop.example" };
    const reply = PilotPageReplySchema.parse({ ok: true, clock: 1, target });
    return [name, pilotVerdict(click, (reply as { target: { facts: PilotFacts } }).target.facts)];
  });
  expect(judged.length).toBeGreaterThan(25);
  // The browser itself stops what this one sends: its name and its markup are harmless.
  expect(judged.filter(([, verdict]) => verdict === "go")).toEqual([["submit", "go"]]);
  expect(Object.fromEntries(judged)).toMatchObject({ writable: "delicate", long: "delicate" });
  expect(Object.fromEntries(judged)).toMatchObject({ endless: "skip", nested: "delicate" });
});

it("reads an address as many times as a server could", () => {
  const hash = (to: "section" | "route", path: string) => ({ role: "link", link: { to, path } });
  for (const path of [
    "/orders/12?action=%2564elete",
    "/deleteOrder/12",
    "/delete12",
    "/orders/%64%65lete",
    "/ordini/el%C4%B1mina",
    "/x?q=%",
    "/orders#/delete",
  ])
    expect(on("Dettagli", page(path)), path).not.toBe("go");
  expect(on("Dettagli", page("/orders?page=2&sort=date"))).toBe("go");
  // An address only the page's own script reads is a button: its whole name must be known.
  expect(on("Bar Aurora", hash("section", "#aurora"))).toBe("unsure");
  expect(on("Ordine 12", hash("route", "#/orders/12"))).toBe("unsure");
  expect(on("Dettagli", hash("route", "#/orders/12"))).toBe("go");
  expect(on("Dettagli", hash("route", "#/account/delete"))).toBe("unsure");
});

it("gives the keyboard only to a field that is nothing else", () => {
  expect(pilotVerdict(click, field("Nome"))).toBe("go");
  for (const more of [
    { submits: true },
    { nested: true },
    { script: true },
    { purchase: true },
    { editable: false },
    { input: "part" },
  ])
    expect(pilotVerdict(click, field("Nome", more)), JSON.stringify(more)).toBe("unsure");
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
  for (const space of ["\u00a0", "\u202f", "\u2009", "\t", "\n", "\u0085", " - "])
    expect(hasCardNumber("4242 4242 4242 4242".replaceAll(" ", space))).toBe(true);
  expect(hasCardNumber("carta 4242\u00a04242\u00a04242\u00a04242")).toBe(true);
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
  const tick = { role: "checkbox", words: ["Archiviati"] };
  expect(on("", { ...tick, deferred: true })).toBe("go");
  // The card of the button that sends the form does not say what was ticked before.
  expect(on("", { ...tick, deferred: true, words: ["Urgente"] })).toBe("unsure");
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
  // Whole, however long: what cannot be shown whole is not pressed, and nobody is asked.
  const long = "Apri il riepilogo della pratica ".repeat(12);
  const words = ["Paga 900 EUR"];
  expect(pilotTargetName(named(long, { words }))).toContain("Paga 900 EUR");
  expect(on(long, { words })).toBe("delicate");
  expect(on(long.repeat(5), { words })).toBe("skip");
  expect(on("Paga", { long: true })).toBe("skip");
});
