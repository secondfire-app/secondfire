import type { MeasureQuestionDraft } from "./types.js";
import { q } from "./types.js";

/**
 * Koala fork, misura della memoria: seconda serie di quaranta domande cieche sul caso
 * «Valdifiore Raccordi».
 *
 * Scritte alla cieca il 23/11/2026 da un agente che ha letto soltanto i file del caso
 * (`case/`), le domande già esistenti (`questions/`) e la prima serie cieca
 * (`domande-cieche-20261123.ts`). Non ha letto risposte, misure, registri, risultati, né il
 * codice della ricerca, dell'agente o del punteggio. Nessuna domanda è stata provata su un
 * modello o su una ricerca prima di essere scritta.
 *
 * Quante sono: 15 «parole diverse» (d2-01 … d2-15), 12 «senza risposta» (n2-01 … n2-12),
 * 13 «tempo» (t2-01 … t2-13).
 *
 * Parole diverse. Quattro dalle chat (d2-01 … d2-04), quattro dai fogli (d2-05 … d2-08),
 * quattro dagli appunti (d2-09 … d2-12), tre dalla pratica (d2-13 … d2-15). Ogni domanda non
 * ha in comune con il testo delle sue fonti nessuna parola di almeno quattro lettere e
 * nessun inizio di cinque lettere; per un foglio il confronto è fatto con tutto il foglio
 * (titolo, descrizione e corpo). Il controllo è stato fatto con uno script sul caso.
 *
 * Tempo. Com'è finita: t2-01 … t2-04, t2-08 … t2-11, t2-13. Che cosa è cambiato: t2-05,
 * t2-06, t2-12. Ultimo valore: t2-07. La fonte attesa è il posto che dice il valore o
 * l'esito di adesso; l'ultima lista nomina i posti che dicono il valore o lo stato di prima,
 * come in `tempo-nuove.ts`. Nove domande stanno nel caso principale (t2-01 … t2-09), quattro
 * nelle chat di tutti i giorni (t2-10 … t2-13): i cambi di valore del caso principale erano
 * già quasi tutti presi dalle 68 domande di tempo esistenti. In t2-01, t2-02, t2-06, t2-08 e
 * t2-09 si chiede un esito e non c'è un posto superato. In t2-05 la risposta è che non è
 * cambiato niente: i posti più vecchi dicono lo stesso valore e non sono né attesi né
 * superati.
 *
 * Senza risposta. Tutte e dodici sono scambi di soggetto: il caso dice quel fatto per un
 * soggetto vicino, non per quello della domanda, che però nel caso esiste. Otto tipi di
 * soggetto: fornitore, cliente, prodotto, metallo, anno, macchina, persona, zona. Le parole
 * attese sono «non ne abbiamo parlato», come in `vaghe-tempo-senza.ts` e come `cieche.ts`
 * mette alla prima serie cieca. Per ogni domanda l'assenza del fatto è stata controllata
 * cercando nel caso il nome del soggetto e le parole del fatto.
 *
 * Sovrapposizioni con le domande esistenti. Nessun fatto è ripetuto. Restano questi contatti:
 * - d2-05 legge il foglio di Acciaierie Valtorta, che tn05 nomina come posto superato per i
 *   tempi di consegna; qui il fatto è la sede dello stabilimento;
 * - d2-08 legge il foglio della valvola V12 di e05 (pressione massima); qui il fatto sono i
 *   pezzi fatti in un anno;
 * - t2-03 aspetta il messaggio del lotto nuovo di guarnizioni, che t13 usa per il numero del
 *   lotto, e il foglio delle non conformità, che v05 ha tra le sue fonti; qui il fatto è la
 *   chiusura della non conformità (parola attesa «chiu»: «chiudo» nel messaggio, «chiusa»
 *   nel foglio);
 * - t2-05 aspetta il messaggio del 30 ottobre con il prezzo a 7,10 (d06, tn04, t01); qui il
 *   fatto è il pagamento, che nessuna domanda esistente chiede;
 * - t2-06 aspetta il messaggio dello straordinario di c04 (la data del sabato); qui il fatto
 *   è il tornio su cui sono state spostate le valvole;
 * - t2-07 chiede la soglia dell'olio dell'articolo 17, che v16 ha tra le sue fonti insieme al
 *   messaggio di settembre; qui quel messaggio è il posto superato;
 * - t2-08 chiede se l'ordine anticipato è partito; c01 legge la proposta di quell'ordine per
 *   il risparmio (4.400 euro), che qui non è né attesa né superata;
 * - t2-09 chiede i giorni veri della prima consegna; tn30 chiede i giorni scritti nel
 *   contratto;
 * - n2-07 è il vicino voluto di tn04 e d06 (prezzo fermo, ma di un altro metallo); n2-06 è il
 *   vicino voluto di d2-08.
 *
 * Senza risposta, il soggetto chiesto e il soggetto vicino per cui il fatto c'è:
 * - n2-01: chiesto Acciaierie Valtorta; il codice cliente c'è per Metalli Brennero
 *   (`nota-brennero-codice-cliente`).
 * - n2-02: chiesto Metalli Brennero; lo sconto per chi paga presto c'è per Alluminio Sestante
 *   (`alluminio-pagamento`).
 * - n2-03: chiesto Hartmann Haustechnik; i giorni di pagamento ci sono per Idrotermica
 *   Carraro (`carraro-pagamento-90`).
 * - n2-04: chiesto Rubinetterie Solari; il giorno in cui ordina di solito c'è per Carraro
 *   (`nota-carraro-ordina`).
 * - n2-05: chiesti i raccordi a pressare; la pressione massima c'è per la valvola V12
 *   (`prodotti/valvola-v12.md`).
 * - n2-06: chiesto il gomito G34; i pezzi fatti in un anno ci sono per la valvola V12
 *   (`prodotti/valvola-v12.md`).
 * - n2-07: chiesto l'acciaio inox; il prezzo fermo fino a una data c'è per l'ottone
 *   (`ottone-prezzo-710`).
 * - n2-08: chiesto il 2024; il prezzo a testa della cena c'è per il 2025
 *   (`~38 euro a persona, vini compresi.`).
 * - n2-09: chiesto il 2026; l'aumento del listino c'è per il 2027 (`listino-aumento-4`).
 * - n2-10: chiesto il tornio 2; le ore di lavoro ci sono per il tornio 4
 *   (`tornio-4-eta-ore`).
 * - n2-11: chiesto Renzo Albertini; l'interno c'è per Ilaria Conforti (`brennero-referente`).
 * - n2-12: chiesto il Nord Italia con Trasporti Gardesana; i giorni di consegna ci sono per
 *   la Germania con Spedalp (`spedalp-germania`).
 */

