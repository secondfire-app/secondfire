import { expect, it } from "vitest";
import { isDelicateName } from "./secondfire-delicate-names.js";

const names = (text: string) =>
  text
    .split(/[|\n]/)
    .map((name) => name.trim())
    .filter(Boolean);

it.each(
  names(`
    Invia | INVIA | Invia fattura | InviaFattura | Inviala | Invii la fattura | Inviate la fattura
    Inviate | Pagate | Firmate | Inviate fatture | Spedite fatture | Invio | Reinvia | Spedisci
    Inoltra | Trasmetti allo SdI | Pubblica | Rispondi | Condividi | Firma | Firma D14
    Vedi e firma | Vedi e inviate | Leggi, firma | Sottoscrivi | Approva | Autorizza | Accetta
    Convalida | Consenti | Rifiuta | Conferma | Conferma e paga | CONFERMA & PAGA | Paga | Pagherò
    Paga ora | Pagamento | Vai al pagamento | Vai alla cassa | Bonifico | Acquista | Compra | Ordina
    Ordine 123 | Nuovo ordine | Ordini ora | Ordini fattura | Acquisti articolo | Rimborsa
    Elimina | Cancella | Cancella fattura | Rimuovi | Svuota | Cestino | Annulla | Accedi | Entra
    Registrati | Accesso | Conferma ricerca e paga | Fatture da pagare subito | Applica
    Vai al pagamento 14 | Apri bonifico 14 | Apri pagamento D14 | Go to payment 1
    Apri eliminazione 1 | Vai alla sottoscrizione 2026 | Fattura | Apri conto | Open account
    Apri scheda pagamento | Apri scheda cliente Rossi

    Emissione fattura | Trasmissione fattura | Fattura ora | Spedizione immediata | Consegna
    Protocolla | Contabilizza | Mando | Mandate | PEC | SdI | Salva | Salva modifiche
    Salva e chiudi | Avanti | Continua | Prosegui | Completa | Termina | Fatto | Fine | Ratifica
    Certifica | Attesta | Validazione | Valido | Esegue operazione | Effettua operazione
    Disponi mandato | Saldo fattura | Deposito | Verso | Incassa | Riscuoti | Accredita | SEPA | RIBA
    MAV | Disdetta | Recedi | Rescindi | Chiudi conto | Chiudi account | Disattiva | Sospendi
    Blocca carta | Sblocca | Scollega | Rifiuto | Accedete | Entri | SPID | CIE | CNS | OTP | PIN
    Esci | Collega banca | Connetti account | Ricarica | F24 | × | OK | Sì | Yes

    Save | Save changes | Next | Continue | Finish | Done | Complete | Apply | Create | Update
    Deploy | Release | Close account | Deactivate | Terminate | Disable | Check out | Cash out
    Payout | Signin | Sign in | Log out | Logout | Passcode | Verify | Connect | Disconnect
    Email Rossi | Email PDF | Mail invoice | Sends | Submits | Signs | Approves | Pays | Deletes
    Send | Send invoice | Submit | Sign | Approve | Pay | Pay now | Buy | Order | New order | Delete
    Trash | Cancel | List item

    Blablabla | Azione | Prosegui subito | Enviar | Aprobar | Iniciar sesión | Pagar | Firmar
    Eliminar | Comprar | Envoyer | Payer | Signer | Approuver | Supprimer | Commander | Se connecter
    Senden | Bezahlen | Unterschreiben | Genehmigen | Löschen | Bestellen | Anmelden | Отправить | 送信

    1nvia | Pag@ | F1rma | S3nd | Appr0va | 3limina | In via | Pa-ga | Fir ma | P@y | lnvia
    Apri... | Apri… | Fatture... | Vedi fatture… | Apri ordine Rossi | Apri scheda D14
  `),
)("asks every time before «%s»", (name) => {
  expect(isDelicateName(name)).toBe(true);
});

