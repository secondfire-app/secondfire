// @vitest-environment node

import { fileURLToPath } from "node:url";
import type { Messages } from "@lingui/core";
import { i18n } from "@lingui/core";
import { t } from "@lingui/core/macro";
import { pilotCard } from "@secondfire/contracts";
import { compileSecondfireCatalog } from "@secondfire/i18n/secondfire-compile-catalog";
import {
  cardSummary,
  freefallMessages,
  freefallPreview,
  freefallRuleLabel,
  loginSummary,
  temporaryActions,
} from "@secondfire/i18n/secondfire-freefall-actions";
import { pilotHistoryLine, pilotUnsent } from "@secondfire/i18n/secondfire-pilot-history";
import {
  pilotSitesLabel,
  pilotTurnCard,
  pilotTurnLine,
} from "@secondfire/i18n/secondfire-pilot-turn";
import { errorText } from "@secondfire/i18n/user-error";
import { afterEach, beforeAll, expect, it } from "vitest";

let messages: Messages;
let englishMessages: Messages;

beforeAll(async () => {
  const filename = fileURLToPath(
    new URL("../../../../../packages/i18n/locales/it/messages.po", import.meta.url),
  );
  const { source } = await compileSecondfireCatalog(filename);
  const moduleUrl = `data:text/javascript,${encodeURIComponent(source)}`;
  ({ messages } = await import(/* @vite-ignore */ moduleUrl));

  const enFilename = fileURLToPath(
    new URL("../../../../../packages/i18n/locales/en/messages.po", import.meta.url),
  );
  const enCompiled = await compileSecondfireCatalog(enFilename);
  const enModuleUrl = `data:text/javascript,${encodeURIComponent(enCompiled.source)}`;
  ({ messages: englishMessages } = await import(/* @vite-ignore */ enModuleUrl));
});

afterEach(() => {
  i18n.loadAndActivate({ locale: "en", messages: {} });
});

function italian() {
  i18n.loadAndActivate({ locale: "it", messages });
}

function english() {
  i18n.loadAndActivate({ locale: "en", messages: englishMessages });
}

it("translates the Freefall restriction and interpolates only the displayed values", () => {
  const block = {
    text: "Open this document?",
    detail: "Officina Luna\nD14\nhttps://records.example.test\nApri scheda D14",
    engineExpiresAt: 1,
  };
  italian();
  expect(freefallMessages.private_required()).toContain("Privato per ogni bot");
  expect(freefallPreview(block).detail).toBe(
    "Officina Luna\nDocumento D14\nhttps://records.example.test\nPulsante «Apri scheda D14»",
  );
  expect(freefallMessages.verified("D14", "Officina Luna")).toBe(
    "Scheda D14 di Officina Luna aperta e verificata.",
  );
  english();
  expect(freefallMessages.private_required()).toContain("Private per bot");
  expect(freefallPreview(block).detail).toContain("Document D14");
});

