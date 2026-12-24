import type { PilotFacts, PilotGesture } from "@rakazo/contracts";
import { luhnValid, PILOT_NAME_MAX } from "@rakazo/contracts";
import { isDelicateName } from "./secondfire-delicate-names.js";

/**
 * `go`: a normal gesture of the job. `delicate` and `unsure`: a person decides this one.
 * `person`: Pilot must not do it at all, and leaves it to the person. `skip`: it would do nothing
 * useful there, so Freefall is told to try something else.
 */
type PilotVerdict = "go" | "delicate" | "unsure" | "person" | "skip";

const words = (list: string) => new RegExp(`\\b(?:${list.trim().split(/\s+/).join("|")})\\b`);

// Surely something to ask about. Only the text of the card depends on telling these from the rest:
// a button outside the closed list of harmless names is asked about as well.
const DELICATE = words(`
  invia(?:re|lo|la)? spedisci spedire pubblica(?:re)? posta(?:re)? paga(?:re)? acquista(?:re)? compra(?:re)?
  ordina(?:re)? prenota(?:re)? conferma(?:re)? elimina(?:re)? cancella(?:re)? rimuovi rimuovere svuota(?:re)?
  distruggi accedi accesso entra login esci uscire disconnetti(?:ti)? registrati iscriviti abbonati disdici
  disiscriviti firma(?:re)? approva(?:re)? rifiuta(?:re)? accetta(?:re)? accetto acconsento autorizza(?:re)?
  autorizzo trasferisci dona sottoscrivi rispondi inoltra condividi chiama archivia sposta sostituisci
  salva(?:re)? registra(?:re)? esegui avvia attiva disattiva installa disinstalla ripristina annulla scarica
  carica importa esporta modifica aggiungi crea genera collega scollega blocca sblocca invita segui
  send submit publish post pay buy purchase checkout order(?:\\s+now) place confirm delete remove empty erase
  destroy discard sign(?:in|out|up)? log\\s?(?:in|out|off) register subscribe unsubscribe join leave approve
  reject decline accept agree authorize allow grant deny transfer donate reply forward share call archive
  move replace save apply run start execute activate enable disable install uninstall restore cancel download
  upload import export edit add create generate connect disconnect block unblock invite follow like book
  reserve renew upgrade withdraw claim redeem verify
`);
// What these do depends on the page around them.
const AMBIGUOUS = words(`
  ok okay s[iì] yes no avanti continua continue prosegui procedi proceed prossimo next fatto done fine finish
  termina completa complete conclusione go vai invio enter tutto
`);
const PATH = words(`
  (?:log|sign)\\s?(?:out|off) esci disconnetti delete remove destroy erase elimina cancella rimuovi unsubscribe
  disiscrivi subscribe cancel annulla confirm conferma approve approva accept accetta reject rifiuta decline pay
  paga buy acquista checkout purchase send invia publish pubblica activate attiva enable disable disattiva
  archive archivia trash reset toggle execute run esegui vote like follow add aggiungi set update save salva
  sign firma verify transfer revoke grant invite
`);

/**
 * The words as they sound to a reader: invisible characters, accents, look-alike forms, capitals
 * and signs inside a word can hide one from the lists above.
 */