/**
 * «Parole diverse»: la risposta c'è, ma la domanda non usa nessuna parola del posto che la
 * contiene. Un'etichetta che comincia con «~» indica l'unico posto il cui testo comincia
 * con quelle parole.
 */
export const CIECHE2_DIVERSE: readonly MeasureQuestionDraft[] = [
  // Dalle chat.
  q(
    "d2-01",
    "Quanto ci pesa in dodici mesi la confezione ridisegnata?",
    ["scatole-costo-annuo"],
    ["2.700"],
  ),
  q(
    "d2-02",
    "Che cosa segnalava il codice d'errore sulla macchina che si è bloccata?",
    ["tornio-4-allarme"],
    ["cuscinetti"],
  ),
  q(
    "d2-03",
    "Che termine aveva messo il capo officina sulla macchina guasta per garantire la commessa grossa?",
    ["solari-condizione-tornio"],
    ["20 novembre"],
  ),
  q(
    "d2-04",
    "Che fine fa lo storico contabile quando cambiamo software?",
    ["gestionale-dati-vecchi"],
    ["sola lettura"],
  ),
  // Dai fogli.
  q(
    "d2-05",
    "Dov'è la fabbrica di chi ci vende l'inossidabile?",
    ["fornitori/acciaierie-valtorta.md"],
    ["Lecco"],
  ),
  q(
    "d2-06",
    "Da che cifra in su le proteste dei compratori passano alla proprietaria?",
    ["regole/resi-e-reclami.md"],
    ["2.000"],
  ),
  q("d2-07", "Chi ci sistema i guasti alla corrente?", ["ufficio/numeri-utili.md"], ["Zeni"]),
  q(
    "d2-08",
    "Quante ne sforniamo in dodici mesi del nostro articolo di punta?",
    ["prodotti/valvola-v12.md"],
    ["180.000"],
  ),
  // Dagli appunti.
  q(
    "d2-09",
    "Su quale macchina è vietato mettere la lega gialla?",
    ["nota-tornio-6-inox"],
    ["tornio 6"],
  ),
  q(
    "d2-10",
    "Per quanto tempo restano buoni i preventivi che mandiamo ai compratori?",
    ["nota-validita-offerte"],
    ["30 giorni"],
  ),
  q("d2-11", "Che giorno vengono fatti i cedolini?", ["~Giulia prepara le paghe il 27"], ["27"]),
  q(
    "d2-12",
    "Quando parte e quando si ferma l'impianto del trattamento termico?",
    ["nota-forno-accensione"],
    ["lunedì", "venerdì"],
  ),
  // Dalla pratica.
  q(
    "d2-13",
    "Qual è il termine per sedersi con Brennero e decidere se andare avanti un altro anno?",
    ["f-rinnovo", "contratto-quadro@2#Art. 24"],
    ["31 ottobre"],
  ),
  q(
    "d2-14",
    "Quanta roba fallata può esserci in uno scarico di verghe senza poter dire niente?",
    ["f-difetti-ammessi", "capitolato@1#A10"],
    ["0,5%"],
  ),
  q(
    "d2-15",
    "Quando facciamo il punto a metà strada con Brennero sui quantitativi?",
    ["f-verbale-maggio", "verbale-incontro@1#Le parti si"],
    ["maggio"],
  ),
];

