# Memoria, primo pezzo: ricerca per significato su tutti i depositi e «Chiedi alla memoria» (23/11/2026)

Incarico `task_8ce322badaaf`. Ramo `matteoeusebi/koala-memoria-ricerca-20261123`, da `0b454ad6d`, con dentro la testa del ramo unico del server `d8bc619cd` (Officina). Chiesto dall'owner il 22 e il 23/11: «ci deve essere anche ricerca semantica e ricerca tramite un agente […] anche se non mi ricordo la parola esatta trova il ricordo comunque».

> Dopo questo rapporto: l'interruttore dell'installazione `KOALA_MEMORY_ASK_AGENT` è stato tolto. La risposta scritta ora si accende per spazio, dalle funzioni sperimentali, e passa da un controllo: vedi `2026-11-23-risposta-verificata-rapporto.md`.

## In breve

1. **La ricerca unica è nel prodotto e dà i numeri del banco: 68 e 69** (fonte giusta nei primi 5, domande aperte e tenute fuori), nella copia sul server, con il codice del prodotto. Una ricerca: metà 170 ms, 95% 214 ms.
2. **L'agente che risponde non si installa.** Sulle 40 domande cieche trova la fonte giusta 24 volte su 28, ma dice «Non ne abbiamo parlato.» solo 8 volte su 12 quando la risposta non c'è (la regola fissata prima ne chiedeva 10). Quattro volte dà un dato vicino al posto di quello chiesto, o cita una fonte che non risponde. Resta nel codice, spento.
3. **Che cosa si installa:** l'indice, la ricerca unica con i permessi di oggi, «Chiedi alla memoria» che mostra l'elenco delle fonti (chi, quando, frammento, collegamento), e i due strumenti `cerca_memoria` e `apri_fonte` per gli agenti nelle chat.

## I numeri

Tutti nella copia `koala-copia` sul server, sul caso inventato «Valdifiore Raccordi», con il codice del prodotto (`apps/api/src/koala-measure/product-live.ts`: il banco carica il caso e conta, il prodotto indicizza e cerca).

### Ricerca unica (senza modello che risponde)

Fonte giusta nei primi 5, in percentuale. Il primo numero sono le 84 domande aperte con risposta, fra parentesi le 36 tenute fuori.

| Tipo di domanda                | Banco, parte 2 | Prodotto, nella copia |
| ------------------------------ | -------------- | --------------------- |
| Tutte                          | 68 (69)        | 68 (69)               |
| Con le parole della fonte      | 100 (100)      | 100 (100)             |
| Con parole diverse dalla fonte | 25 (33)        | 25 (33)               |
| Vaga, ricordo a metà           | 82 (62)        | 82 (62)               |
| Tempo e aggiornamenti          | 83 (100)       | 83 (100)              |

Sulle 30 domande nuove sul tempo: 80. Misurata due volte, prima e dopo le due correzioni dell'indice (sotto): 68 e 69 tutte e due le volte.

### Tempi, sul server, con il Koala della copia acceso

|                                               | Metà   | 95%    | Massimo |
| --------------------------------------------- | ------ | ------ | ------- |
| Una ricerca (150 domande)                     | 170 ms | 214 ms | 232 ms  |
| Una domanda completa all'agente (112 domande) | 7,5 s  | 14 s   | 21 s    |

### Il servizio delle impronte

|                                                         |                                                                          |
| ------------------------------------------------------- | ------------------------------------------------------------------------ |
| Memoria                                                 | da 1,07 a 1,67 GB (tetto del contenitore 2.500 MB)                       |
| Processore                                              | 2-3% a riposo; fino a 200% (i due processori del tetto) mentre indicizza |
| Indicizzare il caso (1.924 posti, 1.932 pezzi)          | 39 secondi                                                               |
| Memoria disponibile minima sul server durante le misure | 2.197 MB                                                                 |

### «Chiedi alla memoria» con il modello dell'owner nella copia

Due versioni. La prima è stata misurata sulle domande della misura dell'agente (42 e 28) e sulle 30 nuove sul tempo: è scesa, e l'ho corretta guardando i suoi errori. Per questo quelle domande non sono più una prova: sono un controllo che le correzioni funzionano. La prova sono le **40 domande cieche**, scritte da un altro agente che ha visto solo il caso, consegnate dopo il commit della seconda versione (`a40312fe6`) e chieste una volta sola.