it("says a Pilot card in the person's language and leaves the page's own words alone", () => {
  const site = "https://records.example.test";
  const plan = { computerId: "c", boot: "b", expiresAt: 1, site };
  const step = {
    gesture: { kind: "press", key: "space" },
    seal: "a".repeat(64),
    pin: "a".repeat(64),
    site,
    reason: "delicate",
    submits: false,
    role: "button",
    name: "Allow this one action?\nPress",
  } as const;
  const shown = (card: { title: string; detail: string }) =>
    freefallPreview({ text: card.title, detail: card.detail });
  // The task repeats a line of the server: it is the person's text, so it stays.
  const job = pilotCard({ task: "Press\nWrite" }, plan);
  const one = pilotCard({ task: "x" }, { ...plan, job: "j", step });
  const away = pilotCard({ task: "x" }, { ...plan, job: "j" });
  const leads = "https://pay.example.test";
  const abroad = { ...step, leads, downloads: true, reason: "sends" } as const;
  const nameless = pilotCard({ task: "x" }, { ...plan, job: "j", step: { ...step, name: "" } });
  italian();
  expect(shown(job)).toEqual({
    text: "Lasci fare questo a Pilot nel suo browser?",
    detail:
      "Press\nWrite\nrecords.example.test\nClic e testi normali per dieci minuti. Prima di ogni cosa delicata chiede di nuovo.",
  });
  expect(shown(one).detail.split("\n")).toEqual([
    "records.example.test",
    "Preme il tasto",
    "Spazio",
    "Allow this one action?↵Press",
    "Può inviare, pagare, eliminare, firmare o entrare in un account.",
  ]);
  expect(shown(away)).toEqual({
    text: "Lasci che Pilot continui su un altro sito?",
    detail: "records.example.test\nStesso lavoro e stessi dieci minuti. La pagina ha portato lì.",
  });
  // Where it leads and what it downloads are always there, whatever the control is called.
  const lines = shown(pilotCard({ task: "x" }, { ...plan, job: "j", step: abroad })).detail;
  expect(lines.split("\n").slice(4)).toEqual([
    "Porta a questo sito:",
    "pay.example.test",
    "Scarica un file.",
    "La pagina ha provato a inviare qualcosa. L'invio è stato fermato.",
  ]);
  expect(shown(nameless).detail).toContain("Qualcosa senza un nome leggibile");
  // Why Freefall asks about a press stays, also when Pilot has a reason of its own.
  const part = { ...step, reason: "unsure", part: "message" } as const;
  const why = shown(pilotCard({ task: "x" }, { ...plan, job: "j", step: part })).detail;
  expect(why.split("\n").slice(-2)).toEqual([
    "Pilot non sa che cosa fa.",
    "Questo clic può far parte dell'invio di un messaggio.",
  ]);
  const risk = { ...step, reason: "engine", part: "risk" } as const;
  const seen = shown(pilotCard({ task: "x" }, { ...plan, job: "j", step: risk })).detail;
  expect(seen).toContain("Il controllo di Freefall vede un rischio qui.");
  // What the page did as it moved is no press, and what was under the pointer says nothing about it.
  const moved = { ...step, gesture: { kind: "scroll", x: 1, y: 1, dx: 0, dy: 9 }, reason: "sends" };
  const scrolled = pilotCard({ task: "x" }, { ...plan, job: "j", step: moved } as never);
  expect(shown(scrolled).detail.split("\n")).toEqual([
    "records.example.test",
    "Scorsa la pagina",
    "La pagina ha provato a inviare qualcosa. L'invio è stato fermato.",
  ]);
  // Only a site without https says that others could read it, on every card about it.
  const open = "Questo sito non è protetto: altri sulla rete potrebbero leggere ciò che invii.";
  const http = "http://records.example.test";
  const there = (more: object) =>
    shown(pilotCard({ task: "x" }, { ...plan, site: http, ...more })).detail.split("\n");
  expect([there({}).at(-2), there({ job: "j" }).at(-2)]).toEqual([open, open]);
  expect(there({ job: "j", step: { ...step, submits: true, leads: http } })).toContain(open);
  expect(there({ job: "j", step: { ...step, site: http } })).toContain(open);
  english();
  expect(shown(one)).toEqual({ text: one.title, detail: one.detail });
});

it("puts every line of a send in its place, and none that a page wrote as one of ours", () => {
  const site = "https://posta.example";
  const digest = "a".repeat(64);
  const draft = {
    title: "Nuovo",
    seal: digest,
    fields: [{ kind: "text", label: "A", value: "The time of the send" }],
    unseen: [
      { name: "iban", value: "IT60X0542811101123456789123" },
      { name: "csrf", value: "", what: "code", quiet: true },
    ],
  } as const;
  const adds = [
    { name: "", value: "/api/send", what: "address" },
    { name: "at", value: "", what: "time" },
    { name: "start", value: "2027-01-14T09:30:00Z", local: "2027-01-14 10:30" },
    { name: "x-auth", value: "", what: "access", length: 43 },
  ] as const;
  const card = pilotCard(
    { task: "x" },
    {
      ...{ computerId: "c", boot: "b", expiresAt: 1, job: "j" },
      step: {
        ...{ seal: digest, pin: digest, site, reason: "sends", submits: true, role: "button" },
        gesture: { kind: "click", x: 1, y: 1 },
        name: "Invia",
        draft: { ...draft, fields: [...draft.fields], unseen: [...draft.unseen] },
        adds: [...adds],
      },
    },
  );
  italian();
  expect(cardSummary({ text: card.title, detail: card.detail })).toMatchObject({
    rows: [{ label: "A", value: "The time of the send" }],
    address: { title: "Va a questo indirizzo del sito:", value: "/api/send" },
    adds: {
      rows: [
        { label: "iban", value: "IT60X0542811101123456789123" },
        { label: "at", value: "L'ora dell'invio" },
        {
          label: "start",
          value: "2027-01-14T09:30:00Z\nSul computer del bot corrisponde a:\n2027-01-14 10:30",
        },
        {
          label: "x-auth",
          value:
            "Valore nascosto: sembra una chiave, ma Pilot non può esserne certo. Se non te lo aspetti, rispondi no.\nNumero di caratteri:\n43",
        },
      ],
    },
    quiet: { rows: [{ label: "csrf", value: "Un codice tecnico" }] },
  });
  const detail = card.detail.replace("Press\nInvia\n", "Page scrolled\n");
  expect(cardSummary({ text: card.title, detail })).toMatchObject({
    place: ["posta.example", "Nuovo", "Scorsa la pagina"],
    rows: [{ label: "A" }],
  });
});