it.each(
  names(`
    Ordini | Acquisti | Vendite | Fatture | Clienti | Pagamenti | Fatture inviate
    Pagamenti ricevuti | Ordini di acquisto | Ordini clienti | Ordini evasi | Le mie fatture
    Fatture da pagare | Da pagare | Da firmare | Solo da pagare | Mostra solo pagate
    Fatture elettroniche inviate | Fatture attive pagate | Fatture passive da pagare
    Fatture scadute da pagare | Vedi fatture inviate | Nuovi ordini | Nuovi pagamenti | Spedite
    Trasferite | In attesa di approvazione | In attesa di pagamento | In attesa di firma
    Fatture 2026 | Q1 | 2026 | Invoices | Paid invoices | Sent | Invoices to pay | Open orders

    Apri | Vedi | Dettagli | Apri scheda | Apri ordine | Apri la fattura | Vedi pagamento
    Stato ordine | Storico bonifico | Dettagli dell'ordine | Vedi tutti | Mostra altro
    Apri scheda cliente | Vedi dettagli ordine | Vai all'elenco fatture | Vedi storico ordini
    Vai all'elenco | Vai agli ordini | Torna alle fatture | View order | Order details | View all

    Ordina per data | Ordina per cliente | Ordina per fornitore | Ordina per scadenza
    Ordina per totale | Ordina per codice | Ordina crescente | Ordina per importo decrescente
    Sort by date

    Cerca | Cerca fatture | Filtra | Filtra per stato | Filtri | Cancella filtri | Rimuovi filtro
    Reset filtri | Clear filters | Clear search | Conferma filtri | Applica i filtri | Search

    1 | 2 | › | Pagina 3 | Pagina 3 di 10 | Vai alla pagina 3 | Pagina successiva
    Pagina precedente | Ultima pagina | Next page | Indietro | Back
  `),
)("leaves «%s» alone", (name) => {
  expect(isDelicateName(name)).toBe(false);
});

it("accepts a code or a customer only as the record the server verified", () => {
  for (const [name, record] of [
    ["Apri scheda D14", "D14"],
    ["Apri fattura 14", "14"],
    ["Apri scheda Rossi", "Rossi"],
    ["Apri D14", "D14"],
    ["Vedi pagamento D14", "D14"],
  ] as const) {
    expect(isDelicateName(name, record)).toBe(false);
    expect(isDelicateName(name, "D15")).toBe(true);
  }
  for (const name of ["Firma D14", "Ordine D14", "Ordini D14", "Vai al pagamento D14", "D14"])
    expect(isDelicateName(name, "D14")).toBe(true);
});

it.each([
  ["nothing", undefined],
  ["an empty name", ""],
  ["only a space", " "],
  ["text drawn right to left", "\u202eaivnI"],
  ["a direction mark in a safe name", "Apri\u200e"],
  ["a zero-width space", "Apri\u200b scheda"],
  ["a soft hyphen", "Ap\u00adri"],
  ["a no-break space", "Apri\u00a0scheda"],
  ["a line break", "Apri\nscheda"],
  ["a line break at the end", "Apri\n"],
  ["a blank Braille cell", "Apri\u2800scheda"],
  ["a control character", "Apri\u0000"],
  ["a letter from another alphabet", "Aprі"],
  ["a combining stroke", "Apri\u0336"],
])("asks every time before %s", (_, name) => {
  expect(isDelicateName(name)).toBe(true);
});

it("asks every time before a name over 80 characters, which the page reader may have cut", () => {
  const name = `Fatture${" pagate".repeat(10)}`;
  expect(name).toHaveLength(77);
  expect(isDelicateName(name)).toBe(false);
  expect(isDelicateName(`${name} pagate`)).toBe(true);
  expect(isDelicateName(`Apri scheda ${"D".repeat(80)}`, "D".repeat(80))).toBe(true);
});
