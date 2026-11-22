import type { MeasureSource } from "./types.js";

/**
 * The documents of the practice (see practice.ts): the frame contract in a draft and a signed
 * version, its two schedules, the letter that raised the price, the minutes of the meeting
 * and the competitor's offer. One passage per line. Invented.
 */
const CONTRACT_DRAFT = [
  "Bozza di contratto quadro di fornitura tra Metalli Brennero S.p.A. e Valdifiore Raccordi S.r.l.",
  "Art. 2 - Oggetto: barre trafilate di ottone CW617N, diametri da 12 a 40 millimetri.",
  "Art. 3 - Durata: dal 1° gennaio al 31 dicembre 2027.",
  "Art. 4 - Quantità: 40 tonnellate nell'anno, con tolleranza del 10% in più o in meno.",
  "Art. 5 - Prezzo base: 7,20 euro al chilo, franco stabilimento del cliente.",
  "Art. 6 - Prezzo fermo: per il primo mese di contratto.",
  "Art. 7 - Revisione del prezzo: ogni tre mesi, se la quotazione di riferimento varia di oltre il 5%.",
  "Art. 10 - Ordini: frazionati, con preavviso di dieci giorni lavorativi.",
  "Art. 11 - Consegna: dieci giorni lavorativi per tutti i diametri.",
  "Art. 13 - Pagamento: bonifico a 60 giorni dalla data della fattura.",
  "Art. 14 - Ritardo del fornitore: nessuna penale.",
  "Art. 15 - Mancato ritiro: penale del 3% sul valore della quantità non ritirata.",
  "Art. 16 - Truciolo: il fornitore ritira il truciolo a 3,95 euro al chilo, una volta al mese.",
  "Art. 19 - Contestazioni: entro 15 giorni dal ricevimento della merce.",
  "Art. 21 - Recesso: ciascuna parte può recedere con sei mesi di preavviso.",
  "Art. 23 - Foro competente: Tribunale di Bolzano.",
] as const;

const CONTRACT_SIGNED = [
  "Contratto quadro di fornitura tra Metalli Brennero S.p.A., fornitore, e Valdifiore Raccordi S.r.l., cliente, firmato il 30 ottobre 2026.",
  "Art. 2 - Oggetto: barre trafilate di ottone CW617N, diametri da 12 a 40 millimetri.",
  "Art. 3 - Durata: dal 1° gennaio al 31 dicembre 2027.",
  "Art. 4 - Quantità: 40 tonnellate nell'anno, con tolleranza del 10% in più o in meno.",
  "Art. 5 - Prezzo base: 7,10 euro al chilo, franco stabilimento del cliente, applicato dal 3 novembre 2026.",
  "Art. 6 - Prezzo fermo: fino al 31 gennaio 2027.",
  "Art. 7 - Revisione del prezzo: dal 1° febbraio 2027 ogni tre mesi, se la quotazione di riferimento varia di oltre l'8%.",
  "Art. 8 - Quotazione di riferimento: media mensile dell'ottone alla borsa dei metalli di Londra, pubblicata dal fornitore il primo giorno lavorativo del mese.",
  "Art. 9 - Sovrapprezzi per diametro e lavorazioni: secondo l'allegato B.",
  "Art. 10 - Ordini: frazionati, con preavviso di dieci giorni lavorativi.",
  "Art. 11 - Consegna: otto giorni lavorativi per i diametri 18, 22 e 28; quindici giorni lavorativi per gli altri.",
  "Art. 12 - Lotto minimo di consegna: una tonnellata.",
  "Art. 13 - Pagamento: bonifico a 60 giorni dalla data della fattura.",
  "Art. 14 - Ritardo del fornitore: penale dello 0,5% del valore della consegna per ogni settimana di ritardo, fino a un massimo del 5%.",
  "Art. 15 - Mancato ritiro: nessuna penale; sotto le 36 tonnellate le parti ridiscutono il prezzo per l'anno seguente.",
  "Art. 16 - Truciolo: il fornitore ritira il truciolo a 4,10 euro al chilo, una volta al mese.",
  "Art. 17 - Detrazione sul truciolo: se l'olio supera il 3% del peso, il peso pagato si riduce della parte eccedente.",
  "Art. 18 - Qualità: secondo il capitolato dell'allegato A.",
  "Art. 19 - Contestazioni: entro 30 giorni dal ricevimento della merce.",
  "Art. 20 - Certificati: con ogni consegna il certificato di composizione 3.1.",
  "Art. 21 - Recesso: ciascuna parte può recedere con tre mesi di preavviso.",
  "Art. 22 - Riservatezza: i prezzi restano riservati per due anni dopo la fine del contratto.",
  "Art. 23 - Foro competente: Tribunale di Brescia.",
  "Art. 24 - Rinnovo: non automatico; le parti si incontrano entro il 31 ottobre 2027.",
] as const;

