---
title: Koala sul fork di Rakazo
description: "Scheda del lavoro di adattamento: che cosa è stato fatto nel passo 1, che cosa è rimandato."
tags:
  - compito
---
# Koala sul fork di Rakazo

Inizio 13/11/2026. Ramo `matteoeusebi/koala-manager-fork`, base `koala-fork-base` (`5c57f459c759839b86f3c52590a667b17ed5b9db`).

## Partenza

- Tolti dall'originale: skill che scaricano ed eseguono programmi, i flussi di lavoro di GitHub, i file di strumenti di revisione dell'autore. Nuovo `AGENTS.md` del ramo.
- Nomi interni lasciati come sono, per poter riportare le novità dell'originale.

## Passo 1a — marchio e pulizia (chiuso il 14/11)

Metodo: costruttore Codex `gpt-6-astra` xhigh; quattro giri di prove rifatte da chi guida; tre riletture Claude Opus in sola lettura; correzioni con agenti Opus; grafica giudicata da Leonardo in tre passaggi.

Commit di codice, in ordine: `e822befa7`, `320cc08db`, `91bfe3da8`, `005f4f9ec`, `62b922100`, `e466db858`. Rapporto del costruttore: `docs/koala/2026-11-13-passo-1a-rapporto.md` nel ramo.

Che cosa fa:

- Nome «Koala Manager» o «Koala» ovunque una persona lo legge, da un solo modulo (`packages/contracts/src/brand.ts`). Il testo scritto dalle persone non viene toccato.
- Logo animato al posto del personaggio dell'originale, quattro stati: fermo, pensa, scrive, errore. Sotto i 24 px resta fermo.
- Avatar degli agenti: riquadro `#0B0B0B`, koala chiaro, occhi neri, colore dell'agente solo nel naso; bianco, nero e grigi con naso nero.
- Nessun collegamento o servizio dell'autore raggiunto senza configurazione: menu, email, aggiornamenti, negozi, registri di immagini, documentazione.
- Accesso con abbonamento Claude tolto; un gettone `sk-ant-oat` è rifiutato al salvataggio e all'uso in modelli, voce, server MCP e fonti di strumenti.

Difetti trovati dalle riletture e chiusi:

- immagini di Koala senza indirizzo, lette da Docker come nomi di Docker Hub;
- gettone dell'abbonamento Claude accettato come chiave API;
- aggiornatore che trattava il repository dell'autore come un fork e poteva ricostruire dal suo codice.

Ultime prove di chi guida, su `e466db858`: tipi 24 su 24, lint 0 errori, 21.593 prove passate e 1 fallita (instabile, passata da sola 3 volte su 3), aggiornatore 182 su 182, sei controlli dell'installatore.

Giudizio finale di Leonardo: «va bene tutto». Suoi file: `/Users/matteolavoro/ArtCraft-Progetti/koala-manager/logo-nel-prodotto-20261113/`.

## Rimandato, da fare prima di mettere Koala in rete

Raggiungibili solo con la chiave dell'operatore e una fonte di aggiornamento configurata:

- il repository dell'autore si raggiunge ancora con varianti del nome (`www.`, `ssh.github.com`, punto finale, `.GIT`): confrontare solo il percorso, oppure ammettere solo la fonte configurata e l'origine della copia;
- un operatore non può più costruire gli aggiornamenti dal proprio fork;
- il controllo del registro guarda solo il prefisso esatto `ghcr.io/elie222/`, e l'installatore non lo rifiuta.

Altri resti minori: `Dockerfile.pitr` ha ancora un nome senza indirizzo (fissato per digest, sempre sovrascritto); il disegno del personaggio nell'app mobile non è stato rifatto; avatar delle notifiche a 64 px per restare sotto 1.050 byte.

## Passo 1b — italiano (in corso dal 14/11)

Incarico `docs/koala/2026-11-13-passo-1b-italiano.md` nel ramo. Italiano lingua di partenza per tutti, «bot» diventa «agente», più un messaggio chiaro quando un agente usa la connessione Claude ritirata.
