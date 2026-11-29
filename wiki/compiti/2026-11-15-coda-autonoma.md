---
title: Coda in autonomia del 15 novembre
description: Cronaca del lavoro fatto in autonomia il 15/11/2026 su koala, pagina Memoria, audio, pulsante modello ed effort e aggiornamenti da Rakazo, con ciò che è stato verificato e ciò che resta.
tags:
  - compito
  - fork
---
# Coda in autonomia del 15 novembre

L'owner ha dato autonomia piena sulla coda, con le parole riportate nel [diario](../log.md). Dove siamo adesso: [Stato](2026-11-29-stato-fino-al-29-11.md). Procedura degli aggiornamenti: [Aggiornamenti dal Rakazo ufficiale](../aggiornamenti-rakazo.md).

## Che cosa è entrato nel prodotto

| Lavoro | Commit nel fork | Come è stato verificato |
| --- | --- | --- |
| [Primo aggiornamento da Rakazo](../aggiornamenti-rakazo.md#registro) | `f8ff341ee` | Serie completa, rilettura indipendente, copia dell'owner aggiornata con copia di sicurezza |
| Koala unica figura e schermata «Aspetto» | fino a `71b74305a` | Tre giri di correzione, tre riletture, prova dal vivo, confronto di Leonardo |
| Pagina «Memoria», fogli e mappa (web) | fino a `e67e6d1c6` | Quattro giri di correzione, due riletture, prova dal vivo, tre confronti di Leonardo |
| Dettatura con il microfono per tutti | fino a `fad0ee0a2` | Tre giri di correzione, due riletture, dettatura vera con una frase inventata |

Il fork è a `e67e6d1c6`. I tre lavori sono stati uniti in un ramo di integrazione e provati insieme: due serie complete, in ordine normale e mescolato, con rosse solo le prove attese su questo Mac.

## Scelte di chi guida

- Koala: coppia salvata in `bots.koalaAppearance`; migrazione con prefisso `2999…` perché resti dopo quelle dell'originale; i file dell'originale riscritti sono stati riportati alla base, con il codice del fork in file nuovi.
- Memoria: il server legge e scrive i fogli in una cartella (`KOALA_MEMORY_DIR`), visibile ai soli membri non ospiti di uno spazio (`KOALA_MEMORY_SPACE_ID`); nessuna tabella. Accettato: lo scambio di collegamenti simbolici fra controllo e apertura, perché nella cartella scrivono solo processi fidati.
- Audio: riserva solo per la trascrizione, verso un server locale (`KOALA_DEFAULT_TRANSCRIPTION_URL`); con la riserva attiva il web non usa il riconoscimento vocale del browser, così l'audio non esce dal computer; al massimo una richiesta per persona e due in tutto.
- Mappa: nelle mappe dense i nomi dei fogli «lezioni» restano visibili finché non coprono un punto in evidenza o un altro nome; gli altri nomi senza posto compaiono avvicinando.
- Pulsante modello ed effort: nel gruppo la scelta vale anche per i passaggi fra agenti nati dal messaggio della persona; se l'agente fissa l'effort vince quello; la scelta si cancella da sola solo se la connessione non esiste più o il fornitore non è più ammesso.

## Che cosa ha trovato la verifica che i costruttori non avevano visto

- Variabili d'ambiente nuove non passate dai file compose (`infra/updater/src/compose-env.test.ts`).
- Una prova di `packages/adapters` rossa dopo il cambio di un `select`.
- Errori di lint sui rapporti lasciati nel ramo.
- Per il pulsante: un controllo dei tipi di `testkit` e sei prove di `parallel-web.test.ts`.
- Dalle riletture: notifiche e chiamate con il koala sbagliato, foto che spariva salvando l'aspetto, microfono nascosto senza le chiamate, audio verso il browser su Chrome, un file illeggibile che rompeva l'elenco della memoria, una preferenza di modello cancellata da un guasto passeggero.

## Che cosa non è stato provato

Telefono vero; le sei prove Playwright dell'avatar (Chromium non installato); lo stato vuoto della pagina «Memoria» dal vivo; il pulsante modello con un abbonamento vero.

## Dove sono i materiali

- Rapporti dei costruttori: `/Users/matteolavoro/orca/artifacts/koala-manager/` nelle cartelle `aspetto-20261115`, `memoria-20261115`, `pulsante-modello-20261115`; quello dell'audio è nel ramo, in `docs/koala/`.
- Schermate vere e fogli inventati della copia di prova: `/Users/matteolavoro/orca/artifacts/koala-manager/prova-integrazione-20261115/`.
- Disegni di Leonardo: `/Users/matteolavoro/ArtCraft-Progetti/koala-manager/` nelle cartelle `koala-varianti-20261115`, `memoria-20261115`, `pulsante-modello-20261115`.
- Ricerca sulle funzioni: `/Users/matteolavoro/orca/artifacts/koala-manager/ricerca-funzioni-20261115/`.
