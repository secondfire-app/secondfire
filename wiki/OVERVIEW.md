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

Dal 13 novembre 2026 il prodotto si costruisce adattando una copia di Rakazo (Apache-2.0). Dal 19/12/2026 il ramo che va avanti è `secondfire/linea-attiva` su GitHub, dove ogni lavoro entra con una PR riletta e con i controlli verdi; dal 23/12 sul server di prova c'è l'originale v0.40.0 (PR 67), con voce continua, conferma e filtro per Gmail, modelli Claude 5.6 e Pilot spento. Nel codice, non ancora installati: l'originale v0.41.0, la rinomina completa in Secondfire, i modelli personali che si aggiornano da soli, Freefall 0.3.1 e le prime tre parti di Pilot, spente. L'installazione del 25/12 si è fermata e il server è tornato alla v0.40.0. L'originale v0.42.0 è in una PR aperta, la 96. Dal 19/12 il repository è pubblico, con la licenza Apache-2.0 e la nota del lavoro derivato. Prima, dal 7/12/2026, la copia in prova era il Koala nuovo, sui rami locali `koala-nuovo/unione-2` (fermo dal 18/12 a `96a771ef35`, solo sul Mac; la base sul server fino al 19/12 era `1b623ad249`, con il nome definitivo Secondfire, la strada A, l'originale fino a `304fcc1544` (dopo v0.30.0), i bot che non si fermano a metà lavoro, la memoria con Arkbrain collegato all'organizzazione di prova, la separazione dall'originale finita, il computer dell'agente con scrivania XFCE e la coda dei messaggi come in Orca), `koala-nuovo/unione-1` e `koala-nuovo/pilota`. Il fork di oggi, `f28c3ee2b` del 5/12, resta fermo come riferimento e non si unisce più. Il ramo `main` contiene impianto, wiki, design e piano. Il repository si chiamava `koala-manager/koala-manager` fino al 02/12/2026. Lo stato aggiornato è nella wiki locale (Open Knowledge), non in questa copia pubblicata (il [rimando](compiti/2026-12-04-stato-fino-al-04-12.md) del 4/12 conserva solo il contesto, non il testo; il rimando fino al 29/11 è nell'[archivio](compiti/2026-11-29-stato-fino-al-29-11.md), fino al 20/11 nell'[archivio](compiti/2026-11-20-stato-fino-al-20-11.md); quelle cronache intere non sono più consultabili). Come è fatto: [Koala nuovo](./koala-nuovo.md). Come si prova: [Come si prova](./come-si-prova.md). Indice delle cinque pagine: [Indice](./indice.md). Che cosa abbiamo imparato: [Lezioni](./lezioni.md). Che cosa è stato deciso e chiuso: [Diario](./log.md). Novità dal mondo, una sezione al giorno: [Ricerche](./ricerche.md), con i temi [inferenza protetta](./ricerche-inferenza-protetta.md), [embedding locali](./ricerche-embedding-locali.md) e [dati personali](./ricerche-dati-personali.md). Primi passi del 13 e 14 novembre: [Koala sul fork di Rakazo](./compiti/2026-11-13-koala-sul-fork.md).

Come si prova il Koala nuovo: [Come si prova](./come-si-prova.md), sul server di prova, con dati inventati. I clic stanno in `docs/secondfire/PRODUCT-CHECK.md` del ramo `secondfire/linea-attiva`; la mappa delle funzioni nostre in `docs/secondfire/MAP.md`. Il vecchio avvio dal ramo `matteoeusebi/koala-manager-fork` (Node 24, `corepack pnpm`, `README.md` sezione «Local development») vale solo per quel riferimento fermo.

