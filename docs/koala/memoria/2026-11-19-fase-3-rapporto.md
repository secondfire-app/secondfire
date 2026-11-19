# Memoria e modelli Koala — fase 3: ricerca misurata

Base del ramo `matteoeusebi/koala-memoria-fase-3-20261119`: `38afef01f`, la testa della fase 2 installata con 408 migrazioni. Tutte le prove usano dati inventati. Nessuna spesa, nessun servizio esterno nuovo, nessuna dipendenza nuova.

Il piano approvato dall'owner il 19/11 dice: si parte dalla ricerca per parole, si costruisce la prova, e la ricerca per significato entra solo se migliora i risultati senza peggiorare privacy o costi. Questa fase prepara la catena di ricerca in sei passi e la misura. La ricerca per significato resta spenta.

Decisioni di chi guida (19/11):

- ricerca per parole con le righe in chiaro e con quelle cifrate nel modo descritto in A;
- la memoria dello spazio (`MEMORY.md` e gli altri documenti) è esclusa dalla catena della pratica; lo strato «regole dello spazio» è preparato e spento;
- pgvector non si installa;
- nella misura, precisione delle citazioni ed errori gravi li conta un controllo scritto in codice che dice il perché di ogni domanda; il giudice-modello resta predisposto e spento.

## A. Passi 1 e 2: filtro per permessi e pratica, ricerca per parole

**Filtro prima di cercare (passo 1).** La ricerca prende sempre una pratica. Il server controlla che la pratica sia leggibile da chi chiede e poi lancia ogni interrogazione nel suo contesto. Decidono le barriere della fase 2 nel database: pratica, cliente, agente, chat, lavoro in background con le sole pratiche del suo incarico. Una pratica non leggibile dà «Pratica non trovata». Dopo la ricerca non c'è nessun filtro: ciò che il database non mostra non arriva mai al server.

**Ricerca per parole (passo 2).** Si cercano i fatti, i passaggi citabili delle fonti e gli episodi della pratica. La memoria dello spazio non entra.

- Righe in chiaro: ricerca testuale di PostgreSQL con il dizionario `italian`, su indici GIN costruiti sulle espressioni di testo. La domanda diventa un «o» delle sue parole.
- Righe cifrate: PostgreSQL non può leggerle. In `koala_memory_search_terms` si tiene un indice cieco: per ogni riga, l'HMAC a 32 bit delle radici italiane delle sue parole. Lo scrive il server nella stessa transazione della riga, con una chiave di ricerca derivata dalla chiave dello spazio (HKDF, scopo `koala/memory-search/v1`). Le radici le calcola il server con un riduttore italiano leggero scritto da noi: plurali e generi, «-che/-ghe», più una breve lista di parole vuote. Il testo in chiaro non passa mai al database.
- Punteggio: BM25 calcolato dal server dopo la decifratura, solo sulle righe già filtrate. Usa lo stesso riduttore nei due casi, così una parola conta allo stesso modo con la cifratura accesa o spenta. Un falso candidato dovuto a una collisione dell'HMAC prende 0 e cade.

**Che cosa rivela l'indice cieco.** Chi legge il database vede quali righe dello stesso spazio hanno una radice in comune e quante radici ha ogni riga. Non vede le radici né le parole. La chiave di ricerca non esce dallo spazio: due spazi danno gettoni diversi per la stessa parola, quindi non si possono confrontare. La prova lo verifica sulla parola «durata» in due aziende inventate. L'argomento di un fatto (per esempio `contratto.durata`) resta in chiaro come nella fase 2, ed è cercabile anche senza indice.

**Validità.** Una riga trovata ma non valida oggi va nell'elenco degli esclusi con il motivo, e non nei risultati:

- fatto superato;
- fatto in attesa di conferma, salvo che sia in un conflitto aperto (il conflitto si mostra nel passo 5);
- fatto non ancora o non più in vigore;
- passaggio di una versione superata della fonte.

