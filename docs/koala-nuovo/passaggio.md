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

## Accendere le funzioni dell’originale

Il preset parte con le reti di API e worker isolate. Per ogni servizio esterno configura anche una via di uscita limitata alle destinazioni deliberate. Applica le impostazioni alla singola installazione e passa a ogni processo solo quelle che usa. Una modifica alle reti richiede di ricreare i bridge. Le credenziali restano fuori dal checkout. [Configurazione Rakazo](../self-host-configuration.md)

| Funzione | Impostazione e collegamento | Dati e costi da valutare |
| --- | --- | --- |
| Modelli personali, cataloghi, OAuth, chiavi e riserve | Aggiungere i provider scelti a `RAKAZO_MODEL_PROVIDER_ALLOWLIST`. Per il catalogo live togliere `RAKAZO_LIVE_MODEL_CATALOG=off`. Collegare il proprio account o la chiave da **Modelli** e scegliere le riserve nelle impostazioni. Il titolare governa l’uso in **Modelli aziendali**, acceso di serie. | Credenziali, richieste e allegati ammessi. Abbonamenti e consumo. |
| Modello di installazione e modelli aziendali | Per il modello di installazione usare `PI_DEFAULT_PROVIDER`, `PI_DEFAULT_MODEL` e la credenziale prevista. Per le concessioni Koala configurare il Gateway locale con `KOALA_GATEWAY_MODELS`, `RAKAZO_LOCAL_MODELS_URL` e `RAKAZO_LOCAL_MODELS_API_KEY`. | Richieste ammesse, token e tempo di esecuzione. |
| Computer di spazio, bot e membro | Scegliere `SANDBOX_PROVIDER` e fornire immagini, risorse e accessi del provider. Per la chat privata attivare il computer nelle impostazioni del bot. | File e sessioni del computer, ore di calcolo e spazio. |
| Agenti di codice ospitati | Impostare `CLOUD_AGENT_PROVIDER` e relativo accesso oppure autorizzare il collegamento MCP dell’agente nelle integrazioni. | Istruzioni, repository autorizzati e tempo di esecuzione. |
| Messaggistica e giudice dei gruppi | Impostare `MESSAGING_ENABLED=true`, configurare il trasporto dell’app scelta e collegarlo al bot secondo le istruzioni Rakazo. `TEAM_CHAT_JUDGE_PROVIDER` e `TEAM_CHAT_JUDGE_MODEL` sono facoltativi per scegliere un giudice diverso. Lasciare `MESSAGING_OPEN_SIGNUP=false` per conservare gli inviti. | Messaggi, identificativi, costi del trasporto e del giudice. |
| Posta, reset, notifiche e posta dei bot | Impostare `EMAIL_PROVIDER` con credenziali o `SMTP_URL`. Per i bot configurare `BOT_EMAIL_SMTP_URL` e `INBOUND_EMAIL_DOMAIN` con il segreto di ingresso. Le route di marketing si abilitano con `MARKETING_EMAIL_ROUTES_ENABLED=true`. | Mittenti, destinatari, contenuto, consegna e costo del relay. |
| Accesso bot da programmi, MCP in ingresso e autorizzazione OAuth MCP | Impostare `BOT_ACCESS_ENABLED=true`. Usare HTTPS con le origini `WEB_ORIGIN` e `BETTER_AUTH_URL` compatibili con OAuth. Generare le chiavi generiche dalle impostazioni. | Dati dei bot accessibili alle autorizzazioni concesse. |
| App, connettori, plugin, MCP uscente | Usare **Connetti app** e registrare il collegamento scelto. Per MCP locale, `MCP_STDIO_ENABLED=true` con `MCP_STDIO_ALLOWED_COMMANDS` limita i comandi ammessi. L’OAuth del servizio uscente si configura nel collegamento o con `MCP_OAUTH_DEFAULT_CLIENTS`. | Credenziali, argomenti e risultati ammessi, licenze API. |
| Ricerca Web e routine che sorvegliano fonti | Deliberare l’uscita Web. Con `WEB_PROVIDER` vuoto si usa la ricerca HTTP senza chiave, che nel preset resta senza accesso a Internet. Per scegliere un altro fornitore impostare `WEB_PROVIDER` e, se serve, `WEB_SEARCH_API_KEY`. Configurare **Routine** con il trigger e la fonte prescelti. | Query, URL, frequenza di esecuzione e costo del fornitore. |
| Memoria esterna | Aggiungere il provider e le credenziali nelle impostazioni dello spazio e aprire l’uscita solo verso il servizio scelto. | Estratti, query, metadati e spazio di indicizzazione. |
| Voce, trascrizione, telefonate | Collegare il fornitore da **Voce** o configurare `DEPLOYMENT_VOICE`. Per il riassunto, scegliere un modello e impostare `VOICE_SUMMARY_MIN_CHARS` con un runtime diverso da `scripted`. Il preset abilita il microfono web e la cornetta con `PHONE_CALLS_ENABLED=true`. Su web e desktop, senza una voce pronta, la cornetta apre **Voce** e il browser può leggere manualmente le risposte nella lingua dell’app. Nei fili Riservati o di livello ignoto, la dettatura del compositore e delle chiamate al bot e la lettura del browser usano solo il dispositivo. La dettatura ricontrolla il livello a ogni apertura del microfono. Le telefonate richiedono anche `TELEPHONY_PROVIDER` e le relative credenziali. Il pilota rifiuta i fili con allegati Riservati prima della sintesi, del riassunto, della trascrizione (anche delle note vocali in ingresso) e dell’apertura della sessione vocale di una telefonata. Con il pilota acceso, l’anteprima usa un campione del server in italiano o in inglese. A pilota spento il campione resta quello tradotto dal client. Vedi il [passo 14.5](./guida-prova.md#14--labs-integrazioni-e-abbonamenti-personali) per la prova. | Voce, testo, numeri, canoni e minuti. |
| Riunioni, calendario e domande sui verbali | Impostare `MEETING_PROVIDER` con le relative credenziali. Scegliere il calendario (`MEETING_CALENDAR_CLIENT_ID` e segreti) e un modello ammesso per le domande. Il pilota blocca le domande al modello sui verbali condivisi e classificati Riservati. | Partecipanti, audio, verbali, accesso al calendario e minuti. |
| Immagini, video e avatar con modello | Impostare `MEDIA_GENERATION_PROVIDER` e le sue credenziali, oppure autorizzare un collegamento personale con capacità media e sceglierlo in **Modelli**. | Prompt e file ammessi, crediti e costo per generazione. |
| Pagamenti, credito, riconciliazione e affiliazione | Configurare Stripe (`STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET`), abilitare l’acquisto di credito nelle impostazioni di installazione e configurare le offerte e credenziali previste. `DUB_API_KEY` configura l’affiliazione. | Importi, identificativi di fatturazione, tariffe del provider. |
| Analitica e telemetria | Scegliere `ANALYTICS_PROVIDER` e configurare il raccoglitore ammesso. Configurare Sentry o OTLP separatamente. | Eventi, costi di raccolta e conservazione. |
| SSO, SCIM, passkey, push | Configurare l’identità con `OIDC_CLIENT_ID` e le relative impostazioni, la directory nelle impostazioni di amministrazione e i client firmati per passkey e notifiche. | Identità, gruppi, token push e gestione dispositivi. |
| Stack desktop, ingress, backup, aggiornamenti | Fornire immagini e template in `KOALA_DESKTOP_STACK_DIR` per lo stack Docker locale. Usare l’origine e il feed della propria distribuzione. Per lo stack nativo fornire `RAKAZO_SERVER_BUNDLE` e `RAKAZO_COMPUTER_IMAGE`. Per gli aggiornamenti Electron impostare `KOALA_DESKTOP_UPDATE_URL`. Su telefono si può configurare il link di distribuzione `EXPO_PUBLIC_KOALA_UPDATE_URL` e il link di assistenza `EXPO_PUBLIC_KOALA_SUPPORT_URL`. Attivare i profili Compose dell’originale per ingress, backup e aggiornamenti quando servono. | Risorse host, trasferimento delle copie e costi di distribuzione. |

## Limiti noti

- I lavori ausiliari per riassunti vocali, audio e domande delle riunioni e revisioni delle pagine usano il risolutore originale `resolveRunModel`. La concessione aziendale Koala da sola non configura il modello per questi lavori. Restano valide le connessioni personali ammesse e il modello di installazione configurato. Senza un modello adatto, la lettura vocale usa l’intera risposta. Per portare le concessioni in questi percorsi occorre verificare la precedenza delle connessioni, i vincoli di spazio e l’addebito, anche per le revisioni senza agente.
- Exact e l’estensione Apple Watch sono fuori dal passaggio. Il pilota rifiuta le richieste vocali dei client che non inviano il filo. La voce e la dettatura gestite dal sistema operativo restano disponibili dove supportate.
- La classificazione viene verificata prima di aprire o riconnettere la voce di una telefonata. Se un allegato diventa Riservato durante la chiamata, la connessione già aperta prosegue e può ancora trasmettere una frase digitata a mano nella scheda della chiamata.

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
