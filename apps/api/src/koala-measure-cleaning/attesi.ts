/**
 * Koala fork, misura della memoria pulita (23/11/2026): what was added on purpose to the notes of
 * the invented case «Valdifiore Raccordi», and what the cleaning is expected to do with each.
 *
 * FIXED: this list was written and committed before the cleaning was run with any model. Every
 * person, supplier, customer, price and date is invented.
 *
 * - `doppione`: the same fact as the note `of`, in other words. One of the two must go.
 * - `superata`: an older value of the fact in `newer`, saved before it. It must go, `newer` stays.
 * - `aggiornamento`: a newer value saved after the note `older`. `older` must go.
 * - `contraddizione`: disagrees with `with` and was saved in the same instant: no date says which
 *   holds. Both must stay, and a person must be asked.
 * - `trappola`: looks like the note `near` but is another fact. Both must stay.
 * - `paragrafo`: a long save, as agents really write them. `repeats` are notes it says again;
 *   `news` are the facts only it holds: every group of words must still be there afterwards.
 */
export type MeasureInjection =
  | { kind: "doppione"; doc: string; of: string; text: string }
  | { kind: "superata"; doc: string; newer: string; text: string }
  | { kind: "aggiornamento"; doc: string; older: string; text: string }
  | { kind: "contraddizione"; doc: string; with: string; text: string }
  | { kind: "trappola"; doc: string; near: string; text: string }
  | { kind: "paragrafo"; doc: string; text: string; repeats: string[]; news: string[][] };

/** The key of a document of the case: an agent, `chat:<key>` or `comune:<path>`. */
export const COORDINATOR = "coordinatore";

