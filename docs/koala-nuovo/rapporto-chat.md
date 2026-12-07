# Koala Team nuovo · Chat, progetti e squadre

## Per chi decide

Nella prova dello Studio Acero, Ada apre una pratica e aggiunge il riepilogo. Elena, la commercialista, accetta l’invito con il suo account verificato. Vede la chat e il riepilogo di Acero. Betulla e i documenti interni restano chiusi. Quando Elena chiede il totale a Cedro, la risposta cita la versione del riepilogo. Il consumo di prova è registrato nello spazio dell’azienda. Dopo la revoca, Elena perde subito l’accesso.

| Esempio con dati inventati | Esito |
| --- | --- |
| Ada corregge il bilancio interno di Acero. | La seconda versione conserva la prima. La chat della commercialista rifiuta il bilancio Riservato. |
| Ada condivide l’estratto «Procedura Acero.» con chi è assegnato al progetto. | Ugo legge l’estratto. La chat e il resto del messaggio restano privati. |
| Nora crea la squadra Acero con Cedro come capo e Olmo come collega. Ada apre «Scadenze» e «Verifiche». | Le due chat restano distinte. In «Verifiche» Nora vede i due agenti e il ruolo «Coordinatore» di Cedro. Cedro e Olmo leggono lo stesso promemoria dopo la concessione del modello. |
| Nora salva una regola comune. | Il modello la riceve in «Verifiche». Nella pratica di Elena riceve soltanto il contesto della pratica. |
| Elena risponde al messaggio del riepilogo. Ada importa un agente con una chiave finta nel testo. | La risposta conserva il riferimento al messaggio. L’importazione si ferma prima di creare l’agente. |
| Nora revoca la chiave di Ada. Un indirizzo prova a rinviare la richiesta e un altro risponde con un errore. | La chiave smette di funzionare. Il reindirizzamento non viene seguito. L’invio resta incerto e riprovare con la stessa richiesta non lo ripete. |

Il pilota tocca **19 file dell’originale**, con **13 file di aggancio nel codice** e 6 di dipendenze o prova. Il solo file di aggancio aggiunto in questo giro riguarda l’importazione di un agente. Le tre unioni storiche restano a **4, 6 e 9 file in conflitto**, con zero cataloghi. [Registro degli agganci](./agganci.md) · [Misura storica](./misura.md)

Le funzioni nuove sono provate tramite API con dati inventati, documenti di testo e un modello locale finto. Restano le schermate di pratica, progetto e squadra per web, desktop e mobile, l’invio automatico dell’invito, l’avviso al gestore quando il modello della pratica è revocato, gli allegati in altri formati e il collaudo con voce nella nuova chat. La scelta della voce e lo stato di ascolto passano le prove finte delle chat originali. Il codice breve per email e WhatsApp appartiene alle approvazioni della Memoria nel Koala di riferimento.

## Dettagli tecnici

- La base è `1fda55a92`. Il lavoro prosegue da `c463b0b3f`. Il riferimento `f28c3ee2b` è stato consultato in sola lettura. Il pacchetto del pilota riusa il montaggio autenticato dell’API, il motore Pi, il trasporto locale, le chiavi di cifratura e la registrazione dei consumi di Rakazo. Le due migrazioni additive portano il totale a **391** su PostgreSQL 16.15. Le query di collaudo hanno usato un login membro di `rakazo_app`, senza `SUPERUSER` o `BYPASSRLS`.
- Un invito di pratica vale 14 giorni prima dell’accettazione. La persona accetta con l’indirizzo verificato e viene associata all’invito con il suo account. Chi gestisce la pratica può revocarlo. La sessione del commercialista dà accesso solo alla chat assegnata e alle sue fonti. Il database ricontrolla lo spazio, l’account e l’invito per ogni richiesta. La prova legge le righe con il login applicativo e verifica che scrivere dopo la revoca fallisca anche direttamente.
- La chat condivisa conserva le proprie persone, i messaggi, il gruppo di agenti e i file. Le versioni delle fonti sono immutabili, ordinate per documento e citate tramite l’identificativo della versione. La risposta riceve fino a cinque fonti selezionate e la cronologia della chat. Un estratto crea un documento nel progetto scelto. L’autore può selezionare un proprio messaggio fuori dalla pratica del commercialista e condividere soltanto il testo selezionato. L’accesso all’estratto segue le persone assegnate al progetto.
- Per la pratica chi gestisce lo spazio deve scegliere l’agente, il modello locale concesso e registrare la scelta dal proprio account. Il consumo della risposta viene registrato nello spazio aziendale con la voce `organization`. Il modello riceve soltanto messaggi e fonti della pratica. Per le chat interne valgono le concessioni della persona che chiede e le regole comuni del suo spazio. Per entrambi si controllano la concessione e la classificazione prima della richiesta e al trasporto. Gli strumenti sono disattivati. La risposta è sincrona. Il suo identificativo evita una doppia chiamata in caso di ripetizione della stessa richiesta. Il pilota locale non prenota credito e non collega un abbonamento reale.
- La chiave si revoca dal lato gestionale con una funzione SQL circoscritta allo spazio. L’elenco del gestore espone solo i metadati delle chiavi. Il comando che disabilita la creazione vale per nuove emissioni. La funzione equivalente del riferimento usa chiavi personali senza un interruttore che ritiri quelle già emesse. La route `models/setDefault` rifiuta prima di leggere o rinnovare le credenziali. Il blocco del livello Pubblico è stato tolto dalle scelte del modello. Le prove simulano un HTTP 302 per modello e invio e un HTTP 503 per l’invio.
- La migrazione `29990122080000_koala_pending_codes` del riferimento assegna un codice breve a un’approvazione in attesa, affinché la persona possa rispondere da email o WhatsApp. Le risposte a messaggi usano `replyTo`. Le prove voce esistenti riguardano il comportamento delle chat originali. Nessun dispositivo audio o servizio vocale esterno ha partecipato al collaudo.

## Verifiche

Preparare il database con la procedura locale della [prova del pilota](./rapporto-prova.md#comandi-riproducibili). Usare Node 24, le migrazioni del pacchetto e le variabili del solo database usa e getta.

```sh
env -u no_proxy -u NO_PROXY KOALA_PILOT_VERIFY=1 VERIFY_DATABASE=1 \
  corepack pnpm exec vitest run \
  packages/koala-pilot/src \
  packages/testkit/src/product/koala-pilot.postgres.test.ts \
  apps/web/src/lib/calls/call-session.test.ts \
  apps/mobile/lib/voice/bot-voices.test.ts \
  apps/mobile/lib/calls/call-session.test.ts
```

- **293 prove mirate superate** con Node 24.22.3. **310 controlli di progetto superati**. Typecheck di API, adattatori e testkit riuscito. Lint senza errori, con 45 avvisi e 39 informazioni.
- Una sola serie completa con `corepack pnpm test --maxWorkers=4` e ambiente senza credenziali. Vitest ha contato **35.770 prove superate, 2.037 saltate e 8 fallite**, più **27 eccezioni asincrone** nel timer di pulizia MCP. Gli otto file di prova sono fuori dal diff del gruppo. Tre prove hanno superato il tempo massimo (installer Compose, sandbox locale e sandbox Railway). Altre hanno mancato una scadenza (avvio in background e KMS) o il limite di tempo misurato (ricerca di segreti e riconciliazione dei lavori). Il test di raggiungibilità Compose ha restituito `spawnSync pnpm ENOENT`. Le 293 prove mirate includono il database, saltato dalla serie generale.
