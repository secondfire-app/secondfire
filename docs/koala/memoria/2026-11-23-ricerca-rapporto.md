# Memoria, primo pezzo: ricerca per significato su tutti i depositi e «Chiedi alla memoria» (23/11/2026)

Incarico `task_8ce322badaaf`. Ramo `matteoeusebi/koala-memoria-ricerca-20261123`, da `0b454ad6d` (testa del ramo unico del server di prova). Chiesto dall'owner il 22 e il 23/11: «ci deve essere anche ricerca semantica e ricerca tramite un agente […] anche se non mi ricordo la parola esatta trova il ricordo comunque».

## I numeri

@@NUMERI@@

## Che cosa c'è adesso

| Pezzo                   | Dove                                                                                                          | Che cosa fa                                                                                                                                                                                                                         |
| ----------------------- | ------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Servizio delle impronte | contenitore `impronte` di `infra/compose/docker-compose.prod.yml`                                             | `text-embeddings-inference` con `intfloat/multilingual-e5-base` (MIT). Rete interna `data`, nessuna porta, nessuna uscita su Internet, modello letto dal disco in sola lettura, `pull_policy: never`. Tetto 2.500 MB e 2 processori |
| Chiamate al servizio    | `packages/adapters/src/koala-fingerprint-service.ts`                                                          | Passano dal Koala Gateway con lo scopo «impronte della memoria». Il Gateway ammette solo il servizio dell'installazione e solo un modello approvato                                                                                 |
| Modello approvato       | `packages/adapters/src/koala-fingerprint-models.ts`                                                           | `local/intfloat/multilingual-e5-base`, con la data e i numeri del sì dell'owner                                                                                                                                                     |
| Indice                  | tabella `koala_memory_pieces`, migrazione `29990133000000_koala_memory_pieces`                                | Una riga per pezzo di testo, con la sua impronta                                                                                                                                                                                    |
| Lavoro in sottofondo    | `packages/adapters/src/koala-memory-index.ts`, avviato dall'API                                               | Una passata al minuto: legge quello che è nato o cambiato e chiede le impronte                                                                                                                                                      |
| Comando                 | `node dist/cli/koala-memory-index.js` nel contenitore `api`                                                   | `--anteprima`, `--esegui`, `--stato`, `--rifai --spazio <id>`                                                                                                                                                                       |
| Ricerca unica           | `packages/adapters/src/koala-memory-search.ts`                                                                | Un punto solo, lato server: chat, fogli, appunti degli agenti, pratiche                                                                                                                                                             |
| «Chiedi alla memoria»   | `packages/adapters/src/koala-memory-ask.ts`, rotte `koalaMemory.*`, `apps/web/src/pages/memory/MemoryAsk.tsx` | Il campo nella pagina «Memoria»                                                                                                                                                                                                     |
| Strumenti degli agenti  | `packages/adapters/src/koala-memory-tools.ts`                                                                 | `cerca_memoria` e `apri_fonte` nelle chat                                                                                                                                                                                           |
| Misura con il prodotto  | `apps/api/src/koala-measure/product-live.ts`                                                                  | Il banco interroga il codice del prodotto                                                                                                                                                                                           |

L'interruttore è uno: `KOALA_FINGERPRINT_URL`. Senza, niente indice, niente rotte, niente strumenti, e la pagina «Memoria» tiene il vecchio «Cerca nei fogli». Con il contenitore della composizione: `COMPOSE_PROFILES=impronte` e `KOALA_FINGERPRINT_URL=http://impronte:80`.

## 1. Il servizio che legge il significato

- **Prefissi.** Il modello vuole «query: » davanti a una domanda e «passage: » davanti a un testo. Nessun chiamante li scrive a mano: `koalaFingerprintQuestion` e `koalaFingerprintPassage` sono l'unica strada. Il servizio rifiuta un testo senza prefisso prima di mandare qualcosa (`KoalaFingerprintPrefixError`). La prova `koala-fingerprint-service.test.ts` fallisce se un testo arriva senza.
- **Solo indirizzo locale.** `KOALA_FINGERPRINT_URL` deve essere un indirizzo della macchina, di una rete privata o un nome di servizio. Un indirizzo su Internet è rifiutato.
- **Gateway.** Operazione nuova `fingerprint`. Il Gateway la ammette solo se viene dal servizio dell'installazione e se il modello è in `KOALA_APPROVED_FINGERPRINT_MODELS`. Nel registro la destinazione è «locale». I testi non entrano mai nel registro.
- **Se il servizio è spento o lento.** Una domanda aspetta la sua impronta al massimo 2,5 secondi; poi la ricerca prosegue per parole e lo dice (`mode: "parole"`; nella pagina: «Ricerca solo per parole: il servizio che legge il significato non risponde.»). Il lavoro in sottofondo scrive lo stesso i pezzi e calcola le impronte alla passata dopo.
- **Controllo di coerenza.** `koalaFingerprintCoherence` rifà il controllo della parte 2 (la stessa frase da sola e in un blocco): la misura lo esegue prima di indicizzare.