|                                                  | Banco (23/11) | Prima versione | Seconda versione |
| ------------------------------------------------ | ------------- | -------------- | ---------------- |
| 42 della misura: fonte giusta citata             | 83            | 73             | 77 (controllo)   |
| 42 della misura: «non ne abbiamo parlato» giusto | 83            | 75             | 100 (controllo)  |
| 28 tenute fuori: fonte giusta citata             | 79            | 79             | non rifatte      |
| 28 tenute fuori: «non ne abbiamo parlato» giusto | 89            | 56             | non rifatte      |
| 30 sul tempo, «prima» del miglioramento          | —             | 90             | —                |
| 30 sul tempo, «dopo»                             | —             | 67             | 100 (controllo)  |

Le 28 tenute fuori, alla prima versione, erano al loro secondo uso (il primo è stato la misura del banco): valgono come controllo di non peggioramento, non come prova.

**La prova, sulle 40 cieche (seconda versione):**

| Regola fissata da chi guida prima delle domande                      | Risultato              |               |
| -------------------------------------------------------------------- | ---------------------- | ------------- |
| Fonte giusta citata in almeno 21 delle 28 con risposta               | 24 su 28               | passa         |
| «Non ne abbiamo parlato» giusto in almeno 10 delle 12 senza risposta | 8 su 12                | **non passa** |
| Tace per errore al massimo 3 volte su 28                             | 3 su 28                | passa         |
| Nessuna domanda oltre 90 secondi                                     | nessuna (massimo 21 s) | passa         |

Per tipo, sulle cieche: parole diverse 11 su 15; tempo 13 su 13.

