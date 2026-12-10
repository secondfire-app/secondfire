# Koala Team nuovo · Rapporto della prova

## Per chi decide

La prova ha fatto parlare l’agente **Cedro** con un modello finto, su una copia pulita. In **Studio Acero** la titolare può collegare il modello. Ada e il suo agente lo usano grazie a due permessi nello stesso spazio. Un altro agente resta bloccato. L’ospite nello spazio **Sportello** non può leggere la concessione né usare il modello di **Ufficio**. Dal lavoro pianificato l’agente ha provato ad aprire un indirizzo vietato. Ha ricevuto un rifiuto prima che lo strumento partisse.

Sul web si apre la Guida come pagina a parte. Ho verificato la pagina e l’italiano in tema chiaro e scuro. Il collegamento e le concessioni del modello sono disponibili via API per questa prova. Il pannello di gestione e la voce Guida nelle app native fanno parte del lavoro rimanente.

La prova modifica **13 file dell’originale**, con **7 agganci nel codice** e 6 file di dipendenze o prova. I cataloghi sono quelli dell’originale. La testa ufficiale del 7 dicembre coincide ancora con la base. Il controllo dà zero conflitti con la base e la prima misura su un aggiornamento successivo resta da fare.

Ho rimesso lo stesso pilota su tre versioni di novembre e le ho fatte avanzare fino alla base attuale. Sono emersi **2, 4 e 8 file in conflitto**. In ogni giro uno era il lockfile delle dipendenze. Prima di simulare le unioni sono servite rispettivamente **7, 26 e 49 righe di adattamento**. Nei giri brevi del Koala di oggi si erano contati **26–70 conflitti**. La misura riguarda le funzioni del pilota. [Misura delle unioni](./misura.md)

**Stima aggiornata per arrivare al passaggio: 11–17 giri futuri.** Un giro consegna una parte provabile. Il pilota delimita i primi agganci, mentre chat, pratiche, permessi completi e parità delle app richiedono ancora verifiche proprie.

| Lavoro rimanente                                                                | Giri |
| ------------------------------------------------------------------------------- | ---: |
| Permessi per livelli, approvazioni, chiavi per altri programmi e uscite di dati |  2–3 |
| Chat, progetti, pratiche e squadre                                              |  2–3 |
| Memoria, ricerca, regole e scrittore                                            |  2–3 |
| Johnny e Officina                                                               |  1–2 |
| Collegamenti aziendali reali, consumi, selettori e dettatura                    |  1–2 |
| Marchio, Guida completa, app native e distribuzione                             |  1–2 |
| Prove d’insieme, prime unioni reali e passaggio                                 |    2 |

La decisione di passaggio resta subordinata all’inventario delle funzioni e alla verifica degli aggiornamenti reali. Lo schema è stato creato da un database vuoto. Il pilota usa solo dati inventati e un modello locale.

## Dettagli tecnici

- Base `1fda55a9216116284f9c21cdce7f574ab9d10f46`. Ramo `koala-nuovo/pilota`. Riferimento letto `f28c3ee2b`.
- I collegamenti e le concessioni sono scritti in una sola transazione da `POST /api/koala-pilot/model-grants`, usando la sessione e lo spazio autenticati dall’originale. I tre campi sono `modelId`, `personId` e `botId`. In questa prova il titolare registra uno dei nomi del fornitore locale configurato. La route originale per i collegamenti viene fermata prima di contattare un fornitore.
- La migrazione Koala deriva dalle barriere e dalle concessioni nominative del riferimento. Le tre tabelle nuove usano le righe originali di spazi, iscrizioni e agenti. Le politiche richiedono la titolarità per scrivere, limitano le letture e tengono fuori gli ospiti. Il motore richiede entrambe le concessioni usando il login applicativo. Il trasporto ricontrolla il permesso prima di ogni chiamata e ammette l’unico indirizzo locale configurato, senza seguire reindirizzamenti.
- La prova usa la coda in memoria e fa partire un lavoro dal gestore originale `routine.wakeup` e riproduce una richiesta `web_fetch` dal modello finto. La stessa barriera degli strumenti opera in chat e nei turni pianificati. Durante il pilota sono bloccati tutti gli strumenti dell’agente e i lavori di monitoraggio che consultano una fonte prima del turno. Il modello finto ha ricevuto il rifiuto nel successivo messaggio del turno.
- La Guida è un documento statico separato, inserito nel menu web con `RAKAZO_NAV_LINKS`. La pagina viene aperta in un riquadro senza accesso alla sessione. L’italiano web usa `VITE_DEFAULT_UI_LOCALE=it` e il catalogo originale. Il tema usa `RAKAZO_THEME`. Le politiche delle chat di pratica, l’instradamento completo delle uscite e le app native sono da collaudare nei gruppi successivi.
- Una futura ricerca nella memoria aziendale può usare il collegamento MCP diretto con autorizzazione. Il formato plugin dell’originale richiede un servizio HTTPS pubblico. Per eventuali traduzioni Koala dinamiche serve un meccanismo esplicito, perché l’originale non carica sovrascritture dei cataloghi per installazione.

## Comandi riproducibili

Usare Node 24, PostgreSQL locale con strumenti `initdb`, `pg_ctl` e `psql` e la porta libera scelta sotto. Tenere l’ambiente libero da chiavi e URL di altri ambienti. Questi comandi creano un’istanza locale usa e getta per il pilota. Ho usato Node 24.22.3 e PostgreSQL 16.15.

