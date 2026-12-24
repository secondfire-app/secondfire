import { expect, it } from "vitest";
import { isDelicateName } from "./secondfire-delicate-names.js";

const lines = (text: string) =>
  text
    .split("\n")
    .map((line) => line.trim())
    .filter(Boolean);

it.each(
  lines(`
    Invia
    INVIA
    Invia fattura
    InviaFattura
    INVIAFattura
    Inviala
    Inviagliela
    Invii la fattura
    Inviate la fattura
    Invierò
    Invio
    Reinvia
    Spedisci
    Inoltra
    Trasmetti allo SdI
    Pubblica
    Rispondi
    Condividi
    Firma
    Firma D14
    Firmare
    Vedi e firma
    Controfirma
    Leggi, firma
    Sottoscrivi
    Approva
    Approva D14
    Autorizza
    Autorizzo
    Accetta
    Accetto
    Convalida
    Consenti
    Rifiuta
    Respingi
    Conferma
    Conferma e paga
    CONFERMA & PAGA
    Conferma d'ordine
    Paga
    Paga100
    Pagherò
    Paghi
    pagoPA
    Vai al pagamento
    Vai alla cassa
    Pagamento
    Bonifico
    Bonifico D14
    Ricarica carta
    Storna
    Nuovo bonifico
    Copia bonifico
    Esegui bonifici
    Registra pagamenti
    Segna come pagata
    Contrassegna fatture come inviate
    Acquista
    Acquisti ora
    Compra
    Ordina
    Ordina per Rossi
    Ordini ora
    Ordini la merce
    Ordine
    Modulo ordine
    Apri ordine
    Completa acquisto
    Crea ordini
    Evadi D14
    Prenota
    Abbonati
    Elimina
    Eliminàre
    Cancella
    Rimuovi
    Svuota cestino
    Sposta nel cestino
    Annulla ordine
    Distruggi
    Revoca
    Accedi
    Accesso
    Entra con SPID
    Continua con Google
    Registrati
    Iscriviti
    Autenticati
    Cambia password
    Procedi
    D'accordo
    OK
    Sì
    Send
    Send invoice
    Email invoice
    Sending
    Submit
    Reply
    Publish
    Share
    Sign
    Sign document
    View and sign
    Approve
    Authorise
    Reject
    Accept all
    Confirm
    Confirm and pay
    Pay now
    Proceed to pay
    Click to pay
    PayPal
    Checkout
    Buy
    Order
    View and order
    Place order
    Review order
    Run payments
    Mark as paid
    Purchase
    Transfer
    Delete
    Remove
    Move to trash
    Cancel order
    Sign in
    Log-in
    Log on
    Continue with Google
    Yes
  `),
)("asks every time before «%s»", (name) => {
  expect(isDelicateName(name)).toBe(true);
});

it.each([
  ["missing", undefined],
  ["empty", ""],
  ["blank", " \u00a0\u200b"],
  ["an icon", "\ue8b7"],
  ["a symbol", "✓"],
  ["a number", "14"],
  ["a code", "D14"],
  ["one letter", "X"],
  ["spaced letters", "P a g a"],
  ["cut", "Conf..."],
  ["cut with one character", "Fattura e pag…"],
  ["another alphabet", "Отправить"],
  ["look-alike letters", "Аpri scheda"],
  ["a broken character", "Apri \ufffd"],
  ["full-width letters", "Ｐａｇａ"],
  ["hidden characters", "In\u200bvia fat\u00adtura"],
])("asks every time before a name that is %s", (_, name) => {
  expect(isDelicateName(name)).toBe(true);
});

it.each(
  lines(`
    Apri scheda D14
    Apri...
    Visualizza ordini…
    Fattura 123
    Scheda cliente Rossi
    Dettagli
    Chiudi
    Avanti
    Archivia
    Pagina 2
    Pagine
    Buste paga
    Ordini
    I miei ordini
    Ultimi ordini
    Ordini clienti
    Ordini magazzino Nord
    Ordini di acquisto
    Ordini e pagamenti
    Vedi ordine
    Stato ordine
    Apri ordine D14
    Storico bonifici
    Ordina per data
    Fatture inviate
    Fatture non pagate
    Fatture da pagare
    Da firmare
    Posta inviata
    Documenti firmati
    Inviata
    Pagamenti ricevuti
    Pagamenti 2026
    Ricevuta di pagamento
    Documenti collegati
    Ricarica pagina
    Dettagli pagamento
    Acquisti
    Acquisti per fornitore
    Registro accessi
    Notifiche
    Firme
    Elementi eliminati
    Inventario
    Coordinate
    Contabilità
    Entrate
    Registro rifiuti
    Prima nota cassa
    Open record D14
    Orders
    Purchase orders
    Order history
    View order
    Sent invoices
    Invoices sent
    Invoices to pay
    Payments received
    Payslips
    Signed documents
    Deleted items
    Login history
    Next
    Close
  `),
)("leaves «%s» as it is", (name) => {
  expect(isDelicateName(name)).toBe(false);
});
