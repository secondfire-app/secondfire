import type { Language } from "../copy";
import { localize } from "../copy";

export function records(language: Language) {
  const t = localize(language);
  const cases = [
    {
      agent: 0,
      icon: "file",
      title: t("Spiega lo scarto di 180 €", "Explain the €180 difference"),
      detail: t("Acquisti · fattura F-2841", "Purchasing · invoice F-2841"),
      code: "F-2841",
      description: t(
        "L’ordine da 4.800 € include il trasporto. La fattura F-2841 lo addebita di nuovo. Le altre due coincidono con gli ordini. Ada consulta le fatture in sola lettura.",
        "The €4,800 order includes shipping. Invoice F-2841 bills it again. The other two invoices match their orders. Ada has read-only access to the invoices.",
      ),
      metrics: [
        [t("Ordine", "Order"), t("4.800 €", "€4,800")],
        [t("Fattura", "Invoice"), t("4.980 €", "€4,980")],
        [t("Scarto", "Difference"), t("+180 €", "+€180")],
      ],
      choices: [
        [
          t("Prepara la bozza", "Draft a message"),
          t(
            "«L’ordine include il trasporto. Potete verificare i 180 € aggiunti sulla F-2841?» La bozza resta qui, senza invio.",
            "“Our order includes shipping. Could you check the extra €180 on F-2841?” This draft stays here. Nothing sent.",
          ),
        ],
        [
          t("Solo confronto", "Just compare"),
          t(
            "F-2839 e F-2840 coincidono con gli ordini. Sulla F-2841 risultano 180 € in più per il trasporto.",
            "F-2839 and F-2840 match the orders. F-2841 includes an extra €180 for shipping.",
          ),
        ],
      ],
    },
    {
      agent: 2,
      icon: "bag",
      title: t("Autorizza lo sconto dell’8%", "Approve the 8% discount"),
      detail: t("Preventivo · 12 servomotori", "Quote · 12 servo motors"),
      code: "P-073",
      description: t(
        "Lo sconto abituale è del 4%. Il cliente chiede l’8% su questa fornitura. Iris aspetta il tuo sì prima di preparare la bozza.",
        "The usual discount is 4%. The customer asked for 8% on this order. Iris needs a decision to draft the quote.",
      ),
      metrics: [
        [t("Listino", "List price"), t("10.200 €", "€10,200")],
        ["4%", t("9.792 €", "€9,792")],
        ["8%", t("9.384 €", "€9,384")],
      ],
      choices: [
        [
          t("Concedi l’8%", "Allow 8%"),
          t("Bozza a 9.384 €. Nessun invio.", "Quote drafted for €9,384. Nothing sent."),
        ],
        [
          t("Resta al 4%", "Keep 4%"),
          t("Bozza a 9.792 €. Nessun invio.", "Quote drafted for €9,792. Nothing sent."),
        ],
      ],
    },
    {
      agent: 1,
      icon: "truck",
      title: t("Dividi la consegna in due", "Split the delivery"),
      detail: t("Ordine · 8 pezzi disponibili", "Order · 8 units available"),
      code: "O-4827",
      description: t(
        "Il cliente ha bisogno di almeno sei pezzi per partire. Può riceverne otto oggi, se ci facciamo carico della seconda consegna.",
        "The customer needs at least six units to start. They can accept eight today if we cover the second delivery.",
      ),
      metrics: [
        [t("Richiesti", "Ordered"), "12"],
        [t("Oggi", "Today"), "8"],
        [t("Venerdì", "Friday"), "4"],
      ],
      choices: [
        [
          t("8 oggi e 4 venerdì", "8 now, 4 Friday"),
          t(
            "Pronte due consegne in bozza. Nessun ritiro prenotato.",
            "Two deliveries drafted. No pickup booked.",
          ),
        ],
        [
          t("12 venerdì", "12 on Friday"),
          t(
            "Una consegna in bozza per venerdì. Nessun ritiro prenotato.",
            "One draft for Friday. No pickup booked.",
          ),
        ],
      ],
    },
    {
      agent: 2,
      icon: "mail",
      title: t("Concedi 45 giorni per pagare", "Allow 45 days for payment"),
      detail: t("Cliente · bozza di risposta", "Customer · draft reply"),
      code: "C-219",
      description: t(
        "Il cliente chiede quindici giorni in più per il pagamento. Iris prepara la risposta alle condizioni che scegli.",
        "The customer asks for fifteen extra days to pay. Iris drafts the reply with the terms you choose.",
      ),
      metrics: [
        [t("Abituali", "Usual"), "30"],
        [t("Richiesti", "Requested"), "45"],
        [t("Differenza", "Difference"), "+15"],
      ],
      choices: [
        [
          t("Concedi 45 giorni", "Allow 45 days"),
          t(
            "Risposta in bozza con pagamento a 45 giorni dalla fattura.",
            "Draft reply allows 45 days from invoice date.",
          ),
        ],
        [
          t("Mantieni 30 giorni", "Keep 30 days"),
          t(
            "Risposta in bozza con pagamento a 30 giorni dalla fattura.",
            "Draft reply allows 30 days from invoice date.",
          ),
        ],
      ],
    },
    {
      agent: 0,
      icon: "people",
      title: t("Invita lo studio alla pratica", "Invite the accountant"),
      detail: t("Amministrazione · accessi", "Finance · access"),
      code: t("Chiusura", "Month end"),
      description: t(
        "Lo studio entra come ospite nella conversazione della pratica. I documenti riservati restano esclusi. Puoi revocare l’invito.",
        "Invite an accountant as a guest to this case conversation. Restricted files stay out. You can revoke access.",
      ),
      metrics: [
        [t("Ospiti", "Guests"), "1"],
        [t("Pratiche", "Cases"), "1"],
        [t("Riservati", "Restricted"), "0"],
      ],
      choices: [
        [
          t("Simula invito", "Simulate invite"),
          t(
            "Studio invitato nella simulazione. Nessuna email inviata.",
            "Accountant invited in the demo. No email sent.",
          ),
        ],
        [
          t("Tieni interna", "Keep internal"),
          t(
            "La conversazione rimane interna.",
            "Only the internal team can see this conversation.",
          ),
        ],
      ],
    },
    {
      agent: 1,
      icon: "calendar",
      title: t("Programma il controllo scorte", "Schedule a stock check"),
      detail: t("Magazzino · ogni lunedì", "Stockroom · every Monday"),
      code: "SV-750",
      description: t(
        "Elio può verificare il riepilogo delle scorte ogni lunedì o eseguire il controllo una sola volta.",
        "Elio can review the stock report every Monday or run a single check.",
      ),
      metrics: [
        [t("Ora", "Time"), "08:30"],
        [t("Lotto", "Batch"), "L-320"],
        [t("Pezzi", "Units"), "4"],
      ],
      choices: [
        [
          t("Ogni lunedì", "Every Monday"),
          t("Controllo ricorrente impostato nella demo.", "Weekly check scheduled in the demo."),
        ],
        [
          t("Una volta", "Just once"),
          t("Controllo singolo impostato nella demo.", "One check scheduled in the demo."),
        ],
      ],
    },
  ] as const;
  const sources = [
    {
      icon: "mail",
      title: t("Posta", "Mail"),
      code: "C-219",
      label: t("Il cliente chiede", "Customer asks for"),
      value: t("45 giorni", "45 days"),
      task: 3,
    },
    {
      icon: "cart",
      title: t("Acquisti", "Purchases"),
      code: t("Ordine", "Order"),
      label: t("Trasporto", "Shipping"),
      value: t("incluso", "included"),
      task: 0,
    },
    {
      icon: "file",
      title: t("Fatture", "Invoices"),
      code: "F-2841",
      label: t("Scarto", "Difference"),
      value: t("+180 €", "+€180"),
      task: 0,
    },
    {
      icon: "box",
      title: t("Scorte", "Stock"),
      code: "SV-750",
      label: t("Disponibili", "In stock"),
      value: t("8 pezzi", "8 units"),
      task: 2,
    },
    {
      icon: "calendar",
      title: t("Consegne", "Deliveries"),
      code: "O-4827",
      label: t("Venerdì", "Friday"),
      value: t("4 pezzi", "4 units"),
      task: 2,
    },
    {
      icon: "paper",
      title: t("Offerte", "Quotes"),
      code: "P-073",
      label: t("Sconto abituale", "Standard discount"),
      value: "4%",
      task: 1,
    },
    {
      icon: "books",
      title: t("Listino", "Prices"),
      code: "SV-750",
      label: t("Prezzo unitario", "Unit price"),
      value: t("850 €", "€850"),
      task: 1,
    },
  ] as const;
  return { cases, sources };
}