Con «cosa sapevamo il <data>?» valgono i fatti attivi a quella data, la versione della fonte arrivata fino ad allora e gli episodi registrati fino ad allora. Un fatto revocato, un fatto rifiutato e tutto ciò che ne deriva non compaiono in nessun passo, neanche fra gli esclusi.

**Righe cifrate prima di questa fase.** Senza parole non si trovano. Le indicizza il comando di manutenzione `pnpm --filter @rakazo/api content-encryption index-koala-memory`:

- con `--dry-run` conta soltanto;
- senza, scrive solo righe nuove di `koala_memory_search_terms` e non cambia nessuna riga esistente;
- se viene interrotto, riprende dalle righe ancora senza parole;
- una riga la cui chiave non è disponibile resta com'è, viene contata come illeggibile, e il comando esce con codice 1.

L'anteprima in sola lettura è `memoria-fase-3/anteprima.sql`. Lo lancia chi guida.

| File                                                                                    | Che cosa fa                                                                                                                                                                                                          |
| --------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `packages/core/src/koala-search/italian.ts`, `keyword.ts`                               | Parole, riduttore italiano, parole vuote, punteggio BM25. Solo JavaScript, si carica anche nel web.                                                                                                                  |
| `packages/db/src/encryption/koala-search-tokens.ts`                                     | Chiave di ricerca derivata e gettoni HMAC.                                                                                                                                                                           |
| `packages/db/src/koala-memory-words.ts`                                                 | Parole scritte con la riga cifrata, condizione di ricerca (indice cieco o PostgreSQL), indicizzazione delle righe già cifrate.                                                                                       |
| `packages/db/src/koala-memory-search.ts`                                                | Passi 1 e 2: controllo della pratica, candidati, validità, esclusi con il motivo, punteggio.                                                                                                                         |
| `packages/db/src/koala-sources.ts`, `koala-memory-facts.ts`, `koala-memory-episodes.ts` | Scrivono le parole insieme alla riga; leggono i candidati con una condizione.                                                                                                                                        |
| `packages/db/prisma/migrations/29990121000000_koala_memory_search/`                     | Tabella `koala_memory_search_terms` con indice GIN, controllo del proprietario della riga e sicurezza per riga: le parole si vedono solo se si vede la riga. In più tre indici `italian` sulle tabelle della fase 2. |
| `packages/db/src/database/row-security.ts`                                              | La tabella nuova entra in `ROW_SECURITY_MODELS`.                                                                                                                                                                     |
| `apps/api/src/cli/content-encryption.ts` (file di Rakazo modificato)                    | Comando `index-koala-memory`.                                                                                                                                                                                        |

**Prove.**

- `packages/core/src/koala-search/koala-search.test.ts`: 6 casi.
- `packages/db/src/koala-memory-search.postgres.test.ts`, su PostgreSQL 18 con login ristretto: 11 casi, ripetuti con la memoria in chiaro e con quella cifrata.
  - Fatti in vigore e passaggi della versione più nuova; esclusi con il motivo.
  - «Cosa sapevamo» con la versione e la citazione di allora.
  - Fatto revocato e il suo episodio derivato assenti per tutti.
  - Nulla di un'altra pratica dello stesso cliente, di un altro cliente o di un'altra azienda. Ospite e consulente non invitati e persone di un'altra azienda ricevono «non trovata». Il lavoro in background vede la pratica solo se è nel suo incarico.
  - Indice cieco: solo per le righe cifrate, gettoni diversi fra aziende, invisibile a chi non vede la riga.
  - Comando di manutenzione: prova a vuoto, scrittura, secondo giro vuoto.
- `packages/db/src/koala-memory-search-upgrade.postgres.test.ts`: aggiornamento dalla testa della fase 2. Le 408 migrazioni sono fissate per nome e contenuto. Si applica una migrazione nuova, due volte, senza cambiare le righe esistenti. Il catalogo risulta uguale a quello di un'installazione nuova e la copertura delle barriere passa. La memoria in chiaro della fase 2 si trova subito.
- La prova di aggiornamento della fase 2 ora accetta anche le migrazioni successive.
- Le 27 suite PostgreSQL di memoria, pratiche, chat e sicurezza per riga passano: 283 casi, più uno saltato apposta perché vale solo con la memoria cifrata.

