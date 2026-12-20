export const pricing = {
  it: {
    heading: "Chi gestisce Secondfire?",
    intro:
      "Stiamo valutando tre modalità di installazione. I servizi non sono ancora in vendita. Prezzi e attività di assistenza sono da definire.",
    labels: ["Installazione e aggiornamenti", "Backup", "Modelli AI", "Piattaforma e servizi"],
    options: [
      {
        title: "Sul tuo server",
        need: "I sorgenti sono ancora privati. Quando li pubblicheremo con licenza Apache 2.0, potrai installare la versione open source senza canone software.",
        details: [
          "Il tuo team installerà Secondfire, gestirà il server e applicherà gli aggiornamenti.",
          "Il tuo team pianificherà ed eseguirà i backup.",
          "Scelta dei modelli, configurazione, accessi e costi di utilizzo saranno a tuo carico.",
          "Il server sarà a tuo carico. Ci pagherai solo se richiedi i servizi facoltativi di installazione o assistenza.",
        ],
      },
      {
        title: "Gestito da noi",
        need: "Per chi vuole delegare la gestione dei server senza richiedere un’istanza riservata. Ospiteremmo Secondfire sulla nostra infrastruttura.",
        details: [
          "Ci occuperemmo noi dell’installazione, dei server e degli aggiornamenti.",
          "Chi eseguirà i backup è ancora da decidere.",
          "Scegli i modelli. Resta da concordare chi li configura e gestisce gli accessi.",
          "Il prezzo della piattaforma gestita terrebbe conto dei costi di infrastruttura e aggiornamento. L’assistenza è da definire.",
        ],
      },
      {
        title: "Installazione dedicata",
        need: "Per chi ha bisogno di un’istanza riservata. La proposta di ospitarla sulla nostra infrastruttura è da confermare.",
        details: [
          "Gestiremmo noi l’istanza, dall’installazione agli aggiornamenti.",
          "Chi eseguirà i backup è ancora da decidere.",
          "Scegli i modelli. Resta da concordare chi li configura e gestisce gli accessi.",
          "Il prezzo della piattaforma terrebbe conto delle risorse dedicate e degli aggiornamenti. L’assistenza è da definire.",
        ],
      },
    ],
    extra: "Costi comuni alle tre modalità",
    setup: "Avvio e supervisione",
    setupDetail:
      "All’avvio calcola il tempo per collegare gli strumenti e configurare le attività. Poi conta le ore di chi verifica il lavoro degli agenti e approva le decisioni.",
    models: "Uso dei modelli AI",
    modelsDetail:
      "Calcola a parte il costo dei modelli. Puoi usare un tuo abbonamento o pagare a consumo, secondo le modalità consentite dall’integrazione scelta.",
    scenario:
      "Il risparmio del 75% è un esempio di calcolo. Non indica un prezzo né un risultato garantito.",
    link: "Prova il confronto dei costi",
  },
  en: {
    heading: "Who runs Secondfire?",
    intro:
      "We’re considering three deployment options. Services are not yet for sale. Pricing and the scope of support are still open.",
    labels: ["Installation and updates", "Backups", "AI models", "Platform and services"],
    options: [
      {
        title: "On your server",
        need: "The source code is still private. Once we publish it under Apache 2.0, you can run the open source version without a software subscription fee.",
        details: [
          "Your team will install Secondfire, manage the server and apply updates.",
          "Your team will schedule and run backups.",
          "You’ll choose and configure the models, manage access and cover model costs.",
          "You’ll cover your server costs. You’ll pay us only for optional services you request, such as installation and support.",
        ],
      },
      {
        title: "Managed by us",
        need: "For teams that want managed hosting without a dedicated instance. We would host Secondfire on our infrastructure.",
        details: [
          "We would install Secondfire, run the servers and apply updates.",
          "Responsibility for backups is still open.",
          "You choose the models. We would agree on who configures them and manages access.",
          "Managed platform pricing would reflect hosting and updates. The scope of support is still open.",
        ],
      },
      {
        title: "Dedicated installation",
        need: "For teams that need their own instance. Hosting it on our infrastructure is subject to confirmation.",
        details: [
          "We would manage the instance, from installation to updates.",
          "Responsibility for backups is still open.",
          "You choose the models. We would agree on who configures them and manages access.",
          "Platform pricing would reflect dedicated resources and update management. The scope of support is still open.",
        ],
      },
    ],
    extra: "Other costs for all three options",
    setup: "Setup and supervision",
    setupDetail:
      "Allow time to connect your tools and configure tasks during setup. Then count the hours your team spends checking the agents’ work and approving decisions.",
    models: "AI model usage",
    modelsDetail:
      "Track model costs separately. Use your own subscription or pay for usage, depending on what your chosen integration allows.",
    scenario:
      "The 75% saving is an example calculation. It is neither a price nor a guaranteed outcome.",
    link: "Try the cost comparison",
  },
} as const;
