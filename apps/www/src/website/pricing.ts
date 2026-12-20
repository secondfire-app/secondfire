import type { Language } from "./copy";
import { localize } from "./copy";

export function pricing(language: Language) {
  const t = localize(language);
  const questions = [
    [
      t("Quanto costa Secondfire?", "How much will Secondfire cost?"),
      t(
        "Il prezzo del servizio è ancora da definire. La simulazione sul sito è gratuita. Prima di stimare il costo del lavoro, considera infrastruttura, modelli AI, avvio e tempo di supervisione.",
        "Service pricing is still open. The demo on this site is free. To estimate operating costs, factor in hosting, AI models, setup and time spent reviewing the work.",
      ),
    ],
    [
      t("Quando posso installarlo?", "When can I install it?"),
      t(
        "Non c’è una data pubblica per l’installazione autonoma.",
        "There’s no public release date for self-hosting.",
      ),
    ],
    [
      t("L’uso dei modelli è incluso?", "Is model usage included?"),
      t(
        "Calcola i modelli a parte. A seconda della connessione potresti pagare a consumo o usare un abbonamento compatibile.",
        "Budget for model usage separately. Depending on the connection, you may pay per use or bring a supported subscription.",
      ),
    ],
    [
      t("Chi si occupa dei backup?", "Who handles backups?"),
      t(
        "Sul tuo server se ne occuperebbe il tuo team. Per le installazioni gestite la responsabilità dei backup è ancora da definire.",
        "Your team would manage backups on your server. Backup responsibilities for hosted options are still to be agreed.",
      ),
    ],
    [
      t("Posso fare una stima per il mio team?", "Can I estimate costs for my team?"),
      t(
        "Apri il calcolatore e confronta due costi annui a parità di lavoro. I numeri iniziali sono di fantasia. La differenza non è un risparmio garantito.",
        "Open the calculator and compare two annual costs for the same work. The starting amounts are fictional. Savings aren’t guaranteed.",
      ),
    ],
  ] as const;
  const plans = [
    [
      t("Nella demo", "In this demo"),
      [
        t("Sei pratiche simulate", "Six simulated cases"),
        t("Ada, Elio e Iris al lavoro", "Ada, Elio and Iris at work"),
        t("Confronto fra ordine e fattura", "Order and invoice check"),
        t("Bozze per il cliente", "Draft replies"),
        t("Senza iscrizione", "No signup"),
        t("Nessuna operazione reale", "No real transactions"),
      ],
    ],
    [
      t("Sul tuo server", "Self-hosted"),
      [
        t("Installazione a cura del tuo team", "Your team would install it"),
        t("Server e backup a tuo carico", "You would run servers and backups"),
        t("Scelta dei modelli AI", "Your choice of AI models"),
        t("Accessi gestiti da te", "You would manage access"),
      ],
    ],
    [
      t("Gestione Secondfire", "Managed by Secondfire"),
      [
        t(
          "Ospitalità sulla nostra infrastruttura allo studio",
          "Hosting on our servers is being considered",
        ),
        t("Aggiornamenti a cura nostra", "We would handle updates"),
        t("Modelli scelti da te", "You would choose the models"),
        t("Responsabilità dei backup da definire", "Backup responsibilities to be confirmed"),
      ],
    ],
    [
      t("Installazione dedicata", "Dedicated installation"),
      [
        t("Istanza riservata alla tua azienda", "An instance reserved for your company"),
        t("Infrastruttura da confermare", "Hosting to be confirmed"),
        t("Assistenza da definire", "Support terms still open"),
      ],
    ],
  ] as const;
  return { questions, plans };
}
