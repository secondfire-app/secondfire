// A reusable permission presses a control only when its whole name is made of the words below:
// look, open a record or a list, search, sort, filter, change page. Italian and English.
// Any other word, sign or language is delicate, so nothing here has to list what is dangerous.

const any = (words: string) => `(?:${words.trim().split(/\s+/).join("|")})`;

const VIEW = "anteprima cronologia dettagli dettaglio elenco lista riepilogo scheda stato storico";
const SHOW = any(`
  ${VIEW} consulta guarda leggi mostra vedi visualizza
  details history preview read see show status summary view
`);
const GO = "(?:apri|open|(?:vai|torna) (?:a|al|allo|alla|ai|agli|alle|all)|(?:go|back) to)";
const FILL = `(?:${any(`
  ${VIEW} il lo la i gli le l del dello della dei degli delle dell mio mia miei mie tutt[oie]
  altr[oie] solo the my of all more only
`)} )*`;
const RECORD = any(`
  ${VIEW} allegato articolo bolla cliente commessa contratto ddt documento fattura fornitore
  messaggio movimento nota ordine pagina pratica preventivo prodotto
  attachment client contract customer document invoice message order page product quote record supplier
`);
// "Vedi pagamento" only shows it. "Vai al pagamento" may start it.
const ACT = any("acquisto bonifico incasso pagamento rimborso payment purchase refund transfer");
const LIST = any(`
  acquisti allegati articoli bolle bonifici clienti commesse contratti documenti fatture fornitori
  incassi messaggi movimenti note ordini pagamenti pratiche preventivi prodotti ricevute rimborsi
  scadenze schede spese transazioni vendite
  attachments clients contracts customers documents expenses invoices messages orders payments
  products purchases quotes receipts records refunds sales suppliers transactions transfers
`);
const PERIOD = "(?:20\\d\\d|q[1-4])";
const DONE = any(`
  active approved archived closed open overdue paid pending received recent sent shipped signed unpaid
`);
const STATE = `(?:${[
  DONE,
  PERIOD,
  any(`
    annullat[ei] apert[ei] approvat[ei] archiviat[ei] attiv[ei] chius[ei] clienti elettronic(?:he|i)
    emess[ei] evas[ei] firmat[ei] fornitori inviat[ei] pagat[ei] passiv[ei] ricevut[ei] recenti
    scadut[ei] spedit[ei] trasferit[ei]
  `),
  "di (?:acquisto|vendita)|in scadenza|in attesa(?: di (?:approvazione|firma|pagamento))?",
  "da (?:approvare|evadere|firmare|incassare|inviare|pagare|spedire)|to (?:approve|pay|send|sign)",
].join("|")})`;
const LISTED = `(?:(?:(?:nuov[ei]|ultim[ei]|new|latest|${DONE}) )*${LIST}(?: ${STATE})*|${STATE}(?: ${STATE})*)`;
const COLUMN = any(`
  cliente codice data fornitore importo nome numero prezzo scadenza stato totale
  amount code customer date name number price status supplier total
`);
const ORDER = "(?:crescente|decrescente|ascending|descending)";
const FILTER = "(?:filtr[oi]|filters?|ricerca|search)";
const TURN = any("successiva precedente prossima prima ultima next previous first last");

// One open record. The code or customer that may follow must come from the server.
const ONE = `(?:(?:${SHOW}|apri|open)|${SHOW} ${FILL}(?:${RECORD}|${ACT})|${GO} ${FILL}${RECORD})`;
const RECORD_NAME = new RegExp(`^${ONE}$`);
const SAFE_NAME = new RegExp(
  `^(?:${[
    ONE,
    `(?:(?:${SHOW}|${GO}) )?${FILL}${LISTED}`,
    `${SHOW} (?:tutt[oie]|altr[oie]|all|more)`,
    `(?:${RECORD}|${ACT}) (?:details|history|status|summary)`,
    `(?:cerca|trova|filtra|search|find|filter)(?: ${FILL}(?:${RECORD}|${LIST}))?`,
    `(?:ordina|filtra|sort|filter) (?:per|by) ${COLUMN}(?: ${ORDER})?|(?:ordina|sort) ${ORDER}`,
    `(?:(?:applica|azzera|cancella|conferma|mostra|rimuovi|apply|clear|remove|reset|show) )?${FILL}${FILTER}`,
    `(?:${GO} )?(?:pagina|page) \\d{1,3}(?: (?:di|of) \\d{1,3})?|pagina ${TURN}|${TURN} (?:pagina|page)`,
    "indietro|back|\\d{1,3}|[‹›«»]",
  ].join("|")})$`,
);

/**
 * True when a control with this name needs a fresh yes every time. `record` is the document the
 * server verified for this click: "Apri scheda D14" is safe only when that document is D14.
 */
export function isDelicateName(name: unknown, record?: unknown): boolean {
  if (typeof name !== "string" || name.length > 80) return true;
  const plain = (text: string) => text.toLowerCase().replace(/['’]/g, " ");
  // At the start "Inviate" is also an order to send. After a list it can only describe it.
  if (/^\w+ate\b/i.test(name)) return true;
  if (SAFE_NAME.test(plain(name))) return false;
  const code = typeof record === "string" && record ? ` ${record}` : undefined;
  return !code || !name.endsWith(code) || !RECORD_NAME.test(plain(name.slice(0, -code.length)));
}