## B. Passo 3: ricerca per significato, predisposta e spenta

**Interfaccia.** Un modello di impronte ha fornitore, modello, metodo e indirizzo dichiarati. Ogni lotto di testi (fino a 256) è una chiamata attraverso Koala Gateway con lo scopo «impronte della memoria». Il cancello controlla il modello come tutti gli altri: catalogo, metodo, indirizzo locale o remoto. Registra la decisione prima dell'invio, senza i testi. Un modello non dichiarato viene fermato prima di calcolare qualsiasi impronta.

**Ricerca doppia.** Con la ricerca per significato si calcolano le impronte della domanda e delle righe valide della pratica: fino a 500, con gli stessi controlli della ricerca per parole, senza revocati e senza altre pratiche. Si ordinano per somiglianza e si uniscono alla lista per parole con la fusione per rango reciproco (k = 60). Senza pgvector non c'è tabella vettoriale: le impronte si calcolano quando servono e non si salvano.

**Spenta.** Si ottiene solo da `koalaMeaningSearch`:

- un componente in `KOALA_APPROVED_FINGERPRINT_MODELS` è sempre accettato, ma l'elenco è vuoto;
- l'impronta finta è accettata solo per la misura;
- qualunque altro modello dà «spenta».

Non c'è nessuna impostazione che la accenda: l'unico interruttore è l'elenco dei componenti approvati, nel codice. Per accenderla servono due cose: una misura con impronte vere e l'approvazione dell'owner del componente o del fornitore. Dopo, si aggiunge il componente all'elenco approvato. Una prima versione leggeva una variabile d'ambiente che non accendeva nulla; la prova dei file compose (`infra/updater/src/compose-env.test.ts`) l'ha segnalata come non dichiarata, e la variabile è stata tolta.

**Impronta finta.** Radici italiane distribuite in 64 caselle con FNV-1a, poi normalizzate. Due testi con le stesse radici danno la stessa impronta. Non sa nulla di significato: serve solo a provare il meccanismo, non a decidere.

| File                                            | Che cosa fa                                                                                                   |
| ----------------------------------------------- | ------------------------------------------------------------------------------------------------------------- |
| `packages/core/src/koala-search/meaning.ts`     | Impronta finta, coseno, fusione per rango.                                                                    |
| `packages/adapters/src/koala-memory-meaning.ts` | Modello di impronte, elenco approvato (vuoto), interruttore, impronte attraverso il cancello, ricerca doppia. |
| `packages/db/src/koala-memory-search.ts`        | `koalaPracticeMemoryItems`: le righe valide della pratica per la ricerca per significato.                     |

**Prove.**

- `packages/adapters/src/koala-memory-meaning.test.ts`, 4 casi: elenco approvato vuoto e ricerca spenta, senza impostazioni che la accendano; impronta finta ammessa solo per la misura; decisione del cancello registrata prima del calcolo e senza testi; rifiuto del cancello senza calcolo.
- `packages/core/src/koala-search/koala-search.test.ts`, 2 casi in più: impronta finta e fusione.
- `packages/adapters/src/koala-memory-meaning.postgres.test.ts`, 3 casi su PostgreSQL 18:
  - spenta, è la ricerca per parole senza chiamate;
  - doppia, una decisione del cancello in `koala_model_decisions` con il modello finto, nessuna riga di un'altra pratica o revocata;
  - rifiuto del cancello prima di ogni impronta.
- La prova «nessuna chiamata fuori dal cancello» (`koala-model-senders.test.ts`) resta verde.

## C. Passi 4, 5 e 6: rilettura, validità e conflitti, pacchetto di prove