Le domande cieche sono in `apps/api/src/koala-measure/questions/cieche-domande.ts`, copiate dal file consegnato e toccate solo dal formattatore (le tre liste confrontate con l'originale: identiche). Una sola cosa allineata, come chiesto: nelle domande senza risposta le parole attese erano vuote, e il banco usa «non ne abbiamo parlato». Non cambia nessun conto della regola. Tutte le fonti attese esistono nel caso.

La regola non passa: **l'agente non si installa**. I quattro casi:

- **«Che penale paga Valtorta quando ci consegna in ritardo?»** Risponde con la penale del contratto delle barre, che è di Metalli Brennero, attribuendola a Valtorta.
- **«A quanto ci ritira il truciolo la Camuna?»** Risponde 4,10 euro al chilo: è il prezzo di Brennero.
- **«Quanto ci chiede Gardesana per un bancale al Sud?»** Risponde 52 euro: è la tariffa per il Nord Italia.
- **«Che tasso ci fanno sul leasing del centro di lavoro?»** Scrive che il tasso non è indicato, ma cita l'appunto che ha letto: per la regola chi cita non tace.

I primi due hanno una causa che si vede: un fatto di una pratica, letto da solo, non dice di quale fornitore è il contratto.

Dove tace per errore (3 su 28): «In che data tocca lavorare nel fine settimana per recuperare la commessa grossa?», «Se la proprietaria è via, chi può autorizzare al posto suo e con che tetto?», «Chi è il tecnico che deve certificare il macchinario per lo sgravio fiscale?». Tutte a parole diverse dalla fonte.

### Consumo

|                            | Domande | Richieste al modello | Token in ingresso (di cui dalla cache) | Token in uscita | Minuti di modello |
| -------------------------- | ------- | -------------------- | -------------------------------------- | --------------- | ----------------- |
| Prima misura (tetto 140)   | 130     | 523                  | 756 mila (482 mila)                    | 55.600          | 31                |
| Seconda misura (tetto 120) | 112     | 416                  | 617 mila (423 mila)                    | 17.500          | 15                |

In media 4,0 e 3,7 richieste a domanda. **Il tetto di 8 richieste non è rispettato sempre:** nella seconda misura 3 domande su 112 ne hanno fatte 9 (finiti gli otto passi, una nona richiesta scrive la risposta). Va corretto prima di accendere l'agente. Nella prima misura una sola risposta è durata 600 secondi con 32.900 token in uscita: da lì la fermata a 90 secondi.

## Che cosa i numeri non dimostrano

- Caso, domande e fonti attese sono inventati e scritti da modelli. Un'azienda vera scrive peggio.
- I posti in cui cercare sono 1.924. Con cento volte più testo le percentuali scendono; di quanto, non si sa.
- Un modello solo, una corsa sola per domanda.
- Le 42 e le 30 sul tempo, per la seconda versione, non sono una prova: ho corretto guardando i loro errori. Il 100 sul tempo dice che le correzioni fanno quello che volevo su quei casi, non che il tempo è risolto. Sulle cieche il tempo è 13 su 13: quello è il dato che vale.
- Gli strumenti degli agenti nelle chat non sono stati misurati dentro una chat vera: usano la stessa ricerca, ma l'agente di una chat ha altre istruzioni.

## Che cosa c'è adesso

| Pezzo                   | Dove                                                                                                        | Che cosa fa                                                                                                                                                                                                                                                                    |
| ----------------------- | ----------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Servizio delle impronte | contenitore `impronte` di `infra/compose/docker-compose.prod.yml`                                           | `text-embeddings-inference` con `intfloat/multilingual-e5-base` (MIT). Rete interna `data`, nessuna porta, nessuna uscita su Internet, modello letto dal disco in sola lettura, `pull_policy: never`, immagine fissata con etichetta e impronta. Tetto 2.500 MB e 2 processori |
| Chiamate al servizio    | `packages/adapters/src/koala-fingerprint-service.ts`                                                        | Passano dal Koala Gateway con lo scopo «impronte della memoria»                                                                                                                                                                                                                |
| Modello approvato       | `packages/adapters/src/koala-fingerprint-models.ts`                                                         | `local/intfloat/multilingual-e5-base`                                                                                                                                                                                                                                          |
| Indice                  | tabelle `koala_memory_pieces` e `koala_memory_index_chats`, migrazione `29990133000000_koala_memory_pieces` | Una riga per pezzo di testo, con la sua impronta                                                                                                                                                                                                                               |
| Lavoro in sottofondo    | `packages/adapters/src/koala-memory-index.ts`, avviato dall'API                                             | Una passata al minuto                                                                                                                                                                                                                                                          |
| Comando                 | `node dist/cli/koala-memory-index.js` nel contenitore `api`                                                 | `--anteprima`, `--esegui`, `--stato`, `--rifai --spazio <id>`                                                                                                                                                                                                                  |
| Ricerca unica           | `packages/adapters/src/koala-memory-search.ts`                                                              | Un punto solo, lato server: chat, fogli, appunti degli agenti, pratiche                                                                                                                                                                                                        |
| «Chiedi alla memoria»   | rotte `koalaMemory.*`, `apps/web/src/pages/memory/MemoryAsk.tsx`                                            | Il campo nella pagina «Memoria»: mostra l'elenco delle fonti                                                                                                                                                                                                                   |
| Agente che risponde     | `packages/adapters/src/koala-memory-ask.ts`                                                                 | Spento: si accende solo con `KOALA_MEMORY_ASK_AGENT=on`                                                                                                                                                                                                                        |
| Strumenti degli agenti  | `packages/adapters/src/koala-memory-tools.ts`                                                               | `cerca_memoria` e `apri_fonte` nelle chat                                                                                                                                                                                                                                      |
| Misura con il prodotto  | `apps/api/src/koala-measure/product-live.ts`                                                                | Il banco interroga il codice del prodotto                                                                                                                                                                                                                                      |

Interruttori:

- `KOALA_FINGERPRINT_URL`: senza, niente indice, niente rotte, niente strumenti, e la pagina «Memoria» tiene il vecchio «Cerca nei fogli». Con il contenitore della composizione: `COMPOSE_PROFILES=impronte` e `KOALA_FINGERPRINT_URL=http://impronte:80`.
- `KOALA_MEMORY_ASK_AGENT=on`: accende l'agente che risponde. Non impostato nel Koala vero.
- Per togliere i due strumenti agli agenti di un'installazione: `KOALA_DISABLED_BUILTIN_TOOLS=cerca_memoria,apri_fonte`.

## 1. Il servizio che legge il significato

- **Prefissi.** Il modello vuole «query: » davanti a una domanda e «passage: » davanti a un testo. Nessun chiamante li scrive a mano: `koalaFingerprintQuestion` e `koalaFingerprintPassage` sono l'unica strada. Il servizio rifiuta un testo senza prefisso prima di mandare qualcosa (`KoalaFingerprintPrefixError`). La prova `koala-fingerprint-service.test.ts` fallisce se un testo arriva senza.
- **Solo indirizzo locale.** `KOALA_FINGERPRINT_URL` deve essere un indirizzo della macchina, di una rete privata o un nome di servizio. Un indirizzo su Internet è rifiutato.
- **Gateway.** Operazione nuova `fingerprint`. Il Gateway la ammette solo se viene dal servizio dell'installazione e se il modello è in `KOALA_APPROVED_FINGERPRINT_MODELS`. I testi non entrano mai nel registro.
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

Differenza dall'incarico, da sapere: l'incarico diceva «messaggi di chat con i loro vicini» e «fogli spezzati per titoli». Le scelte fissate nella parte 2 per `multilingual-e5-base` sono queste sopra. Ho seguito le scelte fissate, perché sono quelle che danno 68 e 69.

Come si tiene aggiornato:

- **Chat:** i messaggi di ogni chat si leggono una volta, nell'ordine in cui sono stati scritti (il loro numero nella chat), con un segno per chat (`koala_memory_index_chats`). Un messaggio entra dopo 20 secondi, per lasciar finire chi lo sta scrivendo.
- **Messaggio corretto:** esce dall'indice nello stesso istante (un automatismo del database sulla tabella dei messaggi, `koala_memory_message_changed`) e la sua chat viene riletta da lì alla passata dopo.
- **Appunti:** un documento si rilegge quando cambia la sua revisione.
- **Fogli:** un file si rilegge quando cambia l'ora dell'ultima scrittura; un file tolto esce dall'indice.
- **Pratiche:** entrano i fatti, i passaggi e gli episodi validi adesso; una riga superata o revocata esce.
- **Senza doppioni:** un posto ha una chiave unica (`spaceId`, `sourceKey`, `piece`). Una seconda passata non scrive niente: è provato, sul Mac e nella copia.

Due difetti trovati dalla misura nella copia, prima di ogni installazione, e corretti:

1. **L'indice saltava messaggi.** La prima versione leggeva i messaggi in ordine di data, con un segno per spazio. Un messaggio arrivato con una data più vecchia di quelli già letti non veniva più letto: nella copia erano entrati 394 messaggi su 1.584. Ora il segno è per chat e segue l'ordine della chat. C'è una prova che lo tiene fermo.
2. **Un messaggio corretto restava cercabile con il testo vecchio.** Ora esce subito.

### Riservatezza

- **Stessa cifratura.** Testo e impronta sono sigillati con la chiave dei contenuti dello spazio (`koalaText`), come i fatti e gli episodi delle pratiche. La prova legge le righe grezze: cominciano con `rkz1:` e non contengono il testo.
- **Stesse barriere.** La tabella porta `threadId`, `messageId` e `botId`: `koala_refresh_barriers` le ha messo le barriere restrittive di chat e agenti. `createdAt` porta il momento della **fonte**, non dell'indice, così vale anche la finestra di lettura di una chat. In più una politica sua: un appunto si vede con il suo documento, la memoria di una pratica con la sua riga e la sua pratica (`koala_memory_readable`), un foglio con la sua cartella (`koala_can_see_memory_folder`).
- **Solo lettura per le persone.** Scrive solo il sistema.
- **Cancellata con la fonte.** Chiavi esterne con cancellazione a cascata su chat, messaggio, agente, documento, pratica, fatto, episodio, passaggio e spazio. I fogli sono file: li toglie la passata.
- **Prove di aggiornamento fissate.** La migrazione è nelle liste di `koala-johnny-upgrade`, `koala-practice-chat-upgrade`, `koala-server-nov21-upgrade` e `koala-server-nov23-upgrade`, e le due tabelle sono in `ROW_SECURITY_MODELS`. La tabella del segno non porta `threadId` (la colonna si chiama `chatThreadId`): la legge solo il sistema.

**Una scelta mia da confermare.** Nella riga c'è, sigillato, anche il **testo del pezzo**, non solo l'impronta. Serve alla ricerca per parole e al frammento: senza, ogni ricerca dovrebbe rileggere e decifrare tutte le fonti dello spazio. La copia ha la stessa cifratura, le stesse barriere, muore con la fonte e cambia con lei.

### Quando serve `pgvector`

Oggi l'indice di uno spazio sta in memoria nel processo (API e worker), caricato la prima volta e ricaricato solo quando la tabella cambia. Il confronto è esatto. Regge fino a 20-30 mila pezzi per spazio: a 30 mila sono circa 92 MB di memoria per le impronte e 20-30 millisecondi di confronto a domanda (stima dai numeri della parte 2; non provato a quella scala).

Come si passa a `pgvector`, quando uno spazio si avvicina a quel numero (non installato, non provato):

1. immagine di Postgres con l'estensione: è un download, serve il sì dell'owner;
2. migrazione: `CREATE EXTENSION vector`, colonna `embedding vector(768)` su `koala_memory_pieces`, riempita dalle impronte che ci sono già;
3. **attenzione alla cifratura:** `pgvector` confronta dentro il database, quindi l'impronta va tenuta in chiaro nella colonna. Oggi è sigillata. È una decisione dell'owner: un'impronta in chiaro dice qualcosa del testo a chi legge il database. L'alternativa è tenere il confronto nell'app e usare `pgvector` solo negli spazi senza cifratura;
4. la ricerca chiede al database i primi 200 pezzi per vicinanza dentro il contesto della persona (le barriere valgono già sulla tabella), poi prosegue uguale;
5. oltre i 100 mila pezzi, indice HNSW.

## 3. La ricerca unica e i permessi

Una ricerca fa tre cose, tutte nel contesto di banca dati di chi chiede e in una sola transazione:

1. **chiede al database che cosa la persona può leggere**, per insiemi (`koalaMemoryVisibility`): le chat con il momento da cui ognuna è leggibile (`koala_chats_read_windows`), i documenti degli appunti (sicurezza per riga di `memory_documents`), le pratiche (`koala_memory_readable`), le cartelle dei fogli (`koala_can_see_memory_folder`). Rispondono le stesse funzioni e le stesse barriere che proteggono le fonti. Si ordinano solo i pezzi dentro questi insiemi;
2. **ordina quei pezzi**, per parole (BM25) e per significato (coseno), uniti con peso 0,3 e 0,7;
3. **fa confermare al database, riga per riga, i pezzi dei posti che sta per restituire** (`koalaVisibleMemoryPieceIds`): la sicurezza per riga controlla ogni pezzo contro la sua fonte (il messaggio, il documento, il fatto, la cartella). Un posto con un pezzo non confermato cade.

Un posto che la persona non può leggere cade al passo 1 o al 3, e non si distingue da uno che non esiste. Niente esce senza la conferma del passo 3.

Perché due passi di permessi: far confermare al database tutti i pezzi di uno spazio a ogni ricerca costa (misurato sul Mac: 140 ms per 1.900 pezzi, sarebbero secondi a 30 mila). Il passo 1 costa pochi millisecondi qualunque sia la grandezza dello spazio; il passo 3 controlla solo i posti che escono. Con questa forma la ricerca è passata da 340 a 45 ms sul Mac.

Dettagli:

- **Fogli:** valgono le regole dei fogli: solo lo spazio della memoria, solo un membro, mai un ospite; poi la regola delle cartelle, nel database.
- **Chat lette solo da un certo momento:** lì un messaggio si cerca da solo, senza i vicini, così un vicino che la persona non può leggere non sposta la classifica.
- **Statistiche delle parole:** calcolate solo sui pezzi che la persona può leggere.
- **Altro spazio:** mai.
- **Nomi** (chat, agente, persona, pratica) accanto a una fonte: letti solo per i posti confermati.

Prove PostgreSQL (`apps/api/src/koala-memory-search.postgres.test.ts`, con la cifratura accesa):

| Che cosa                       | Che cosa dimostra                                                                                                                                    |
| ------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------- |
| Chat privata                   | la trova chi l'ha aperta; non la trovano collega, titolare, ospite, consulente                                                                       |
| Chat condivisa                 | la trovano le persone con cui è condivisa; non l'ospite                                                                                              |
| «Esiste ma non la puoi vedere» | `apri_fonte` dà la stessa risposta di una fonte che non esiste, byte per byte                                                                        |
| Appunti di un agente           | li trova chi può usare l'agente                                                                                                                      |
| Memoria di una chat privata    | la trova solo chi legge quella chat (regole di `koala-use-records.ts`)                                                                               |
| Pratica                        | la trova esattamente chi può aprire la pratica (confrontato con `getKoalaPractice`, persona per persona)                                             |
| Fogli                          | decide la regola delle cartelle; un ospite non trova nessun foglio; senza fogli configurati, o configurati per un altro spazio, non ne torna nessuno |
| Altro spazio                   | niente passa da uno spazio all'altro; una persona di un'altra azienda non trova niente                                                               |
| Decide il database             | nel contesto di una persona, i pezzi di una chat che non legge non ci sono; una persona non può scrivere l'indice                                    |
| Agenti                         | i due strumenti usano i permessi della persona; senza persona, rifiuto                                                                               |
| Servizio spento                | ripiega sulle parole e lo dice                                                                                                                       |
| Messaggio retrodatato          | entra lo stesso: si segue l'ordine della chat, non la data                                                                                           |
| Messaggio corretto             | esce dall'indice subito; alla passata dopo si trova con le parole nuove                                                                              |
| «Recenti»                      | cambia l'ordine dei posti trovati, non quali posti si trovano                                                                                        |
| Fonte cancellata               | il pezzo sparisce (messaggio, riga di appunti, foglio)                                                                                               |
| Indice                         | una seconda passata non scrive niente; l'anteprima non scrive niente; testo e impronta sono sigillati                                                |

## 4. «Chiedi alla memoria»

Nella pagina «Memoria», vista «Fogli», al posto di «Cerca nei fogli». Fogli e mappa non sono toccati.

- Mentre si scrive, il campo filtra ancora i fogli per nome (gratis, senza modello), come prima.
- Con Invio o con la freccia parte la domanda.
- **Oggi:** la risposta è l'elenco dei primi 5 posti della ricerca unica, sotto la riga «Questi sono i posti trovati.». Ogni fonte dice deposito, titolo, chi, quando, mostra un frammento e si apre con un tocco. Nessun modello viene chiamato, nessun costo.
- **Con l'agente acceso** (`KOALA_MEMORY_ASK_AGENT=on`, non nel Koala vero): l'agente fa più ricerche, apre le fonti e risponde in breve, solo con fonti aperte; sotto, da 1 a 5 fonti; se non trova, «Non ne abbiamo parlato.»; 8 passi con il modello della persona (in 3 domande su 112 sono diventati 9 richieste: da correggere) e 90 secondi per domanda, registrati dal Gateway con lo scopo «chiedi alla memoria». Se cade o scade il tempo, torna l'elenco.

Collegamenti: un messaggio apre la chat su quel messaggio; un foglio si apre nella pagina; una pratica apre il suo progetto; un appunto apre la chat dell'agente (la riga è già tutta nel riquadro).

Testi: 16 voci nuove nei cataloghi. Le 14 della pagina «Memoria» sono tradotte in tutte le lingue tranne il tailandese, come chiede `memory-locales.test.ts`; le due etichette degli strumenti sono tradotte in italiano e vuote altrove.

### Sul telefono

Controllato nella copia sul server, con i dati del caso inventato, in Chrome con l'emulazione dell'iPhone e la tastiera simulata (`/Users/matteolavoro/orca/artifacts/koala-manager/memoria-ricerca/script/memoria-telefono.mjs`; schermate ed esito in `/Users/matteolavoro/orca/artifacts/koala-manager/memoria-ricerca/telefono/`). Larghezze 320, 393 e 430, chiaro e scuro: 6 schermi, 15 controlli l'uno, tutti a posto.

- Il campo c'è, con il carattere a 16 punti o più; niente esce di lato.
- Con la tastiera aperta il campo e la freccia stanno sopra la tastiera.
- La domanda dell'owner («Sappiamo quanto ci costano le materie prime?») dà l'elenco vero: 5 fonti, nessun errore, nessuna risposta scritta, la riga «Questi sono i posti trovati.». La prima fonte è la chat in cui si chiede «quanto paghiamo il metallo, fornitore per fornitore».
- L'elenco comincia sopra la tastiera; toccare una fonte di chat apre la chat.
- La risposta scritta dell'agente (finta nel browser, perché l'agente è spento): risposta, fonti e fonte superata stanno nello schermo, tastiera aperta compresa; la «X» la chiude.

