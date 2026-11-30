---
title: Misura sui file Word ed Excel
description: "Come gli agenti di Koala lavorano i file Word ed Excel nel loro computer: misura del 30/11/2026 sul server di prova, con dieci documenti inventati e tre vie."
tags:
  - koala-manager
  - compiti
  - misure
---
# Misura sui file Word ed Excel (30/11/2026)

Chiesta dall'owner il 30/11/2026, «subito» e poi intera ([decisioni](../decisioni.md)). L'ha guidata Koala Coordinator. Il rapporto intero sta fuori da git: `/Users/matteolavoro/orca/artifacts/koala-manager/misura-office/RISULTATO.md`.

## Esito, secondo la soglia scritta prima di eseguire

- **Aggiungere LibreOffice al computer degli agenti: da approfondire.** Regge 6 documenti su 10; gli attrezzi di oggi, senza scaricare nulla, ne reggono 4 (`pandoc` 0 su 5 Word, `openpyxl` 4 su 5 Excel). Per il sì ne servivano 8.
- **Adottare l'adattatore di CLI-Anything: no.** Regge 0 documenti su 10: perde elementi dell'originale in tutti, e in due Excel i totali danno errore.

## Altri fatti

- `pandoc` rovina i cinque Word già aprendo e salvando: carta intestata, logo, piè di pagina, revisioni, commenti, bordi.
- `openpyxl` fa le modifiche, ma lascia le formule senza valore calcolato fino al ricalcolo; in un foglio il grafico cambia aspetto nel disegno di LibreOffice.
- Due programmi scritti apposta, la modifica diretta del file e `python-docx`, reggono 10 su 10 e 5 su 5, ma sono il caso migliore, non quello di un agente.
- Due dei quattro «non regge» di LibreOffice (W1 e W4) vengono da come il nostro programma lo ha guidato; gli altri due (X1, la data della riga nuova stampata come numero; X5, la riga nuova non stampata) hanno una causa non isolata.

## Limiti

Documenti fatti da un programma; nessuna apertura con Word o Excel veri; nessun agente con un modello; pagine disegnate da LibreOffice.

## Come si è svolta

- Prima, nel codice del prodotto (`a0d7b632f`): nel computer dell'agente ci sono `pandoc` e `openpyxl`, non LibreOffice né `python-docx`, e nessuna istruzione dice all'agente come modificare un file di Office.
- Livello 3, perché il server di prova ospita anche il Koala dei fondatori e il sito pubblico e si installava un programma di terzi. Costruttore: un worker Codex a sforzo alto. Prima del server, cinque giri di rilettura di Claude Opus e Grok, di case diverse dal costruttore.
- Sul server il 30/11, al secondo tentativo: il primo, alle 03:59, si era fermato all'installazione di LibreOffice da un archivio di Debian fermo a luglio. Costruzione in 1 minuto e 37 secondi, misura in 7 minuti e 3 secondi. Installati in contenitori separati dal prodotto, senza rete durante le prove, e poi tolti: LibreOffice 7.4.7.2 dagli archivi ufficiali di Debian 12, `python-docx` 1.2.0, `openpyxl` 3.1.5 e l'adattatore al commit `dc7392489222dbcc520817609290755d6dd8b0bb`.
- Server ripulito («Residui koala-misura-office: nessuno»); l'immagine del computer del prodotto è la stessa e i suoi contenitori non sono stati riavviati.
- Dopo la misura, controllo a occhio delle pagine e rilettura del rapporto da Claude Opus, di un'altra casa rispetto al costruttore, in tre giri fino a «si può mostrare»; le correzioni dopo il controllo le ha fatte Koala Coordinator.
- Worker e spazi di lavoro chiusi, nessun ramo rimasto (controllato da Curator il 30/11).

Cassette: `8f846121`, `47645043`, `bb2c4d28`, `e106d8de`, `377f4bb7`, `04db45c6`, `cf9219ef`, `88d6fce0`, `b4cdc973`, `25eba4c2`, `f797de53`, `fc14d455`, `bb8eb56d` e `4d38b27d`.