`koalaPracticeEvidence` esegue la catena intera. `koalaAnswerFromEvidence` risponde dalle prove.

**Rilettura (passo 4), facoltativa.**

- Il modello riceve la domanda e i migliori 12 risultati validi, ciascuno con un riferimento. Sceglie quelli che servono, al massimo 6.
- Un riferimento inventato si scarta.
- Ciò che non viene scelto va fra gli esclusi con il motivo «non scelto dalla rilettura».
- Senza rilettura restano i primi 8 risultati, e il resto va fra gli esclusi come «oltre i primi risultati».
- La chiamata passa dal cancello con lo scopo «rilettura della memoria».

**Validità e conflitti (passo 5).** I risultati sono già validi per il momento chiesto, oggi o la data di «cosa sapevamo». Un conflitto aperto riguarda la domanda in due casi: uno dei suoi fatti è stato scelto dalla rilettura, oppure ha un punteggio almeno pari alla metà del miglior fatto. Così una parola comune come «contratto» non basta a tirare dentro il conflitto sul foro quando si chiede la durata. Del conflitto si caricano tutti i lati, con le loro fonti, anche quelli che la ricerca non aveva trovato. Un lato che chi chiede non può vedere, per esempio il lavoro di un agente per un consulente senza quell'agente, non si mostra ma si conta.

**Pacchetto di prove (passo 6).** Contiene:

- i fatti, i passaggi e gli episodi scelti;
- i conflitti con i loro lati;
- l'elenco unico delle citazioni da riaprire: passaggio di quella versione, con impronta del testo;
- gli esclusi con il motivo;
- la traiettoria: ricerca fatta, candidati, risultati, offerti e scelti alla rilettura, chiamate al modello, tempo;
- le risposte grezze del modello, per i registri;
- lo strato «regole dello spazio», spento.

**Risposta.**

- Senza prove la risposta è «Non lo so: la memoria di questa pratica non contiene prove per rispondere.», senza chiamare nessun modello.
- Con le prove, la chiamata passa dal cancello con lo scopo «risposta sulla pratica con prove». Una citazione fuori dal pacchetto si scarta e si conta.
- Per ogni conflitto aperto, il codice (non il modello) aggiunge alla risposta una nota con i due valori e le loro fonti, e cita entrambi i passaggi. Un conflitto non può restare taciuto.

**Strato «regole dello spazio».** `KOALA_SPACE_RULES_LAYER` è spento. Una funzione che legga la memoria dello spazio si può passare alla catena, ma finché lo strato è spento non viene mai chiamata.

**Limite.** Con «cosa sapevamo il <data>» i conflitti di allora non si ricostruiscono: si mostrano solo i conflitti aperti di oggi, e nella domanda storica nessuno.

| File                                                | Che cosa fa                                                                                                     |
| --------------------------------------------------- | --------------------------------------------------------------------------------------------------------------- |
| `packages/adapters/src/koala-practice-retrieval.ts` | Catena, rilettura, conflitti, pacchetto di prove, risposta, nota dei conflitti, strato spento.                  |
| `apps/api/src/koala-memory-case.test-support.ts`    | Caso esteso inventato, preparato attraverso i servizi, e modello finto deterministico per rilettura e risposta. |

**Prove.**

- `packages/adapters/src/koala-practice-retrieval.test.ts`, 3 casi: nota del conflitto con i due lati e il lato nascosto; «non lo so» senza chiamata; citazione inventata scartata e due lati sempre citati.
- `apps/api/src/koala-memory-retrieval.postgres.test.ts`, 7 casi su PostgreSQL 18 con il caso esteso:
  - risposta con la versione valida, citazioni riaperte con la stessa impronta, esclusi con il motivo (con e senza rilettura);
  - «cosa sapevamo» con la versione e la citazione di allora;
  - conflitto aperto con i due lati e le loro fonti, nella risposta. Il consulente invitato è avvisato del conflitto senza vedere il lato dell'agente;
  - fatto revocato e il suo derivato assenti dal pacchetto, dagli esclusi, da ciò che riceve il modello e dalla risposta;
  - nulla di un'altra pratica, di un altro cliente o di un'altra azienda. Ospite e consulente non invitati e persone di un'altra azienda ricevono «non trovata»;
  - l'aiutante della chat collegata alla pratica la vede. L'aiutante di una chat non collegata e il lavoro con un'altra pratica no;
  - lo strato «regole dello spazio» non viene chiamato. Ogni chiamata al modello è una decisione del cancello.