## 2. L'indice

Che testo rappresenta un posto, come ha scelto la parte 2:

| Deposito             | Un posto è                                                      | Per il significato                                            | Per le parole                               |
| -------------------- | --------------------------------------------------------------- | ------------------------------------------------------------- | ------------------------------------------- |
| Chat                 | un messaggio di una persona o di un agente                      | il messaggio da solo                                          | il messaggio con quello prima e quello dopo |
| Fogli                | un foglio                                                       | il foglio tagliato a paragrafi e titoli, 90 parole al massimo | lo stesso                                   |
| Appunti degli agenti | una riga di un documento di memoria                             | la riga                                                       | la riga                                     |
| Pratiche             | un fatto, un passaggio di una fonte, un episodio, validi adesso | il testo                                                      | il testo                                    |

Differenza dall'incarico, da sapere: l'incarico diceva «messaggi di chat con i loro vicini» e «fogli spezzati per titoli». Le scelte fissate nella parte 2 per `multilingual-e5-base` sono queste sopra (il messaggio da solo per il significato, i vicini per le parole; fogli a paragrafi). Ho seguito le scelte fissate, perché sono quelle che danno 68 e 69.

Come si tiene aggiornato:

- **Chat:** i messaggi si leggono una volta, in ordine di tempo, con un segno per spazio (`koala_memory_index_state`). Un messaggio entra dopo 20 secondi, per lasciar finire chi lo sta scrivendo.
- **Appunti:** un documento si rilegge quando cambia la sua revisione.
- **Fogli:** un file si rilegge quando cambia l'ora dell'ultima scrittura; un file tolto esce dall'indice.
- **Pratiche:** entrano i fatti, i passaggi e gli episodi validi adesso; una riga superata o revocata esce.
- **Senza doppioni:** un posto ha una chiave unica (`spaceId`, `sourceKey`, `piece`). Una seconda passata non scrive niente: è provato.

### Riservatezza

- **Stessa cifratura.** Testo e impronta sono sigillati con la chiave dei contenuti dello spazio (`koalaText`), come i fatti e gli episodi delle pratiche. La prova legge le righe grezze: cominciano con `rkz1:` e non contengono il testo.
- **Stesse barriere.** La tabella porta `threadId`, `messageId` e `botId`: `koala_refresh_barriers` le ha messo le barriere restrittive di chat e agenti. `createdAt` porta il momento della **fonte**, non dell'indice, così vale anche la finestra di lettura di una chat. In più una politica sua: un appunto si vede con il suo documento, la memoria di una pratica con la sua riga e la sua pratica (`koala_memory_readable`), un foglio con la sua cartella (`koala_can_see_memory_folder`).
- **Solo lettura per le persone.** Scrive solo il sistema.
- **Cancellata con la fonte.** Chiavi esterne con cancellazione a cascata su chat, messaggio, agente, documento, pratica, fatto, episodio, passaggio e spazio. I fogli sono file: li toglie la passata.
- **Prove di aggiornamento fissate.** La migrazione è nelle liste di `koala-johnny-upgrade`, `koala-practice-chat-upgrade`, `koala-server-nov21-upgrade` e `koala-server-nov23-upgrade`, e le due tabelle sono in `ROW_SECURITY_MODELS`.

**Una scelta mia da confermare.** Nella riga c'è, sigillato, anche il **testo del pezzo**, non solo l'impronta. Serve alla ricerca per parole e al frammento: senza, ogni ricerca dovrebbe rileggere e decifrare tutte le fonti dello spazio. La copia ha la stessa cifratura, le stesse barriere e muore con la fonte. Il testo mostrato a chi cerca viene comunque riletto dalla fonte (vedi sotto).

### Quando serve `pgvector`

Oggi l'indice di uno spazio sta in memoria nel processo (API e worker), caricato la prima volta e ricaricato solo quando la tabella cambia. Il confronto è esatto. Regge fino a 20-30 mila pezzi per spazio: a 30 mila sono circa 92 MB di memoria e 20-30 millisecondi a domanda (stima dai numeri della parte 2; non provato a quella scala).

Come si passa a `pgvector`, quando uno spazio si avvicina a quel numero (non installato, non provato):

