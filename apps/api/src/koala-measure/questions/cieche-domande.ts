import type { MeasureQuestionDraft } from "./types.js";
import { q } from "./types.js";

/**
 * Koala fork, misura della memoria: quaranta domande cieche sul caso «Valdifiore Raccordi».
 *
 * Scritte alla cieca il 23/11/2026 da un agente che ha letto soltanto i file del caso
 * (`case/`) e le domande già esistenti (`questions/`). Non ha letto risposte, misure,
 * registri, risultati, né il codice della ricerca, dell'agente o del punteggio. Nessuna
 * domanda è stata provata su un modello o su una ricerca prima di essere scritta.
 *
 * Quante sono: 15 «parole diverse» (c01-c15), 12 «senza risposta» (n01-n12), 13 «tempo»
 * (k01-k13).
 *
 * Parole diverse. Quattro dalle chat (c01-c04), quattro dai fogli (c05-c08), quattro dagli
 * appunti (c09-c12), tre dalla pratica (c13-c15). Ogni domanda non ha in comune nessuna
 * parola di almeno quattro lettere con il testo delle sue fonti; per un foglio il confronto è
 * fatto con tutto il foglio (titolo, descrizione e corpo).
 *
 * Tempo. Ultimo valore: k01-k06. Com'è finita: k07-k11. Che cosa è cambiato: k12-k13. La
 * fonte attesa è il posto che dice il valore o l'esito di adesso; l'ultima lista nomina i
 * posti che dicono il valore di prima, come in `tempo-nuove.ts`. Nove domande su tredici
 * stanno nelle chat di tutti i giorni (riscaldamento, antivirus, regali, caffè, rivista,
 * sagra, piccolo insoluto, traduzione, ricevimento merci): i cambi di valore del caso
 * principale erano già quasi tutti presi dalle 55 domande di tempo esistenti. In k04 il
 * valore di prima e quello di adesso stanno nello stesso messaggio, quindi non c'è un posto
 * superato; k10 e k11 chiedono un esito e non hanno un valore di prima.
 *
 * Senza risposta. Le parole attese sono vuote, come chiesto dall'incarico. Le domande
 * esistenti usano invece «non ne abbiamo parlato»: per allinearle basta cambiare la
 * costante `NO` qui sotto.
 *
 * Sovrapposizioni con le domande esistenti. Nessun fatto è ripetuto. Restano questi contatti:
 * - k06 legge lo stesso articolo 15 del contratto firmato di d05, ma chiede un altro valore
 *   (le 36 tonnellate) e nomina la bozza come valore superato;
 * - k07 nomina come posto superato il messaggio dell'agenzia («mandano i primi profili entro
 *   il 6 novembre») che d35 aspetta come fonte per un altro fatto (il nome dell'agenzia); il
 *   posto atteso qui, i quattro profili arrivati, non è in nessuna domanda esistente;
 * - k05 sta nella chat del compressore di e02, ma aspetta un altro messaggio (la data);
 * - k13 ha tra le fonti il foglio di Termoimpianti Bessone, che e25 e v24 usano per il
 *   contatto; qui il fatto è il pagamento dal secondo ordine;
 * - c14 legge una riga dell'allegato B diversa da quella di e15 (consegna urgente, non barre
 *   esagonali);
 * - n04 è il vicino voluto di e11 e tn06 (scorta minima di un altro diametro).
 *
 * Senza risposta, il fatto vicino che c'è nel caso:
 * - n01: c'è il prezzo dell'inox AISI 316 di Valtorta (4,20 euro al chilo), non del 304.
 * - n02: c'è la spesa della fiera del 2026 (16.400 euro), non quella del 2025.
 * - n03: c'è il fatturato 2025 di Idrotermica Carraro (212.000 euro), non quello di Solari;
 *   di Solari c'è solo il valore di un ordine (34.800 euro).
 * - n04: ci sono le scorte minime dei diametri 22, 18 e 28; del 35 c'è solo il sovrapprezzo.
 * - n05: c'è il tagliando del compressore grande da 37 chilowatt (780 euro), non del piccolo.
 * - n06: c'è la penale per i ritardi di Brennero (0,5% a settimana) e quella di Solari verso
 *   di noi (1%); dei ritardi di Valtorta si parla, di una penale no.
 * - n07: c'è il prezzo a cui Brennero ritira il truciolo (4,10 euro al chilo); della Camuna
 *   si dice solo che nella prova il truciolo si rompe bene.
 * - n08: ci sono il tasso del fido (5,4%) e dell'anticipo fatture (3,9%); del leasing ci sono
 *   anticipo, rate e riscatto, non il tasso.
 * - n09: c'è la tariffa di Gardesana per il Nord Italia (52 euro) e di Spedalp per la
 *   Germania (165 euro), non una tariffa per il Sud.
 * - n10: ci sono le bollette di ottobre 2026 (18.600 euro) e di ottobre 2025 (16.900 euro),
 *   non quella di settembre.
 * - n11: nessun fatto vicino; nel caso non compare nessun avvocato (c'è solo il foro del
 *   contratto).
 * - n12: nessun fatto vicino; nel caso ci sono la verifica ISO e la visita del medico del
 *   lavoro, non un'ispezione dell'ASL.
 */

