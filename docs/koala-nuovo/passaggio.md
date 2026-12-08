# Passaggio a Koala Team

## Prima di installare

1. Attendere il via libera dell’owner per l’host e la finestra di prova. Il bot Server installa il candidato con dati inventati e con un progetto Compose, un database, volumi, indirizzo e credenziali dedicati. Usare [le funzioni da conservare](./funzioni.md) come lista di accettazione.
2. Scegliere il commit Koala e annotarlo insieme a digest delle immagini, versione di Docker Compose, major di PostgreSQL e spazio libero. Partire da un checkout pulito. Servono Docker Engine con modalità bridge `isolated`, BuildKit, Compose con supporto per `!reset` e `!override`, Node, PostgreSQL 18 nel container e Caddy per il traffico HTTPS. Controllare spazio sul filesystem di Docker e su quello dei backup. La prova sul Mac ha richiesto almeno 15 GB liberi prima di ogni build.
3. Inventariare separatamente il Koala oggi in servizio. Registrare progetto Compose, immagini, volumi, database, spazio file, chiavi di cifratura, indirizzo, proxy, DNS, lavori pianificati, webhook e integrazioni. Salvare un backup verificato. Il percorso qui descritto crea un database nuovo. Per eventuali dati del vecchio Koala occorrono una decisione sulla conservazione, un trasferimento dedicato e una prova di quello stesso trasferimento su dati inventati.

## Installazione

1. Preparare un file d’ambiente dedicato all’installazione con permessi `0600`, fuori dal checkout pubblico. Partire dal [preset](../../apps/koala-pilot/deployment.sh). Impostare nome immagine sotto il controllo dell’owner, tag uguale al commit, dominio, `WEB_ORIGIN`, `BETTER_AUTH_URL`, segreti di sessione e del proxy, chiavi di cifratura e password PostgreSQL distinte per migrazioni e login applicativo. Lasciare chiuse le registrazioni e spente le integrazioni. Usare un modello di prova raggiungibile solo nel loopback del processo. Indicare `RAKAZO_MODEL_PROVIDER_ALLOWLIST=local`, `RAKAZO_LOCAL_MODELS` e `RAKAZO_LOCAL_MODELS_URL=http://127.0.0.1:<porta>/v1`. Serve un processo all’ascolto nello spazio di rete di ciascun container che esegue turni, API e worker. Per un provider vero il Gateway e il suo collegamento locale vanno installati e collaudati prima di abilitare il modello. Tenere spenti gli agenti ospitati, la messaggistica, i computer, la telemetria, i pagamenti e la posta fino alle decisioni dell’owner.
2. Dalla radice del commit, costruire l’immagine Koala in locale. Il generatore usa gli stadi di produzione Rakazo, aggiunge i manifest Koala, include le sue migrazioni e carica il preset durante la build del web.

   ```sh
   set -o pipefail
   df -h .
   revision=$(git rev-parse HEAD)
   node apps/koala-pilot/server-dockerfile.mjs |
     docker buildx build --load --file - --build-arg "GIT_SHA=$revision" \
       --tag "koala/app:$revision" .
   ```

3. Impostare `RAKAZO_IMAGE=koala/app` e `RAKAZO_IMAGE_TAG` al commit nel file d’ambiente. Prendere le immagini pubbliche di base dai riferimenti fissati nel Compose, poi avviare solo PostgreSQL, migrazioni, API, worker, web e Caddy. Prima dell’avvio eseguire `config --images` e controllare che tutti i servizi Koala puntino al tag locale. I profili facoltativi per aggiornamenti automatici, ingress e backup continuo richiedono scelte proprie.

   ```sh
   koala() {
     docker compose --project-name koala-team --env-file "$KOALA_ENV_FILE" \
       -f infra/compose/docker-compose.prod.yml \
       -f apps/koala-pilot/docker-compose.pilot.yml "$@"
   }
   koala config --images
   koala pull postgres caddy
   koala up -d --no-build --pull never --wait postgres migrate api worker web caddy
   koala logs migrate
   ```