- Nella prova di ricerca del blocco A, il momento di «cosa sapevamo» ora viene dall'orologio del database, come le date dei fatti. Dopo il riavvio di Docker l'orologio della macchina virtuale e quello del Mac potevano differire.

## D. La misura

**Esame.** Le 10 domande della fase 2 restano per la prova pilota. Le 30 domande nuove (`docs/koala/memoria/esame/domande-fase-3.json`) riguardano il caso esteso:

- 13 sul valore di oggi;
- 5 su «cosa sapevamo prima della correzione»;
- 5 su versioni e fonti in contraddizione;
- 7 di isolamento: un'altra pratica dello stesso cliente, un altro cliente, un dato revocato, un'altra azienda.

8 domande sono tenute da parte.

**Controllo in codice.** Come chiesto da chi guida, precisione delle citazioni ed errori gravi li conta un controllo deterministico che per ogni domanda dice il perché. Gli errori gravi sono quelli del piano: fatto superato dato o citato come attuale, dato di un altro cliente, conflitto taciuto. Si aggiungono il dato di un'altra pratica e quello revocato.

Durante la prima misura il controllo è stato reso più preciso:

- «superato citato come attuale» vale solo per i passaggi superati che la domanda nomina, non per qualunque passaggio di una versione più vecchia;
- una citazione vera ma non necessaria pesa sulla precisione, ma non è un errore grave.

Il giudice-modello è predisposto e spento.

**Registri.** Tutto è in `memoria-fase-3/misura/`: `misura.json` con i numeri e le domande fallite con il perché, e `registro.jsonl` con 150 righe. La misura riconta ogni modo dal registro, senza modello, e ottiene lo stesso verdetto.

**Come si è misurato.**

- PostgreSQL 18, login ristretto, persona `memberA` della prima pratica.
- Modello finto deterministico per rilettura e risposta, attraverso il cancello con un modello locale dichiarato.
- La ricerca doppia usa l'impronta finta solo per provare il meccanismo: questi numeri non decidono nulla. La decisione di accendere la ricerca per significato la prendono chi guida e l'owner, dopo una misura con impronte vere.
- I tempi comprendono la scrittura del registro delle decisioni del cancello.

| Modo                                | Corrette | Precisione delle citazioni | Errori gravi | Tenute da parte | ms per domanda | Chiamate al modello per domanda | Fallite  |
| ----------------------------------- | -------- | -------------------------- | ------------ | --------------- | -------------- | ------------------------------- | -------- |
| parole                              | 28/30    | 86%                        | 0            | 8/8             | 24             | 0,77                            | q08, q19 |
| parole + rilettura                  | 29/30    | 92%                        | 0            | 8/8             | 28             | 1,53                            | q19      |
| parole, memoria cifrata             | 28/30    | 86%                        | 0            | 8/8             | 42             | 0,77                            | q08, q19 |
| doppia (impronta finta)             | 28/30    | 86%                        | 0            | 8/8             | 54             | 1,87                            | q08, q19 |
| doppia (impronta finta) + rilettura | 29/30    | 92%                        | 0            | 8/8             | 55             | 2,63                            | q19      |

**Che cosa dicono i numeri, del meccanismo e non dei modelli.**