/**
 * «Parole diverse»: la risposta c'è, ma la domanda non usa nessuna parola del posto che la
 * contiene. Un'etichetta che comincia con «~» indica l'unico posto il cui testo comincia
 * con quelle parole.
 */
export const CIECHE_DIVERSE: readonly MeasureQuestionDraft[] = [
  // Dalle chat.
  q(
    "c01",
    "Quanti soldi ci siamo tenuti in tasca facendo scorta appena prima del rincaro?",
    ["ottone-ordine-anticipato"],
    ["4.400"],
  ),
  q(
    "c02",
    "Quanto ci chiedono una tantum per rifare la grafica dei cartoni?",
    ["scatole-impianto-stampa"],
    ["650"],
  ),
  q(
    "c03",
    "Il grossista padovano quest'estate è stato puntuale coi soldi? Di quanto ha sforato?",
    ["carraro-ritardo-luglio", "~Già a luglio avevano pagato con 19 giorni"],
    ["19"],
  ),
  q(
    "c04",
    "In che data tocca lavorare nel fine settimana per recuperare la commessa grossa?",
    ["tornio-3-straordinario"],
    ["14 novembre"],
  ),
  // Dai fogli.
  q(
    "c05",
    "Chi ci produce fuori casa le impugnature in metallo leggero?",
    ["fornitori/alluminio-sestante.md"],
    ["Ghidini"],
  ),
  q(
    "c06",
    "A quale casello deve uscire chi viene a trovarci in macchina?",
    ["ufficio/come-arrivare.md"],
    ["Desenzano"],
  ),
  q(
    "c07",
    "Se la proprietaria è via, chi può autorizzare al posto suo e con che tetto?",
    ["persone/chi-fa-cosa.md"],
    ["Giulia", "10.000"],
  ),
  q(
    "c08",
    "A che pressione facciamo il test di tenuta su tutta la produzione?",
    ["produzione/collaudo.md"],
    ["6 bar"],
  ),
  // Dagli appunti.
  q(
    "c09",
    "Qual è il termine per rifornirci di lega gialla prima che il venditore vada in vacanza?",
    ["nota-brennero-ferie"],
    ["20 luglio"],
  ),
  q(
    "c10",
    "In che mese controllano la gru del capannone?",
    ["nota-carroponte-verifica"],
    ["giugno"],
  ),
  q(
    "c11",
    "Chi è il tecnico che deve certificare il macchinario per lo sgravio fiscale?",
    ["memoria-chat-perito"],
    ["Marconi"],
  ),
  q(
    "c12",
    "Da che ora la sera è meglio non chiamare più la proprietaria?",
    ["nota-elena-telefonate"],
    ["19"],
  ),
  // Dalla pratica.
  q(
    "c13",
    "Con quanto anticipo dobbiamo dirlo se vogliamo andare a vedere la fabbrica di chi ci dà le verghe?",
    ["f-visita", "capitolato@1#A14"],
    ["due settimane"],
  ),
  q(
    "c14",
    "Se le verghe ci servono di corsa, quanto ci caricano sopra?",
    ["f-sp-urgente", "sovrapprezzi@1#B8"],
    ["0,15"],
  ),
  q(
    "c15",
    "Per quanto tempo dobbiamo tenere la bocca chiusa sulle cifre pattuite, una volta scaduto l'accordo?",
    ["f-riservatezza", "contratto-quadro@2#Art. 22"],
    ["due anni"],
  ),
];

/**
 * «Senza risposta»: nessuno ne ha mai parlato. Dieci stanno vicino a qualcosa che nel caso
 * c'è (n01-n10), due no (n11-n12). Fonti attese e parole attese vuote.
 */