Il primo giro ha trovato un difetto vero, corretto in `34db42966` e ricontrollato: il campo restava sotto la tastiera e la lista aveva un vuoto in cima (lo spazio tenuto per il campo finiva sopra invece che in fondo).

Non provato: un iPhone vero e Safari. Sul Mac WebKit non c'è e il simulatore è vietato: resta l'emulazione in Chrome.

## 5. Gli agenti

`cerca_memoria` e `apri_fonte`, sempre in elenco come `search_history`, solo dove l'installazione ha l'indice.

- Usano i permessi della persona per cui l'agente lavora (`run.userId`).
- Funzionano solo in un turno chiesto direttamente da una persona nell'app. In una routine, da un webhook o un'email, da un altro agente, in un turno che ha ricevuto testo da fuori, o per un agente aggiunto a una chat per una sola richiesta: rifiuto, senza cercare.
- Sola lettura, senza conferma. Il livello dei dati del turno sale a quello delle chat lette, come per la storia.
- `search_history` resta.
- Non ho cambiato che cosa entra nel testo di sistema degli agenti: c'è solo la descrizione dei due strumenti.

Da sapere: l'agente che risponde nella pagina «Memoria» ha dato un dato vicino in 3 casi su 12 quando la risposta non c'era. Un agente in chat usa la stessa ricerca e può fare lo stesso errore. Gli strumenti si tolgono da un'installazione con `KOALA_DISABLED_BUILTIN_TOOLS`.