Storia: al 2026-11-05 l'impianto del repository è su `main` (PR #1, merge `78d7c4948293700389e052d7130c55a3eb29f129`). L'esplorazione grafica del 4 novembre è archiviata in `designs/`. I conteggi sono nella [scheda dell'impianto](compiti/2026-11-05-impianto.md). Il 12 e 13 novembre un primo tentativo su una base propria è arrivato a quattro passi ed è stato fermato: resta nel ramo `matteoeusebi/koala-manager-fase0-fondamenta`.

## Design

I materiali dell'esplorazione del 2026-11-04 sono conservati in [designs/](../designs/): sorgenti FigCraft, `build-ids.json`, script Python di disegno, galleria, rapporti, decisioni ed evidenze. Sono materiali di esplorazione, non un design approvato né una scelta di stack.

| Raccolta | Versioni | Contesto |
| --- | --- | --- |
| [ai-manager-app](../designs/ai-manager-app/) | [V1-claude](../designs/ai-manager-app/V1-claude/), [V1-chat](../designs/ai-manager-app/V1-chat/), [V2-agenti](../designs/ai-manager-app/V2-agenti/), [V3-delega](../designs/ai-manager-app/V3-delega/) | V1-claude è l'ultima esplorazione; V1-chat, V2-agenti e V3-delega sono lo storico. |
| [ai-manager-dashboard](../designs/ai-manager-dashboard/) | [A-torre](../designs/ai-manager-dashboard/A-torre/), [B-manager](../designs/ai-manager-dashboard/B-manager/), [C-catena](../designs/ai-manager-dashboard/C-catena/) | Lavoro storico sul cruscotto. |

I PNG esportati restano fuori da git, nell'archivio locale sul Mac (fuori dal repository, `design-20261104/`), nelle cartelle `ai-manager-app/exports/` e `ai-manager-dashboard/exports/`. Per consultare la galleria con i PNG, aprire `ai-manager-app/gallery.html` nell'archivio completo; la copia nel repository conserva i riferimenti relativi agli export esclusi.

## Decisioni

| Data | Chi | Decisione |
| --- | --- | --- |
| 2026-11-05 | owner | Marca Koala Manager e dominio `koalamanager.com`. |
| 2026-11-05 | owner | Due repository e due prodotti, Koala Gateway e Koala Manager, una marca. |
| 2026-11-05 | owner | Il nucleo si chiama Koala Gateway. |
| 2026-11-04 | designer | Decisioni lasciate all'owner: somiglianza con Claude Desktop se commerciale; chi approva gli invii esterni; dollari o euro nella firma del motore; preset visibile a tutti; memoria privata come dato personale. |
| 2026-11-05 | owner | Merge dell'impianto autorizzato («procedi»); PR #1 unita su `main`. |

## Mappa

- [README.md](../README.md): presentazione e punto di ingresso.
- [AGENTS.md](../AGENTS.md): istruzioni per gli agenti e processo di lavoro.
- [CLAUDE.md](../CLAUDE.md): importazione di `AGENTS.md`.
- [wiki/OVERVIEW.md](OVERVIEW.md): prodotto, stato, design e decisioni.
- [Decisioni](decisioni.md): le parole e le decisioni dell'owner, con la fonte, e le regole in vigore.
- [Scheda dell'impianto](compiti/2026-11-05-impianto.md): merge, revisione e residui del 2026-11-05.
- [Indice](indice.md): le cinque pagine fisse.
- [Come si prova](come-si-prova.md): Mac, server di prova e telefoni.
- Stato: che cosa è installato e che cosa manca. La pagina aggiornata sta nella wiki locale (Open Knowledge) e non è in git.
- [Koala nuovo](koala-nuovo.md): come è fatta la copia pulita.
- [designs/ai-manager-app/](../designs/ai-manager-app/): esplorazioni dell'app, rapporti, decisioni, evidenze, galleria e script di disegno.
- [designs/ai-manager-dashboard/](../designs/ai-manager-dashboard/): sorgenti e script del cruscotto storico.
- [.gitignore](../.gitignore): esclusioni per stato locale, ambiente, dipendenze, PNG esportati e metadati locali.
- [.okignore](../.okignore): inclusione di `wiki/STATO.md` nel contesto Orca.
- Configurazione Codex del workspace: il file `.codex/config.toml` è già su `main`. Si legge dal repository.