const plain = (text: string) =>
  text
    .normalize("NFKD")
    .replace(/[\p{M}\p{Cf}\p{Default_Ignorable_Code_Point}]/gu, "")
    // "PayNow", "deleteOrder12".
    .replace(/(?<=\p{Ll})(?=\p{Lu})|(?<=\p{Lu})(?=\p{Lu}\p{Ll})/gu, " ")
    .replace(/(?<=\p{L})(?=\p{N})|(?<=\p{N})(?=\p{L})/gu, " ")
    .toLowerCase()
    .replace(/['’_-]/g, " ");

/** As long as the longest word above, for one written a letter at a time. */
const LETTERS = 16;
/** Whether the words say it, also when they are cut in pieces: "p a g a", "in-via". */
function says(list: RegExp, text: string) {
  const read = plain(text);
  if (list.test(read)) return true;
  const parts = read.split(/[^\p{L}\p{N}]+/u).filter(Boolean);
  return parts.some((_, from) =>
    Array.from({ length: LETTERS }, (_, more) => parts.slice(from, from + more + 2)).some(
      (run) => run.length > 1 && list.exec(run.join(""))?.[0] === run.join(""),
    ),
  );
}

/** In the closed list of harmless names. The number of the record it opens may follow. */
function listed(name: string) {
  const code = /^.+ ([A-Z]{0,2}[-.]?\d+(?:[./-]\d+)*)$/.exec(name)?.[1];
  return !isDelicateName(name, code);
}

/** A name that can stand on a link that only opens a page of the same site, or on a choice in a form. */
function harmless(name: string) {
  if (listed(name)) return true;
  const text = plain(name);
  return (
    /[a-z0-9]/.test(text) &&
    // The lists above know only Italian and English, and other letters can imitate these.
    !/[^\P{L}a-z]/u.test(text) &&
    !says(DELICATE, name) &&
    // "Inviate" is an order to send too, as in the closed list.
    !/^\w+ate\b/.test(text) &&
    !says(AMBIGUOUS, name)
  );
}

const names = ({ text, words: more }: PilotFacts) => [...(text ? [text] : []), ...more];

/** Decoded as many times as a server could. Undefined when it never ends. */
function decoded(path: string) {
  let read = path.replaceAll("+", " ");
  for (let turn = 0; turn < 5; turn += 1) {
    let next: string;
    try {
      next = decodeURIComponent(read);
    } catch {
      return;
    }
    if (next === read) return read;
    read = next;
  }
  return;
}

function harmlessPath(path = "") {
  const read = decoded(path);
  return read !== undefined && !/[^\P{L}a-z]/u.test(plain(read)) && !says(PATH, read);
}

/** What an address may ask of a site besides a page: which one, and in what order. */
const READS = words(`
  p page pagina q query search s sort order dir filter view tab lang locale year month day date from to limit
  offset start end id category categoria type tipo status stato
`);
const plainQuery = (path = "") =>
  [...new URLSearchParams(path.split("#")[0]!.split("?")[1] ?? "").keys()].every(
    (key) => READS.exec(key)?.[0] === key,
  );

/** What a press on a link would do. Only one that plainly opens a page is more than a button. */
function follow({ link }: PilotFacts, all: string[], ask: PilotVerdict): PilotVerdict {
  if (!link?.path || !harmlessPath(link.path)) return ask;
  const name =
    link.to === "section" || (link.to === "page" && plainQuery(link.path)) ? harmless : listed;
  return ["page", "section", "route"].includes(link.to) && all.every(name) ? "go" : ask;
}

/** What a press on this control would do. */
function press(facts: PilotFacts): PilotVerdict {
  const all = names(facts);
  const ask = facts.purchase || all.some((name) => says(DELICATE, name)) ? "delicate" : "unsure";
  if (facts.disabled) return "skip";
  if (facts.role === "file") return "person";
  if (facts.role === "page") return "go";
  if (facts.purchase || facts.submits || facts.resets || facts.nested || facts.leads) return ask;
  if (!all.length) return ask;
  // Whatever the page calls it, a link does what its address says.
  if (facts.link) return follow(facts, all, ask);
  switch (facts.role) {
    case "checkbox":
    case "radio":
    case "option":
      return facts.deferred && !facts.script && all.every(harmless) ? "go" : ask;
    case "button":
    case "menuitem":
    case "combobox":
    case "treeitem":
    case "tab":
      // An icon says nothing to the person who reads the card, whatever name it was given.
      return facts.text && all.every(listed) ? "go" : ask;
    default:
      // A link without an address runs a script, and nothing says which.
      return ask;
  }
}

/** A click that only gives the keyboard to a field, or a place to the caret. */
function enterField(facts: PilotFacts): PilotVerdict {
  if (facts.disabled) return "skip";
  const { purchase, nested, submits, script, link, leads, input } = facts;
  const more = purchase || nested || submits || script || link || leads;
  // A field nobody can write in, or a part of the page made writable, may be a button in disguise.
  const writable = facts.role === "select" || (facts.editable && input !== "part");
  return more || !writable ? "unsure" : "go";
}

/** Fields where an arrow changes the value instead of moving the caret. */
const STEPPED = ["number", "date", "time", "month", "week", "datetime-local"];
const MOVES = ["up", "down", "left", "right", "home", "end", "pageup", "pagedown"];

/** Our own word on a gesture, from what is really under it. Freefall's own check comes on top. */
export function pilotVerdict(gesture: PilotGesture, facts: PilotFacts): PilotVerdict {
  const verdict = judge(gesture, facts);
  // Nobody can say yes to what a card cannot show whole.
  const long = facts.long || pilotTargetName(facts).length > PILOT_NAME_MAX;
  return long && (verdict === "delicate" || verdict === "unsure") ? "skip" : verdict;
}

function judge(gesture: PilotGesture, facts: PilotFacts): PilotVerdict {
  const { role } = facts;
  const text = role === "field";
  if (gesture.kind === "scroll")
    // Over these the wheel changes a value.
    return role === "slider" || role === "spinbutton" || (text && facts.input === "number")
      ? "skip"
      : "go";
  if (gesture.kind === "press" && ["tab", "shift+tab", "escape"].includes(gesture.key)) return "go";
  if (facts.secret) return "person";
  if (gesture.kind === "click") {
    return text || role === "select" ? enterField(facts) : press(facts);
  }
  if (role === "frame") return "person";
  if (gesture.kind === "type") {
    if (!text || !facts.editable) return "skip";
    if (/[\r\n]/.test(gesture.text) && !facts.lines) return "skip";
    return facts.words.some((name) => /\p{L}/u.test(name)) ? "go" : "unsure";
  }
  const { key } = gesture;
  if (key === "enter")
    // In a field it can send a form or a message.
    return text || role === "page" || facts.deferred ? "unsure" : press(facts);
  if (key === "space") {
    if (role === "page") return "go";
    return text ? (facts.editable ? "go" : "skip") : press(facts);
  }
  if (MOVES.includes(key)) {
    if (text) return facts.deferred || !STEPPED.includes(facts.input ?? "") ? "go" : "unsure";
    if (role === "select" || role === "radio") return facts.deferred ? "go" : "unsure";
    return ["page", "none", "link", "button", "tab", "menuitem", "treeitem", "combobox"].includes(
      role,
    )
      ? "go"
      : "unsure";
  }
  if (text) return facts.editable ? "go" : "skip";
  return role === "page" && key === "control+a" ? "go" : "unsure";
}

/** The digits of a payment card, however they are written. */
export function hasCardNumber(text: string): boolean {
  for (const [match] of text.matchAll(/\d(?:[ .-]?\d){12,18}/g)) {
    if (luhnValid(match.replace(/\D/g, ""))) return true;
  }
  return false;
}

/** What to show a person for what is under a gesture: what it says, then its other names, whole. */
export function pilotTargetName(facts: PilotFacts): string {
  return [...new Set(names(facts).filter(Boolean))].join(" · ");
}
