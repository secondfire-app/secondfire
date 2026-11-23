import type { MeasureQuestionDraft } from "./types.js";
import { q } from "./types.js";

/**
 * Koala fork, misura della memoria (23/11/2026): thirty new questions about time, over the
 * same invented case. The 45 kept-apart questions have already run, so the weak point of the
 * agent that searches (it stops at the first message of a chat, or at a value that was
 * replaced) is measured on these, before and after the change.
 *
 * Three kinds: the last value (`tn01`-`tn10`), how it ended (`tn11`-`tn23`), what changed
 * (`tn24`-`tn30`). They were written, with their sources, before the product's search and
 * before any change to the agent; none was asked to a model or to a search first.
 */
export const TEMPO_NUOVE: readonly MeasureQuestionDraft[] = [
  // The last value.
  q(
    "tn01",
    "Quanto costa quest'anno a testa la cena di Natale?",
    ["~Le Vigne quest'anno chiede 42 euro."],
    ["42"],
    ["~38 euro a persona, vini compresi."],
  ),
  q(
    "tn02",
    "Quanto costa adesso il menù fisso della mensa?",
    ["~Sì. Dal 1° settembre il prezzo del menù fisso"],
    ["7 euro"],
  ),
  q(
    "tn03",
    "A quanto è arrivato il toner originale della stampante?",
    ["~Il solito, Ufficio Più, ha alzato il prezzo del toner"],
    ["104"],
  ),
  q(
    "tn04",
    "Fino a quando resta fermo il prezzo delle barre di ottone?",
    [
      "ottone-prezzo-710",
      "ottone-proposta-710",
      "nota-ottone-710",
      "memoria-chat-ottone-710",
      "f-fermo",
      "contratto-quadro@2#Art. 6",
      "decisioni/2026-10-accordo-barre.md",
    ],
    ["31 gennaio"],
    ["ottone-prezzo-680", "f-fermo-bozza", "contratto-quadro@1#Art. 6"],
  ),
  q(
    "tn05",
    "Quanto ci mette davvero Valtorta a consegnare l'inox, stando alle ultime consegne?",
    [
      "inox-tempi-cinque-settimane",
      "nota-valtorta-tempi",
      "~Lo segnalo a Dario: sulla carta restano tre settimane",
    ],
    ["cinque"],
    ["inox-tempi-tre-settimane", "fornitori/acciaierie-valtorta.md"],
  ),
  q(
    "tn06",
    "Qual è adesso la scorta minima di barre da 22?",
    ["scorta-minima-22", "~Scorta minima: 6 tonnellate per il 22"],
    ["6 tonnellate"],
  ),
  q(
    "tn07",
    "Quante tonnellate di ottone contiamo di comprare nel 2027, secondo l'ultima stima?",
    ["ottone-stima-2027", "~Stima dei consumi 2027: 44 tonnellate."],
    ["44"],
  ),
  q(
    "tn08",
    "Quanto costa la scatola nuova da 10 pezzi, quella con il logo grande?",
    ["scatole-prezzo", "fornitori/cartotecnica-pieve.md"],
    ["0,41"],
  ),
  q(
    "tn09",
    "Nel contratto firmato delle barre, di quanto deve muoversi la quotazione perché il prezzo si riveda?",
    ["f-revisione", "contratto-quadro@2#Art. 7"],
    ["8%"],
    ["f-revisione-bozza", "contratto-quadro@1#Art. 7"],
  ),
  q(
    "tn10",
    "Qual è il tribunale competente nel contratto firmato con Brennero?",
    ["f-foro", "contratto-quadro@2#Art. 23", "e-firma"],
    ["Brescia"],
    ["f-foro-bozza", "contratto-quadro@1#Art. 23", "e-bozza-ricevuta"],
  ),
  // How it ended.
  q(
    "tn11",
    "Com'è andata la prova del campione della Camuna, che cosa abbiamo deciso alla fine?",
    [
      "camuna-esito-prova",
      "camuna-decisione",
      "~Camuna approvata solo fino al diametro 22.",
      "e-prova-campione",
      "fornitori/trafilerie-camuna.md",
    ],
    ["22"],
  ),
  q(
    "tn12",
    "Alla fine il tornio 4 lo ripariamo o lo cambiamo?",
    ["tornio-4-spesa-approvata", "~Allora ripariamo. Approvo i 6.300."],
    ["6.300"],
  ),
  q(
    "tn13",
    "Com'è finita con le guarnizioni difettose, Lorenzon ci ha rimborsato il lavoro di ricontrollo?",
    [
      "lorenzon-nota-di-credito",
      "~Nota di credito di 1.840 euro",
      "fornitori/guarnizioni-lorenzon.md",
    ],
    ["1.840"],
  ),
  q(
    "tn14",
    "Alla fine chi abbiamo preso come tornitori?",
    [
      "tornitori-scelti",
      "~Fatti i colloqui. Prendo Ivan Tedeschi e Samira Haddad.",
      "~I due tornitori nuovi iniziano il 4 gennaio",
    ],
    ["Tedeschi", "Haddad"],
  ),
  q(
    "tn15",
    "Com'è finita la richiesta di Tedeschi sul livello?",
    ["tornitori-livello"],
    ["quarto"],
  ),
  q(
    "tn16",
    "Com'è andato a finire l'aumento della mensa, da quando parte?",
    ["~Il titolare ha risposto: accetta di partire da ottobre"],
    ["ottobre"],
    ["~Sì. Dal 1° settembre il prezzo del menù fisso"],
  ),
  q(
    "tn17",
    "Alla fine quando è arrivato l'acciaio di Valtorta che era in ritardo?",
    ["inox-consegna-22-ottobre"],
    ["22 ottobre"],
  ),
  q(
    "tn18",
    "Quando ha firmato Brennero, alla fine?",
    [
      "~Brennero ha firmato. Aggiorna tutto.",
      "~Elena ha approvato. Firmato il 30 ottobre.",
      "f-parti",
      "e-firma",
      "contratto-quadro@2#Contratto quadro di",
    ],
    ["30 ottobre"],
  ),
  q(
    "tn19",
    "Alla fine quando fanno i lavori per il parcheggio nuovo?",
    ["~Chiedo il sabato 17 ottobre."],
    ["17 ottobre"],
  ),
  q(
    "tn20",
    "Com'è finita con il toner, abbiamo preso l'originale o il compatibile?",
    ["~Ordinati due toner originali.", "~Prendi l'originale, due pezzi."],
    ["original"],
  ),
  q(
    "tn21",
    "Il blocco delle consegne a Carraro è stato tolto dopo il primo bonifico?",
    [
      "~Bene. Il blocco delle consegne resta fino al saldo.",
      "~Decisione di Elena: consegne ferme fino al saldo.",
      "nota-carraro-blocco",
    ],
    ["saldo"],
  ),
  q(
    "tn22",
    "Alla fine il corso antincendio in che giorni si fa?",
    ["~Si può dividere in due gruppi da quattro"],
    ["20 ottobre"],
    ["~Il formatore è libero martedì 13 ottobre"],
  ),
  q(
    "tn23",
    "La fiera di Milano alla fine la rifacciamo? Entro quando va pagata la caparra?",
    ["fiera-caparra", "~Fiera di Milano: 16-19 marzo 2027, caparra entro il 15 dicembre."],
    ["15 dicembre"],
  ),
  // What changed.
  q(
    "tn24",
    "Che cosa è cambiato nel modo di togliere il truciolo dopo l'infortunio di Gianni?",
    ["regola-uncino-guanti", "produzione/manuale-reparto.md"],
    ["uncino"],
  ),
  q(
    "tn25",
    "Che cosa abbiamo cambiato sui torni dopo il reclamo di Solari sulle filettature?",
    [
      "solari-azione-correttiva",
      "~Utensile per filettare: cambio ogni 4.000 pezzi",
      "produzione/manuale-reparto.md",
    ],
    ["4.000"],
  ),
  q(
    "tn26",
    "Che cosa è cambiato nei controlli delle guarnizioni di Lorenzon dopo il lotto difettoso?",
    [
      "lorenzon-controllo-doppio",
      "~Guarnizioni Lorenzon: controllo doppio in ingresso",
      "~Per i prossimi tre lotti voglio il controllo doppio",
      "~Controllo doppio in ingresso per i prossimi tre lotti.",
      "fornitori/guarnizioni-lorenzon.md",
    ],
    ["doppio"],
  ),
  q(
    "tn27",
    "Che cosa cambia nel contratto della corrente dopo marzo?",
    ["energia-scadenza-rinnovo"],
    ["variabile"],
  ),
  q(
    "tn28",
    "Che cosa è cambiato nella penale per il ritardo del fornitore fra la bozza e il contratto firmato?",
    ["f-ritardo", "contratto-quadro@2#Art. 14"],
    ["0,5%"],
    ["f-ritardo-bozza", "contratto-quadro@1#Art. 14"],
  ),
  q(
    "tn29",
    "Dopo il ritardo dell'inox che cosa abbiamo deciso di tenere a magazzino?",
    ["inox-scorta-riserva"],
    ["una tonnellata e mezza"],
  ),
  q(
    "tn30",
    "Com'è cambiata la consegna delle barre fra la bozza e il contratto firmato?",
    ["f-consegna", "contratto-quadro@2#Art. 11"],
    ["quindici"],
    ["f-consegna-bozza", "contratto-quadro@1#Art. 11"],
  ),
];
