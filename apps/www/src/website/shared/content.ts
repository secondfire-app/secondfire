import type { Language } from "../copy";
import { localize } from "../copy";
export function content(language: Language) {
  const t = localize(language);
  const updates = [
    {
      title: t("Un sì per ogni azione", "Approve a single action"),
      text: t(
        "Su un computer di prova abilitato, l’agente può chiedere conferma per un singolo clic. La scelta vale per quel passaggio.",
        "On an enrolled test computer, an agent can ask for approval to click once. Your choice covers that step.",
      ),
      date: t("20 dicembre 2026", "Dec 20, 2026"),
      href: "#computer",
    },
    {
      title: t("I volti della squadra", "Meet the team"),
      text: t(
        "I colori e le forme degli avatar aiutano a riconoscere Ada, Elio e Iris quando lavorano alla stessa pratica.",
        "Distinct colors and shapes help you spot Ada, Elio and Iris when they work on the same case.",
      ),
      date: t("19 dicembre 2026", "Dec 19, 2026"),
      href: "#demo",
    },
    {
      title: t("Cosa ricorda un ospite", "Guest access to notes"),
      text: t(
        "Le note della squadra restano separate dal contesto a disposizione di un ospite nella conversazione.",
        "Team notes stay separate from the context available to a guest in a conversation.",
      ),
      date: t("18 dicembre 2026", "Dec 18, 2026"),
      href: "#memoria",
    },
    {
      title: t("Chat con il commercialista", "Accountant chat"),
      text: t(
        "L’invito apre la chat condivisa della pratica. I documenti riservati restano esclusi.",
        "The invite opens the shared case chat. Restricted documents stay out of the conversation.",
      ),
      date: t("17 dicembre 2026", "Dec 17, 2026"),
      href: "#domanda-6",
    },
  ] as const;
  const tools = [
    {
      icon: "mail",
      title: t("Posta", "Mail"),
      label: t("Bozze per i clienti", "Customer drafts"),
      href: "#strumenti",
    },
    {
      icon: "calendar",
      title: t("Calendario", "Calendar"),
      label: t("Date e appuntamenti", "Dates and appointments"),
      href: "#routine",
    },
    {
      icon: "chat",
      title: t("Messaggi", "Messages"),
      label: t("Conversazioni di lavoro", "Work conversations"),
      href: "#squadra",
    },
    {
      icon: "books",
      title: t("Documenti", "Documents"),
      label: t("Fatture e allegati", "Invoices and attachments"),
      href: "#verifica",
    },
    {
      icon: "blocks",
      title: t("Modelli AI", "AI models"),
      label: t("Connessioni abilitate", "Enabled connections"),
      href: "#modelli",
    },
    {
      icon: "folder",
      title: t("Archivio", "Files"),
      label: t("File della pratica", "Case files"),
      href: "#domanda-6",
    },
    {
      icon: "cart",
      title: t("Acquisti", "Purchases"),
      label: t("Confronto con gli ordini", "Purchase order checks"),
      href: "#demo",
    },
    {
      icon: "monitor",
      title: "Computer",
      label: t("Schermo dell’agente", "Agent screen"),
      href: "#computer",
    },
    {
      icon: "plug",
      title: t("Strumenti", "Tools"),
      label: t("Servizi collegati via MCP", "MCP services"),
      href: "#funzioni",
    },
    {
      icon: "brain",
      title: t("Memoria", "Memory"),
      label: t("Note accessibili al ruolo", "Notes the role can read"),
      href: "#memoria",
    },
  ] as const;
  const questions = [
    [
      t("Che cosa fa Secondfire?", "What is Secondfire?"),
      t(
        "È uno spazio di lavoro per le persone e gli agenti AI della tua azienda. Puoi affidare a un agente il controllo delle fatture, fare verificare gli ordini a un altro e intervenire sulle differenze.",
        "It’s a workspace for your people and AI agents. You can have one agent check invoices, another verify orders, and step in when the figures disagree.",
      ),
    ],
    [
      t("Dove posso provarlo?", "Where can I try it?"),
      t(
        "La demo funziona in questa pagina, anche da telefono. Le app per Mac, iPhone e Android sono in prova interna. Windows e Linux non sono ancora disponibili.",
        "Try the interactive demo on this page, including on your phone. Mac, iPhone and Android apps are in internal testing. Windows and Linux aren’t available yet.",
      ),
    ],
    [
      t("Chi controlla il computer dell’agente?", "Who controls the agent’s computer?"),
      t(
        "Con i permessi adatti puoi aprire lo schermo dell’agente, intervenire e restituire il controllo. Sui dispositivi di prova abilitati, alcune azioni richiedono una conferma specifica.",
        "With the right permissions you can open the agent’s screen, take control and hand it back. Some actions on enrolled test devices require specific approval.",
      ),
    ],
    [
      t("Quali decisioni spettano a me?", "Which decisions need me?"),
      t(
        "Dipende dalle regole e dai permessi che imposti. Per esempio, puoi chiedere a Iris di fermarsi se lo sconto supera il 4%. Nella demo scegli tu se concedere l’8%.",
        "It depends on the rules and permissions you set. For instance, ask Iris to stop when a discount exceeds 4%. In the demo you decide whether to offer 8%.",
      ),
    ],
    [
      t("Posso collegare il mio gestionale?", "Can I connect my business software?"),
      t(
        "Dipende dal programma, dal connettore e dai permessi. Verifica prima quali dati si possono leggere e quali operazioni sono abilitate. Questa demo usa documenti di esempio e non si collega al tuo gestionale.",
        "It depends on the software, its connector and the permissions you grant. First check what it can read and which actions are enabled. This demo uses sample documents and never connects to your system.",
      ),
    ],
    [
      t("Cosa vede il commercialista che invito?", "What can an invited accountant see?"),
      t(
        "Puoi aprire una pratica a un ospite senza dargli accesso a tutto lo spazio di lavoro. I documenti riservati restano esclusi dalla chat condivisa. Puoi revocare l’accesso.",
        "Give a guest access to a case without opening your whole workspace. Restricted documents stay out of the shared chat. You can revoke access.",
      ),
    ],
    [
      t("Posso scegliere il modello AI?", "Can I choose the AI model?"),
      t(
        "Sì. Chi gestisce lo spazio configura le connessioni e abilita i modelli. Costi e modalità di accesso dipendono dal servizio che scegli.",
        "Yes. The workspace administrator sets up connections and enables models. Usage fees and access depend on the service you choose.",
      ),
    ],
    [
      t("Cosa ricordano gli agenti?", "What do agents remember?"),
      t(
        "Ogni agente ha le sue note. Puoi correggere quelle che gestisci. Le fonti esterne richiedono un collegamento autorizzato e restano soggette ai permessi della pratica.",
        "Each agent keeps notes. You can edit notes you manage. External sources require an authorized connection and respect case permissions.",
      ),
    ],
    [
      t("La demo modifica dati reali?", "Does this demo change real data?"),
      t(
        "No. I dati sono di fantasia. La tacca e la Panoramica sono viste illustrative create per questa demo. Ada può confrontare le fatture e preparare una bozza. Il gestionale resta in sola lettura.",
        "No. The data is fictional. The notch and Overview are illustrative views created for this demo. Ada can compare invoices and draft a message. The accounting connection is read-only.",
      ),
    ],
  ] as const;
  return { updates, tools, questions };
}