/**
 * «Senza risposta»: nessuno ne ha mai parlato. Tutte e dodici stanno vicino a un fatto che
 * nel caso c'è per un altro soggetto (vedi l'elenco in cima). Fonti attese vuote.
 */
const NO = ["non ne abbiamo parlato"] as const;
export const CIECHE2_SENZA: readonly MeasureQuestionDraft[] = [
  // Un altro fornitore.
  q("n2-01", "Qual è il nostro codice cliente da Valtorta?", [], NO),
  q("n2-02", "Che sconto ci fa Brennero se paghiamo subito?", [], NO),
  // Un altro cliente.
  q("n2-03", "A quanti giorni ci paga Hartmann?", [], NO),
  q("n2-04", "In che giorno del mese ordina di solito Solari?", [], NO),
  // Un altro prodotto.
  q("n2-05", "Qual è la pressione massima dei raccordi a pressare?", [], NO),
  q("n2-06", "Quanti gomiti G34 facciamo in un anno?", [], NO),
  // Un altro metallo.
  q("n2-07", "Fino a quando resta fermo il prezzo dell'inox?", [], NO),
  // Un altro anno.
  q("n2-08", "Quanto avevamo pagato a testa la cena di Natale del 2024?", [], NO),
  q("n2-09", "Di quanto avevamo alzato il listino per il 2026?", [], NO),
  // Un'altra macchina.
  q("n2-10", "Quante ore di lavoro ha il tornio 2?", [], NO),
  // Un'altra persona.
  q("n2-11", "Che interno ha Albertini in Brennero?", [], NO),
  // Un'altra zona.
  q("n2-12", "In quanti giorni consegna Gardesana un bancale nel Nord Italia?", [], NO),
];

