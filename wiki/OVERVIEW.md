---
title: "Workspace — Koala Manager"
description: "Prodotto, rapporto con Koala Gateway, stato iniziale, archivio di design e decisioni del workspace."
tags: [wiki, workspace, overview]
---

# Koala Manager

## Cosa è

Koala Manager è l'app per PMI con un manager AI e agenti per area: legale e solleciti di pagamento, cervello aziendale, approvazioni e attività pianificate. La marca è stata scelta dall'owner il 2026-11-05; il dominio è `koalamanager.com`.

## Rapporto con Koala Gateway

Koala Manager usa Koala Gateway come servizio HTTP OpenAI-compatibile. Il gateway copre i dati personali, spezza la richiesta per livello e compra inferenza a sconto, con OpenRouter come fornitore di riserva.

Il nucleo vive nel repository [donald-labs/koala-gateway](https://github.com/donald-labs/koala-gateway). Il Manager non tocca le chiavi dei venditori né i dati coperti e non vede mai la mappa di copertura: queste responsabilità restano nel gateway. Koala Gateway e Koala Manager sono due prodotti in due repository, sotto una marca.

## Stato attuale

Al 2026-11-05 l'esplorazione grafica del 4 novembre è conclusa. Non esiste codice applicativo; lo stack è da decidere e il documento di design deve essere approvato dall'owner prima di scegliere lo stack.

## Design

I materiali dell'esplorazione del 2026-11-04 sono conservati in [designs/](../designs/): sorgenti FigCraft, `build-ids.json`, script Python di disegno, galleria, rapporti, decisioni ed evidenze. Sono materiali di esplorazione, non un design approvato né una scelta di stack.

| Raccolta | Versioni | Contesto |
| --- | --- | --- |
| [ai-manager-app](../designs/ai-manager-app/) | [V1-claude](../designs/ai-manager-app/V1-claude/), [V1-chat](../designs/ai-manager-app/V1-chat/), [V2-agenti](../designs/ai-manager-app/V2-agenti/), [V3-delega](../designs/ai-manager-app/V3-delega/) | V1-claude è l'ultima esplorazione; V1-chat, V2-agenti e V3-delega sono lo storico. |
| [ai-manager-dashboard](../designs/ai-manager-dashboard/) | [A-torre](../designs/ai-manager-dashboard/A-torre/), [B-manager](../designs/ai-manager-dashboard/B-manager/), [C-catena](../designs/ai-manager-dashboard/C-catena/) | Lavoro storico sul cruscotto. |

I PNG esportati restano fuori da git, nell'archivio `/Users/matteolavoro/orca/artifacts/koala-manager/design-20261104/`, nelle cartelle `ai-manager-app/exports/` e `ai-manager-dashboard/exports/`. Per consultare la galleria con i PNG, aprire `ai-manager-app/gallery.html` nell'archivio completo; la copia nel repository conserva i riferimenti relativi agli export esclusi.

## Decisioni

| Data | Chi | Decisione |
| --- | --- | --- |
| 2026-11-05 | owner | Marca Koala Manager e dominio `koalamanager.com`. |
| 2026-11-05 | owner | Due repository e due prodotti, Koala Gateway e Koala Manager, una marca. |
| 2026-11-05 | owner | Il nucleo si chiama Koala Gateway. |
| 2026-11-04 | designer | Decisioni lasciate all'owner: somiglianza con Claude Desktop se commerciale; chi approva gli invii esterni; dollari o euro nella firma del motore; preset visibile a tutti; memoria privata come dato personale. |

## Mappa

- [README.md](../README.md): presentazione e punto di ingresso.
- [AGENTS.md](../AGENTS.md): istruzioni per gli agenti e rimando al processo del director.
- [CLAUDE.md](../CLAUDE.md): importazione di `AGENTS.md`.
- [wiki/OVERVIEW.md](OVERVIEW.md): prodotto, stato, design e decisioni.
- `wiki/STATO.md`, se presente: stato locale, escluso da git.
- [designs/ai-manager-app/](../designs/ai-manager-app/): esplorazioni dell'app, rapporti, decisioni, evidenze, galleria e script di disegno.
- [designs/ai-manager-dashboard/](../designs/ai-manager-dashboard/): sorgenti e script del cruscotto storico.
- [.gitignore](../.gitignore): esclusioni per stato locale, ambiente, dipendenze, PNG esportati e metadati locali.
- [.okignore](../.okignore): inclusione di `wiki/STATO.md` nel contesto Orca.
- [.codex/config.toml](../.codex/config.toml): configurazione Codex del workspace già presente su `main`.
