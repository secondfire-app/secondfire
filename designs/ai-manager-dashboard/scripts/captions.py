#!/usr/bin/env python3
"""Board labels and captions: outside the frames, in the .figcraft files and in gallery.html."""
from __future__ import annotations

BASE_NOTE = ("Sul livello Base il risparmio sul miglior endpoint è negativo (−17,05 $) e resta a schermo così: l'asta confronta "
             "le offerte col listino di default di OpenRouter, che è il tetto, mentre il miglior endpoint è solo la seconda base "
             "del risparmio (contratto 2.12); sui modelli aperti del livello Base il miglior endpoint costa meno dell'offerta Surplus vincitrice.")

CAPTIONS = {
    "A01": ("Torre di controllo, panoramica degli ultimi 30 giorni. In alto cinque strumenti: spesa contro il listino OpenRouter, "
            "che è il tetto ed è sempre in magenta, risparmio sulle due basi, copertura dei dati, richieste per livello, ripieghi. "
            "Al centro il flusso dal vivo: ogni richiesta è una striscia con le sei fasi accese; a destra gli avvisi. " + BASE_NOTE),
    "A02": ("Richieste di oggi come strisce, filtri per livello, preset, fornitore e periodo, esportazione per il DPO. A destra il dettaglio "
            "di RQ-1104-0342, il caso 4 del contratto: un PDF e due domande, una parte Medio e una Punta sullo stesso allegato. "
            "L'asta della parte Punta mostra vincitrice, escluse con il motivo, riserva, sede non acquistabile e tetto; la parte Medio "
            "ha un 503 su Surplus e passa alla riserva OpenRouter. Solo segnaposto e conteggi: il registro non contiene valori né il nome del file."),
    "A03": ("Fornitori e fiducia: per ogni sede il voto e i cinque criteri del contratto, la prova giornaliera, la disponibilità, gli sconti del giorno. "
            "Le sei sedi di solo riferimento stanno in una riga, non acquistabili, voto 0. In basso gli sconti per modello, i venditori Surplus "
            "con l'esito della prova e i preset per team: il contratto applica il preset alla richiesta, l'assegnazione per team è una proposta."),
    "A04": ("Agenti e lavori: sei agenti con preset, voto minimo, richieste, costo e budget su 30 giorni (budget per team: proposta). "
            "Tre approvazioni in attesa, una per tipo: un'azione verso un cliente, un budget, un fornitore. Lavori in corso e storico delle decisioni."),
    "A05": "La panoramica nel tema scuro, da sala di controllo: stessi componenti e variabili, modo Scuro sulla tavola. " + BASE_NOTE,
    "B01": ("Manager conversazionale: l'AI manager riferisce nella sua voce, in Merriweather; ogni cifra è una pastiglia con l'indice della fonte, "
            "elencata sotto il messaggio. Propone una decisione con il suo costo e aspetta l'approvazione. Accanto, la lavagna delle schede, "
            "ciascuna apre i dati con un clic. " + BASE_NOTE),
    "B02": ("Richieste: il manager chiede, l'AI risponde con la richiesta aperta accanto. La scheda del viaggio ripercorre le sette tappe di "
            "RQ-1104-0342 (caso 4 del contratto), con le offerte viste, il tetto, il ripiego su OpenRouter e il ripristino; sopra, l'elenco filtrabile "
            "e l'esportazione per il DPO. Solo segnaposto e conteggi."),
    "B03": ("Fornitori e fiducia: l'AI spiega i criteri e propone di alzare il voto minimo del Commerciale; la lavagna mostra sedi, criteri, "
            "prova giornaliera, sconti del giorno e preset per team (assegnazione per team: proposta)."),
    "B04": ("Agenti e approvazioni: le richieste di approvazione arrivano nella conversazione come cancelli, ciascuno con il contesto, il costo e "
            "le due scelte; la lavagna tiene agenti, lavori in corso e storico. Budget per team su 30 giorni: proposta."),
    "B05": "La panoramica conversazionale nel tema scuro: stessi componenti e variabili, modo Scuro. " + BASE_NOTE,
    "C01": ("Catena di montaggio: la linea a tutta larghezza. Sei agenti entrano dai nastri d'ingresso, i cancelli gialli fermano ciò che aspetta "
            "un'approvazione; il binario attraversa pseudonimizzazione, divisione, livello, asta, acquisto e ripristino e si divide per livello e per sede "
            "con spessore pari al volume; la sbarra rossa e bianca è il tetto. Sotto ogni stazione i suoi contatori, a destra il pannello della spesa. " + BASE_NOTE),
    "C02": ("Richieste: la richiesta aperta si accende lungo il suo percorso sulla linea, e ogni stazione mostra che cosa le è successo: "
            "dati coperti, parti, livelli, offerte, acquisto con il ripiego, ripristino. Sotto, le richieste in lavorazione; a destra il dettaglio."),
    "C03": ("Fornitori e fiducia: le stazioni asta e acquisto aperte in un banco. Ogni sede è un binario con cinque spie dei criteri, il voto contro "
            "il cancello del voto minimo, la prova giornaliera, la disponibilità e lo sconto del giorno; le sedi di riferimento restano fuori linea."),
    "C04": ("Agenti e approvazioni: i nastri d'ingresso aperti. Ogni agente porta i suoi lavori come colli sul nastro; ai cancelli aspettano "
            "le approvazioni, decise nel pannello laterale. Budget per team su 30 giorni: proposta."),
    "C05": "La linea nel turno di notte: stessi componenti e variabili, modo Scuro. " + BASE_NOTE,
}


def board_label(code: str, title: str, mode: str) -> str:
    return f"{code} · {title} · {mode.lower()}"
