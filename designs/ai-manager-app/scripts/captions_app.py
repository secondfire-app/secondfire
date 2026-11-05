#!/usr/bin/env python3
"""Board labels and captions of the app versions: outside the frames, in the .figcraft files and in gallery.html."""
from __future__ import annotations

LEGAL = "Il riferimento al D.Lgs. 231/2002 nel sollecito è un esempio dimostrativo, non consulenza legale: nessun tasso né importo di interessi è calcolato."
ENGINE = "Il motore compare solo come firma sotto le risposte (dati coperti, fornitore, costo, tetto) e nel pannello Privacy e costi."

CAPTIONS = {
    "V1-01": ("Chat con team a lato, la Home. A sinistra Nuova chat, le conversazioni recenti private o condivise e il team per aree; al centro la chat "
              "generalista dell'AI manager, con il saluto, i suggerimenti e una conversazione in corso sugli incassi in ritardo che legge lo scadenzario "
              "condiviso; a destra la tabella prodotta e i dati aziendali usati. " + ENGINE),
    "V1-02": ("Chat con l'agente Solleciti di pagamento dell'area Legale, condivisa con il Legale e l'Amministrazione: Davide Greco interviene nella "
              "stessa conversazione. A destra la bozza del secondo sollecito, con lo stato di approvazione, le azioni e i dati usati. " + LEGAL),
    "V1-03": ("Il team: sei aree con dodici agenti, ciascuno con il suo stato (attivo, in addestramento, proposto) e quanti colleghi lo usano; "
              "a destra la scheda dell'agente selezionato con cosa sa fare, i dati a cui accede e chi lo usa. Aggiungere un agente parte dalla testata."),
    "V1-04": ("Cervello e dati condivisi: memoria aziendale con origine e visibilità, documenti e fonti collegate, persone e ruoli; a destra il "
              "pannello Privacy e costi con i segnali del motore sugli ultimi 30 giorni. I segnaposto come [CF_1] compaiono solo qui, come esempio."),
    "V1-05": "La Home nel tema scuro: stessi componenti e variabili, modo Scuro sulla tavola.",
    "V2-01": ("Agenti come app, la Home: la chat generalista in alto con una conversazione in corso che usa lo scadenzario condiviso; sotto, "
              "la bacheca degli agenti per area come app installate, con l'icona a monogramma e la pila dei colleghi che li usano; a destra i thread "
              "condivisi e chi è presente. " + ENGINE),
    "V2-02": ("La chat con l'agente Solleciti di pagamento: la testata mostra i suoi strumenti e i dati a cui accede, la bozza è una scheda nella "
              "conversazione con le azioni; a destra la pagina dell'agente con chi lo usa e gli esempi. " + LEGAL),
    "V2-03": ("Il team come negozio interno: le dodici app per area con stato, colleghi che le usano e richieste del mese; una scheda per "
              "proporre un nuovo agente. La pagina di ogni agente si apre dalla sua scheda."),
    "V2-04": ("Cervello e dati: memoria, fonti, persone e ruoli come schede; il pannello Privacy e costi riporta i segnali del motore "
              "sugli ultimi 30 giorni. I segnaposto come [CF_1] compaiono solo qui, come esempio."),
    "V2-05": "La Home nel tema scuro: stessi componenti e variabili, modo Scuro sulla tavola.",
    "V3-01": ("Il manager che delega, la Home: si parla solo con l'AI manager. Il filo della delega esce dal suo messaggio, passa per "
              "l'agente Scadenze al lavoro e torna con il risultato; poi il manager chiede l'approvazione per affidare i solleciti. A destra la "
              "memoria condivisa come lastra scura e la stanza del team con chi fa cosa per quale collega. " + ENGINE),
    "V3-02": ("La delega all'agente Solleciti di pagamento vista dentro la conversazione col manager: passaggio di mano, agente al lavoro, "
              "bozza riportata, approvazione richiesta al responsabile del Legale. " + LEGAL),
    "V3-03": ("La stanza del team: per ogni area gli agenti con il lavoro in corso e per quale collega, lo stato e chi può affidare loro "
              "lavoro tramite il manager; il manager propone un nuovo agente."),
    "V3-04": ("Cervello e dati: la memoria condivisa è la lastra da cui tutti attingono, con fonti, persone e ruoli intorno, e il pannello "
              "Privacy e costi con i segnali del motore. I segnaposto come [CF_1] compaiono solo qui, come esempio."),
    "V3-05": "La Home nel tema scuro: stessi componenti e variabili, modo Scuro sulla tavola.",
}


# V1C, V1 in the frame of the Claude desktop app (the owner's second correction of 4 November).
LEGAL_C = ("Il D.Lgs. 231/2002 citato nella nota della bozza: esempio, non consulenza legale. Nessun tasso né importo di interessi "
           "è calcolato.")
CAPTIONS.update({
    "V1C-01": ("V1 nella cornice di Claude Desktop, la Home in tema scuro: chat nuova con il saluto in serif, il compositore con «+» e "
               "microfono, la riga sulla pseudonimizzazione e i selettori di agente, preset e condivisione; sotto, le aree come chip con "
               "Amministrazione aperta e tre suggerimenti che leggono lo scadenzario condiviso. A sinistra la barra completa: agenti, "
               "cervello aziendale, pianificate, approvazioni, le aree fissate come progetti con Legale aperto, le chat recenti condivise "
               "(puntino) o private (lucchetto), Marta Ferri con i colleghi online. Nessun logo né glifo di Claude: solo [NOME]."),
    "V1C-02": ("La chat con l'agente Solleciti di pagamento del Legale sulla fattura 2026/0418 di C-0187: richiesta, risposta in prosa "
               "con elenco, codice in linea e link, fonti aziendali usate e firma del motore; Davide Greco interviene nella stessa chat. "
               "A destra, al posto del pannello Artefatti, la bozza del secondo sollecito con Approva e invia, Modifica e Rifiuta. "
               "Approva Marta come amministratrice. " + LEGAL_C),
    "V1C-03": ("Agenti, come la pagina Progetti: dodici agenti nelle sei aree, ciascuno con stato (attivo, in addestramento, proposto), "
               "cosa fa, chi lo usa e le richieste del mese; ricerca, filtri per area e stato, Aggiungi agente in alto a destra."),
    "V1C-04": ("Cervello aziendale: conversazioni e ricordi condivisi o privati, la memoria con origine e visibilità, persone e ruoli "
               "con chi è online, le fonti collegate e il pannello Privacy e costi con i segnali del motore sugli ultimi 30 giorni. "
               "I segnaposto come [CF_1] compaiono solo qui, come esempio."),
    "V1C-05": ("La Home in tema chiaro: stessi componenti e variabili, modo Chiaro sulla tavola, con la palette chiara di riferimento "
               "(#F4F1EA, #FFFFFF, #1F1F1E, stesso arancio)."),
})

def board_label(code: str, title: str, mode: str) -> str:
    return f"{code} · {title} · {mode.lower()}"
