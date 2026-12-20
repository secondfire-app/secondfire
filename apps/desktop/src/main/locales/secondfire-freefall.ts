const italian = {
  "Show Freefall licenses": "Mostra le licenze di Freefall",
  "this computer": "questo computer",
  "{botName} on {recipient}": "{botName} su {recipient}",
  "Share this window with {owner}?": "Condividere questa finestra con {owner}?",
  "The bot only receives the company, site, document, button name and result. Images stay here.":
    "Il bot riceve solo ditta, sito, documento, nome del pulsante ed esito. Le immagini restano qui.",
  "Share once": "Condividi una volta",
  "Freefall is reading the button…": "Freefall sta leggendo il pulsante…",
  "Press Esc to stop the demo.": "Puoi fermare la prova con Esc.",
  "Open record {record} for {company}?": "Aprire la scheda {record} di {company}?",
  "{owner} proposes clicking “{label}”. Confirmation covers this click only.":
    "{owner} propone un clic su «{label}». La conferma vale solo per questo clic.",
  Confirm: "Conferma",
  "Checking the result…": "Verifica in corso…",
  "Stop cannot close a record that is already open.":
    "Se la scheda è già aperta, Stop non può richiuderla.",
  "Freefall points to “{label}”.": "Freefall indica «{label}».",
  "Record {record} opened and verified.": "Scheda {record} aperta e verificata.",
  "The guide made no clicks. Sharing has ended.":
    "La guida non ha effettuato clic. La condivisione è terminata.",
  "Sharing has ended.": "La condivisione è terminata.",
  "Test document {record}": "Documento di prova {record}",
  Close: "Chiudi",
  "Three blue boxes": "Tre scatole blu",
  Stop: "Stop",
};

// Keep other desktop languages on the English source until a translation is available.
const english = Object.fromEntries(Object.keys(italian).map((text) => [text, text]));

export function freefallMessages(locale: string) {
  return locale === "it" ? italian : english;
}