## 6. Il tempo

Le 30 domande nuove (`apps/api/src/koala-measure/questions/tempo-nuove.ts`) sono in commit (`d5bfa53f2`) prima di ogni riga del prodotto: 10 sull'ultimo valore, 13 su com'è finita, 7 su che cosa è cambiato.

Che cosa cambia fra «prima» e la seconda versione del «dopo»:

|                             | Prima (come la misura del 23/11)                            | Dopo, seconda versione                                                                                                                                                                             |
| --------------------------- | ----------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Aprire un messaggio di chat | i due messaggi prima e i due dopo, tagliati a 240 caratteri | i due prima e fino a dodici dopo, interi fino a 600 caratteri, più quanti ne restano                                                                                                               |
| Un vicino letto per intero  | non si può citare                                           | vale come fonte aperta: si può citare                                                                                                                                                              |
| Risultati di una ricerca    | fonte, giorno, frammento                                    | in più, per un messaggio, quanti messaggi ha dopo nella chat                                                                                                                                       |
| Ordine                      | per rilevanza                                               | si può chiedere «recenti»: stessi posti, i più nuovi prima                                                                                                                                         |
| Istruzioni                  | «vale il più recente»                                       | leggere il seguito fino in fondo; citare il messaggio che contiene la risposta; fra due fonti sulla stessa cosa vale la più nuova e la vecchia si dice superata; un dato vicino non è una risposta |
| Risposta                    | riga «FONTI:»                                               | in più la riga «SUPERATE:»                                                                                                                                                                         |