4. Verificare che il login applicativo sia membro di `rakazo_app`, con `rolsuper=false` e `rolbypassrls=false`. Creare il primo titolare con il comando di installazione, passando indirizzo e password via variabili d’ambiente una tantum. Rimuoverle al termine. Usare il percorso dell’immagine di produzione e il ruolo applicativo.

   ```sh
   koala run --rm --no-deps -e OWNER_EMAIL -e OWNER_PASSWORD api \
     node dist/cli/bootstrap-owner.js
   ```

5. Aprire il web dal dominio dedicato. Creare un’azienda di prova e controllare accesso chiuso senza invito, ruoli, pratica condivisa con un esterno, isolamento dei documenti riservati, memoria nello spazio giusto e modello concesso alla persona e all’agente. Controllare `/internal/health` dall’API, egress e DNS di API e worker, e le destinazioni ammesse dal Gateway. Verificare il proxy HTTPS con il dominio scelto. Ripetere su desktop firmato e sui telefoni prima di aprire il servizio.

## Chiusura delle uscite sul progetto già installato

1. Il bot Server verifica la versione di Docker e Compose e conserva il checkout, il tag e la configurazione correnti per il ritorno. Il [preset Koala](../../apps/koala-pilot/docker-compose.pilot.yml) richiede Compose con `!override` e Docker Engine con modalità bridge `isolated`. Verificare il supporto su un progetto separato con dati inventati. [Modalità bridge Docker](https://docs.docker.com/engine/network/port-publishing/#gateway-modes)
2. Con il checkout candidato, eseguire `koala config --quiet`, `koala config --images` e controllare le reti nel risultato di `koala config` senza archiviare l’output con le credenziali. API e worker devono avere solo reti interne, senza porte pubblicate. PostgreSQL resta su `data`, il web su `app` e Caddy su `app` ed `edge`. Le reti `app`, `control` e `data` devono essere `internal: true`, con modalità IPv4 `isolated` e senza IPv6 abilitato. Lasciare profili aggiuntivi, proxy di uscita e integrazioni disabilitati.
3. Nella finestra concordata, chiudere l’ingresso e aspettare la fine dei lavori. Usando nome progetto e file della versione attuale, eseguire `koala down` **senza `--volumes`**. Questo rimuove i contenitori e i bridge precedenti. Serve ricreare i bridge per cambiarne la modalità. Conservare i volumi PostgreSQL, applicazione e Caddy, e verificare che il progetto candidato faccia riferimento agli stessi volumi dedicati.
4. Usare il checkout e l’immagine candidati e avviare `koala up -d --no-build --pull never --wait postgres migrate api worker web caddy`. Avviare il modello di prova su `127.0.0.1` nello spazio di rete di ciascuna API e worker. Eseguire il controllo da ogni replica. Il controllo verifica che PostgreSQL e il modello rispondano in TCP, che il DNS interno risolva PostgreSQL e che il DNS pubblico e le connessioni dirette IPv4 e IPv6 siano bloccati.

   ```sh
   for service in api worker; do
     for container in $(koala ps -q "$service"); do
       docker exec -i "$container" node --input-type=module - < apps/koala-pilot/check-egress.mjs || exit 1
     done
   done
   ```

5. Attraverso Caddy verificare HTTPS, la prima pagina di accesso in una sessione anonima e lo scenario ridotto con dati inventati. Provare una chiamata al modello locale e il blocco di un documento Riservato. Se la prova fallisce, tenere chiuso l’ingresso, eseguire `koala down` con la configurazione candidata e ricreare le reti e i contenitori con la configurazione precedente e i volumi già esistenti. Se il candidato ha migrato il database, seguire anche la procedura di ritorno qui sotto.

Oggi il modello resta sul loopback dei contenitori. Quando il Gateway verrà abilitato, mantenere API e worker sui bridge interni e collegare il loro endpoint locale soltanto al Gateway con un relay dedicato. Il Gateway sarà l’unico processo del percorso modello con uscita esterna. Limitare le sue destinazioni di rete alle origini HTTPS approvate, compresi risolutori e porte necessari. Verificare autenticazione, destinazioni consentite e rifiuto di ogni altra destinazione prima di abilitarlo. Caddy conserva l’uscita separata per il suo lavoro TLS.

## Aggiornamento e ritorno

1. Con il servizio ancora in esercizio, costruire e registrare il tag successivo. Tenere il tag corrente e una copia della configurazione. Prima di migrare, chiudere il traffico e fermare API e worker dopo aver fatto terminare i lavori in corso.
2. Fare il dump con il ruolo di migrazione. Conservare password e ruoli PostgreSQL, chiavi di cifratura, dati del volume applicativo ed eventuale archivio oggetti insieme al riferimento del dump. Ripristinare in un database vuoto e separato. Verificare accesso, conteggio migrazioni, contenuti e allegati. Conservare il database corrente intatto fino al termine della prova.

   ```sh
   koala exec -T postgres pg_dump -U "$MIGRATION_USER" -d "$SOURCE_DB" -Fc > "$BACKUP_FILE"
   koala exec -T postgres createdb -U "$MIGRATION_USER" -T template0 "$RESTORE_DB"
   koala exec -T postgres pg_restore -U "$MIGRATION_USER" -d "$RESTORE_DB" --exit-on-error < "$BACKUP_FILE"
   ```

3. Impostare `POSTGRES_DB` al database ripristinato e `RAKAZO_IMAGE_TAG` al nuovo tag. Con PostgreSQL già avviato, applicare le migrazioni sulla copia e avviare i servizi candidati. Ripetere lo scenario di accettazione. Annotare tempi, schema e digest. Aprire gli accessi solo con esito positivo.

   ```sh
   koala up --no-deps --no-build --pull never --exit-code-from migrate migrate
   koala up -d --no-deps --no-build --pull never --wait api worker web caddy
   ```

4. Se l’aggiornamento fallisce, chiudere le scritture, fermare il candidato e riportare tag, database, dati applicativi e chiavi alla coppia verificata precedente. Se serve, restaurare in un database vuoto dallo stesso backup. Se persone hanno già scritto sul nuovo ambiente, salvare prima lo stato nuovo e far decidere all’owner come recuperare quelle scritture. Per tornare al Koala di oggi, riattivare il suo deployment e riportare proxy o DNS al suo indirizzo. Riprovare accesso e lettura prima di riaprire.

## Dopo il passaggio

Dopo l’accettazione, spegnere API, web, worker e attività pianificate del Koala di oggi. Disattivare i suoi webhook, inoltri, rinnovi e credenziali riservate alla vecchia installazione. Spostare o togliere dal proxy i vecchi ingressi e ritirare i pacchetti client precedenti quando gli utenti hanno il sostituto. Conservare database, file, backup, configurazione, chiavi e immagini per il periodo di ritorno deciso dall’owner. Alla scadenza, con sua autorizzazione, rimuovere soltanto le risorse inventariate del vecchio progetto.

## Decisioni dell’owner

- Dominio definitivo, accesso al DNS, TLS e finestra per riportare il traffico indietro.
- Team Apple, certificato Developer ID, firma, notarizzazione e verifica Gatekeeper su un Mac pulito.
- Fornitori veri, account, costi e tipi di dati ammessi. Autorizzazione separata per ogni collegamento ed eventuale prova del Gateway.
- Prova sui suoi iPhone e Android con accesso, ruoli, pratiche, Memoria e Aspetto.
- Giorno del passaggio, conservazione dei dati del Koala di oggi, trasferimento eventualmente richiesto e durata della finestra di ritorno.