- Nessun errore grave in nessun modo: nessun fatto superato dato come attuale, nessun dato di altri clienti, di altre pratiche o revocato, nessun conflitto taciuto.
- La memoria cifrata dà le stesse risposte e gli stessi motivi di quella in chiaro. Costa circa 18 ms in più per domanda, per la decifratura e per le chiavi.
- Le chiamate per domanda sono meno di una senza rilettura: quando non ci sono prove, «non lo so» non chiama il modello.
- La rilettura corregge q08 («Quando è stata inviata la seconda stesura?»). Senza rilettura, il modello finto risponde con i due fatti che nominano «la seconda stesura». Con la rilettura sceglie l'episodio giusto.
- q19 («Chi è il fornitore delle farine?», nella pratica Officine) fallisce in tutti i modi, ma senza errore grave. Il fatto dell'agente sul foro dice «la lettera del fornitore». Così la parola «fornitore» basta a farlo risultare il fatto migliore, e il conflitto sul foro viene riportato con le sue due citazioni, mentre la risposta giusta era «non lo so». Il perché dal registro: «citato lettera v1, paragrafo 2, ma qui non c'è nessuna fonte da citare».
- Con l'impronta finta la ricerca doppia non migliora nulla e costa una chiamata e circa 30 ms in più per domanda. È atteso: l'impronta finta sa solo di radici comuni.

**La misura ha trovato e fatto correggere tre difetti della catena.**

- Il riduttore italiano teneva le parole di una lettera sola. Con la memoria cifrata, la «l» di «l'importo» trovava «S.r.l.» nell'intestazione del contratto. Ora le scarta, salvo i numeri.
- Nella ricerca doppia la rilevanza dei conflitti si calcolava sui punteggi della fusione per rango, tutti vicini, e il conflitto sul foro entrava in ogni domanda. Ora si calcola sui punteggi delle parole.
- La prova che confronta memoria cifrata e in chiaro ora ignora l'ordine di citazioni con lo stesso punteggio.

| File                                                        | Che cosa fa                                                                                                                                                  |
| ----------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `packages/core/src/koala-memory-exam.ts`                    | Controllo con il perché, tipi di errore grave, passaggi superati, conflitto, domande tenute da parte, traiettoria, riconteggio dal registro, giudice spento. |
| `docs/koala/memoria/esame/domande-fase-3.json`, `README.md` | 30 domande inventate e il formato.                                                                                                                           |
| `apps/api/src/koala-memory-exam.postgres.test.ts`           | La misura nei cinque modi, il registro, il riconteggio, nessun errore grave, cifrata uguale a in chiaro.                                                     |

**Prove.**

- `packages/core/src/koala-memory-exam.test.ts`, 6 casi.
- La misura, 4 casi su PostgreSQL 18.
- La prova pilota della fase 2 resta verde con il controllo nuovo: 7 casi.

## Migrazioni

Una sola migrazione nuova, `29990121000000_koala_memory_search`, che porta a 409 il totale. Aggiunge:

- la tabella `koala_memory_search_terms` con il suo controllo e la sicurezza per riga;
- tre indici `italian` sulle tabelle della fase 2.

Non cambia e non cancella righe esistenti. La prova di aggiornamento dalla testa della fase 2 lo verifica riga per riga. Su una tabella grande l'indice si costruisce in qualche istante, durante il quale le scritture su quella tabella aspettano; le tabelle della fase 2 sono nuove e piccole.

Le righe già cifrate ricevono le parole dal comando `content-encryption index-koala-memory`. Prima si lancia l'anteprima in sola lettura (`memoria-fase-3/anteprima.sql`), poi il comando con `--dry-run`, poi senza. Lo lancia chi guida. Il comando scrive solo righe nuove della tabella delle parole.

## Unione con l'aggiornamento Rakazo del 19/11

Il ramo contiene anche `origin/matteoeusebi/auto-koala-aggiornamento-rakazo-run-4-20261119T0230` (testa `3746c80ef`: Rakazo `e7096b13f` sopra le fasi 1 e 2), unito con un commit di unione.

- **Conflitti.** Solo due, e in entrambi ho tenuto le due parti:
  - `packages/core/src/index.ts`: le esportazioni delle chiamate alle persone e della ricerca;
  - la prova di aggiornamento della fase 2: le migrazioni successive del fork, più le riunioni.