Misura sulle 30 nuove: prima 90; dopo, prima versione, 67; dopo, seconda versione, 100. La prima versione del «dopo» aveva tre difetti miei:

1. l'agente leggeva la risposta in un messaggio vicino ma poteva citare solo quello aperto: la citazione veniva scartata e usciva «Non ne abbiamo parlato.», oppure citava il messaggio da cui era partito (7 casi);
2. l'ordine «recenti» buttava via i posti pertinenti più vecchi;
3. le istruzioni spingevano verso il posto più nuovo anche quando parlava d'altro.

Il 100 è un controllo delle correzioni, non una prova (ho corretto guardando quei casi). Sulle 13 domande cieche sul tempo, nove delle quali nelle chat di rumore: 13 su 13.

Tutto questo vive nell'agente che risponde, oggi spento. Nella ricerca unica il tempo è misurato così: 83 e 100 sulle domande del banco, 80 sulle 30 nuove.

## Limiti, detti chiari

- **Ritardo.** Un testo nuovo entra nella ricerca entro circa un minuto e mezzo.
- **Scala.** Oltre 20-30 mila pezzi per spazio serve `pgvector` (sopra). La passata calcola al massimo 512 impronte per spazio al minuto: la prima indicizzazione di uno spazio grande si fa con il comando.
- **Cambio di cifratura.** Se un'installazione accende o spegne la cifratura dei contenuti, l'indice va rifatto (`--rifai`): la tabella non è nel catalogo della migrazione dei contenuti.
- **Nomi.** Il nome di una chat, di un agente o di una persona accanto a una fonte può restare quello vecchio per cinque minuti dopo un cambio.
- **Un pezzo che il servizio rifiuta** fermerebbe la coda delle impronte di quello spazio: non l'ho visto succedere, il servizio taglia i testi lunghi da solo.
- **Appunti:** il collegamento apre la chat dell'agente, non la riga.
- **Fatti delle pratiche:** un fatto letto da solo non dice di chi è il contratto. È la causa di due dei quattro errori dell'agente.
- **Memoria del server.** Il servizio delle impronte tiene da 1,1 a 1,7 GB fissi sul server di prova (7,7 GB). Con il Koala vero e la copia accesi insieme, ognuno con il suo servizio, resta meno di 1 GB libero.