it("replaces visible Rakazo brand text in compiled English catalog", () => {
  english();
  expect(t`Rakazo`).toBe("Secondfire");
  expect(t`Allow Rakazo to use Speech Recognition and the microphone in System Settings.`).toBe(
    "Allow Secondfire to use Speech Recognition and the microphone in System Settings.",
  );
  expect(t`Open Rakazo`).toBe("Open Secondfire");
  expect(t`Try with Rakazo credits`).toBe("Try with Secondfire credits");
});

it("names the bot style Secondfire in Italian", () => {
  italian();
  expect(t`Rakazo`).toBe("Secondfire");
  expect(t`Original`).toBe("Originale");
});

it("distinguishes Tasks from Activity in Italian", () => {
  italian();
  expect(t`Tasks`).toBe("Compiti");
  expect(t`Activity`).toBe("Attività");
  expect(t`All tasks`).toBe("Tutti i compiti");
});

it("translates shared memory labels into Italian", () => {
  italian();
  expect(t`Shared memory`).toBe("Memoria condivisa");
  expect(t`Every bot in a space reads its memory and keeps it up to date.`).toBe(
    "Ogni bot di uno spazio legge questa memoria e la tiene aggiornata.",
  );
  expect(t`Every bot reads this memory and keeps it up to date.`).toBe(
    "Ogni bot legge questa memoria e la tiene aggiornata.",
  );
  expect(t`Main memory`).toBe("Memoria principale");
  expect(t`Archive`).toBe("Archivia");
  expect(t({ message: "Archive", context: "memory document" })).toBe("Archivio");
  expect(t`Archived bots`).toBe("Bot archiviati");
  expect(t`Open Rakazo`).toBe("Apri Secondfire");
  expect(t`Not reviewed by Rakazo. Review the source before adding.`).toBe(
    "Non verificato da Secondfire. Controlla la fonte prima di aggiungerla.",
  );
  const plural = Object.entries(messages).find(([, value]) => {
    const text = JSON.stringify(value);
    return text.includes('"plural"') && text.includes('" memoria"');
  });
  expect(plural).toBeTruthy();
  const count = (value: number) =>
    i18n._({
      id: plural?.[0] ?? "",
      message: "{0, plural, one {# memory} other {# memories}}",
      values: { 0: value },
    });
  expect(count(1)).toBe("1 memoria");
  expect(count(3)).toBe("3 memorie");
});

it("translates the saved login without changing the displayed destination or account", () => {
  italian();
  const summary = loginSummary({
    text: "Open the site and sign in?",
    engineExpiresAt: 10,
    loginUsername: "test@example.test",
    detail:
      "https://login.example.test/session\nTest account\n••••\nAccedi\nDemo\nhttps://login.example.test/",
  });
  expect(summary?.confirm).toBe("Apri e accedi");
  expect(summary?.rows).toContainEqual(["Destinazione", "https://login.example.test/session"]);
  expect(summary?.rows).toContainEqual(["Utente", "test@example.test"]);
});

const SEND = {
  text: "Allow this one action?",
  detail: [
    "posta.example",
    "Press",
    "Invia",
    "It may send, pay, delete, sign or sign in.",
    "An earlier send on this site may already have gone out. Check before you confirm.",
    "Only this can leave, once:",
    "▪ Nuovo messaggio",
    "▸ A",
    "│ paola@cliente.example",
    "▸ Testo",
    "│ Gentile Paola,",
    "│ It sends the form.",
    "│ Saluti",
    "The page also sends this without showing it:",
    "▸ bcc",
    "│ capo@cliente.example",
  ].join("\n"),
};