1. immagine di Postgres con l'estensione (`pgvector/pgvector:pg18` o pacchetto `postgresql-18-pgvector`): è un download, serve il sì dell'owner;
2. migrazione: `CREATE EXTENSION vector`, colonna `embedding vector(768)` su `koala_memory_pieces`, riempita dalle impronte che ci sono già;
3. **attenzione alla cifratura:** `pgvector` confronta dentro il database, quindi l'impronta va tenuta in chiaro nella colonna. Oggi è sigillata. È una decisione dell'owner: un'impronta in chiaro dice qualcosa del testo a chi legge il database. L'alternativa è tenere il confronto nell'app e usare `pgvector` solo negli spazi senza cifratura;
4. la ricerca chiede al database i primi 200 pezzi per vicinanza **dentro** il contesto della persona (le barriere valgono già sulla tabella), poi prosegue uguale;
5. oltre i 100 mila pezzi, indice HNSW per spazio.

## 3. La ricerca unica e i permessi

Una ricerca fa tre cose, tutte nel contesto di banca dati di chi chiede:

1. **chiede al database quali pezzi la persona può vedere** (`koalaVisibleMemoryPieceIds`): risponde la sicurezza per riga, con le barriere delle fonti. L'app non rifà le regole;
2. **ordina solo quei pezzi**, per parole (BM25) e per significato (coseno), uniti con peso 0,3 e 0,7;
3. **rilegge dalla fonte i posti che sta per restituire** (messaggio, documento, pratica, elenco dei fogli permessi): quello che lì non si legge cade. Titolo, chi, quando e frammento vengono da questa rilettura.

Un posto che la persona non può leggere cade al passo 1 o al 3, e non si distingue da uno che non esiste.

Dettagli:

- **Fogli:** valgono le regole dei fogli: solo lo spazio della memoria, solo un membro, mai un ospite; poi la regola delle cartelle. Nell'API in più l'elenco di `koalaMemoryFiles`.
- **Chat lette solo da un certo momento:** lì un messaggio si cerca da solo, senza i vicini, così un vicino che la persona non può leggere non sposta la classifica.
- **Statistiche delle parole:** calcolate solo sui pezzi visibili a chi chiede.
- **Altro spazio:** mai. Una persona di un'altra azienda che chiede in questo spazio non trova niente.

Prove PostgreSQL (`apps/api/src/koala-memory-search.postgres.test.ts`, 14 prove, con la cifratura accesa):

| Deposito                       | Che cosa dimostra                                                                                                 |
| ------------------------------ | ----------------------------------------------------------------------------------------------------------------- |
| Chat privata                   | la trova chi l'ha aperta; non la trovano collega, titolare, ospite, consulente                                    |
| Chat condivisa                 | la trovano le persone con cui è condivisa; non l'ospite                                                           |
| «Esiste ma non la puoi vedere» | `apri_fonte` dà la stessa risposta di una fonte che non esiste, byte per byte                                     |
| Appunti di un agente           | li trova chi può usare l'agente                                                                                   |
| Memoria di una chat privata    | la trova solo chi legge quella chat (regole di `koala-use-records.ts`)                                            |
| Pratica                        | la trova esattamente chi può aprire la pratica (confrontato con `getKoalaPractice`, persona per persona)          |
| Fogli                          | decide la regola delle cartelle; un ospite non trova nessun foglio; senza fogli configurati non ne torna nessuno  |
| Altro spazio                   | niente passa da uno spazio all'altro                                                                              |
| Decide il database             | nel contesto di una persona, i pezzi di una chat che non legge non ci sono; una persona non può scrivere l'indice |
| Agenti                         | i due strumenti usano i permessi della persona; senza persona, rifiuto                                            |
| Servizio spento                | ripiega sulle parole e lo dice                                                                                    |
| Fonte cancellata               | il pezzo sparisce (messaggio, riga di appunti, foglio)                                                            |

## 4. «Chiedi alla memoria»

Nella pagina «Memoria», vista «Fogli», al posto di «Cerca nei fogli». Libro e mappa non sono toccati.

- Mentre si scrive, il campo filtra ancora i fogli per nome (gratis, senza modello), come prima.
- Con Invio o con la freccia parte la domanda.
- **Con un modello collegato:** l'agente fa più ricerche, apre le fonti e risponde in breve, solo con fonti aperte. Sotto, da 1 a 5 fonti: deposito, titolo, chi, quando, frammento, collegamento. Se non trova: «Non ne abbiamo parlato.». Al massimo 8 richieste al modello per domanda, registrate dal Gateway con lo scopo «chiedi alla memoria».
- **Senza modello collegato**, o se l'agente cade: l'elenco dei primi 5 posti della ricerca unica. Nessun errore.
- **Fonti superate:** compaiono a parte, con il segno «Superata».
- Il modello è quello della persona, come nelle sue chat (`executor.resolveModel`).