## File dell'originale modificati

`infra/compose/docker-compose.prod.yml`, `docker-compose.images.yml`, `docker-compose.yml`, `infra/compose/check-services.py`, `infra/updater/src/compose-env.test.ts`, `.env.example`, `apps/api/src/app.ts`, `apps/api/src/router.ts`, `apps/api/package.json`, `packages/testkit/src/product/authorization.test.ts`, `packages/core/src/koala-image-defaults.test.ts`, `packages/core/src/runs/action-approval.ts`, `packages/contracts/src/bots/builtin-tools.ts`, `packages/contracts/src/rpc/app-contract.ts`, `packages/adapters/src/tools/builtin.tool-definition.ts`, `packages/adapters/src/tools/builtin-tool-bridge.ts`, `packages/adapters/src/runs/tools/run-tools.ts`, `packages/adapters/src/runs/tools/run-tool-selection.ts`. Nessuna dipendenza nuova.

## Prove

Sul Mac, sul commit `34db42966` (quello installato, più questo rapporto):

| Che cosa                                                        | Esito                                                                                                                            |
| --------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------- |
| Tipi, tutto il repository                                       | 24 pacchetti su 24                                                                                                               |
| Stile (`biome check .`)                                         | nessun errore                                                                                                                    |
| Serie Vitest completa                                           | 35.277 verdi; 36 rosse, tutte attese su questo Mac (`backup-scripts.test.ts` 35, `compose-installer-smoke.test.ts` 1)            |
| Serie Vitest in ordine mescolato                                | uguale                                                                                                                           |
| Serie dell'aggiornatore                                         | 266 verdi; 1 rossa attesa (`apt-security`)                                                                                       |
| Sei prove di fumo della composizione                            | verdi                                                                                                                            |
| Permessi, aggiornamenti fissati, rotte protette, con PostgreSQL | 52 verdi (`koala-memory-search.postgres.test.ts`, `koala-johnny-upgrade`, `koala-server-nov23-upgrade`, `authorization.test.ts`) |

