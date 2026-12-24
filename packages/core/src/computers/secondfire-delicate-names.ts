// Tells whether a control, judged only by its visible name, may send, sign, approve, pay, order,
// delete or sign in. Italian and English. A name that merely lists or shows such things is not
// delicate, but only when every word that decides it is known here: any doubt means delicate.

const set = (words: string) => new Set(words.trim().split(/\s+/));
const oneOf = (words: string) => words.trim().split(/\s+/).join("|");

// Object pronouns joined to an Italian verb: "inviala", "inviagliela", "iscriviti".
const CLITIC = "(?:(?:me|te|ce|ve|se|glie)?(?:l[aeio]|ne)|mi|ti|ci|vi|si|gli)?";
const verbs = (stems: string, endings: string) =>
  new RegExp(`^(?:${oneOf(stems)})(?:${endings})${CLITIC}$`);
const LATER = "er(?:o|ai?|emo|ete|anno|ebbe)";

const ITALIAN_VERBS = [
  verbs(
    `accett acquist addebit annull approv autorizz cancell cestin compr conferm controfirm
     convalid don elimin finalizz firm inoltr invi invit liquid ordin prelev prenot reinvi
     resett rimbors rinnov rinvi riordin storn svuot`,
    `i|o|a|i?amo|ano|ino|ando|are?|${LATER}`,
  ),
  // A stem in c or g takes an h, which also keeps "pagine" (pages) out of "pagare" (to pay).
  verbs("autentic deleg notific pag revoc", `hi|o|a|hiamo|ano|hino|ando|are?|h${LATER}`),
  verbs(
    `acced conced conclud condivid distrugg evad iscriv proced resping rimuov rispond sottoscriv
     trasmett vend emett`,
    `[oiea]|iamo|ono|ano|endo|ere?|${LATER}`,
  ),
  verbs("consent disd sped trasfer", "isc[oiae]|isc[oa]no|[oiea]|iamo|endo|ire?|ir(?:o|ai?|emo)"),
  // Irregular, or a stem that would also catch harmless words such as "rifiuti" and "pubblico".
  verbs(
    `abbona deposita disdici entra esegui manda pubblica pubblichi pubblichiamo registra ricarica
     rifiuta salda valida versa`,
    "(?:re?)?",
  ),
];

const ENGLISH_VERBS = set(`
  accept accepting agree allow allowing approve approving authenticate authorise authorising
  authorize authorizing bid bin book booking buy buying cancel canceling cancelling charge charging
  checkout clear confirm confirming decline delete deleting deny destroy discard donate donating
  enter erase erasing esign execute finalise finalize forward grant granting invite inviting
  overwrite pagopa passkey password pay paying paypal post posting proceed publish publishing purge
  register reject rejecting remove removing renew renewing reorder repay reply resend reset revoke
  revoking sell selling send sending share sharing sign signing signup submit submitting subscribe
  subscribing trash unsubscribe validate void wipe wire withdraw withdrawing
`);

// A bare yes says nothing about what it accepts.
const BARE_YES = set("ok okay si yes");

// The act as a noun: "Bonifico" can start one, "Storico bonifico" only shows it.
const ACT = set(`
  abbonamento accesso acquisto addebito approvazione autenticazione autorizzazione bonifico
  cancellazione donazione eliminazione invii invio iscrizione liquidazione ordine pagamento prelievo
  prenotazione pubblicazione rimborso rinnovo sottoscrizione trasferimento versamento
  access approval authorisation authorization cancellation deletion deposit donation login logon
  order payment purchase refund renewal signature submission subscription transfer withdrawal
`);

// Several acts are a list: "Pagamenti ricevuti".
const ACTS = set(`
  abbonamenti accessi acquisti addebiti approvazioni autorizzazioni bonifici cancellazioni conferme
  deleghe donazioni eliminazioni firme inviti iscrizioni liquidazioni notifiche ordini pagamenti
  prelievi prenotazioni pubblicazioni rimborsi rinnovi sottoscrizioni trasferimenti versamenti
  approvals authorisations authorizations bookings cancellations deletions deposits donations logins
  orders payments posts purchases refunds renewals signatures submissions subscriptions transfers
  withdrawals
`);

// What already happened: "Fatture inviate", "Sent invoices".
const DONE = new RegExp(
  `^(?:(?:${oneOf(`
    abbon accett acquist addebit annull approv autentic autorizz cancell cestin colleg compr
    conferm convalid deleg deposit elimin firm inoltr invi invit liquid notific ordin pag prelev
    prenot pubblic registr reinvi revoc rifiut rimbors rinnov vers`)})at[oaie]|${oneOf(`
    conclus[oaie] condivis[oaie] evas[oaie] iscritt[oaie] respint[oaie] rimoss[oaie]
    sottoscritt[oaie] spedit[oaie] trasferit[oaie] trasmess[oaie] vendut[oaie]
    accepted approved authorised authorized booked canceled cancelled charged confirmed declined
    deleted denied discarded donated forwarded invited ordered paid posted published purchased
    refunded registered rejected removed renewed sent shared signed sold submitted subscribed
    transferred voided withdrawn`)})$`,
);

// At the start of a name these are also commands: "Inviate la fattura", "Registrati", "Ordini ora".
const DONE_OR_COMMAND = /(?:ate|ite)$|^(?:abbonati|autenticati|collegati|registrati)$/;
const ACTS_OR_COMMAND = set("acquisti ordini");
const AFTER_COMMAND = set("ora adesso subito qui il lo la l i gli le un uno una questo questa now");