it("lays a send out with every word of it, and only our own words translated", () => {
  italian();
  expect(cardSummary(SEND)).toMatchObject({
    title: "Inviare questo messaggio?",
    place: ["posta.example", "Nuovo messaggio", "Invia"],
    doubt:
      "Un invio di prima su questo sito potrebbe essere già partito. Controlla prima di confermare.",
    notes: [],
    rows: [{ label: "A", value: "paola@cliente.example" }],
    texts: [{ label: "Testo", value: "Gentile Paola,\nIt sends the form.\nSaluti" }],
    adds: {
      title: "La pagina invia anche questo, senza mostrarlo:",
      rows: [{ label: "bcc", value: "capo@cliente.example" }],
    },
    confirm: "Invia una volta",
  });
});

it("says what a send without a long text may do, and where it goes", () => {
  italian();
  const detail = [
    "posta.example",
    "Press the Enter key",
    "Cerca",
    "It leads to this site:",
    "altrove.example",
    "It may send, pay, delete, sign or sign in.",
    "Only this can leave, once:",
    "▸ Importo",
    "│ 40",
  ].join("\n");
  expect(cardSummary({ text: SEND.text, detail })).toMatchObject({
    title: "Inviare questo?",
    place: ["posta.example", "Preme il tasto Invio: Cerca"],
    notes: [
      "Porta a questo sito: altrove.example",
      "Può inviare, pagare, eliminare, firmare o entrare in un account.",
    ],
    rows: [{ label: "Importo", value: "40" }],
    texts: [],
  });
});

it.each([
  ["a line nobody knows", `${SEND.detail}\nNew kind of line`],
  ["a value before any field", SEND.detail.replace("▸ A\n", "")],
  ["no message", SEND.detail.split("\n").slice(0, 5).join("\n")],
])("keeps the plain card for a send with %s", (_name, detail) => {
  italian();
  expect(cardSummary({ text: SEND.text, detail })).toBeUndefined();
});

it("tells what Pilot did, how it ended and who said yes", () => {
  const line = (entry: object) =>
    pilotHistoryLine({
      id: "1",
      runId: "1",
      at: "2026-01-01T10:18:00Z",
      site: "https://posta.example",
      action: "send",
      control: "Invia",
      result: "uncertain",
      consent: "step",
      confirmedBy: "Marta",
      confirmedAt: "2026-01-01T10:18:00Z",
      ...entry,
    });
  // A text with a name in it stays English here: the stand-in of the macro cannot translate it.
  english();
  const { time } = line({});
  expect(line({})).toMatchObject({
    action: "Pressed “Invia”",
    site: "posta.example",
    answer: `Yes from Marta, ${time}`,
    uncertain: true,
  });
  // The yes to the whole work is told once, on its own line.
  expect(line({ action: "open", consent: "job", result: "done" }).answer).toBeUndefined();
  expect(line({ action: "job", consent: "job", result: "refused" }).answer).toBe(
    `No from Marta, ${time}`,
  );
  italian();
  expect(line({}).result).toBe("Esito incerto");
  // What reached the page is not told as done, and what was only asked is not told as stopped.
  expect(line({ action: "click", result: "done" }).result).toBe("Eseguito sulla pagina");
  expect(line({ action: "open", result: "done" }).result).toBe("Fatto");
  expect(line({ result: "asked" }).result).toBe("Ha chiesto prima di farlo");
  // A yes nothing was done with is no action.
  expect(line({ result: "allowed" }).result).toBe("Non fatto");
  expect(line({ action: "click", result: "stopped" })).toMatchObject({
    result: "Premuto. La pagina voleva mandare anche altro e Pilot l'ha fermato: esito incerto",
    uncertain: true,
  });
  // The page of a link is there. It is neither done nor uncertain, and what is missing is said.
  expect(line({ action: "click", result: "opened" })).toMatchObject({
    result:
      "Pagina aperta. Alcune parti possono mancare: Pilot ha fermato quello che la pagina voleva mandare da sola.",
    uncertain: false,
  });
  // A page that was late says so, also when something of it was stopped too.
  expect(line({ action: "open", result: "done", slow: true }).result).toBe(
    "Pagina aperta, ma non del tutto caricata: il tempo è finito. Può mancare qualche parte.",
  );
  expect(line({ action: "open", result: "opened", slow: true })).toMatchObject({
    result:
      "Pagina aperta, ma non del tutto caricata: il tempo è finito. Può mancare qualche parte. Pilot ha anche fermato dati che la pagina voleva inviare da sola.",
    uncertain: false,
  });
  // Nobody pressed anything here.
  expect(line({ action: "open", result: "stopped" }).result).not.toContain("Premuto");
  expect(line({ action: "scroll", result: "stopped" }).result).not.toContain("Premuto");
  expect(line({ result: "expired" }).result).toBe("Scaduta senza risposta: non è partita");
  expect(line({ result: "moved" }).result).toBe("La pagina è cambiata prima del sì: non è partita");
  expect(line({ action: "closed", result: "done" })).toMatchObject({
    action:
      "Pilot ha chiuso questa pagina perché aveva fermato qualcosa che stava per partire. Quello che c'era scritto sopra può essere andato perso.",
    result: "",
  });
  expect(line({ action: "dropped", result: "done" }).action).toMatch(
    /^Su questo sito c'erano invii in sospeso da prima di questo lavoro\. .* mandalo di nuovo\.$/,
  );
  expect(line({ action: "login", yesEnded: true, result: "skipped" })).toMatchObject({
    action:
      "“Consenti sempre” non vale più per questo sito: in due lavori di fila non ho potuto verificare l'accesso. La prossima volta te lo chiedo prima di entrare.",
    result: "",
  });
  expect(line({ action: "open", byPerson: true, result: "done" })).toMatchObject({
    action: "Hai usato tu il browser di Pilot",
    result: "",
  });
  expect(pilotUnsent("expired")).toMatch(/^Sono passati dieci minuti senza risposta\./);
  expect(pilotUnsent("moved")).toMatch(/^La pagina è cambiata mentre aspettavo la tua risposta\./);
});