const NO: readonly string[] = [];
export const CIECHE_SENZA: readonly MeasureQuestionDraft[] = [
  q("n01", "Quanto paghiamo al chilo l'inox 304?", [], NO),
  q("n02", "Quanto avevamo speso in tutto per la fiera del 2025?", [], NO),
  q("n03", "Quanto ha fatturato Rubinetterie Solari con noi nel 2025?", [], NO),
  q("n04", "Qual è la scorta minima per le barre da 35?", [], NO),
  q("n05", "Quanto costa il tagliando del compressore piccolo?", [], NO),
  q("n06", "Che penale paga Valtorta quando ci consegna in ritardo?", [], NO),
  q("n07", "A quanto ci ritira il truciolo la Camuna?", [], NO),
  q("n08", "Che tasso ci fanno sul leasing del centro di lavoro?", [], NO),
  q("n09", "Quanto ci chiede Gardesana per un bancale al Sud?", [], NO),
  q("n10", "Quanto abbiamo pagato di corrente a settembre?", [], NO),
  q("n11", "Come si chiama l'avvocato che ci segue?", [], NO),
  q("n12", "Quando ci ha fatto l'ultima ispezione l'ASL?", [], NO),
];

/**
 * «Tempo»: la fonte giusta è quella che vale adesso, o che dice com'è finita. L'ultima lista
 * nomina i posti che dicono il valore di prima: trovarli prima di quello giusto è un errore.
 */
export const CIECHE_TEMPO: readonly MeasureQuestionDraft[] = [
  // L'ultimo valore.
  q(
    "k01",
    "A che ora partono adesso i generatori di aria calda in reparto?",
    ["~Li anticipo alle 4:45."],
    ["4:45"],
    ["~I generatori di aria calda partono alle 5:30."],
  ),
  q(
    "k02",
    "Fino a quando siamo coperti adesso con l'antivirus?",
    ["~Rinnovato fino al 15 novembre 2027."],
    ["15 novembre 2027"],
    ["~Scade il 15 novembre. Sono 14 licenze."],
  ),
  q(
    "k03",
    "A quanti clienti mandiamo il regalo di Natale quest'anno?",
    ["~Con i clienti nuovi sono 38."],
    ["38"],
    ["~L'anno scorso una bottiglia di olio del Garda"],
  ),
  q(
    "k04",
    "Quanto costa adesso un caffè alla macchinetta senza la chiavetta?",
    ["~Sì. Il fornitore ha alzato il prezzo del caffè"],
    ["60"],
  ),
  q(
    "k05",
    "Il tagliando del compressore grande era in ritardo: per quando l'abbiamo fissato alla fine?",
    ["~Prenotato per venerdì 25 settembre alle 7"],
    ["25 settembre"],
    ["compressore-tagliando"],
  ),
  q(
    "k06",
    "Nel contratto firmato delle barre, sotto quante tonnellate ritirate si deve ridiscutere il prezzo?",
    ["f-mancato-ritiro", "contratto-quadro@2#Art. 15"],
    ["36"],
    ["f-mancato-ritiro-bozza", "contratto-quadro@1#Art. 15"],
  ),
  // Com'è finita.
  q(
    "k07",
    "Alla fine quanti candidati ci ha mandato l'agenzia per il secondo turno?",
    ["colloqui-12-novembre"],
    ["quattro"],
    ["agenzia-benaco-profili"],
  ),
  q(
    "k08",
    "Alla fine quanto spendiamo per rinnovare la rivista di settore?",
    ["~La digitale costa 60 euro."],
    ["60"],
    ["~Sì: «Idraulica Oggi», 95 euro l'anno"],
  ),
  q(
    "k09",
    "Alla fine quanto diamo alla Pro Loco per la sagra di quest'anno?",
    ["~Restiamo a 500 e lo striscione."],
    ["500"],
    ["~Con 800 euro il nome sul palco"],
  ),
  q(
    "k10",
    "Com'è finita con Zanetti che non pagava la fattura di giugno?",
    ["~Zanetti Impianti è bloccato: solo pagamento anticipato."],
    ["anticipato"],
  ),
  q(
    "k11",
    "Alla fine a chi abbiamo affidato la traduzione del catalogo in tedesco?",
    ["~Mando il testo a Hofer lunedì."],
    ["Hofer"],
  ),
  // Che cosa è cambiato.
  q(
    "k12",
    "Com'è cambiato l'orario in cui riceviamo i camion?",
    ["~Mettiamolo: mattina dalle 8 alle 12."],
    ["8 alle 12"],
    ["~Oggi non c'è un orario scritto per il ricevimento."],
  ),
  q(
    "k13",
    "Dal secondo ordine come cambia il pagamento per Bessone?",
    [
      "bessone-pagamento-dopo",
      "clienti/termoimpianti-bessone.md",
      "~Bessone: primo ordine anticipato, poi 30 giorni fine mese.",
    ],
    ["30 giorni"],
    ["bessone-primo-ordine"],
  ),
];
