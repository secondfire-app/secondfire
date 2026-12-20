import type { Language } from "../copy";

export type Job = "invoices" | "orders" | "quotes" | "customer";
export type Scene = {
  kind: Job;
  lead: 0 | 1 | 2;
  peer: 0 | 1 | 2;
  label: string;
  title: string;
  reference: string;
  request: string;
  start: string;
  ask: string;
  reply: string;
  question: string;
  choices: [string, string];
  results: [string, string];
  memory: string;
  peerMemory: string;
  window: string;
  columns: [string, string, string];
  rows: [string, string, string][];
  review: string;
  outcomes: [string, string];
};

const italian: Scene[] = [
  {
    kind: "invoices",
    lead: 0,
    peer: 1,
    label: "Fatture",
    title: "Fatture fornitori",
    reference: "F-2841",
    request: "Controlla le tre fatture dei servomotori.",
    start: "Due fatture corrette. Sulla F-2841 ci sono 180 € di trasporto in più.",
    ask: "Elio, il trasporto era incluso nell’ordine?",
    reply:
      "Sì. L’ordine è di 4.800 € con trasporto incluso. In fattura ci sono altri 180 € di spedizione.",
    question: "Preparo una bozza per chiedere chiarimenti al fornitore?",
    choices: ["Prepara la bozza", "Solo confronto"],
    results: [
      "«L’ordine include il trasporto. Potete verificare i 180 € aggiunti sulla F-2841?» La bozza resta qui, senza invio.",
      "F-2839 e F-2840 coincidono con gli ordini. Sulla F-2841 risultano 180 € in più per il trasporto.",
    ],
    memory: "Il gestionale resta in sola lettura.",
    peerMemory: "Per gli SV-750 il prezzo include il trasporto.",
    window: "Acquisti",
    columns: ["Fattura", "Ordine", "Totale"],
    rows: [
      ["F-2839", "1.200 €", "1.200 €"],
      ["F-2840", "1.800 €", "1.800 €"],
      ["F-2841", "4.800 €", "4.980 €"],
    ],
    review: "Trasporto extra · +180 €",
    outcomes: ["Bozza per il fornitore pronta", "Due fatture tornano su tre"],
  },
  {
    kind: "orders",
    lead: 1,
    peer: 2,
    label: "Ordine",
    title: "Ordine cliente",
    reference: "O-4827",
    request: "Verifica le scorte per i 12 SV-750 dell’ordine O-4827.",
    start: "Ne abbiamo 8 a magazzino. Gli altri 4 arrivano venerdì.",
    ask: "Iris, il cliente accetta due spedizioni?",
    reply: "Sì, purché abbia almeno 6 pezzi subito. La seconda spedizione è a nostro carico.",
    question: "Quale piano di spedizione preparo?",
    choices: ["8 subito e 4 venerdì", "Tutti e 12 venerdì"],
    results: [
      "Piano O-4827 in bozza. Due spedizioni, 8 pezzi subito e 4 venerdì. Nessun ritiro prenotato.",
      "Piano O-4827 in bozza. Un’unica spedizione di 12 pezzi venerdì. Nessun ritiro prenotato.",
    ],
    memory: "Chiedi conferma per ogni spedizione aggiuntiva.",
    peerMemory: "Per avviare la linea al cliente servono almeno 6 pezzi.",
    window: "Magazzino",
    columns: ["Lotto", "Pezzi", "Disponibilità"],
    rows: [
      ["L-310", "5", "Oggi"],
      ["L-315", "3", "Oggi"],
      ["L-320", "4", "Venerdì"],
    ],
    review: "Disponibili oggi · 8 su 12",
    outcomes: ["Bozza · 2 spedizioni", "Bozza · 1 spedizione"],
  },
  {
    kind: "quotes",
    lead: 2,
    peer: 0,
    label: "Preventivo",
    title: "Preventivo",
    reference: "P-073",
    request: "Prepara il preventivo P-073 per 12 SV-750.",
    start: "Il prezzo di listino è 850 € a pezzo. Il cliente chiede l’8% di sconto.",
    ask: "Ada, qual è lo sconto standard?",
    reply: "Con il 4% abituale sono 9.792 €. Per l’8% (9.384 €) serve la conferma del titolare.",
    question: "Quale sconto metto in bozza?",
    choices: ["Mantieni il 4%", "Autorizza l’8% per P-073"],
    results: [
      "Preventivo P-073 in bozza a 9.792 €, con sconto del 4%. Nessun invio.",
      "Preventivo P-073 in bozza a 9.384 €, con sconto dell’8% per questa offerta. Nessun invio.",
    ],
    memory: "Chiedi conferma oltre il 4% di sconto.",
    peerMemory: "Il listino del servomotore SV-750 è 850 € a pezzo.",
    window: "Offerte",
    columns: ["Voce", "Sconto", "Totale"],
    rows: [
      ["Listino", "0%", "10.200 €"],
      ["Abituale", "4%", "9.792 €"],
      ["Richiesta", "8%", "9.384 €"],
    ],
    review: "Sconto richiesto · 8% anziché 4%",
    outcomes: ["Bozza · 9.792 €", "Bozza · 9.384 €"],
  },
  {
    kind: "customer",
    lead: 2,
    peer: 0,
    label: "Cliente",
    title: "Risposta al cliente",
    reference: "C-219",
    request: "Prepara una risposta sulle scadenze del preventivo P-073.",
    start: "Il cliente chiede di pagare a 45 giorni dalla fattura.",
    ask: "Ada, quali sono i termini di pagamento?",
    reply: "Il termine standard è 30 giorni. Per concederne 45 serve la tua conferma.",
    question: "Che termine indico nella bozza?",
    choices: ["Mantieni 30 giorni", "Concedi 45 giorni per P-073"],
    results: [
      "Buongiorno, per i 12 servomotori del preventivo P-073 confermiamo il pagamento a 30 giorni dalla data di fattura.",
      "Buongiorno, per i 12 servomotori del preventivo P-073 possiamo estendere il pagamento a 45 giorni dalla data di fattura.",
    ],
    memory: "Prepara solo la bozza. L’invio resta al commerciale.",
    peerMemory: "Il pagamento standard è a 30 giorni dalla fattura.",
    window: "Corrispondenza",
    columns: ["Termine", "Giorni", "Condizione"],
    rows: [
      ["Anticipo", "0", "Escluso"],
      ["Standard", "30", "Ordinaria"],
      ["Richiesta", "45", "In deroga"],
    ],
    review: "Deroga richiesta · 15 giorni",
    outcomes: ["Bozza non inviata · 30 giorni", "Bozza non inviata · 45 giorni"],
  },
];