/**
 * «Tempo»: la fonte giusta è quella che vale adesso, o che dice com'è finita. L'ultima lista
 * nomina i posti che dicono il valore o lo stato di prima: trovarli prima di quello giusto è
 * un errore.
 */
export const CIECHE2_TEMPO: readonly MeasureQuestionDraft[] = [
  // Dal caso principale.
  q(
    "t2-01",
    "Alla fine a Sestante paghiamo coi tempi lunghi o subito per prendere lo sconto?",
    ["~Giulia è avvisata: per Sestante", "~Alluminio Sestante: pagare entro dieci giorni"],
    ["dieci giorni"],
  ),
  q(
    "t2-02",
    "Alla fine le scatole nuove le abbiamo ordinate? Quante?",
    ["~Ordinate 30.000 scatole nuove."],
    ["30.000"],
  ),
  q(
    "t2-03",
    "La non conformità aperta a Lorenzon per le guarnizioni è ancora in piedi?",
    ["lorenzon-lotto-nuovo", "qualita/non-conformita-2026.md"],
    ["chiu"],
    ["lorenzon-percentuale-difetti"],
  ),
  q(
    "t2-04",
    "Le valvole già montate con le guarnizioni difettose le abbiamo poi ricontrollate tutte?",
    ["~3.400 valvole già montate sono state ricontrollate"],
    ["3.400"],
    ["lorenzon-pezzi-montati"],
  ),
  q(
    "t2-05",
    "Con l'accordo nuovo Brennero ci ha cambiato anche i tempi di pagamento?",
    ["ottone-prezzo-710", "f-pagamento", "contratto-quadro@2#Art. 13"],
    ["60 giorni"],
  ),
  q(
    "t2-06",
    "Col tornio 4 fermo, dove abbiamo spostato le valvole di Solari?",
    ["tornio-3-straordinario", "~Due settimane fermi. Sposta le valvole di Solari"],
    ["tornio 3"],
  ),
  q(
    "t2-07",
    "Adesso oltre che percentuale di olio ci scalano il peso del truciolo?",
    ["f-detrazione-olio", "contratto-quadro@2#Art. 17"],
    ["3%"],
    ["truciolo-detrazione-olio"],
  ),
  q(
    "t2-08",
    "L'ordine di scorta prima del rincaro di ottobre alla fine è partito? Di quante tonnellate?",
    ["e-ordine-anticipato", "~Sì. Dario ha chiesto un incontro e intanto ha anticipato"],
    ["8 tonnellate"],
  ),
  q(
    "t2-09",
    "La prima consegna di barre dopo la firma in quanti giorni è arrivata davvero?",
    ["e-prima-consegna"],
    ["sette"],
  ),
  // Dalle chat di tutti i giorni.
  q(
    "t2-10",
    "Alla fine con che cosa ripartiamo su LinkedIn, qual è il primo post?",
    ["~No, prima la squadra del reparto.", "~Va bene: foto di gruppo e due righe su chi siamo."],
    ["reparto"],
    ["~La nuova scatola con il logo grande, a dicembre."],
  ),
  q(
    "t2-11",
    "Com'è finita l'offerta all'installatore Ravelli?",
    ["~Chiudo l'offerta come persa."],
    ["persa"],
    ["~Posso proporre il 3% con pagamento anticipato."],
  ),
  q(
    "t2-12",
    "Quante postazioni del programma di disegno rinnoviamo a marzo?",
    ["~Allora a marzo ne rinnoviamo una sola."],
    ["una sola"],
    ["~Il programma di disegno tecnico scade a marzo"],
  ),
  q(
    "t2-13",
    "Alla fine ci arriviamo alla soglia per il buono di Utensileria Bresciana?",
    ["~Anticipo una scatola di inserti: superiamo la soglia"],
    ["inserti"],
    ["~Con l'ordine normale di dicembre arriviamo a circa 14.900.", "~A 13.400 euro."],
  ),
];
