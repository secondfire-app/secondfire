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

## Lavoro aperto

Restano i blocchi B–F, l’inventario dei destinatari e le verifiche complete della fase.
