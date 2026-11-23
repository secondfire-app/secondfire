import type { MeasureSheet } from "./types.js";

/**
 * Sheets of the «Memoria» page: suppliers, customers, products. Some are out of date on
 * purpose (the brass price, the audit date): the chats know more than the book. Invented.
 */
export const SHEETS_1: readonly MeasureSheet[] = [
  {
    path: "fornitori/metalli-brennero.md",
    title: "Metalli Brennero",
    description: "Il fornitore delle barre di ottone.",
    saidBy: "Dario Montanari",
    saidAt: "2026-10-02",
    body: `## Che cosa ci vende
Barre di ottone CW617N, diametri 18, 22 e 28 a magazzino.

## Condizioni
- Prezzo: 7,35 euro al chilo dal 1° ottobre.
- Pagamento: bonifico a 60 giorni dalla fattura.
- Consegna: otto giorni lavorativi per i diametri a magazzino.

## Persone
Ilaria Conforti segue il nostro conto. Il direttore vendite è Renzo Albertini.

## Altro
Ritirano il truciolo ogni secondo giovedì del mese. Vedi anche [[trafilerie-camuna]].`,
  },
  {
    path: "fornitori/acciaierie-valtorta.md",
    title: "Acciaierie Valtorta",
    description: "Il fornitore dell'acciaio inox per i corpi valvola.",
    saidBy: "Dario Montanari",
    saidAt: "2026-09-16",
    body: `## Condizioni
- Acciaio inox AISI 316 in barre: 4,20 euro al chilo.
- Ordine minimo: una tonnellata.
- Consegna: tre settimane dall'ordine.
- Pagamento: ricevuta bancaria a 90 giorni.

## Note
Lo stabilimento è a Lecco. Mandano sempre il certificato di colata con la merce.`,
  },
  {
    path: "fornitori/alluminio-sestante.md",
    title: "Alluminio Sestante",
    description: "Barre di alluminio per le manopole.",
    saidBy: "Dario Montanari",
    saidAt: "2026-10-01",
    body: `- Lega 6082 in barre tonde, 3,15 euro al chilo.
- Non vendono meno di 500 chili per volta.
- Si paga a 60 giorni fine mese; con il saldo entro dieci giorni tolgono il 2%.

Le manopole in alluminio si fanno in conto lavoro da Tornitura Ghidini.`,
  },
  {
    path: "fornitori/guarnizioni-lorenzon.md",
    title: "Guarnizioni Lorenzon",
    description: "Guarnizioni in gomma per le valvole.",
    saidBy: "Nicolò Antonelli",
    saidAt: "2026-10-22",
    body: `## Che cosa compriamo
Anelli di tenuta in EPDM per la valvola V12, codice nostro G-V12.

## Storia recente
A ottobre un lotto è stato reso perché troppe guarnizioni perdevano al collaudo. Il fornitore lo ha sostituito e ci ha rimborsato le ore di ricontrollo.

## Regola in vigore
Fino al lotto di gennaio ogni consegna passa due controlli in ingresso invece di uno.`,
  },
  {
    path: "fornitori/cartotecnica-pieve.md",
    title: "Cartotecnica Pieve",
    description: "Le scatole per i prodotti finiti.",
    saidBy: "Dario Montanari",
    saidAt: "2026-10-19",
    body: `Ci fa le scatole di cartone da 10 pezzi.

- Scatola attuale, un colore: 0,38 euro.
- Scatola nuova, due colori e logo grande: 0,41 euro, da dicembre.
- Ordine minimo: 10.000 scatole.
- Tempo di consegna: quattro settimane.

Il referente è Walter Pedrotti.`,
  },
  {
    path: "fornitori/trafilerie-camuna.md",
    title: "Trafilerie Camuna",
    description: "Seconda fonte per le barre di ottone.",
    saidBy: "Dario Montanari",
    saidAt: "2026-10-23",
    body: `Provata a ottobre con un campione di 50 chili.

- Offerta: 6,95 euro al chilo, minimo 2 tonnellate, consegna in 10 giorni lavorativi.
- Pagamento a 30 giorni fine mese.
- Limite: barre meno diritte di quelle di Brennero. Approvata solo per i diametri fino a 22.

Primo ordine di prova a gennaio. Vedi [[metalli-brennero]].`,
  },
  {
    path: "fornitori/energia-chiaraluce.md",
    title: "Energia Chiaraluce",
    description: "Il contratto della corrente elettrica.",
    saidBy: "Giulia Serrani",
    saidAt: "2026-10-28",
    body: `- Tariffa bloccata: 0,142 euro al chilowattora fino al 31 marzo 2027.
- Per rinnovare o disdire bisogna scrivere entro il 31 gennaio.
- Potenza impegnata: 250 chilowatt.

Il consumo più grande è il forno di ricottura.`,
  },
  {
    path: "fornitori/tecnomec-service.md",
    title: "Tecnomec Service",
    description: "Manutenzione dei torni.",
    saidBy: "Paolo Ruggeri",
    saidAt: "2026-06-10",
    body: `Contratto di manutenzione per i sei torni.

- Canone: 3.900 euro l'anno.
- Comprende la manodopera e due visite programmate l'anno. I ricambi si pagano a parte.
- Intervento entro 24 ore lavorative dalla chiamata.
- Scadenza del contratto: 30 giugno 2027.

Il tecnico che viene di solito è Ettore Bonometti.`,
  },
  {
    path: "clienti/idrotermica-carraro.md",
    title: "Idrotermica Carraro",
    description: "Grossista di Padova, cliente dal 2016.",
    saidBy: "Sara Bellomo",
    saidAt: "2026-09-22",
    body: `## Condizioni
- Sconto sul listino: 12%; 15% sugli ordini sopra i 5.000 pezzi, da ottobre.
- Pagamento: 90 giorni fine mese.

## Persone
- Acquisti: Remo Carraro, il titolare.
- Amministrazione: Fausto Gennari.

## Da sapere
Ordina soprattutto valvole V12 e raccordi a gomito. Fatturato 2025 con noi: 212.000 euro.`,
  },
  {
    path: "clienti/rubinetterie-solari.md",
    title: "Rubinetterie Solari",
    description: "Produttore di rubinetti di Novara, cliente dal 2019.",
    saidBy: "Sara Bellomo",
    saidAt: "2026-10-16",
    body: `## Persone
Il buyer è Loris Benedetti. Per la qualità si parla con Chiara Montrasio.

## Condizioni
- Prezzi netti concordati ordine per ordine, niente sconto a listino.
- Pagamento a 60 giorni data fattura.
- Negli ordini c'è sempre una penale per i ritardi.

## Da sapere
Vogliono il certificato di collaudo in ogni spedizione.`,
  },
  {
    path: "clienti/termoimpianti-bessone.md",
    title: "Termoimpianti Bessone",
    description: "Cliente nuovo di Cuneo, conosciuto in fiera.",
    saidBy: "Sara Bellomo",
    saidAt: "2026-10-26",
    body: `Contatto: Marta Olivero, acquisti.

Primo ordine di prova pagato in anticipo. Dal secondo ordine si passa a 30 giorni fine mese, se la copertura sul credito viene concessa.`,
  },
  {
    path: "clienti/hartmann-haustechnik.md",
    title: "Hartmann Haustechnik",
    description: "Il distributore per la Germania, a Monaco.",
    saidBy: "Sara Bellomo",
    saidAt: "2026-05-14",
    body: `## Accordo
- Esclusiva per la Baviera fino al 31 dicembre 2027.
- Sconto da distributore: 22% sul listino.
- Impegno minimo di acquisto: 60.000 euro l'anno.

## Persone
Il titolare è Jürgen Hartmann. Parla italiano la sua assistente, Katrin Vogel.

## Spedizioni
Sempre con bancali trattati, tramite Spedalp.`,
  },
  {
    path: "prodotti/valvola-v12.md",
    title: "Valvola V12",
    description: "La valvola a sfera da mezzo pollice: il prodotto che vendiamo di più.",
    saidBy: "Nicolò Antonelli",
    saidAt: "2026-03-03",
    body: `## Dati tecnici
- Attacchi filettati da mezzo pollice, femmina-femmina.
- Pressione massima di esercizio: 25 bar.
- Temperatura: da -10 a 110 gradi.
- Peso del pezzo finito: 0,31 chili. Per farla servono 0,26 chili di barra da 22.

## Componenti
Corpo e sfera in ottone, guarnizioni G-V12, leva in acciaio verniciata di rosso.

## Numeri
Ne facciamo circa 180.000 l'anno.`,
  },
  {
    path: "prodotti/raccordi-a-pressare.md",
    title: "Raccordi a pressare",
    description: "La gamma nuova che presentiamo nel 2027.",
    saidBy: "Sara Bellomo",
    saidAt: "2026-10-05",
    body: `Raccordi che si montano con la pinza, senza saldare.

- Diametri: 15, 18, 22 e 28.
- Presentazione al pubblico: alla fiera di Milano di marzo 2027.
- Prime consegne ai clienti: da maggio 2027.
- Serve l'omologazione dell'ente tedesco: la domanda è stata presentata a settembre.

Il progetto lo segue Nicolò con Paolo.`,
  },
  {
    path: "prodotti/costi-e-margini.md",
    title: "Costi e margini",
    description: "Quanto costa fare i pezzi principali.",
    saidBy: "Giulia Serrani",
    saidAt: "2026-09-12",
    body: `Conti di settembre, con le barre a 6,80 euro al chilo.

| Pezzo | Costo | Prezzo medio | Margine |
| --- | --- | --- | --- |
| Valvola V12 | 3,32 | 4,72 | 30% |
| Raccordo a gomito G34 | 1,18 | 1,74 | 32% |
| Raccordo diritto D34 | 0,94 | 1,36 | 31% |

Questi numeri vanno rifatti ogni volta che cambia il prezzo del metallo.`,
  },
  {
    path: "produzione/torni.md",
    title: "I torni",
    description: "Le sei macchine del reparto.",
    saidBy: "Paolo Ruggeri",
    saidAt: "2026-02-20",
    body: `| Tornio | Anno | Che cosa fa |
| --- | --- | --- |
| 1 | 2009 | pezzi piccoli e campioni |
| 2 | 2011 | raccordi a gomito |
| 3 | 2016 | valvole |
| 4 | 2014 | valvole |
| 5 | 2019 | raccordi diritti |
| 6 | 2023 | corpi in inox |

Il tornio 6 è l'unico con il caricatore automatico da tre metri.`,
  },
  {
    path: "produzione/collaudo.md",
    title: "Collaudo",
    description: "Come si provano le valvole prima di spedirle.",
    saidBy: "Nicolò Antonelli",
    saidAt: "2026-04-08",
    body: `- Ogni valvola si prova ad aria a 6 bar sott'acqua: niente bolle per cinque secondi.
- Un pezzo ogni cinquanta si prova anche a 30 bar per dieci secondi.
- Le filettature si controllano con il calibro passa-non passa, un pezzo ogni cento.

Se in un campione si trovano più di due scarti, si ferma il lotto e si chiama Nicolò.`,
  },
  {
    path: "produzione/turni.md",
    title: "Turni e orari",
    description: "Come lavora il reparto oggi.",
    saidBy: "Paolo Ruggeri",
    saidAt: "2026-05-04",
    body: `Oggi il reparto lavora su un turno solo, dalle 7:30 alle 16:30, con un'ora di pausa.

Gli straordinari si fanno il sabato mattina, dalle 6 alle 12, e vanno chiesti entro il mercoledì.

In reparto ci sono 26 persone.`,
  },
  {
    path: "regole/acquisti.md",
    title: "Regole per gli acquisti",
    description: "Chi può comprare che cosa.",
    saidBy: "Elena Ferraguti",
    saidAt: "2026-01-12",
    body: `- Fino a 5.000 euro decide Dario.
- Sopra i 5.000 euro serve il sì di Elena.
- Sopra i 10.000 euro servono tre preventivi, tranne che per il metallo.
- Ogni fornitore nuovo va provato con un campione prima del primo ordine.`,
  },
  {
    path: "regole/resi-e-reclami.md",
    title: "Resi e reclami",
    description: "Che cosa facciamo quando un cliente si lamenta.",
    saidBy: "Nicolò Antonelli",
    saidAt: "2026-02-02",
    body: `1. Si risponde al cliente entro due giorni lavorativi.
2. I pezzi difettosi si sostituiscono gratis, spedizione a carico nostro.
3. Nicolò cerca la causa e la scrive nel registro entro una settimana.
4. Sopra i 2.000 euro di danno decide Elena.`,
  },
] as const;