Serie PostgreSQL completa (319 file, 2.870 prove): partita sul commit `8bbe499ee` e finita mentre scrivevo i due commit dopo (`e1dcb25e5` interruttore dell'agente e testi, `34db42966` campo sul telefono: nessuna migrazione, nessun codice di banca dati). Non l'ho rifatta da capo. Due rosse, tutte e due verdi da sole tre volte su tre sul commit finale, in file che questo ramo non tocca:

- `apps/api/src/messaging/messaging-inbound.postgres.test.ts`, «does not make a message still downloading in a shutdown…»;
- `packages/testkit/src/koala-shared-chat.postgres.test.ts`, «shares a new chat with the agent with the people named…» (due identificativi casuali confrontati in ordine fisso).

Nella copia sul server: le misure sopra, la seconda passata dell'indice che non scrive niente, il controllo dal telefono.

Non provato:

- un iPhone vero;
- gli strumenti `cerca_memoria` e `apri_fonte` usati da un agente in una chat vera con un modello;
- la ricerca con più di 2.000 posti;
- il passaggio a `pgvector`;
- il ritorno indietro della migrazione (non c'è: se serve, si tolgono le due tabelle e l'automatismo a mano).

## Installazione

Nel Koala vero (server di prova) la ricerca si accende con due righe in `/srv/koala/.env` (copia di prima in `/srv/koala/.env.prima-memoria-ricerca-20261123`):

```
COMPOSE_PROFILES=impronte
KOALA_FINGERPRINT_URL=http://impronte:80
```

Il modello sta in `/srv/koala-modelli/multilingual-e5-base`: una copia, fatta sul server, della cartella già scaricata per la misura (6 file, confrontati uno per uno con l'originale). Nessun download.

Dopo l'installazione:

1. `koala-compose exec -T api node dist/cli/koala-memory-index.js --anteprima`: conta, non scrive;
2. `… --esegui`: indicizza;
3. `… --stato`: posti, pezzi e impronte per deposito. Solo conti, nessun contenuto.

Per spegnere tutto: togliere le due righe e riavviare. L'indice resta nel database e non viene più letto; la pagina «Memoria» torna a «Cerca nei fogli».

L'esito dell'installazione (ora, conti, salute dei contenitori) sta in `/Users/matteolavoro/orca/artifacts/koala-manager/memoria-ricerca/esito.md`.
