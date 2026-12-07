# Koala Team nuovo · Memoria

## Per chi decide

«Memoria» si apre dal menu dello spazio. Ada può cercare tra chat, fogli, appunti e pratiche e aprire il testo delle fonti. Le persone dello spazio possono insegnare regole e consultare la storia. Le impostazioni dello scrittore e del custode partono spente.

| Esempio con dati inventati                                                                            | Esito                                                                                                                                                |
| ----------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------- |
| Ada scrive «Il termine è martedì» nel foglio Invio Acero e cerca «scadenza».                          | Il finto locale riconosce il sinonimo. «Chiedi alla memoria» mostra il foglio e il passaggio trovato.                                                |
| Ada cambia «martedì» in «giovedì».                                                                    | Il testo superato esce dalla ricerca. Ada vede le due revisioni in cronologia e può ripristinare quella di martedì.                                  |
| Nora accende il custode e verifica due fogli uguali.                                                  | Uno resta attivo. L’altro passa a «Da rivedere» e conserva la storia.                                                                                |
| Ada segna come superata la procedura di via Ortensia.                                                 | La voce passa a «Da rivedere». La ricerca si svuota e la revisione precedente resta in cronologia.                                                   |
| Nora accende lo scrittore. Ada sceglie e approva un estratto del proprio messaggio.                   | Entra solo l’estratto. La ricevuta collega il messaggio alla prima revisione. Riprovare restituisce la stessa ricevuta.                              |
| Ada rifiuta la condivisione di «Riga Zafferano» e riprova ad approvarla.                              | Il rifiuto resta registrato. Ugo non trova Zafferano nella memoria comune.                                                                           |
| Nora insegna una regola comune. Ada tenta di cambiarla e salva un’eccezione personale.                | La modifica della regola di Nora viene rifiutata. L’agente di Ada riceve l’eccezione. Elena, nella pratica Acero, non riceve le regole dello spazio. |
| Elena cerca il totale di Acero e poi il segreto di Betulla. Ivo, ospite, cerca il foglio Invio Acero. | Elena vede il riepilogo di Acero finché vale l’invito. Le altre due ricerche sono vuote. Dopo la revoca anche la ricerca di Acero è vuota per Elena. |
| Ada chiede a Cedro il foglio Invio Acero.                                                             | Cedro lo trova con `cerca_memoria` e legge la fonte con `apri_fonte`.                                                                                |
| Nora pianifica una ricerca con Cedro, l’agente di Ada.                                                | Il lavoro trova il foglio. Il Registro attribuisce la ricerca a Nora, che ha creato il lavoro.                                                       |
| Cedro cerca il totale nella pratica di Elena.                                                         | Trova il riepilogo Acero e cita la versione aperta. Il bilancio del progetto e il foglio comune restano fuori.                                       |
| Ada revoca l’invito dopo una ricerca, mentre Cedro sta per aprire il riepilogo.                       | Il turno si ferma prima di inviare la fonte al modello. Una nuova richiesta di Elena riceve 404.                                                     |
| L’app prova a collegare un fornitore esterno di memoria.                                              | La richiesta viene rifiutata prima del contatto. La lista dei fornitori è vuota.                                                                     |

Il pilota tocca in tutto **24 file dell’originale**, di cui **18 con agganci al comportamento** e 6 di dipendenze o prova. Il gruppo Memoria aggiunge 5 file di aggancio. Per i turni degli agenti è bastato riusare i punti già collegati. Le tre unioni storiche danno **5, 7 e 11 conflitti**. Rispetto al gruppo chat ne entrano uno, uno e due. Zero cataloghi coinvolti. [Agganci](./agganci.md) · [Misura storica](./misura.md)

La pagina usa la stessa UI su web ed Electron. Su telefono è disponibile dal browser. Restano la schermata nativa Expo, il collaudo del renderer Electron. Restano da qualificare la ricerca semantica con impronte reali e la risposta scritta secondo le soglie delle domande cieche decise dall’owner. Il custode riconosce copie esatte. Quando un fatto cambia, la persona può correggere la voce o segnarla come superata.

## Dettagli