const english: Scene[] = [
  {
    kind: "invoices",
    lead: 0,
    peer: 1,
    label: "Invoices",
    title: "Supplier invoices",
    reference: "F-2841",
    request: "Check the three servo motor invoices.",
    start: "Two invoices match. F-2841 includes an extra €180 for freight.",
    ask: "Elio, was freight included in the order?",
    reply: "Yes. The €4,800 order includes freight. The invoice adds another €180 for shipping.",
    question: "Shall I draft a message asking the supplier to check the charge?",
    choices: ["Draft a message", "Just compare"],
    results: [
      "“Our order includes shipping. Could you check the extra €180 on F-2841?” This draft stays here. Nothing sent.",
      "F-2839 and F-2840 match the orders. F-2841 includes an extra €180 for shipping.",
    ],
    memory: "The accounting connection is read-only.",
    peerMemory: "Freight is included in the price of SV-750 motors.",
    window: "Purchasing",
    columns: ["Invoice", "Order", "Total"],
    rows: [
      ["F-2839", "€1,200", "€1,200"],
      ["F-2840", "€1,800", "€1,800"],
      ["F-2841", "€4,800", "€4,980"],
    ],
    review: "Extra freight · +€180",
    outcomes: ["Supplier message drafted", "Two of three invoices match"],
  },
  {
    kind: "orders",
    lead: 1,
    peer: 2,
    label: "Order",
    title: "Customer order",
    reference: "O-4827",
    request: "Check stock for 12 SV-750 units on order O-4827.",
    start: "We have 8 in stock. The other 4 arrive on Friday.",
    ask: "Iris, would the customer accept two shipments?",
    reply: "Yes, if at least 6 units are available now. We would cover the extra shipment.",
    question: "Which shipping plan should I draft?",
    choices: ["8 now and 4 on Friday", "All 12 on Friday"],
    results: [
      "Draft plan for O-4827. Two shipments, 8 units now and 4 on Friday. No pickup booked.",
      "Draft plan for O-4827. One shipment of 12 units on Friday. No pickup booked.",
    ],
    memory: "Ask before adding an extra shipment.",
    peerMemory: "The customer needs at least 6 units to start the line.",
    window: "Inventory",
    columns: ["Batch", "Units", "Available"],
    rows: [
      ["L-310", "5", "Today"],
      ["L-315", "3", "Today"],
      ["L-320", "4", "Friday"],
    ],
    review: "Available today · 8 of 12",
    outcomes: ["Draft · 2 shipments", "Draft · 1 shipment"],
  },
  {
    kind: "quotes",
    lead: 2,
    peer: 0,
    label: "Quote",
    title: "Sales quote",
    reference: "P-073",
    request: "Draft quote P-073 for 12 SV-750 units.",
    start: "The list price is €850 per unit. The customer is asking for 8% off.",
    ask: "Ada, what discount do the terms allow?",
    reply:
      "The usual 4% brings the total to €9,792. At 8% it’s €9,384. The owner needs to approve that.",
    question: "Which discount should go in the draft?",
    choices: ["Keep it at 4%", "Approve 8% for P-073"],
    results: [
      "Draft quote P-073 totals €9,792 with a 4% discount. Nothing sent.",
      "Draft quote P-073 totals €9,384 with an 8% discount for this quote only. Nothing sent.",
    ],
    memory: "Ask for approval for discounts over 4%.",
    peerMemory: "The list price for the SV-750 servo motor is €850 per unit.",
    window: "Quotes",
    columns: ["Terms", "Discount", "Total"],
    rows: [
      ["List price", "0%", "€10,200"],
      ["Usual", "4%", "€9,792"],
      ["Requested", "8%", "€9,384"],
    ],
    review: "Requested discount · 8% instead of 4%",
    outcomes: ["Draft · €9,792", "Draft · €9,384"],
  },
  {
    kind: "customer",
    lead: 2,
    peer: 0,
    label: "Customer",
    title: "Customer reply",
    reference: "C-219",
    request: "Draft a reply about payment terms for quote P-073.",
    start: "The customer has asked to pay 45 days after the invoice date.",
    ask: "Ada, what payment terms can we offer?",
    reply: "Our usual term is 30 days. Extending it to 45 days needs your approval.",
    question: "Which terms should I put in the draft?",
    choices: ["Keep the usual 30 days", "Allow 45 days for P-073"],
    results: [
      "Hello, for the 12 servo motors in quote P-073, payment remains due 30 days from the invoice date.",
      "Hello, for the 12 servo motors in quote P-073, we can extend payment to 45 days from the invoice date.",
    ],
    memory: "Prepare a draft only. Sales will send the reply.",
    peerMemory: "Standard payment is due 30 days after the invoice date.",
    window: "Correspondence",
    columns: ["Terms", "Days", "Condition"],
    rows: [
      ["Upfront", "0", "Excluded"],
      ["Standard", "30", "Usual"],
      ["Requested", "45", "Exception"],
    ],
    review: "Extension requested · 15 days",
    outcomes: ["Unsent draft · 30 days", "Unsent draft · 45 days"],
  },
];

export const scenes: Record<Language, Scene[]> = { it: italian, en: english };