Collegamenti: un messaggio apre la chat su quel messaggio; un foglio si apre nella pagina; una pratica apre il suo progetto; un appunto apre la chat dell'agente (la riga è già tutta nel riquadro).

Testi: 16 voci nuove nei cataloghi. Le 14 della pagina «Memoria» sono tradotte in tutte le lingue tranne il tailandese, come chiede `memory-locales.test.ts`; le due etichette degli strumenti sono tradotte in italiano e vuote altrove.

@@TELEFONO@@

## 5. Gli agenti

`cerca_memoria` e `apri_fonte`, sempre in elenco come `search_history`, solo dove l'installazione ha l'indice.

- Usano i permessi della persona per cui l'agente lavora (`run.userId`).
- Funzionano solo in un turno chiesto direttamente da una persona nell'app. In una routine, da un webhook o un'email, da un altro agente, in un turno che ha ricevuto testo da fuori, o per un agente aggiunto a una chat per una sola richiesta: rifiuto, senza cercare.
- Sola lettura, senza conferma. Il livello dei dati del turno sale a quello delle chat lette, come per la storia.
- `search_history` resta.
- Non ho cambiato che cosa entra nel testo di sistema degli agenti: c'è solo la descrizione dei due strumenti.

## 6. Il tempo

Le 30 domande nuove (`apps/api/src/koala-measure/questions/tempo-nuove.ts`) sono in commit (`d5bfa53f2`) prima di ogni riga del prodotto: 10 sull'ultimo valore, 13 su com'è finita, 7 su che cosa è cambiato. Nessuna è stata chiesta a una ricerca o a un modello prima.

Che cosa cambia fra «prima» e «dopo» (`koalaMemoryAskInstructions`, `koalaMemoryToolbox`):

|                             | Prima (come la misura del 23/11)  | Dopo (il prodotto)                                                                                                                  |
| --------------------------- | --------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------- |
| Aprire un messaggio di chat | i due messaggi prima e i due dopo | i due prima e fino a dodici dopo, più quanti ne restano                                                                             |
| Risultati di una ricerca    | fonte, giorno, frammento          | in più, per un messaggio, quanti messaggi ha dopo nella chat                                                                        |
| Ordine                      | per rilevanza                     | si può chiedere «recenti»: i più nuovi prima                                                                                        |
| Istruzioni                  | «vale il più recente»             | leggere la chat fino in fondo; cercare anche i più recenti; fra due fonti diverse vale la più nuova; dire che la vecchia è superata |
| Risposta                    | riga «FONTI:»                     | in più la riga «SUPERATE:»                                                                                                          |

@@TEMPO@@

## Limiti, detti chiari

- **Messaggio corretto dopo l'invio.** I messaggi si leggono una volta. Se un messaggio viene corretto, resta cercabile con il testo vecchio finché l'indice dello spazio non viene rifatto (`--rifai`). Il testo mostrato è sempre quello nuovo.
- **Ritardo.** Un testo nuovo entra nella ricerca entro circa un minuto e mezzo.
- **Scala.** Oltre 20-30 mila pezzi per spazio serve `pgvector` (sopra).
- **Cambio di cifratura.** Se un'installazione accende o spegne la cifratura dei contenuti, l'indice va rifatto: la tabella non è nel catalogo della migrazione dei contenuti.
- **Un pezzo che il servizio rifiuta** ferma la coda delle impronte di quello spazio finché non viene tolto: non l'ho visto succedere, il servizio taglia i testi lunghi da solo.
- **Appunti:** il collegamento apre la chat dell'agente, non la riga.
- **Caso inventato.** Caso, domande e fonti attese sono scritti da un modello. Un'azienda vera scrive peggio.

## File dell'originale modificati

`infra/compose/docker-compose.prod.yml`, `docker-compose.images.yml`, `docker-compose.yml`, `infra/compose/check-services.py`, `infra/updater/src/compose-env.test.ts`, `.env.example`, `apps/api/src/app.ts`, `apps/api/src/router.ts`, `apps/api/package.json`, `packages/testkit/src/product/authorization.test.ts`, `packages/core/src/runs/action-approval.ts`, `packages/contracts/src/bots/builtin-tools.ts`, `packages/contracts/src/rpc/app-contract.ts`, `packages/adapters/src/tools/builtin.tool-definition.ts`, `packages/adapters/src/tools/builtin-tool-bridge.ts`, `packages/adapters/src/runs/tools/run-tools.ts`, `packages/adapters/src/runs/tools/run-tool-selection.ts`. Nessuna dipendenza nuova.

## Prove

@@PROVE@@
