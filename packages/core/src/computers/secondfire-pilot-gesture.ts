import type { PilotFacts, PilotGesture } from "@rakazo/contracts";
import { luhnValid } from "@rakazo/contracts";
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

const plain = (text: string) =>
  text
    .normalize("NFKC")
    .toLowerCase()
    .replace(/['’_-]/g, " ");

/** A name that can stand on something the page only shows: a link, a tab, a menu that opens. */
function harmless(name: string) {
  if (!isDelicateName(name)) return true;
  const text = plain(name);
  return (
    /\p{L}|\p{N}/u.test(text) &&
    // The lists above know only Italian and English, and letters of other scripts can imitate ours.
    /^[\p{Script=Latin}\p{Script=Common}\p{Script=Inherited}]*$/u.test(text) &&
    !DELICATE.test(text) &&
    // "Inviate" is an order to send too, as in the closed list.
    !/^\w+ate\b/.test(text) &&
    !AMBIGUOUS.test(text)
  );
}

/** In the closed list of harmless names. The code of the record it opens may follow. */
function listed(name: string) {
  const code = /^.+ ([A-Z0-9./-]*\d[A-Z0-9./-]*)$/.exec(name)?.[1];
  return !isDelicateName(name, code);
}

const names = ({ text, words: more }: PilotFacts) => [...(text ? [text] : []), ...more];

function harmlessPath(path = "") {
  let read: string;
  try {
    read = decodeURIComponent(path);
  } catch {
    return false;
  }
  return !PATH.test(plain(read).replace(/[^\p{L}\p{N}]+/gu, " "));
}

/** What a press on this control would do. */
function press(facts: PilotFacts): PilotVerdict {
  const all = names(facts);
  const ask =
    facts.purchase || all.some((name) => DELICATE.test(plain(name))) ? "delicate" : "unsure";
  if (facts.disabled) return "skip";
  if (facts.role === "file") return "person";
  if (facts.purchase || facts.submits || facts.resets || facts.nested || !all.length) return ask;
  const shown = all.every(harmless);
  const { link } = facts;
  switch (facts.role) {
    case "page":
      return "go";
    case "field":
    case "select":
      return "go";
    case "checkbox":
    case "radio":
    case "option":
      return facts.deferred && shown ? "go" : ask;
    case "link":
      // A link can only ask the site for a page. One that runs a script is a button.
      if (link?.to === "page") return shown && harmlessPath(link.path) ? "go" : ask;
      if (link?.to === "section") return shown ? "go" : ask;
      if (link && link.to !== "script") return ask;
      break;
    case "tab":
      if (!link) return shown && facts.text ? "go" : ask;
      break;
    case "button":
    case "menuitem":
    case "combobox":
    case "treeitem":
      break;
    default:
      return ask;
  }
  if (link?.to === "site" || link?.to === "download") return ask;
  if (link?.to === "page" && !harmlessPath(link.path)) return ask;
  // An icon says nothing to the person who reads the card, whatever name it was given.
  if (!facts.text) return ask;
  if (all.every(listed)) return "go";
  return facts.shows && shown ? "go" : ask;
}

/** Fields where an arrow changes the value instead of moving the caret. */
const STEPPED = ["number", "date", "time", "month", "week", "datetime-local"];
const MOVES = ["up", "down", "left", "right", "home", "end", "pageup", "pagedown"];

/** Our own word on a gesture, from what is really under it. Freefall's own check comes on top. */
export function pilotVerdict(gesture: PilotGesture, facts: PilotFacts): PilotVerdict {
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
    if (role === "page" || text || role === "select")
      return facts.disabled ? "skip" : facts.purchase || facts.nested ? "unsure" : "go";
    return press(facts);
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

/** What to show a person for what is under a gesture: what it says, then its other names. */
export function pilotTargetName(facts: PilotFacts): string {
  const all = [...new Set(names(facts).filter(Boolean))].join(" · ");
  return all.length > 240 ? `${all.slice(0, 239)}…` : all;
}