```sh
corepack pnpm install --frozen-lockfile
corepack pnpm db:generate

pilot_dir=$(mktemp -d /tmp/koala-pilota.XXXXXX)
pilot_port=$(python3 -c 'import socket; s=socket.socket(); s.bind(("127.0.0.1",0)); print(s.getsockname()[1])')
initdb -D "$pilot_dir/db" -U postgres -A trust --no-locale --encoding=UTF8
pg_ctl -D "$pilot_dir/db" -l "$pilot_dir/postgres.log" \
  -o "-h 127.0.0.1 -p $pilot_port -k $pilot_dir" -w start
psql "postgresql://postgres@127.0.0.1:$pilot_port/postgres" \
  -X -v ON_ERROR_STOP=1 \
  -c 'CREATE ROLE pilot_owner LOGIN CREATEROLE NOSUPERUSER NOBYPASSRLS' \
  -c 'CREATE DATABASE koala_pilot OWNER pilot_owner'

pilot_db_package="$pilot_dir/workspace/db"
mkdir -p "$pilot_db_package/prisma/migrations"
cp packages/db/package.json packages/db/prisma.config.ts "$pilot_db_package/"
cp packages/db/prisma/schema.prisma "$pilot_db_package/prisma/"
cp -R packages/db/prisma/migrations/. packages/koala-pilot/migrations/. "$pilot_db_package/prisma/migrations/"
ln -s "$PWD/packages/db/node_modules" "$pilot_db_package/node_modules"
export RAKAZO_DB_PACKAGE_DIR="$pilot_db_package"
export DATABASE_MIGRATION_URL="postgresql://pilot_owner@127.0.0.1:$pilot_port/koala_pilot"
export DATABASE_URL="postgresql://pilot_app:pilot-test@127.0.0.1:$pilot_port/koala_pilot"
corepack pnpm db:migrate

KOALA_PILOT_VERIFY=1 VERIFY_DATABASE=1 corepack pnpm exec vitest run \
  packages/koala-pilot/src \
  packages/testkit/src/product/koala-pilot.postgres.test.ts \
  apps/web/server/instance-theme.test.ts apps/web/src/lib/locale/ui-locale.test.ts \
  infra/updater/src/compose-env.test.ts
pg_ctl -D "$pilot_dir/db" -w stop
```

La prova Vitest avvia e spegne l’emulatore di modello su una porta libera. La gestione del modello è dietro `KOALA_PILOT=1`. Per la visione nel browser avviare API e web locali con questa variabile in entrambi. Nell’API usare `ANALYTICS_PROVIDER=none`, `RAKAZO_LIVE_MODEL_CATALOG=off`, `SANDBOX_PROVIDER=fake`, `RAKAZO_MODEL_PROVIDER_ALLOWLIST=local`, `RAKAZO_LOCAL_MODELS=cedro` e `RAKAZO_LOCAL_MODELS_URL` con un emulatore locale sotto `/v1`. Il modello predefinito usa `PI_DEFAULT_PROVIDER=local`, `PI_DEFAULT_MODEL=cedro` e `PI_DEFAULT_CREDENTIALS=host`. Per la voce di menu impostare `RAKAZO_NAV_LINKS='[{"id":"guida","label":"Guida","path":"/ext/koala-guida/"}]'`. Sul web impostare `VITE_DEFAULT_UI_LOCALE=it` e `RAKAZO_THEME="$PWD/apps/koala-pilot/theme.json"` dalla radice. Dopo l’accesso aprire `/app/x/guida`.

## Esiti

- Creazione combinata da zero riuscita con 386 migrazioni Prisma. Login di esecuzione membro di `rakazo_app`, senza privilegi di amministratore o di scavalcare le politiche.
- **49 prove mirate superate**, 31 del pilota, del tema e della lingua, più 18 dell’ambiente Compose. Incluse l’API del titolare, i rifiuti a non autorizzati, le scritture sulle righe, le chiamate modello e il lavoro pianificato.
- **310 controlli di progetto superati**. Lint senza errori, con 45 avvisi e 39 informazioni. Typecheck di API, adattatori, web e testkit riuscito.
- Chromium locale. lingua della pagina `it`, colori di sfondo del tema applicati, Guida caricata dopo l’accesso in entrambi gli aspetti. L’ispezione visuale ha portato a togliere il secondo titolo visibile della Guida.
- La sola esecuzione integrale di `corepack pnpm test --maxWorkers=4` ha contato 35.774 prove superate, 1.998 saltate e 43 fallite. Quattro fallimenti in `infra/updater/src/compose-env.test.ts` venivano dal primo aggancio alle migrazioni. Ho tolto quell’aggancio e riprovato da database vuoto e con le prove Compose.
- Gli altri 39 fallimenti della serie integrale coinvolgono file dell’originale. Sono 37 in `packages/testkit/src/infra/backup-scripts.test.ts`, uno in `packages/testkit/src/infra/compose-installer-smoke.test.ts` e uno in `infra/updater/src/compose-service.test.ts`. I log mostrano problemi con Bash 3.2 e l’assenza di `flock` e `dpkg` su questo Mac. La serie integrale non è stata rilanciata dopo la correzione.
