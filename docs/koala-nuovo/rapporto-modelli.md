# Modelli aziendali nel pilota Koala

## Per chi decide

- Ada vede **Cedro Studio**, il modello che l’azienda ha concesso a lei e al suo agente. Prima della concessione, scegliere **Olmo Studio** viene rifiutato. Lia, amministratrice, concede Olmo. Ada lo sceglie in chat e alza lo sforzo. Olmo riceve anche una figura di prova. Il catalogo restituisce gli stessi nomi a web, Electron ed Expo.
- Cedro passa dal Gateway sul collegamento aziendale ad abbonamento simulato. Cedro risponde 503 e il turno passa a Olmo, la riserva autorizzata a consumo simulato. Il registro applicativo distingue le due risposte. Olmo registra 31 token in ingresso e 7 in uscita. Il Gateway rifiuta Abete senza contattare un fornitore.
- Elena, invitata nella pratica Acero, lavora con il modello scelto dallo studio. I consumi restano a carico dello studio. Dopo la revoca dell’invito Elena perde l’accesso. Un vincolo sulla squadra impedisce di assegnare alla pratica un agente esterno. Il database respinge anche le concessioni che mescolano due spazi.
- Voce, telefonate, riunioni e generazione di immagini e video sono sospese nel pilota. La dettatura e la lettura ad alta voce mostrano un rifiuto. Un vocale ricevuto in chat resta un allegato senza trascrizione. La figura allegata in chat può essere letta dal modello concesso. Il fornitore locale di prova ha contato zero richieste dai percorsi bloccati.
- Quando Johnny risponde a un caso nella chat diretta, parte un turno con un modello concesso alla proprietaria dell’agente. La prova reinvia la risposta e trova un solo turno. Quando manca un modello concesso, il messaggio resta in chat. L’avviso «Johnny può leggere questa chat per la revisione sperimentale.» usa lo stato già letto dal web e si aggiorna quando cambia l’interruttore.
- Il pilota modifica **62 file dell’originale**. I trapianti storici della versione corretta producono **17, 26 e 38** percorsi in conflitto, rispetto a **10, 12 e 23** negli alberi di Johnny. Il registro degli agganci e la misura riportano i percorsi effettivi. [Agganci](./agganci.md) · [Misura](./misura.md)

I fornitori di prova, il Gateway, la regia e PostgreSQL erano locali. Persone, chiavi e contenuti sono inventati. Spesa zero. Restano da collaudare il login OAuth e il rinnovo aziendale reali, il collegamento dei fornitori nelle schermate di amministrazione, il selettore nei gruppi e l’interfaccia su dispositivi nativi e desktop.

## Dettagli tecnici

### Catalogo, concessioni e pagamento

Il pilota riusa le concessioni esistenti di persona e agente. La route di amministrazione `POST /api/koala-pilot/model-grants` abilita un modello configurato nello spazio e richiede un titolare o un amministratore ammesso dai permessi dello spazio. Gli utenti ordinari, gli ospiti e le credenziali personali seguono i rifiuti già introdotti. `GET /api/koala-pilot/models?botId=…` permette di leggere le concessioni effettive per un agente. Il catalogo comune `models/list` filtra per persona e presenta il nome aziendale. Il server rende disponibile il selettore originale nelle chat dirette, sui tre client. Il salvataggio valida insieme modello, sforzo e concessione. La scelta vale per l’agente della chat diretta.

Nella pratica il consulente usa il collegamento scelto dallo studio ospitante. Il turno ricontrolla assegnazione, concessioni e accesso prima di inviare dati. I token vanno nella contabilità esistente con `billing: organization` e l’attribuzione del pagante della pratica. Il turno diretto registra il consumo aziendale e il registro distingue lo scopo «risposta a Johnny».

### Gateway e funzioni sospese

Il processo Gateway del pilota si avvia con `corepack pnpm exec tsx packages/koala-pilot/src/models/gateway-server.ts`. Riceve le richieste OpenAI-compatible da `RAKAZO_LOCAL_MODELS_URL`, su `127.0.0.1` con porta esplicita e percorso `/v1`. Usa il token `RAKAZO_LOCAL_MODELS_API_KEY` per autenticare l’API. Il Gateway applica `RAKAZO_MODEL_PROVIDER_ALLOWLIST` alla destinazione effettiva oltre al controllo del trasporto `local` nell’app.