it("asks the person to sign in by themselves in their language", () => {
  italian();
  const ask = { kind: "ask", text: "", pilotSignIn: { site: "https://posta.example" } } as const;
  const late = { ...ask, status: "answered", answer: "deny", expired: true } as const;
  expect(pilotTurnCard(late).note).toBe(
    "Sono passati dieci minuti. Per riprovare, chiedilo di nuovo al bot.",
  );
  expect(pilotTurnCard({ ...late, pilotSignIn: { ...ask.pilotSignIn, closed: true } }).note).toBe(
    "Sono passati dieci minuti e il browser di Pilot è stato chiuso. Per riprovare, chiedilo di nuovo al bot.",
  );
  expect(pilotTurnLine()).toBe("Pilot è fermo e non legge quello che scrivi");
  expect(pilotSitesLabel()).toBe("Siti dove Pilot è entrato");
  // The stand-in of the macro cannot translate a text with a name in it.
  const all = JSON.stringify(messages);
  expect(all).toContain(", poi premi «Ho finito».");
  expect(all).toContain(" chiede ancora di entrare. Pilot si è fermato.");
});

// SECONDFIRE: browser-consent
it("localizes the script warning without changing the saved question", () => {
  const block = {
    text: "Run this browser script? You can only allow it once because permanent permission would also cover other scripts.",
  };
  italian();
  expect(freefallPreview(block).text).toBe(
    "Eseguire questo script nel browser? Puoi consentirlo solo una volta perché un permesso permanente varrebbe anche per altri script.",
  );
  english();
  expect(freefallPreview(block).text).toBe(block.text);
});

// SECONDFIRE: browser-work
it("explains the scope only while the matching job action is available", () => {
  const block = {
    text: "Read the title on https://pages.example.test?",
    status: "pending",
    browserWork: true,
    actions: [{ id: "allow" }, { id: "deny" }],
  };
  italian();
  expect(
    temporaryActions(
      [
        { id: "allow", label: "Allow once" },
        { id: "deny", label: "Deny" },
      ],
      undefined,
      true,
    )?.[1]?.label,
  ).toBe("Consenti per questo lavoro");
  expect(
    freefallRuleLabel({ actionKind: "browser_act", browserWork: "title and headings" }),
  ).toContain("titolo e intestazioni");
  expect(errorText(new Error("This temporary permission is no longer available."))).toContain(
    "permesso temporaneo",
  );
  const question = "Leggere il titolo su https://pages.example.test?";
  expect(freefallPreview(block).text).toContain(question);
  expect(freefallPreview(block).text).toContain("il titolo e le intestazioni");
  expect(
    freefallPreview({ ...block, text: "Read the visible text on https://pages.example.test?" })
      .text,
  ).toContain("rileggere il testo visibile");
  expect(freefallPreview(block, false).text).toBe(question);
  expect(freefallPreview({ ...block, status: "answered" }).text).toBe(question);
  expect(freefallPreview({ ...block, browserWork: false }).text).toBe(question);
  expect(freefallPreview({ ...block, actions: [] }).text).toBe(question);
  english();
  expect(freefallPreview(block).text).toContain("30 minutes");
});