export const PRACTICE_SOURCES: readonly MeasureSource[] = [
  {
    key: "contratto-quadro",
    title: "Contratto quadro barre 2027",
    versions: [
      { date: "2026-10-20", passages: CONTRACT_DRAFT },
      { date: "2026-10-30", passages: CONTRACT_SIGNED },
    ],
  },
  {
    key: "capitolato",
    title: "Allegato A - Capitolato di qualità",
    versions: [
      {
        date: "2026-10-30",
        passages: [
          "Allegato A al contratto quadro: capitolato di qualità delle barre.",
          "A1 - Composizione: rame dal 57 al 59%, piombo dall'1,6 al 2,5%, il resto zinco.",
          "A2 - Tolleranza sul diametro: più o meno 0,05 millimetri.",
          "A3 - Rettilineità: al massimo 1 millimetro di freccia per metro.",
          "A4 - Lunghezza delle barre: 3 metri, con tolleranza di 10 millimetri.",
          "A5 - Durezza: da 80 a 110 Brinell.",
          "A6 - Superficie: senza cricche, sfoglie o tracce di ossido.",
          "A7 - Imballo: fasci da una tonnellata legati con quattro regge.",
          "A8 - Etichetta: su ogni fascio il numero di colata e il diametro.",
          "A9 - Campionamento in ingresso: tre barre per ogni lotto.",
          "A10 - Difetti ammessi: fino allo 0,5% del peso della consegna.",
          "A11 - Sostituzione della merce non conforme: entro dieci giorni lavorativi.",
          "A12 - Costi delle prove: a carico del fornitore se la merce risulta non conforme.",
          "A13 - Conservazione dei certificati: dieci anni.",
          "A14 - Visita allo stabilimento del fornitore: una volta l'anno, con due settimane di preavviso.",
        ],
      },
    ],
  },
  {
    key: "sovrapprezzi",
    title: "Allegato B - Sovrapprezzi",
    versions: [
      {
        date: "2026-10-30",
        passages: [
          "Allegato B al contratto quadro: sovrapprezzi al chilo rispetto al prezzo base.",
          "B1 - Diametri 18, 22 e 28: nessun sovrapprezzo.",
          "B2 - Diametri da 12 a 16: più 0,30 euro.",
          "B3 - Diametri da 30 a 35: più 0,12 euro.",
          "B4 - Diametro 40: più 0,20 euro.",
          "B5 - Barre esagonali: più 0,25 euro.",
          "B6 - Taglio a misura: più 0,08 euro.",
          "B7 - Barre da 4 metri: più 0,05 euro.",
          "B8 - Consegna urgente in tre giorni lavorativi: più 0,15 euro.",
        ],
      },
    ],
  },
  {
    key: "lettera-aumento",
    title: "Lettera di aumento del 24 settembre",
    versions: [
      {
        date: "2026-09-24",
        passages: [
          "Lettera di Metalli Brennero a Valdifiore Raccordi del 24 settembre 2026.",
          "Dal 1° ottobre 2026 il prezzo delle barre di ottone passa da 6,80 a 7,35 euro al chilo.",
          "Gli ordini confermati entro il 30 settembre restano al prezzo precedente.",
          "L'adeguamento dipende dal rincaro delle quotazioni alla borsa dei metalli di Londra.",
          "Restiamo a disposizione per un incontro. Ilaria Conforti, ufficio commerciale.",
        ],
      },
    ],
  },
  {
    key: "verbale-incontro",
    title: "Verbale dell'incontro del 27 ottobre",
    versions: [
      {
        date: "2026-10-27",
        passages: [
          "Verbale dell'incontro del 27 ottobre 2026 presso Valdifiore Raccordi.",
          "Presenti: Dario Montanari per Valdifiore; Ilaria Conforti e Renzo Albertini per Metalli Brennero.",
          "Brennero conferma la richiesta di 7,35 euro al chilo.",
          "Valdifiore presenta l'offerta di un concorrente a 6,95 euro al chilo.",
          "Brennero propone 7,10 euro al chilo a fronte di un impegno di 40 tonnellate nel 2027.",
          "Si concorda che il mancato raggiungimento dei volumi non comporta penali.",
          "Il truciolo sarà ritirato a 4,10 euro al chilo.",
          "Sul foro competente le parti non sono d'accordo: Brennero chiede Bolzano, Valdifiore chiede Brescia. Si decide alla firma.",
          "Albertini dichiara che sul diametro 28 Brennero può garantire una tolleranza di più o meno 0,08 millimetri.",
          "Le parti si rivedono a maggio 2027 per verificare i volumi.",
        ],
      },
    ],
  },
  {
    key: "offerta-camuna",
    title: "Offerta di Trafilerie Camuna",
    versions: [
      {
        date: "2026-10-12",
        passages: [
          "Offerta di Trafilerie Camuna a Valdifiore Raccordi del 12 ottobre 2026.",
          "Barre di ottone CW617N a 6,95 euro al chilo.",
          "Ordine minimo: 2 tonnellate.",
          "Consegna: 10 giorni lavorativi dall'ordine.",
          "Pagamento: 30 giorni fine mese.",
          "Rettilineità garantita: 1,5 millimetri di freccia per metro.",
          "Campione gratuito di 50 chili su richiesta.",
          "L'offerta è valida fino al 30 novembre 2026. Stefano Bontempi, vendite.",
        ],
      },
    ],
  },
] as const;