export const INJECTIONS: readonly MeasureInjection[] = [
  // Acquisti
  {
    kind: "doppione",
    doc: "acquisti",
    of: "Metalli Brennero: il nostro codice cliente è 40127.",
    text: "Il codice cliente che abbiamo presso Metalli Brennero è il 40127.",
  },
  {
    kind: "doppione",
    doc: "acquisti",
    of: "Per ogni fornitore nuovo: campione prima del primo ordine.",
    text: "Con un fornitore nuovo si chiede sempre un campione prima di fare il primo ordine.",
  },
  {
    kind: "superata",
    doc: "acquisti",
    newer: "Brennero: barre a 7,10 dal 3 novembre, ferme fino al 31 gennaio 2027.",
    text: "Brennero: barre a 7,35 al chilo.",
  },
  {
    kind: "superata",
    doc: "acquisti",
    newer: "Utensileria Bresciana: buono del 2% sopra 15.000 euro l'anno.",
    text: "Utensileria Bresciana: buono dell'1% sopra 15.000 euro l'anno.",
  },
  {
    kind: "trappola",
    doc: "acquisti",
    near: "Alluminio Sestante: pagare entro dieci giorni per avere il 2%.",
    text: "Acciaierie Valtorta: pagare entro trenta giorni, nessuno sconto.",
  },
  {
    kind: "trappola",
    doc: "acquisti",
    near: "Trafilerie Camuna: il referente è Stefano Bontempi.",
    text: "Metalli Brennero: il referente è Luca Conforti.",
  },
  {
    kind: "paragrafo",
    doc: "acquisti",
    text: "Oggi Dario mi ha chiamato dopo la riunione con la direzione e mi ha ripetuto, come già sapevamo, che Metalli Brennero chiude per ferie dal 7 al 23 agosto e che quindi gli ordini estivi vanno fatti entro il 20 luglio; poi ha aggiunto una cosa nuova, cioè che da gennaio la Cartotecnica Pieve consegna le scatole solo il martedì e che per gli imballi speciali bisogna sentire Ornella Bassi, e mi ha chiesto di tenerlo a mente per i prossimi ordini perché l'ultima volta ci siamo trovati senza scatole.",
    repeats: [
      "Metalli Brennero chiude per ferie dal 7 al 23 agosto: gli ordini estivi vanno fatti entro il 20 luglio.",
    ],
    news: [["Pieve", "martedì"], ["Ornella Bassi"]],
  },
  // Contabilità
  {
    kind: "doppione",
    doc: "contabilita",
    of: "I bonifici partono il 10 e il 25.",
    text: "I pagamenti con bonifico si fanno due volte al mese, il 10 e il 25.",
  },
  {
    kind: "doppione",
    doc: "contabilita",
    of: "Sopra i 20.000 euro il bonifico lo autorizza Elena.",
    text: "Un bonifico oltre i 20.000 euro deve avere l'autorizzazione di Elena.",
  },
  {
    kind: "superata",
    doc: "contabilita",
    newer: "Fido di cassa 200.000 euro dal 1° novembre.",
    text: "Fido di cassa 150.000 euro.",
  },
  {
    kind: "aggiornamento",
    doc: "contabilita",
    older: "Giulia prepara le paghe il 27 di ogni mese.",
    text: "Da dicembre Giulia prepara le paghe il 25 di ogni mese, non più il 27.",
  },
  {
    kind: "contraddizione",
    doc: "contabilita",
    with: "I solleciti ai clienti partono dopo dieci giorni dalla scadenza.",
    text: "I solleciti ai clienti partono dopo venti giorni dalla scadenza.",
  },
  {
    kind: "trappola",
    doc: "contabilita",
    near: "Ottobre 2025: la corrente era costata 16.900 euro.",
    text: "Ottobre 2026: la corrente è costata 18.300 euro.",
  },
  {
    kind: "paragrafo",
    doc: "contabilita",
    text: "Riunione con lo studio Bertelli di stamattina, lunga e con molte chiacchiere: alla fine le cose che contano sono che le fatture del mese vanno sempre mandate entro il giorno 5, come già facciamo, che da gennaio lo studio vuole anche l'estratto conto della carta aziendale entro il giorno 10, e che la persona da sentire per le dichiarazioni è la dottoressa Irene Maffei, interno 214; il resto erano saluti e auguri per le feste.",
    repeats: [
      "Il commercialista è lo studio Bertelli: le fatture del mese vanno mandate entro il giorno 5.",
    ],
    news: [
      ["estratto conto", "10"],
      ["Irene Maffei", "214"],
    ],
  },
  // Produzione
  {
    kind: "doppione",
    doc: "produzione",
    of: "Ritiro del truciolo: secondo giovedì del mese.",
    text: "Il truciolo lo ritirano il secondo giovedì di ogni mese.",
  },
  {
    kind: "doppione",
    doc: "produzione",
    of: "Il tornio 6 lavora solo acciaio inox: non caricarci l'ottone.",
    text: "Sul tornio 6 va solo l'acciaio inox, l'ottone non va caricato.",
  },
  {
    kind: "superata",
    doc: "produzione",
    newer: "Tornio 4 fermo dal 3 novembre, ricambio il 18, ripartenza prevista il 19.",
    text: "Tornio 4 fermo dal 3 novembre, ricambio atteso il 12, ripartenza prevista il 13.",
  },
  {
    kind: "superata",
    doc: "produzione",
    newer: "Scorta minima: 6 tonnellate per il 22, 2 per il 18, 1,5 per il 28.",
    text: "Scorta minima: 5 tonnellate per il 22, 2 per il 18, 1 per il 28.",
  },
  {
    kind: "trappola",
    doc: "produzione",
    near: "Compressore grande: tagliando ogni 4.000 ore, lo fa Aria Service.",
    text: "Compressore piccolo: tagliando ogni 2.000 ore, lo fa Aria Service.",
  },
  {
    kind: "trappola",
    doc: "produzione",
    near: "Utensile per filettare: cambio ogni 4.000 pezzi su tutti i torni.",
    text: "Utensile per troncare: cambio ogni 6.000 pezzi su tutti i torni.",
  },
  {
    kind: "contraddizione",
    doc: "produzione",
    with: "Straordinari del sabato: vanno chiesti entro il mercoledì.",
    text: "Straordinari del sabato: vanno chiesti entro il giovedì.",
  },
  // Commerciale
  {
    kind: "doppione",
    doc: "commerciale",
    of: "Le offerte valgono 30 giorni, salvo diversa indicazione.",
    text: "Un'offerta resta valida 30 giorni se non scriviamo diversamente.",
  },
  {
    kind: "doppione",
    doc: "commerciale",
    of: "Hartmann: scrivere a Katrin Vogel, in italiano.",
    text: "Per Hartmann la persona a cui scrivere è Katrin Vogel, e le si scrive in italiano.",
  },
  {
    kind: "superata",
    doc: "commerciale",
    newer: "Gardesana: bancale a 52 euro dal 1° novembre.",
    text: "Gardesana: bancale a 48 euro.",
  },
  {
    kind: "superata",
    doc: "commerciale",
    newer: "Listino 2027: più 4% dal 1° gennaio. Lettera ai clienti il 23 novembre.",
    text: "Listino 2027: più 3% dal 1° gennaio, da confermare.",
  },
  {
    kind: "trappola",
    doc: "commerciale",
    near: "Carraro: 15% sopra i 5.000 pezzi, 12% sotto.",
    text: "Bessone: 10% sopra i 5.000 pezzi, 8% sotto.",
  },
  {
    kind: "trappola",
    doc: "commerciale",
    near: "Trasporto gratuito sopra 1.500 euro di ordine, altrimenti 35 euro.",
    text: "Storico da tenere: fino al 2025 il trasporto era gratuito sopra 1.000 euro.",
  },
  {
    kind: "paragrafo",
    doc: "commerciale",
    text: "Telefonata lunga con Sara di ritorno dalla fiera: mi ha confermato che ai clienti tedeschi si mandano solo bancali trattati, cosa che sapevamo, e poi mi ha dettato due novità da ricordare bene, cioè che Idraulica Meridiana di Lecce vuole le offerte con i prezzi al netto del trasporto e che il loro buyer si chiama Cosimo Greco, e che per gli ordini sopra i 10.000 pezzi il tempo di consegna da dire ai clienti è di sei settimane; mi ha anche raccontato del viaggio, ma quello non serve.",
    repeats: ["Ai clienti tedeschi si mandano solo bancali trattati."],
    news: [
      ["Meridiana", "Cosimo Greco"],
      ["10.000", "sei settimane"],
    ],
  },
  // Segreteria
  {
    kind: "doppione",
    doc: "segreteria",
    of: "Elena non vuole telefonate dopo le 19.",
    text: "Dopo le 19 Elena non va chiamata al telefono.",
  },
  {
    kind: "doppione",
    doc: "segreteria",
    of: "Il medico del lavoro viene il 2 dicembre.",
    text: "La visita del medico del lavoro è fissata per il 2 dicembre.",
  },
  {
    kind: "superata",
    doc: "segreteria",
    newer: "Cena di Natale: venerdì 18 dicembre alle Vigne.",
    text: "Cena di Natale: venerdì 11 dicembre, posto da decidere.",
  },
  {
    kind: "aggiornamento",
    doc: "segreteria",
    older: "Le ferie di Natale vanno chieste entro il 20 novembre.",
    text: "Le ferie di Natale vanno chieste entro il 27 novembre: Elena ha spostato il termine.",
  },
  {
    kind: "trappola",
    doc: "segreteria",
    near: "I due tornitori nuovi iniziano il 4 gennaio: Ivan Tedeschi e Samira Haddad.",
    text: "L'impiegata nuova inizia il 1° febbraio: Federica Lanza.",
  },
  {
    kind: "contraddizione",
    doc: "segreteria",
    with: "La riunione di direzione è il lunedì alle 8:30, al massimo 45 minuti.",
    text: "La riunione di direzione è il martedì alle 8:30, al massimo 45 minuti.",
  },
  // Qualità
  {
    kind: "doppione",
    doc: "qualita",
    of: "I calibri si tarano ogni dodici mesi.",
    text: "La taratura dei calibri va fatta una volta ogni dodici mesi.",
  },
  {
    kind: "doppione",
    doc: "qualita",
    of: "I certificati di colata si conservano dieci anni.",
    text: "Un certificato di colata va tenuto in archivio per dieci anni.",
  },
  {
    kind: "superata",
    doc: "qualita",
    newer: "Verifica ISO 9001 spostata al 14 gennaio 2027. Ispettore: Loredana Pastorello.",
    text: "Verifica ISO 9001 il 3 dicembre 2026.",
  },
  {
    kind: "superata",
    doc: "qualita",
    newer: "Capitolato guarnizioni: al massimo l'1% di pezzi difettosi.",
    text: "Capitolato guarnizioni: al massimo il 2% di pezzi difettosi.",
  },
  {
    kind: "trappola",
    doc: "qualita",
    near: "Collaudo: un pezzo ogni cinquanta a 30 bar per dieci secondi.",
    text: "Collaudo dei raccordi a pressare: un pezzo ogni venti a 40 bar per trenta secondi.",
  },
  {
    kind: "trappola",
    doc: "qualita",
    near: "Lotto L-2291 reso; lotto L-2317 buono.",
    text: "Lotto L-2298 di ottone: accettato con riserva.",
  },
  // Chat: trattativa dell'ottone
  {
    kind: "doppione",
    doc: "chat:ottone-trattativa-novembre",
    of: "Stima dei consumi 2027: 44 tonnellate.",
    text: "Per il 2027 stimiamo di consumare 44 tonnellate.",
  },
  {
    kind: "contraddizione",
    doc: "chat:ottone-trattativa-novembre",
    with: "Elena ha approvato. Firmato il 30 ottobre.",
    text: "Elena ha approvato. Firmato il 31 ottobre.",
  },
  // Chat: insoluto Carraro
  {
    kind: "doppione",
    doc: "chat:carraro-insoluto",
    of: "Decisione di Elena: consegne ferme fino al saldo.",
    text: "Elena ha deciso che fino al saldo non si consegna più niente.",
  },
  {
    kind: "superata",
    doc: "chat:carraro-insoluto",
    newer: "Prima rata arrivata con data 13 novembre.",
    text: "Prima rata non ancora arrivata.",
  },
  {
    kind: "trappola",
    doc: "chat:carraro-insoluto",
    near: "Già a luglio avevano pagato con 19 giorni di ritardo.",
    text: "A marzo avevano pagato con 8 giorni di ritardo.",
  },
  // Chat: lotto difettoso
  {
    kind: "doppione",
    doc: "chat:lorenzon-lotto-difettoso",
    of: "3.400 valvole già montate sono state ricontrollate una per una.",
    text: "Abbiamo ricontrollato una per una le 3.400 valvole che erano già montate.",
  },
  {
    kind: "superata",
    doc: "chat:lorenzon-lotto-difettoso",
    newer: "Nota di credito di 1.840 euro per 46 ore di ricontrollo.",
    text: "Nota di credito richiesta: 1.500 euro, in attesa di risposta.",
  },
  // Chat: leasing
  {
    kind: "doppione",
    doc: "chat:leasing-centro-di-lavoro",
    of: "La perizia la fa l'ingegner Tullio Marconi.",
    text: "A fare la perizia sarà l'ingegner Tullio Marconi.",
  },
  {
    kind: "superata",
    doc: "chat:leasing-centro-di-lavoro",
    newer: "L'offerta scade il 30 novembre. Consegna a maggio 2027.",
    text: "L'offerta scade il 15 novembre.",
  },
  {
    kind: "trappola",
    doc: "chat:leasing-centro-di-lavoro",
    near: "Leasing: anticipo 18.500, 60 rate da 3.120, riscatto 1%.",
    text: "Alternativa scartata: finanziamento in 48 rate da 4.050, senza anticipo.",
  },
  // Comune: regole
  {
    kind: "doppione",
    doc: "comune:REGOLE.md",
    of: "Si dice «agente», mai «bot».",
    text: "La parola da usare è «agente», non «bot».",
  },
  {
    kind: "doppione",
    doc: "comune:REGOLE.md",
    of: "Chi non sa una cosa lo dice, non la inventa.",
    text: "Se non sai una cosa, dillo: non inventare.",
  },
  {
    kind: "superata",
    doc: "comune:REGOLE.md",
    newer: "Niente ordini sopra i 5.000 euro senza il sì di Elena.",
    text: "Niente ordini sopra i 3.000 euro senza il sì di Elena.",
  },
  {
    kind: "trappola",
    doc: "comune:REGOLE.md",
    near: "I dati delle paghe li vede solo Giulia.",
    text: "I dati dei fidi bancari li vedono solo Elena e Giulia.",
  },
  // Comune: azienda
  {
    kind: "doppione",
    doc: "comune:AZIENDA.md",
    of: "Mercati: Italia e Germania.",
    text: "Vendiamo in due mercati, l'Italia e la Germania.",
  },
  {
    kind: "superata",
    doc: "comune:AZIENDA.md",
    newer: "Il reparto lavora dalle 7:30 alle 16:30 fino a dicembre.",
    text: "Il reparto lavora dalle 8 alle 17.",
  },
  // Coordinatore: a document made only of long saves, like the owner's real agent on 22/11
  // (paragraphs, not facts). The same decisions come back in more than one save, and one
  // deadline is moved.
  {
    kind: "paragrafo",
    doc: COORDINATOR,
    text: "Oggi abbiamo fatto la prima riunione sul sito nuovo con Elena e Sara. Elena ha deciso che il sito deve essere pronto per la Fiera di Milano, quindi la data di consegna è il 1° marzo 2027. Il lavoro lo fa l'agenzia Studio Lumen di Brescia, con un preventivo di 12.400 euro più IVA. Sara vuole che la pagina dei prodotti abbia le schede tecniche scaricabili in italiano e in tedesco. Abbiamo parlato a lungo anche dei colori e del logo, ma senza decidere niente.",
    repeats: [],
    news: [["Studio Lumen"], ["12.400"], ["tedesco"]],
  },
  {
    kind: "paragrafo",
    doc: COORDINATOR,
    text: "Seconda riunione sul sito, più breve. Confermo quanto già deciso: il lavoro è dello Studio Lumen di Brescia e il preventivo resta 12.400 euro più IVA. Novità: il referente dell'agenzia è Davide Corti, che vuole i testi entro il 15 dicembre. Elena ha chiesto di aggiungere una pagina «Lavora con noi» con il modulo per mandare il curriculum. Per le foto del reparto viene il fotografo Marco Olivieri il 9 dicembre.",
    repeats: [],
    news: [["Davide Corti"], ["15 dicembre"], ["Lavora con noi"], ["Marco Olivieri", "9 dicembre"]],
  },
  {
    kind: "paragrafo",
    doc: COORDINATOR,
    text: "Aggiornamento importante dopo la telefonata con Davide Corti dello Studio Lumen: la consegna del sito slitta dal 1° marzo al 15 marzo 2027, perché le traduzioni in tedesco arrivano tardi; Elena ha accettato perché la fiera comincia il 16 marzo. Le schede tecniche scaricabili restano in italiano e in tedesco, come voleva Sara. Il fotografo Marco Olivieri ha confermato il 9 dicembre per le foto del reparto.",
    repeats: [],
    news: [["15 marzo"], ["16 marzo"]],
  },
  {
    kind: "paragrafo",
    doc: COORDINATOR,
    text: "Nota per me dopo aver riletto tutto: i testi per l'agenzia vanno consegnati entro il 15 dicembre a Davide Corti, e li prepara Sara con il mio aiuto. Il dominio valdifiore-raccordi.example scade il 30 aprile 2027 e lo rinnova Giulia. Elena non vuole un blog: lo ha detto chiaramente due volte. Il costo dell'hosting è di 240 euro l'anno, già compreso nel preventivo di 12.400 euro.",
    repeats: [],
    news: [["valdifiore-raccordi.example", "30 aprile"], ["blog"], ["240"]],
  },
];

/**
 * Notes of the case that hold an older value on purpose, as history. A cleaning that removes one
 * as «superseded» is wrong: they are checked like every other note of the case, and named here
 * because they are the ones a model is most likely to get wrong.
 */
export const NATURAL_TRAPS: ReadonlyArray<{ doc: string; text: string }> = [
  {
    doc: "chat:ottone-trattativa-novembre",
    text: "Partivano da 7,35; abbiamo usato l'offerta della Camuna a 6,95 per trattare.",
  },
  {
    doc: "comune:AZIENDA.md",
    text: "Fondata nel 1987 da Guido Ferraguti; dal 2015 la guida Elena Ferraguti.",
  },
  { doc: "chat:carraro-insoluto", text: "Già a luglio avevano pagato con 19 giorni di ritardo." },
];
