export type Language = "it" | "en";

export function localize(language: Language) {
  return (italian: string, english: string) => (language === "it" ? italian : english);
}

export const people = [
  { name: "Ada", role: { it: "Amministrazione", en: "Finance" } },
  { name: "Elio", role: { it: "Acquisti e logistica", en: "Purchasing and logistics" } },
  { name: "Iris", role: { it: "Commerciale", en: "Sales" } },
] as const;

export const page = {
  it: {
    downloads: {
      desktop: "Computer",
      mobile: "Smartphone",
      unavailable: "Non disponibile",
      private: "Solo per test interni",
      action: "Scarica",
      demo: "Guarda la demo",
    },
    title: "Secondfire · L’AI al lavoro",
    description:
      "Agenti AI per gli ordini, le fatture e i preventivi della tua azienda. Prova la simulazione di Secondfire.",
    skip: "Vai al contenuto",
    menu: "Navigazione principale",
    sections: {
      guide: {
        label: "Guida",
        path: "/guida/",
        description: "Dagli un incarico. Prova la simulazione di Secondfire.",
      },
      pricing: {
        label: "Prezzi",
        path: "/prezzi/",
        description:
          "Confronta la gestione sul tuo server con le due proposte di gestione Secondfire.",
      },
      downloads: {
        label: "Download",
        path: "/download/",
        description:
          "Disponibilità delle app Secondfire per macOS, Windows, Linux, iPhone e Android.",
      },
    },
    why: "Perché Secondfire",
    company: "Assevia 24",
    industry: "Distribuzione B2B di componenti per l’automazione industriale",
    simulation: "Simulazione",
    disclosure:
      "Azienda e dati di fantasia. Risposte predefinite, nessun invio o aggiornamento reale.",
    goal: "Obiettivo",
    quarter: "Un quarto del costo",
    example: "Ipotesi a parità di lavoro",
    from: "da",
    to: "a",
    adjusted: "Il tuo scenario",
    compare: "Confronta i costi",
    cheaper: "in meno all’anno",
    dearer: "in più all’anno",
    equal: "di differenza all’anno",
    costs: {
      eyebrow: "Scenario economico",
      heading: "Stesso lavoro, un quarto del costo.",
      detail:
        "È l’obiettivo di Secondfire. Confronta un anno di ordini, preventivi, controlli delle fatture e bozze per i clienti, a parità di volumi e qualità richiesta.",
      scope:
        "Il calcolo copre solo queste attività. Le altre responsabilità del ruolo restano fuori. Prova con i tuoi costi.",
      current: "Costo aziendale annuo attuale",
      proposed: "Costo annuo totale di Secondfire (ipotesi)",
      included:
        "Considera piattaforma, infrastruttura, avvio, tempo di supervisione e uso dei modelli.",
      basis: "Costi annui in euro",
      reset: "Ripristina esempio",
      less: "Risparmio annuo ipotetico",
      more: "Maggior costo annuo ipotetico",
      same: "Costo annuo invariato",
      invalid: "Completa i due importi",
      range: {
        current: "Inserisci un importo intero da 1 a 999.999.999 €.",
        proposed: "Inserisci un importo intero da 0 a 999.999.999 €.",
      },
      assumption: "Valori di esempio. Nessun prezzo di listino o risparmio garantito.",
    },
    privacy: "Accessi e decisioni",
    control: "Le eccezioni arrivano a te.",
    devices:
      "Rispondi da computer o telefono. In questa simulazione decidi se concedere 45 giorni per il pagamento. Iris prepara la bozza.",
    phone: "Simulazione su telefono",
    roles: [
      [
        "Ruoli e strumenti",
        "Decidi di cosa si occupa ogni agente e quali strumenti può usare. Prova a modificare quelli di Ada.",
      ],
      [
        "Computer dell’agente",
        "Con i permessi adatti puoi aprire lo schermo dell’agente, prendere il controllo e poi restituirglielo.",
      ],
      [
        "Memoria della squadra",
        "Ogni agente ha le sue note. Puoi correggere quelle che gestisci. Questa nota di Iris è la stessa della pratica cliente.",
      ],
      [
        "Accesso ai documenti",
        "Puoi invitare un collega nella chat di una pratica che gestisci e revocare l’invito. La chat rifiuta i documenti classificati come riservati, anche nelle nuove versioni.",
      ],
    ],
    disabledTool: "Strumenti disattivati",
    disable: "Disattiva uno strumento",
    enable: "Riattiva",
    search: "Ricerca web",
    fetch: "Lettura di pagine web",
    open: "Apri schermo",
    story: "Il fuoco, una seconda volta.",
    meaning:
      "Usare l’AI in azienda è come scoprire di nuovo il fuoco. Per noi comincia da un incarico concreto. Quale affideresti alla tua squadra?",
    trial: {
      action: "Richiedi una prova guidata",
      title: "Prova guidata",
      preview: "Anteprima del modulo",
      notice: "Usa dati di fantasia. Nessun dato verrà inviato.",
      email: "Email di lavoro",
      invalid: "Inserisci un indirizzo email valido.",
      company: "Azienda",
      optional: "(facoltativa)",
      job: "Quale lavoro vuoi provare?",
      task: "Attività",
      jobs: [
        "Scegliamo insieme",
        "Controllo fatture",
        "Gestione ordini",
        "Preventivi",
        "Risposte ai clienti",
      ],
      review: "Rivedi la richiesta",
      summary: "Riepilogo",
      unsent: "Nessuna richiesta inviata. Quando chiudi, i dati si cancellano.",
    },
  },
  en: {
    downloads: {
      desktop: "Desktop",
      mobile: "Mobile",
      unavailable: "Unavailable",
      private: "Internal testing only",
      action: "Download",
      demo: "View the demo",
    },
    title: "Secondfire · AI at work",
    description:
      "AI agents for your company’s orders, invoices and quotes. Try the Secondfire simulation.",
    skip: "Skip to content",
    menu: "Main navigation",
    sections: {
      guide: {
        label: "Guide",
        path: "/en/guide/",
        description: "Assign a task. Try the Secondfire simulation.",
      },
      pricing: {
        label: "Pricing",
        path: "/en/pricing/",
        description: "Compare running Secondfire on your server with two proposed managed options.",
      },
      downloads: {
        label: "Downloads",
        path: "/en/download/",
        description: "Secondfire app availability for macOS, Windows, Linux, iPhone and Android.",
      },
    },
    why: "Why Secondfire",
    company: "Assevia 24",
    industry: "B2B distributor of industrial automation components",
    simulation: "Simulation",
    disclosure:
      "Fictional company and data. Scripted replies. Nothing is sent or changed in a real system.",
    goal: "Our goal",
    quarter: "A quarter of the cost",
    example: "Example for the same work",
    from: "from",
    to: "to",
    adjusted: "Your scenario",
    compare: "Compare costs",
    cheaper: "less per year",
    dearer: "more per year",
    equal: "annual difference",
    costs: {
      eyebrow: "Cost scenario",
      heading: "The same work at a quarter of the cost.",
      detail:
        "That’s our goal for Secondfire. Compare a year of order processing, quotes, invoice checks and draft replies at the same volume and quality.",
      scope:
        "Only those tasks count here. Other responsibilities stay outside the comparison. Try your own costs.",
      current: "Current annual cost to the business",
      proposed: "Assumed annual total for Secondfire",
      included: "Include the platform, infrastructure, setup, supervision time and model usage.",
      basis: "Annual costs in euros",
      reset: "Reset example",
      less: "Potential annual savings",
      more: "Potential extra cost per year",
      same: "No change in annual cost",
      invalid: "Complete both amounts",
      range: {
        current: "Enter a whole amount from €1 to €999,999,999.",
        proposed: "Enter a whole amount from €0 to €999,999,999.",
      },
      assumption: "Illustrative figures. These are neither quoted prices nor guaranteed savings.",
    },
    privacy: "Access and decisions",
    control: "Exceptions come to you.",
    devices:
      "Reply on your computer or phone. In this simulation, you decide whether to allow 45 days for payment. Iris drafts the reply.",
    phone: "Phone simulation",
    roles: [
      [
        "Roles and tools",
        "Choose what each agent does and which tools it can use. Try changing Ada’s tools.",
      ],
      [
        "Agent computer",
        "With the right permissions you can view an agent’s screen, take control and hand it back.",
      ],
      [
        "Team memory",
        "Each agent has its own notes. You can edit the ones you manage. This note also appears in Iris’s customer case.",
      ],
      [
        "Document access",
        "Invite a colleague to the chat for a case you manage and revoke the invitation later. The chat rejects documents marked confidential, including new versions.",
      ],
    ],
    disabledTool: "Disabled tools",
    disable: "Disable a tool",
    enable: "Enable",
    search: "Web search",
    fetch: "Read web pages",
    open: "Open screen",
    story: "Discovering fire a second time.",
    meaning:
      "Bringing AI into a business feels like discovering fire again. For us it starts with one real task. What would you give your team first?",
    trial: {
      action: "Request a guided demo",
      title: "Guided demo",
      preview: "Form preview",
      notice: "Use sample details. No data will be sent.",
      email: "Work email",
      invalid: "Enter a valid email address.",
      company: "Company",
      optional: "(optional)",
      job: "Which task would you like to try?",
      task: "Task",
      jobs: [
        "Let’s choose together",
        "Invoice checks",
        "Order processing",
        "Quotes",
        "Customer replies",
      ],
      review: "Review request",
      summary: "Request summary",
      unsent: "No request has been sent. Closing this window clears your details.",
    },
  },
} as const;