// Reading words. After one in SHOWS a single act is only shown. One in OPENS can also start the act
// ("Vai al pagamento", "Apri ordine"), unless the name ends with the number of an existing record.
const SHOWS = set(`
  anteprima archivio cerca cercare consulta consultare controlla cronologia data dettagli dettaglio
  elenchi elenco filtra leggi leggere lista mostra mostrare numero registro ricevuta ricevute
  riepilogo scarica scaricare scheda schede stampa stampare stato storico vedere vedi visualizza
  visualizzare
  detail details download find history list preview print read receipt receipts search see show
  status summary track view
`);
const OPENS = set("apri aprire esporta pagina sezione torna vai back export go open page review");
const JOINS = set(`
  a agli ai al all alla alle altre altri d da degli dei del dell della delle dello di gia gli i il in
  l la le lo mia mie miei mio nel nell non nostre nostri per recenti su sue sugli sui sul sull suo
  suoi tue tuo tuoi tutte tutti tutto ultima ultime ultimi ultimo
  already by for last latest my not of on our other past previous recent the to your
`);
const AND = set("e ed o and or poi then");

// Things a list can hold. They never make a single act harmless: "Modulo ordine" starts one.
const THINGS = set(`
  allegati allegato articoli articolo bolla bolle bozza bozze cedolini cedolino certificati
  certificato cliente clienti commessa commesse contratti contratto copia copie ddt documenti
  documento elementi elemento fattura fatture fornitore fornitori lettera lettere messaggi messaggio
  moduli modulo movimenti movimento nota note offerta offerte posta pratica pratiche preventivi
  preventivo prodotti prodotto richiesta richieste spesa spese transazioni utente utenti
  attachments bills clients contracts customers document documents drafts email emails file files
  forms invoice invoices items letters mail messages products quotes records reports requests
  suppliers transactions users
`);
const SHOWN_AFTER = set("date details history number status summary");
const SORTS = set("data importo nome numero prezzo stato");

// Fixed names that would mislead when read one word at a time.
const FIXED: [RegExp, string][] = [
  [/\bbust[ae] paga\b|\bpay ?slips?\b/g, "documenti"],
  [/\bpurchase orders\b/g, "orders"],
  [/\bricarica (?:la )?pagina\b/g, "pagina"],
  [/^e ?mail (?=(?:the |this )?(?:client|customer|document|invoice|me|quote|receipt)\b)/, "send "],
  [/\b(?:log|sign) (?:in|on|up)\b|\bcontinua con\b|\bcontinue with\b/g, "login"],
  [/\balla cassa\b/g, "checkout"],
  [/\bd accordo\b/g, "accept"],
];

const known = (word: string) =>
  SHOWS.has(word) ||
  OPENS.has(word) ||
  JOINS.has(word) ||
  THINGS.has(word) ||
  (/^(?:\d+|[a-z])$/.test(word) && !AND.has(word));
const listed = (word: string) => known(word) || AND.has(word) || ACTS.has(word) || DONE.test(word);

/** The words of a name, or nothing when it cannot be read. */
function readable(name: string): string[] | undefined {
  const plain = name
    .normalize("NFKD")
    .replace(/[\p{M}\p{Cf}]/gu, "")
    .replace(/(\p{Ll})(?=\p{Lu})|(\p{Lu})(?=\p{Lu}\p{Ll})/gu, "$& ")
    .toLowerCase()
    .replace(/[&+,;/|]| - /g, " e ")
    .trim();
  // Another alphabet, or a look-alike letter from one, cannot be judged here.
  if (/[^\P{L}a-z]|\ufffd/u.test(plain)) return;
  let text = (plain.match(/[a-z]+|\d+/g) ?? []).join(" ");
  if (!/[a-z]{2}/.test(text)) return;
  for (const [pattern, meaning] of FIXED) text = text.replace(pattern, meaning);
  const words = text.split(" ");
  // The missing end of a cut name could be the part that matters.
  if (plain.endsWith("..") && !listed(words.at(-1)!)) return;
  return words;
}

function onlyShown(words: string[], at: number): boolean {
  const before = words.slice(0, at);
  if (!before.every((word) => known(word) || ACTS.has(word))) return false;
  if (SHOWN_AFTER.has(words[at + 1] ?? "")) return true;
  if (before.some((word) => SHOWS.has(word) || ACTS.has(word))) return true;
  return before.some((word) => OPENS.has(word)) && /^\d+$/.test(words.at(-1)!);
}

function delicate(word: string, at: number, words: string[]): boolean {
  const before = words.slice(0, at);
  const next = words[at + 1] ?? "";
  if (at === 0 && BARE_YES.has(word)) return true;
  if (ACT.has(word)) return !onlyShown(words, at);
  if (at === 0 && ACTS_OR_COMMAND.has(word)) return AFTER_COMMAND.has(next);
  if (DONE.test(word) || ACTS.has(word))
    return at === 0 ? DONE.test(word) && DONE_OR_COMMAND.test(word) : !before.every(listed);
  if (!ENGLISH_VERBS.has(word) && !ITALIAN_VERBS.some((verb) => verb.test(word))) return false;
  if (/^ordina(?:re)?$/.test(word) && next === "per" && SORTS.has(words[at + 2] ?? ""))
    return false;
  // "Fatture da pagare" and "Invoices to pay" are lists of work, not the act.
  const thing = before.at(-2) ?? "";
  const todo =
    (before.at(-1) === "da" && word.endsWith("re")) ||
    (before.at(-1) === "to" && (THINGS.has(thing) || ACTS.has(thing)));
  return !todo || !before.every(listed);
}

/** True when a control with this name needs a fresh yes every time, and never a permanent one. */
export function isDelicateName(name: string | null | undefined): boolean {
  const words = readable(name ?? "");
  return !words || words.some(delicate);
}
