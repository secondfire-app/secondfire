# Memoria e modelli Koala — fase 1

Base del ramo al 19 novembre 2026: `978e305f3`. Tutte le prove descritte usano credenziali e dati inventati.

## A. Ruolo PostgreSQL all’avvio

API e worker verificano il ruolo prima di mettersi in ascolto o prendere lavori. Il controllo esamina sia il login iniziale sia il ruolo corrente. Rifiuta superuser, BYPASSRLS, proprietari diretti o per eredità di tabelle negli schemi applicativi e il login delle migrazioni. Per identificare quest’ultimo usa il nome nella configurazione, quando disponibile, e il proprietario del registro Prisma nel database. L’errore in italiano indica come configurare i due ruoli. Una volta superato il controllo, entrambi i servizi verificano la copertura delle barriere di accesso e chat.

| File | Modifica |
| --- | --- |
| `packages/db/src/database/database-access.ts` | Controllo condiviso sui ruoli, sul registro delle migrazioni e sui proprietari delle tabelle. |
| `apps/api/src/app.ts`, `apps/worker/src/index.ts` | Il rifiuto interrompe l’avvio e chiude il pool aperto dal servizio. |
| `packages/db/src/database/database-access.test.ts`, `packages/db/src/koala-runtime-login.postgres.test.ts` | Prove sui quattro motivi di rifiuto e sul login ristretto. |
| `docs/self-host-configuration.md`, `docs/self-host-upgrading.md` | Istruzioni per installazioni nuove e per quelle che in passato avevano abilitato BYPASSRLS. |

La compilazione dell’intero spazio supera 24 attività su 24. Biome accetta i cinque file TypeScript. Le prove unitarie superano 21 casi su 21. PostgreSQL 18 supera 6 casi su 6, compresa la copertura di una nuova tabella. Con gli entry point reali, API e worker raggiungono rispettivamente `api listening` e `worker ready` col membro ristretto di `rakazo_app`. Entrambi escono con codice 1 e indicazioni in italiano usando il migratore.

`verifica-db.sh` passa già `DATABASE_URL` con il login ristretto alla serie larga e alle prove Koala. Il preparatore usa separatamente il proprietario per le migrazioni e le tabelle di prova. Registri ripetibili nella cartella dell’incarico: `blocco-a-check.log`, `blocco-a-unit.log`, `blocco-a-ruoli/`, `verifica-login.sh`, `smoke-login.py`. Nel primo tentativo la prova unitaria con il modulo PostgreSQL simulato è stata eseguita insieme al preparatore per database reale, che precarica il modulo. Rieseguita nel suo ambiente unitario ordinario, supera tutti i casi.

## B. Modello richiesto e riserve esplicite

La preferenza personale della chat, una scelta fissata sul turno, il modello dell’agente e il modello principale mantengono la propria identità anche quando la connessione manca. Aprire il menu conserva la scelta. Solo la persona può cancellarla. Il modello predefinito dell’installazione si applica quando manca una scelta. Anche il giudice delle chat conserva il modello richiesto. Il runtime Pi rifiuta il segnaposto del simulatore. Le riserve abilitate dalla persona o dal gestore restano ordinate come in configurazione.

Con un modello inutilizzabile il turno registra il motivo e scrive in chat modello richiesto, motivo e alternative. Una riserva esplicita viene registrata sul turno e segnalata nella risposta. Il salvataggio del turno conserva la segnalazione anche durante una pausa. La scelta del modello per le immagini e per «Correggi e ricorda» segue lo stesso esito della chat.

| Percorsi | Verifica |
| --- | --- |
| `packages/adapters/src/koala-chat-model.ts`, `koala-check-model.ts`, `models/model-roles.ts`, `messaging/team-chat/team-chat-judge.ts` | Preferenze mancanti, credenziali ritirate, catalogo indisponibile, giudice e modelli finanziati. |
| `packages/adapters/src/runs/assembly/`, `runs/turn/`, `runs/lifecycle/`, `runtime/pi/pi-runtime-models.ts` | Scelta e riserva all’avvio e durante una risposta, scadenza dell’abbonamento, errore mostrato in chat e salvataggio della risposta. |
| `packages/adapters/src/model-provider-policy.ts`, `runtime/pi/models/pi-models.ts`, `.env.example`, `infra/compose/docker-compose*.yml` | Le alternative provengono dal catalogo incorporato. `KOALA_MODEL_IDS` può restringerle a ID esatti. Le aggiunte remote e gli ID inseriti soltanto nell’ambiente restano esclusi dall’elenco. |
| `apps/api/src/koala-image-model-choice.ts`, `threads/thread-image-admission.ts`, `routes/koala-chat-model.ts`, `apps/web/src/pages/shell/koala-composer-model.tsx`, cataloghi italiano e inglese | Lettura delle immagini, scelta esplicita nel menu, testo mostrato per un modello ritirato. |

Compilazione dell’intero spazio: 24 attività superate su 24. Le 446 prove mirate in 18 file coprono anche un’esecuzione reale del codice di selezione con trasporto simulato: la risposta contiene sia la riserva configurata sia il modello richiesto. Esiti ripetibili in `blocco-b-check3.log` e `blocco-b-finale.json` nella cartella dell’incarico.

Con le tre coppie OAuth della copia owner e `KOALA_MODEL_IDS` vuota il catalogo del fork contiene 8 voci OpenAI Codex, 17 Anthropic e 4 xAI. La prova verifica esplicitamente `openai-codex/gpt-6-astra` e `anthropic/claude-opus-5`, identificati nella wiki nella verifica del 16 novembre. Questi due riscontri storici non confermano l’elenco completo degli ID effettivamente in uso il 19 novembre.

## Lavoro aperto

Restano i blocchi C–F, l’inventario dei destinatari, il riscontro sull’elenco attuale dei modelli dell’owner e le verifiche complete della fase.