- **Chat.** Le tre cancellazioni di persone e inviti usano il conteggio restituito da PostgreSQL. Restituiscono 204 quando sparisce la riga e 404 quando la politica la nasconde o la riga è già assente. Le risposte passano dal motore comune avvolto dai permessi. Il contesto della pratica ricontrolla invito e scelta del modello e tiene fuori le regole dello spazio e le eccezioni personali.
- **Pagina.** Il menu dichiara «Memoria» quando `KOALA_PILOT=1`. Il componente si carica all’apertura. La richiesta porta lo spazio attivo. Dopo un salvataggio, il backend pubblica il segnale di memoria dello spazio. Il browser rilegge al segnale e al ritorno in primo piano.
- **Ricerca.** La pagina chiama un attrezzo MCP in memoria, legato all’attore autenticato e privo di porta pubblica. Il servizio di ricerca apre i testi dopo le query soggette ai permessi. Cerca nelle chat e nelle fonti del pilota, nei fogli attivi e, per la persona dello spazio, nei suoi appunti, nei suoi documenti di memoria e nelle sue chat personali originali. I gruppi e le conversazioni esterne dell’originale sono fuori da questa ricerca. Il pilota esamina al massimo 200 elementi per interrogazione di fonte e mostra al massimo cinque fonti. La configurazione normale usa parole intere. La prova imposta `KOALA_PILOT_FAKE_FINGERPRINTS=1` per simulare sinonimi locali.
- **Turni degli agenti.** Il pacchetto Koala aggiunge `cerca_memoria` e `apri_fonte` nel motore già avvolto dai permessi. I turni Rakazo diretti e pianificati nello spazio predefinito cercano nei fogli comuni, perché le risposte possono essere lette nello spazio. Il lavoro pianificato usa il creatore registrato in database. Le chat Koala interne cercano anche nel proprio contesto. Nella pratica valgono solo messaggi e fonti della chat assegnata, con l’identità della persona invitata. Le chiavi per programmi continuano ad avviare i lavori concessi con gli strumenti di memoria esclusi.
- **Apertura delle fonti.** Un riferimento è apribile solo dopo che è comparso nella ricerca del turno. Il motore ricontrolla invito, accesso e livello dei dati. Registra la ricerca e l’apertura con l’attore del turno. Una versione aperta nella chat Koala entra tra le citazioni. Il livello massimo dei risultati entra nei controlli sulle chiamate successive. La revoca durante la lettura interrompe subito la risposta.
- **Custode e scrittore.** Il custode, attivato dal gestore, verifica i doppioni a richiesta e mette le copie tra le voci da rivedere. La stessa lista raccoglie le voci segnate come superate. La correzione di una voce crea una nuova revisione e lo storico resta consultabile. Lo scrittore accetta solo un estratto di un messaggio scritto dal richiedente e fuori dalle pratiche del commercialista. L’approvazione esplicita, il foglio, la revisione e la ricevuta fanno parte della stessa transazione. Una ricevuta per messaggio rende persistente anche il rifiuto.
- **Regole.** Una regola comune entra subito nello spazio. Autore o gestore possono modificarla, archiviarla e ripristinarla. Un’altra persona può creare la propria eccezione. La vista del motore usa l’ultima revisione attiva e dà precedenza all’eccezione della persona.
- **Database.** La migrazione additiva del pacchetto protegge voci, revisioni, ricevute e impostazioni con RLS. La vista corrente usa i permessi di chi interroga. Una prova diretta con il login applicativo ha letto zero righe come Ivo ed Elena e ha verificato il rifiuto di un inserimento da ospite. Il corpo del foglio è cifrato con le chiavi dello spazio nella prova. Il login appartiene a `rakazo_app`, senza `SUPERUSER` o `BYPASSRLS`.

## Verifiche

Base Rakazo `1fda55a92`. Gruppo precedente `6734c58e4`. Prima consegna Memoria `af4b7ccb5`. Riferimento `f28c3ee2b` in sola lettura. PostgreSQL 16 con **392 migrazioni da zero**. Nessun servizio a pagamento. PostgreSQL, Vite e i ricevitori locali sono stati spenti dopo le prove.

- **20 prove mirate superate** con Node 24.22.3 e un worker Vitest. Comprendono il percorso API, il login applicativo e il modello finto sul trasporto reale. Il giro dei turni verifica la ricerca di Ada, la ricerca pianificata di Nora, l’apertura di Elena, il rifiuto della fonte estranea e la revoca durante il turno.
- **310 controlli di progetto superati**. Typecheck di API, web, adattatori e testkit riuscito. Build web Vite riuscita. Chromium ha mostrato una fonte e «Da rivedere» in chiaro e in scuro su dati inventati, con viewport da 900 e 390 px.
- Lint pulito sui file del gruppo. Il lint globale segnala ancora la formattazione delle tabelle dei rapporti chat e permessi. L’installazione offline ha riconosciuto il lockfile e si è fermata sui metadati mancanti nella cache. Il collaudo ha usato le dipendenze già presenti nel workspace.
- Per ripetere la verifica, preparare il database con la procedura del [pilota](./rapporto-prova.md#comandi-riproducibili) e usare il comando seguente con il login applicativo. La suite completa e le E2E web ed Electron restano fuori da questo giro.

```sh
env -u no_proxy -u NO_PROXY KOALA_PILOT_VERIFY=1 VERIFY_DATABASE=1 \
  corepack pnpm exec vitest run --maxWorkers=1 \
  packages/koala-pilot/src \
  packages/testkit/src/product/koala-pilot.postgres.test.ts \
  packages/adapters/src/memory/memory-provider-factory.test.ts
```