`KOALA_GATEWAY_MODELS` indica per alias il nome da mostrare, fornitore, metodo `subscription` o `consumption`, endpoint locale, modello effettivo, token eventuale e alias di riserva. Solo il Gateway inoltra il token al servizio. Il pilota usa le impostazioni originali `RAKAZO_LOCAL_MODELS`, `RAKAZO_LOCAL_VISION_MODELS` e `RAKAZO_LOCAL_REASONING_MODELS`. La riserva deve essere configurata, ammessa e concessa per la stessa persona e lo stesso agente nel momento della chiamata. Il Gateway registra lo stato HTTP, l’alias ammesso, il fornitore e il metodo. Per richieste respinte prima della risoluzione dell’alias registra lo stato e un alias nullo. Il registro applicativo aggiunge livello, attore, scopo e pagante e scrive l’esito dopo la risposta HTTP. Un esito HTTP riuscito registra l’apertura del flusso di risposta. I registri omettono prompt, risposte e credenziali.

Il pilota blocca dettatura HTTP, riproduzione vocale, verifica e uso delle connessioni vocali, trascrizione dei vocali in ingresso, chiamate e riunioni. I client verificano lo stato prima di usare un riconoscitore o una voce del sistema. La dettatura resta sospesa finché il server può associare l’audio a un agente, alla concessione, al livello e al Gateway. Per la generazione media sono sospesi sia il fornitore dell’installazione sia i collegamenti personali, anche nella ripresa di un lavoro. La memoria usa la ricerca locale e può simulare sinonimi locali nei test. Il pilota sospende inoltre i servizi di agenti remoti, il riconoscimento delle loro capacità via MCP e le chiamate di sistema che usavano i risolutori di credenziali dell’originale.

Per continuità con il pilota precedente, una configurazione priva di `KOALA_GATEWAY_MODELS` mantiene l’emulatore diretto su `RAKAZO_LOCAL_MODELS_URL`. Il percorso collaudato con Cedro e Olmo attiva il Gateway. Il finto abbonamento usa un token di accesso inventato, mentre il finto consumo usa una chiave inventata. Credenziali, rollover e prezzi di fornitori esterni restano fuori dal collaudo.

### Johnny e barriere

La risposta al caso e il turno nativo vengono salvati nella stessa transazione. Si avvia dopo il commit con il meccanismo dell’API. Il proprietario dell’agente deve poter leggere la chat e avere la stessa concessione dell’agente. In un gruppo può partire il solo agente che aveva aperto il caso, se è ancora nel gruppo. Seguiti, tavoli di Officina e avvisi con `--quiet` ricevono il messaggio senza un nuovo turno. Durante la risposta l’agente non può richiamare Johnny.

La migrazione separata `20270130090000_koala_company_models` respinge una concessione verso l’agente di un altro spazio anche nelle operazioni di sistema sul login applicativo. Le politiche di riga e il vincolo sulla squadra della pratica continuano ad applicarsi. La base vuota arriva a 395 migrazioni con Prisma. Nessuna modifica allo schema Prisma.

### Verifiche

Nove prove mirate con PostgreSQL 16, Node 24 e un worker Vitest. Le due prove di prodotto attraversano l’API reale e le politiche di riga. Verificano destinazione, livello, scelta e riserva, sforzo, immagine allegata, token, pagante, Johnny e rifiuti della voce. Il fornitore HTTP finto conta le richieste di voce e media. Un secondo contatore verifica che il Gateway non inoltri 401, 400 e 403. Il login di esecuzione è membro di `rakazo_app`, con le politiche di riga attive.

Sono passati anche 412 test mirati, i 310 controlli di progetto e il lint dei file modificati. Il controllo di tipo copre API, adattatori, Expo, web e testkit. Il collaudo visivo, la compilazione nativa e le prove end-to-end su dispositivi restano da fare.

Per ripeterle, preparare il database con la procedura del [pilota](./rapporto-prova.md#comandi-riproducibili). Le prove avviano e chiudono i finti servizi HTTP. La procedura deve usare il login applicativo.

```sh
env -u no_proxy -u NO_PROXY KOALA_PILOT_VERIFY=1 VERIFY_DATABASE=1 \
  corepack pnpm exec vitest run --maxWorkers=1 \
  packages/koala-pilot/src \
  packages/testkit/src/product/koala-pilot.postgres.test.ts \
  packages/testkit/src/product/koala-johnny.postgres.test.ts
```

PostgreSQL e servizi di prova spenti. Nessuna suite completa, push o pubblicazione.