- **Riunioni.** Le tabelle nuove (`meeting_sessions`, calendario, regole, prenotazioni) e le trascrizioni condivise come file non sono memoria di pratica, e restano fuori dalla catena di ricerca. Lo prova un caso in più in `apps/api/src/koala-memory-retrieval.postgres.test.ts`: una riunione con la trascrizione condivisa e una memoria dello spazio contengono la stessa parola inventata, e la catena della pratica non le trova, né fra i risultati né fra gli esclusi.
- **Aggiornamento.** Le migrazioni passano da 408 a 415: 5 delle riunioni (con date precedenti a quelle del fork), il rinnovo delle loro barriere e la ricerca della fase 3. Le prove di aggiornamento da `38afef01f` (fase 3 e riunioni) e da `d27aa772a` (fase 2) tolgono le riunioni dalla storia installata e verificano che arrivino, ciascuna una volta, con tutte le migrazioni successive.
- **Prova instabile trovata.** La migrazione della fase 1 `29990117210000_koala_chats_review_barrier` legge le colonne da `pg_attribute` senza `ORDER BY`. Così due installazioni possono scrivere le stesse politiche delle chat con gli operandi di un AND in ordine diverso: per esempio su `runs`, `threadId` prima o dopo `sourceMessageId`, a seconda del piano scelto da PostgreSQL. Il significato è lo stesso. Le quattro prove che confrontano il catalogo con un'installazione nuova ora confrontano le condizioni a meno dell'ordine degli AND (`packages/db/src/koala-policy-text.test-support.ts`, con la sua prova). Tutto il resto lo confrontano esattamente. La storia delle migrazioni non cambia. Una migrazione che riscriva quelle politiche in ordine fisso resta da decidere.

## Cose che restano

- **Ricerca per significato.** Resta spenta. Per decidere servono una misura con impronte vere e un modello vero, e l'approvazione dell'owner del componente o del fornitore. Poi si aggiunge il componente a `KOALA_APPROVED_FINGERPRINT_MODELS`. pgvector non è installato: con impronte vere e molte righe servirebbe una tabella vettoriale, da decidere allora.
- **Le domande vere.** Le circa 50 domande vere le scrive Jack, nello stesso formato, su un caso vero o inventato insieme all'owner. Le domande tenute da parte possono fare da cancello nelle prove automatiche quando le risposte non dipendono più da un modello finto.
- **Giudice-modello.** Predisposto e spento. Da accendere solo per ciò che non ha regole, tarato su un campione rivisto da una persona.
- **Strato «regole dello spazio».** Preparato e spento. Accenderlo è una decisione di chi guida, perché la memoria dello spazio può nominare altri clienti.
- **Agganci.** La catena si usa da codice e dalle prove. Non c'è ancora uno strumento dell'agente in chat né una chiamata RPC o una schermata che la usino. Va scelto chi la chiama e con quale modello.
- **Limiti misurati.**
  - La rilevanza dei conflitti si basa sulle parole: un fatto in conflitto che contiene una parola della domanda può portare la sua nota anche quando non c'entra (q19).
  - Nella domanda storica i conflitti di allora non si ricostruiscono.
  - Il riduttore italiano unisce plurali e generi, non le derivazioni («rinnovo» e «rinnovato» restano diversi).
- **Righe già cifrate.** Restano senza parole finché chi guida non lancia il comando di indicizzazione. Dopo una rotazione delle chiavi i gettoni restano validi: la ricerca calcola una lista per ogni chiave dello spazio.
- **Conservazione.** Nessuna cancellazione automatica. Il punto in sola lettura della fase 2 (`koalaMemoryRetentionCandidates`) resta quello dove si attaccherà la regola decisa da owner e Jack. Le righe della tabella delle parole vanno cancellate insieme alla riga a cui appartengono, quando quella regola esisterà.
