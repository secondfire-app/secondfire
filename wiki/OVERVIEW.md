---
title: "Workspace — Koala Team"
description: "Prodotto, rapporto con Koala Gateway, stato iniziale, archivio di design e decisioni del workspace."
tags: [ wiki, workspace, overview ]
updated_at: 2026-12-19T03:05:00Z
---

# Koala Team

## Cosa è

Koala Manager è l'azienda. Koala Team è il suo prodotto per le PMI: un ufficio di agenti con un manager AI e agenti per area, cioè legale e solleciti di pagamento, cervello aziendale, approvazioni e attività pianificate. L'altro prodotto dell'azienda è Koala Build, che non è pubblico. I nomi sono decisi dall'owner il 02/12/2026 ([decisioni](./decisioni.md)); la marca Koala Manager è del 2026-11-05 e il dominio è `koalamanager.com`.

L'obiettivo è avere prodotti nostri che diano profitto: sono partiti da copie di programmi altrui, Rakazo per Koala Team e Orca per Koala Build, ma stanno diventando completamente diversi. Koala Team valuta se prendere spunto dalla nuova architettura di Koala Build (precisazioni dell'owner del 02/12/2026, cassetta `0739ffbe`).

## Rapporto con Koala Gateway

Nel fork, il gateway è un modulo interno che controlla il fornitore, il tipo di collegamento e il livello dei dati. Il progetto separato Koala Gateway prevede la copertura dei dati, la divisione per livello e l’acquisto a sconto con OpenRouter di riserva.

Il nucleo è previsto in un repository separato, koala-gateway. Da questa wiki quel repository non si apre. Nel disegno previsto per il servizio HTTP compatibile con OpenAI, Koala Team non tocca le chiavi dei venditori né i dati coperti e non vede mai la mappa di copertura: queste responsabilità restano nel gateway. Koala Gateway e Koala Team sono due prodotti in due repository, sotto la marca Koala Manager.

## Stato attuale

Secondfire is developed on `secondfire/linea-attiva`. The branch includes v0.47.0 and later changes through PR 183. The test server and the Mac and iPhone apps run v0.47.0. Pilot and the new look are disabled by default. See the [project index](./indice.md), [implementation notes](./koala-nuovo.md), [testing instructions](./come-si-prova.md) and [change log](./log.md).
For more context, see [decisions](./decisioni.md), [lessons](./lezioni.md) and [research](./ricerche.md). Secondfire is licensed under Apache-2.0.

Come si prova il Koala nuovo: [Come si prova](./come-si-prova.md), sul server di prova, con dati inventati. I clic stanno in `docs/secondfire/PRODUCT-CHECK.md` del ramo `secondfire/linea-attiva`; la mappa delle funzioni nostre in `docs/secondfire/MAP.md`. Il vecchio avvio dal ramo `matteoeusebi/koala-manager-fork` (Node 24, `corepack pnpm`, `README.md` sezione «Local development») vale solo per quel riferimento fermo.

Storia: al 2026-11-05 l'impianto del repository è su `main` (PR #1, merge `78d7c4948293700389e052d7130c55a3eb29f129`). L'esplorazione grafica del 4 novembre è archiviata in `designs/`. I conteggi sono nella [scheda dell'impianto](compiti/2026-11-05-impianto.md). Il 12 e 13 novembre un primo tentativo su una base propria è arrivato a quattro passi ed è stato fermato: resta nel ramo `matteoeusebi/koala-manager-fase0-fondamenta`.

## Design

The [design archive](https://github.com/secondfire-app/secondfire/tree/main/designs) contains early concepts. These are exploratory designs.

- [App concepts](https://github.com/secondfire-app/secondfire/tree/main/designs/ai-manager-app)
- [Dashboard concepts](https://github.com/secondfire-app/secondfire/tree/main/designs/ai-manager-dashboard)

## Decisioni

| Data | Chi | Decisione |
| --- | --- | --- |
| 2026-11-05 | owner | Marca Koala Manager e dominio `koalamanager.com`. |
| 2026-11-05 | owner | Due repository e due prodotti, Koala Gateway e Koala Manager, una marca. |
| 2026-11-05 | owner | Il nucleo si chiama Koala Gateway. |
| 2026-11-04 | designer | Decisioni lasciate all'owner: somiglianza con Claude Desktop se commerciale; chi approva gli invii esterni; dollari o euro nella firma del motore; preset visibile a tutti; memoria privata come dato personale. |
| 2026-11-05 | owner | Merge dell'impianto autorizzato («procedi»); PR #1 unita su `main`. |

## Mappa

- [Project introduction](https://github.com/secondfire-app/secondfire/blob/main/README.md)
- [Contributor instructions](https://github.com/secondfire-app/secondfire/blob/main/AGENTS.md) and [Claude instructions](https://github.com/secondfire-app/secondfire/blob/main/CLAUDE.md)
- [wiki/OVERVIEW.md](OVERVIEW.md): prodotto, stato, design e decisioni.
- [Decisioni](decisioni.md): le parole e le decisioni dell'owner, con la fonte, e le regole in vigore.
- [Scheda dell'impianto](compiti/2026-11-05-impianto.md): merge, revisione e residui del 2026-11-05.
- [Indice](indice.md): le cinque pagine fisse.
- [Come si prova](come-si-prova.md): Mac, server di prova e telefoni.
- Stato: che cosa è installato e che cosa manca. La pagina aggiornata sta nella wiki locale (Open Knowledge) e non è in git.
- [Koala nuovo](koala-nuovo.md): come è fatta la copia pulita.
- [Git exclusions](https://github.com/secondfire-app/secondfire/blob/main/.gitignore) and [indexing rules](https://github.com/secondfire-app/secondfire/blob/main/.okignore)
- Configurazione Codex del workspace: il file `.codex/config.toml` è già su `main`. Si legge dal repository.
