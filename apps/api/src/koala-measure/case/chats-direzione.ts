import { chat } from "./types.js";

/** Management: bank, leasing, yearly spend, software, calendar, trade fair. Invented. */
export const CHATS_DIREZIONE = [
  chat(
    "spesa-metalli",
    "privata",
    "elena",
    ["contabilita"],
    "2026-11-17",
    "Quanto spendiamo in metallo",
    [
      ["elena", "Fammi un conto semplice: in un anno quanto se ne va per comprare il metallo?"],
      [
        "contabilita",
        "Negli ultimi dodici mesi abbiamo speso 331.000 euro: 262.000 per le barre di ottone, 54.000 per l'acciaio inox e 15.000 per l'alluminio.",
        "spesa-metalli-anno",
      ],
      ["elena", "E sul fatturato quanto pesa?"],
      [
        "contabilita",
        "Il fatturato degli ultimi dodici mesi è di 1.840.000 euro: il metallo ne assorbe il 18%.",
        "spesa-metalli-percentuale",
      ],
      ["elena", "Tolto quello che recuperiamo dal truciolo?"],
      [
        "contabilita",
        "Dal truciolo rivenduto sono rientrati 148.000 euro. La spesa netta scende a 183.000 euro.",
        "spesa-metalli-netta",
      ],
      ["elena", "Mettilo nel rapporto di fine mese."],
      ["contabilita", "Lo aggiungo al rapporto di novembre."],
    ],
  ),
  chat("banca-fido", "privata", "giulia", ["contabilita"], "2026-10-09", "Fido in banca", [
    ["giulia", "Ho visto la direttrice della Banca del Chiese. Ti dico com'è andata."],
    ["contabilita", "Dimmi, registro."],
    [
      "giulia",
      "Ci alzano il fido di cassa da 150.000 a 200.000 euro, dal 1° novembre. Il tasso resta il 5,4%.",
      "fido-200mila",
    ],
    ["contabilita", "Registrato. Per l'aumento la banca chiede qualcosa in cambio?"],
    [
      "giulia",
      "Vuole il bilancio del 2026 entro aprile e la situazione dei conti ogni tre mesi.",
      "fido-condizioni",
    ],
    [
      "contabilita",
      "Metto in calendario l'invio della situazione trimestrale: la prima il 15 gennaio.",
    ],
    ["giulia", "La direttrice si chiama Ornella Vicari, segnalo."],
    [
      "contabilita",
      "Segnato: Ornella Vicari, direttrice della filiale di Borgo Valdifiore.",
      "banca-direttrice",
    ],
  ]),
  chat(
    "leasing-centro-di-lavoro",
    "condivisa",
    "elena",
    ["contabilita"],
    "2026-11-12",
    "Macchina nuova a rate",
    [
      ["elena", "Voglio prendere il centro di lavoro a cinque assi. Che cosa ci hanno offerto?"],
      [
        "contabilita",
        "L'offerta è di Meccanica Orobica: 185.000 euro per il centro di lavoro a cinque assi, consegna a maggio 2027.",
        "centro-lavoro-prezzo",
      ],
      ["elena", "E a rate?"],
      [
        "contabilita",
        "Con il leasing di Banca del Chiese: anticipo del 10%, cioè 18.500 euro, poi 60 rate mensili da 3.120 euro e un riscatto finale dell'1%.",
        "leasing-rate",
      ],
      ["giulia", "C'è anche il credito d'imposta per i beni strumentali, vero?"],
      [
        "contabilita",
        "Il commercialista, lo studio Bertelli, stima un recupero di circa 27.000 euro in tre anni. Va confermato con la perizia.",
        "leasing-credito-imposta",
      ],
      ["elena", "Bene. Firmiamo entro fine mese, così la consegna resta a maggio."],
      [
        "contabilita",
        "L'offerta di Meccanica Orobica scade il 30 novembre.",
        "centro-lavoro-scadenza-offerta",
      ],
    ],
    { sharedWith: ["giulia"] },
  ),
  chat(
    "gestionale-ordina",
    "gruppo",
    "elena",
    ["contabilita", "segreteria"],
    "2026-10-29",
    "Programma nuovo per gli ordini",
    [
      [
        "elena",
        "Il programma che usiamo per ordini e magazzino è vecchio. Giulia ha visto qualcosa?",
      ],
      [
        "giulia",
        "Ho fatto la prova di «Ordina». Fa ordini, magazzino e fatture insieme, e si usa anche dal telefono.",
      ],
      ["elena", "Costo?"],
      [
        "contabilita",
        "«Ordina» costa 9.600 euro l'anno per dieci utenti. L'avvio, con il passaggio dei dati, costa 4.500 euro una volta sola.",
        "gestionale-costo",
      ],
      ["elena", "Quando si potrebbe partire?"],
      [
        "segreteria",
        "Il fornitore propone di partire il 1° febbraio, dopo due giornate di formazione a gennaio.",
        "gestionale-partenza-febbraio",
      ],
      ["elena", "E i dati vecchi?"],
      [
        "contabilita",
        "Portano dentro clienti, fornitori, articoli e le giacenze. Le fatture degli anni passati restano consultabili nel programma vecchio, che teniamo in sola lettura.",
        "gestionale-dati-vecchi",
      ],
      ["elena", "Va bene, procediamo."],
    ],
  ),
  chat(
    "calendario-chiusure",
    "privata",
    "elena",
    ["segreteria"],
    "2026-11-02",
    "Chiusura di Natale",
    [
      ["elena", "Segna la chiusura di fine anno: chiudiamo dal 24 dicembre al 6 gennaio compresi."],
      [
        "segreteria",
        "Segnato: l'azienda chiude da giovedì 24 dicembre a mercoledì 6 gennaio. Si riapre giovedì 7 gennaio.",
        "chiusura-natale",
      ],
      ["elena", "Le spedizioni fino a quando partono?"],
      [
        "segreteria",
        "L'ultimo ritiro del corriere è martedì 22 dicembre a mezzogiorno.",
        "ultima-spedizione-22-dicembre",
      ],
      ["elena", "Avvisa i clienti con la lettera del listino."],
      ["segreteria", "Aggiungo una riga alla lettera del 23 novembre."],
      ["elena", "E ricordami che la riunione del lunedì resta alle 8 e mezza anche a dicembre."],
      [
        "segreteria",
        "Confermato: la riunione di direzione è ogni lunedì alle 8:30 in sala riunioni, dura al massimo 45 minuti.",
        "riunione-lunedi",
      ],
    ],
  ),
  chat(
    "fiera-milano",
    "condivisa",
    "sara",
    ["commerciale"],
    "2026-11-03",
    "Stand in fiera",
    [
      ["sara", "Dobbiamo prenotare lo stand per la fiera di marzo. Che cosa ci offrono?"],
      [
        "commerciale",
        "Per la fiera Idrotecnica Expo di Milano, dal 16 al 19 marzo 2027, lo stand da 24 metri quadri costa 7.900 euro, allestimento escluso.",
        "fiera-stand-costo",
      ],
      ["sara", "L'anno scorso quanto abbiamo speso in tutto?"],
      [
        "commerciale",
        "Nel 2026, fra stand, allestimento, viaggi e campioni, 16.400 euro.",
        "fiera-spesa-2026",
      ],
      ["elena", "E che cosa ci ha portato?"],
      [
        "commerciale",
        "Dalla fiera del 2026 sono arrivati 14 contatti e due clienti nuovi, fra cui Termoimpianti Bessone.",
        "fiera-risultati-2026",
      ],
      ["elena", "Allora rifacciamola, ma con lo stesso tetto di spesa."],
      ["sara", "Prenoto. La caparra del 30% va pagata entro il 15 dicembre.", "fiera-caparra"],
    ],
    { sharedWith: ["elena"] },
  ),
  chat(
    "prezzi-memoria-elena",
    "privata",
    "elena",
    ["acquisti"],
    "2026-11-19",
    "Riassunto dei prezzi",
    [
      [
        "elena",
        "Non mi ricordo mai i numeri. A oggi quanto paghiamo il metallo, fornitore per fornitore?",
      ],
      [
        "acquisti",
        "A oggi: barre di ottone da Metalli Brennero 7,10 euro al chilo; acciaio inox da Acciaierie Valtorta 4,20; alluminio da Alluminio Sestante 3,15.",
        "prezzi-riassunto-novembre",
      ],
      ["elena", "E quello che ci avevano offerto gli altri?"],
      [
        "acquisti",
        "Trafilerie Camuna aveva offerto l'ottone a 6,95 euro al chilo: la teniamo come seconda fonte.",
      ],
      ["elena", "Grazie. Lo metto anche nel foglio dei fornitori."],
      ["acquisti", "Il foglio di Metalli Brennero riporta ancora 7,35: va aggiornato."],
    ],
  ),
] as const;
