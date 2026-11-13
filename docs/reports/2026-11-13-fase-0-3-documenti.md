# Passo 0.3 — Documenti, indice e ricerca con permessi

Data: 13 novembre 2026. Ramo: `matteoeusebi/koala-manager-fase0-fondamenta`.
Base trovata: `146582f`. Implementazione verificata: `9161cdcc6bccdbf89c4acf986c8399ef6092dbe9`.

## Esito

**Implementazione locale completata: 260 prove superate**, composte da 69 unità, 178 integrazioni sul database, 12 percorsi browser e una verifica reale separata con Ollama. Nessuna prova finale fallita o saltata. Tutti i comandi richiesti terminano con codice 0. Copertura del pacchetto di regole `packages/core`: istruzioni 100%, rami 98,18%, funzioni 100%, righe 100%.

Consegna al coordinatore per la rilettura, senza push, merge, PR o pubblicazione. Nessun sottoagente, servizio esterno, account esterno o software di sistema installato. Le cinque migrazioni precedenti sono inalterate; questo passo ne aggiunge sei. Nessuna modifica a wiki, istruzioni degli agenti, design, piani o disegni.

## Residui del passo 0.2

Prima della correzione è stata eseguita `tests/db/residues.test.ts`: **13 fallite e 1 riuscita su 14**, codice 1, in `residues-before.log`. La corsa speculare era già protetta dal blocco introdotto nel passo 0.2: la prova è passata subito e non viene attribuita una correzione inesistente. Dopo la migrazione dei residui, tutte le 142 prove database allora presenti sono passate.

| Richiesta | Risultato e verifica |
| --- | --- |
| Solo il titolare concede o revoca la gestione agenti | Trigger su inserimento e aggiornamento di `memberships`, codice `KA007`, concessore e data registrati. Amministratore e capo reparto non concedono il permesso ad altri. La schermata Azienda mostra chi lo ha concesso e quando; solo il titolare vede il controllo modificabile. |
| Eliminazione dell’autore | `agents.created_by`, `agent_versions.created_by` e `published_by` sono nullable con `ON DELETE SET NULL`. Eliminato realmente un account autore tramite Auth Admin: scheda e versione pubblicata sono rimaste, senza autore. Le altre modifiche delle versioni restano vietate. |
| Corsa speculare del capo reparto | Nomina aperta in una transazione, retrocessione concorrente: la seconda attende e riceve `KM003`, «Togli prima l’incarico di capo reparto». Conservata anche la prova nel verso precedente. |
| Un solo percorso di pubblicazione | Controllo del catalogo delle funzioni: solo `private.release_agent_version` aggiorna lo stato. Trigger d’inserimento: soltanto bozza, massimo progressivo più uno, dati di pubblicazione vuoti, anche per `service_role`. Revocato `TRUNCATE` sulle due tabelle degli agenti. |
| Traccia del ritiro | `agent_restorations` conserva azienda, agente, versione di partenza e arrivo, attore e data. La scheda mostra lo storico. |
| Pubblicazione del contenuto letto | Il comando richiede l’impronta SHA-256 del contenuto e dei documenti assegnati. La lettura dell’officina restituisce contenuto e impronta nella stessa fotografia SQL. Una modifica di un secondo gestore provoca `KA006`, con invito a rileggere. Firma precedente senza impronta rimossa. |
| Sentinella RLS | Rifiutati anche `OR true`, `OR 1=1` e `auth.uid() IS NOT NULL` isolato. La sentinella è un controllo strutturale, **non una garanzia** di correttezza di qualunque espressione SQL. Le prove funzionali restano necessarie. |
| Inviti revocati | Eliminato anche l’invitato confermato con segnaposto password, senza appartenenze né altri inviti validi. Password e conferma nella stessa scrittura consumano il segnaposto se esiste un’appartenenza. Il browser continua a mostrare l’errore di invito dopo la cancellazione dell’account. |
| Dettagli dell’officina | Nuova bozza con nota vuota; origine letta dal dato; nome, ruolo e descrizione modificabili dai gestori. Un collega senza permesso riceve `agent_versions: []` anche chiedendo schede e versioni annidate nella stessa richiesta. |

La chiusura di un’intera azienda resta **lavoro della fase 6**: non è stata introdotta un’API che cancelli storici o aggiri l’immutabilità. La pulizia delle fixture usa esclusivamente il proprietario del database locale e riabilita i trigger nella stessa transazione.

## Documenti e permessi

Nuove tabelle finali: `documents`, `document_versions`, `document_access`, `document_chunks`, `agent_version_documents`, `agent_restorations` e `access_events`. Tutte hanno `company_id NOT NULL` e RLS. L’inventario pubblico finale comprende 15 tabelle; `profiles` resta l’eccezione globale già documentata nei passi precedenti.

- Ogni membro carica documenti. Sono presenti i valori di origine `uploaded`, `connected` e `generated`; i comandi di questo passo creano solo `uploaded`.
- Le versioni conservano file, nome originale, tipo, dimensione, SHA-256, numero, autore, date e stato di elaborazione. Il file di una versione non viene sovrascritto. Il numero atteso impedisce di caricare inconsapevolmente sopra una versione concorrente. Un contenuto identico nella stessa azienda viene segnalato senza una seconda versione identica.
- `private.can_read_document` è il predicato unico di lettura, usato da RLS, Storage e ricerca. Accetta anche un elenco di persone: tutte devono appartenere all’azienda e avere accesso. Un elenco vuoto o contenente un’identità non valida non concede accesso.
- L’accesso può comprendere azienda, più reparti e più persone. Chi ha caricato il documento conserva la lettura. Titolare e amministratore vedono che esiste, ma il ruolo da solo non concede versioni, testo o file.
- **Decisione esplicita del coordinatore:** gli accessi hanno livello `read` o `write`. Il secondo concede nuove versioni e nuovi tentativi, non modifica dell’accesso o archiviazione. Queste ultime spettano al caricatore e al titolare. Anche il titolare deve poter leggere per aggiornare un contenuto. L’amministratore non cambia gli accessi per il solo ruolo.
- La ricerca gira come utente, in una funzione `SECURITY INVOKER`. Il database materializza prima i pezzi autorizzati, poi calcola i punteggi. La chiave di servizio non può leggere le nuove tabelle di contenuto o eseguire la ricerca. Il suo unico impiego nella pipeline è completare stato e indice con una funzione che restituisce `void`.
- La ricerca combina similarità coseno e testo italiano. Usa soltanto la versione pronta con numero più alto di ogni documento attivo. Una nuova versione fallita lascia ricercabile la precedente. Gli accessi vengono riletti a ogni richiesta: non sono copiati nei pezzi.
- Bucket Storage `documents` privato, percorsi `azienda/documento/versione`, regole di lettura equivalenti al documento. Inserimento solo sul percorso di una versione riservata, in attesa e scrivibile. Niente aggiornamento, cancellazione o sovrascrittura tramite il client della persona. Il download applicativo genera, con quel client, un collegamento di 60 secondi.
- L’assegnazione alla bozza richiede gestione agenti e lettura del documento. Pubblicando, l’elenco si fissa e partecipa all’impronta confermata; una nuova bozza lo copia. La ricerca limitata a un agente usa l’elenco della versione pubblicata, sempre intersecato con gli accessi attuali della persona.

### Reparti riservati e registro unico

Durante la verifica è stata riprodotta una via indiretta: un amministratore senza accesso si assegnava al reparto e otteneva la lettura. Il coordinatore ha deciso la regola seguente, implementata nella sesta migrazione e verificata prima con **6 prove rosse**, poi con 9 verdi.

1. Un amministratore non aggiunge, nomina o rimuove se stesso da alcun reparto. Un altro amministratore può assegnarlo a un reparto non riservato; il titolare può gestirlo in entrambi i casi.
2. `departments.is_reserved` parte da `false`. Solo il titolare cambia la scelta; nei reparti riservati solo lui assegna, nomina o rimuove persone. Rendere riservato un reparto conserva gli appartenenti già presenti. Un blocco sulla riga del reparto impedisce che una scelta concorrente della riservatezza venga ignorata dall’assegnazione.
3. `access_events` unifica modifiche delle appartenenze ai reparti, riservatezza, accessi ai documenti e concessioni/revoche della gestione agenti. L’intermedia `document_access_events` viene migrata e rimossa: esiste un solo registro degli accessi.
4. Il database registra azienda, attore, nome dell’attore, evento, destinatario, reparto/documento, data e dettagli. Gli identificativi storici non impediscono la cancellazione degli account. Nessun ruolo API scrive direttamente il registro o richiama la funzione privata di registrazione. Aggiornamento, cancellazione e troncamento sono vietati; la lettura RLS spetta solo al titolare.
5. In Azienda tutti vedono «Reparto riservato: solo il titolare decide chi ne fa parte», modificabile solo dal titolare. Il caricamento avvisa che gli amministratori possono aggiungere persone ai reparti non riservati. La pagina **Registro degli accessi**, raggiungibile da Azienda solo per il titolare, mostra eventi e prima/dopo degli accessi, con pagine da 50 eventi.

**Rischio residuo accettato dal coordinatore:** un amministratore può invitare un secondo account e assegnarlo a un reparto non riservato, ottenendo accesso ai documenti del reparto. Non viene dichiarato risolto. Le contromisure previste sono il registro leggibile dal titolare e i reparti riservati.

## Elaborazione, modelli e difese

`packages/documents` espone l’ingresso unico `processDocumentVersion`, trasferibile al motore della fase 1. Il caricamento valida prima il file, riserva una versione, carica nello Storage e avvia subito l’elaborazione sul server. I passaggi aggiornano `pending`, `processing`, `ready` o `failed`; la scheda consente di riprovare un errore. Il completamento controlla il token del tentativo e salva pezzi e stato pronto atomicamente.

Formati: testo UTF-8, Markdown e PDF con testo. Immagini, scansioni senza testo, file vuoti, PDF falsi e altri formati hanno errori italiani. Limite predefinito 10 MiB, riducibile tramite `DOCUMENT_MAX_BYTES`; database e bucket mantengono il tetto di 10 MiB. Altri limiti espliciti: 500 pagine PDF e 2 milioni di caratteri estratti. La verifica SHA-256 del file scaricato precede l’indicizzazione.

Divisione in pezzi da circa 1200 caratteri, sovrapposizione di 160, preferenza per paragrafi e parole. Markdown conserva titoli/sezioni; PDF conserva pagina e posizione. Il testo non viene eseguito, valutato come codice o usato come istruzione di un modello generativo. L’estrattore usa testo e operatori grafici di PDF.js, senza eseguire azioni JavaScript del PDF.

Una sentinella segnala formule italiane e inglesi di istruzioni nascoste, caratteri invisibili, testo PDF con modalità invisibile e testo bianco rilevabile. I pezzi restano indicizzati e vengono restituiti marcati. **È un primo filtro, non una garanzia**: non ricostruisce ogni combinazione di sfondo, sovrapposizione, trasparenza o offuscamento di un PDF.

`packages/models` contiene il collegamento compatibile OpenAI a `/v1/embeddings`, configurato con indirizzo e chiave server. Modello `bge-m3`, vettori di 1024 dimensioni, risposta validata e richieste con timeout. Modello e dimensione sono registrati sui pezzi. Integrazioni e browser usano `deterministic-test`; i modelli distinti non si mescolano nella ricerca. La sostituzione non è attivabile in produzione tramite la variabile delle prove.

Non è stato chiamato alcun modello che scrive testo. Una sola prova reale separata ha chiamato Ollama già installato con `bge-m3`: **1 riuscita, 1024 dimensioni verificate, codice 0, 2,39 secondi**. Nessun modello scaricato. Senza `RUN_OLLAMA_TEST=1` questa prova viene saltata intenzionalmente.

### Librerie e fonti

| Elemento | Versione verificata | Fonte e impiego |
| --- | --- | --- |
| `pdfjs-dist` | **6.5.438**, esatta nel manifest e nel lockfile | [Metadati npm della versione](https://registry.npmjs.org/pdfjs-dist/6.5.438), [esempi ufficiali PDF.js](https://mozilla.github.io/pdf.js/examples/). Estrazione testo e indizi grafici; requisito Node compatibile con Node 22.23.2 locale. |
| `@napi-rs/canvas` | **1.1.1**, dipendenza transitiva di PDF.js | [Metadati npm](https://registry.npmjs.org/@napi-rs/canvas/1.1.1), confermati da `pnpm list -r pdfjs-dist @napi-rs/canvas --depth 2` e lockfile. Nessuna installazione di software di sistema. |
| `vector` / pgvector | **0.8.2**, già nell’immagine locale | Versione letta da `pg_extension`; [guida Supabase alla ricerca combinata](https://supabase.com/docs/guides/ai/hybrid-search). Indici HNSW e GIN italiano. |
| `pgcrypto` | **1.3**, già presente | Versione letta da `pg_extension`; impronte SHA-256 SQL della conferma di pubblicazione. |
| Ollama, API compatibile OpenAI | Installazione già disponibile, modello `bge-m3` presente | [Documentazione ufficiale della compatibilità](https://docs.ollama.com/api/openai-compatibility). Nessun nuovo SDK: il connettore usa `fetch`. |
| Storage Supabase | SDK esistente `@supabase/supabase-js` **2.119.0** | [Controllo degli accessi ufficiale](https://supabase.com/docs/guides/storage/security/access-control). Bucket privato, RLS e collegamenti a scadenza. |

Zod, Next, React, TypeScript, Vitest e Playwright erano già nello stack; nessun cambio di stack. I due nuovi pacchetti interni riusano Zod esistente. I tipi del database sono rigenerati dallo schema locale.

## Prove funzionali

| Area | Evidenza |
| --- | --- |
| Separazione aziende | Inventario RLS di tutte le 15 tabelle; query, inserimenti e aggiornamenti fuori ambito; nessuna versione, pezzo, ricerca o file per l’altra azienda. Provati anche percorsi Storage con prefisso errato e URL pubblico. |
| Permessi interni | Reparto escluso, amministratore e titolare senza lettura; permessi `read`/`write`; revoca con ricerca e nuova firma immediatamente negate; accesso di più persone con controllo per tutti. |
| API diretta | Ricerca SQL tramite API utente con vettore identico al pezzo protetto: nessun risultato. Ruolo di servizio senza lettura dei contenuti né esecuzione della ricerca. |
| Versioni e citazioni | Nuova pronta sostituisce la vecchia nella ricerca; nuova fallita conserva la precedente, poi il nuovo tentativo la sostituisce. Documento noto: contenuto, documento, versione e pagina 2 corretti. |
| Formati | Testo, Markdown e PDF funzionanti; scansione, formato escluso, duplicato e contenuto sospetto verificati. Il pezzo sospetto resta ricercabile e marcato. |
| Agenti | Assegnazione e rimozione in bozza, rifiuto di documento non leggibile, elenco pubblicato immutabile e nuova bozza con copia. Cambiare l’elenco cambia l’impronta da confermare. |
| Reparti e registro | Autoassegnazione, autonomina e autorimozione negate in entrambi i tipi di reparto; assegnazione di altri consentita solo nel non riservato; scelta riservato solo titolare; corsa concorrente; attori corretti; lettura negata ad amministratore/membro; immutabilità e conservazione dopo eliminazione dell’account. |
| Browser, uscita del passo | Luca carica un PDF per Commerciale, cerca e trova citazione «Pagina 2, pezzo 2», scarica; Fabio di Magazzino non trova né vede il documento; Luca gestore assegna il documento alla bozza e pubblica. Provati inoltre errore scansione, avviso sospetto, reparto riservato e registro solo titolare. |
| Regressione | Le 128 integrazioni e i 9 percorsi browser preesistenti restano nella suite e sono verdi. Le aspettative modificate riflettono il nuovo mandato su concessione agenti e firma della pubblicazione; nessuna prova preesistente eliminata. |

## Comandi e risultati effettivi

Log completi locali in `.local/phase03/`, ignorati da git. Conteggi letti dalle uscite reali, non stimati. Comandi Supabase e relativi wrapper eseguiti con `DOCKER_CONFIG="$PWD/.local/docker"`, socket Colima e CLI **2.122.0**. Durante il lavoro il collegamento globale `supabase` risultava passato a 3.1.0: il suo cambio `INBUCKET_URL`/`MAILPIT_URL` impediva l’avvio del wrapper. Sono stati usati i binari 2.122.0 già installati, anteponendo `/opt/homebrew/Cellar/supabase/2.122.0/bin` al `PATH`, senza installare o modificare strumenti globali.

### Giro finale

| Comando | Codice | Risultato dall’uscita |
| --- | --- | --- |
| `pnpm db:reset` | **0** | **11 migrazioni**, reset locale concluso; `final-db-reset.log`. |
| `pnpm db:types` | **0** | Tipi generati dopo la migrazione del registro; `types-audit.log`. |
| `pnpm lint` | **0** | Nessun errore o avviso; `final-lint.log`. |
| `pnpm typecheck` | **0** | **5 pacchetti**, route Next, script e prove; `final-typecheck.log`. |
| `pnpm test` | **0** | **5 file, 69 prove**; 89/89 istruzioni, 54/55 rami, 10/10 funzioni, 75/75 righe; `final-test.log`. |
| `pnpm test:db` | **0** | **12 file, 178 prove**, 17,53 secondi; `final-test-db.log`. |
| `pnpm test:e2e` | **0** | **12 prove**, 1,0 minuto, nessuna saltata; `final-test-e2e.log`. |
| `pnpm build` | **0** | Build completata: **12 route più proxy**, generazione 12/12; `final-build.log`. Eseguito con `scripts/with-local-env.ts` per l’ambiente locale. |
| `RUN_OLLAMA_TEST=1 pnpm test:ollama` | **0** | **1 file, 1 prova**, 2,39 secondi; `ollama.log`. |
| `supabase db lint --local` | **0** | `No schema errors found`; `sql-lint.log`. |
| `supabase db advisors --local --type all --level warn --fail-on error` | **0** | `No issues found`; `advisors.log`. |
| `pnpm exec tsx scripts/with-local-env.ts tsx scripts/check-client-secrets.ts` | **0** | **19 asset pubblici**, nessuna chiave di servizio; `client-secrets.log`. |
| `supabase stop`, poi avvio con le esclusioni iniziali | **0**, **0** | Ripristinati i cinque servizi iniziali; `final-stop.log`, `final-start-original.log`. |

Il numero 12/12 della build è quello delle operazioni di generazione, non una dichiarazione di 12 pagine statiche: le route autenticate restano dinamiche.

### Giri precedenti e correzioni

| Comando / log | Codice | Risultato e seguito |
| --- | --- | --- |
| `pnpm install`, `install.log` | 0 | Dipendenze dei due pacchetti interni e PDF.js risolte nel lockfile. |
| `pnpm test:db tests/db/residues.test.ts`, `residues-before.log` | 1 | **13 fallite, 1 riuscita** prima delle correzioni richieste. |
| Stessa suite, `residues-after.log` | 1 | **13 riuscite, 1 fallita**: espressione del controllo del catalogo troppo stretta, corretta per leggere l’aggiornamento reale. |
| `pnpm test:db`, `residues-all.log` | 0 | **142 riuscite**, residui e regressioni iniziali. |
| Suite documenti, `documents-initial.log` | 1 | Preparazione fallita, **22 saltate**: riferimento PL/pgSQL al nome locale non valido, corretto. |
| Suite documenti, `documents-second.log` | 1 | **21 riuscite, 1 fallita**: confronto del limite Storage restituito come bigint/stringa, corretto il cast nella prova. |
| `pnpm test:db`, `db-all-initial.log`; suite documenti, `documents-extra.log` | 0, 0 | **164 riuscite** nel primo giro completo; poi **27 riuscite** nella suite documenti ampliata. |
| `pnpm test`, `unit-initial.log` | 0 | **69 riuscite**. |
| `pnpm lint`, `lint-initial.log` | 1 | **3 errori**: componente dichiarato durante il rendering, sostituito da un valore JSX. |
| `pnpm lint`, `lint-second.log`, `lint-audit.log` | 0, 0 | Nessun errore o avviso. |
| `pnpm typecheck`, `typecheck-initial.log`, `typecheck-ui.log`, `typecheck-audit.log` | 2, 2, 2 | Opzione rimossa dall’API PDF.js 6 e tipi Node; valori nullable nelle fixture Auth; tupla di quattro persone. Corretti prima del giro finale. |
| `pnpm typecheck`, `typecheck-second.log` | 0 | Pacchetti e prove verificati. |
| `pnpm test:e2e`, `e2e-initial.log` | 1 | **7 riuscite, 2 fallite, 2 non eseguite**: errore dell’invito dopo account cancellato e verifica del fuoco. Destinazione d’errore e prova corretti. |
| `pnpm test:e2e`, `e2e-second.log` | 1 | **10 riuscite, 1 fallita** sulla verifica del fuoco; completata la diagnosi. |
| Prove focalizzate, `focus-probe.log`, `focus-second.log` | 1, 1 | **1 fallita** per giro: dopo cambio viewport il comando generico da tastiera perdeva il bersaglio. La prova ora riempie il campo tramite locator, preme Tab e verifica fuoco reale e bordo sul select successivo. |
| Suite browser documenti, `e2e-documents-final.log` | 0 | **2 riuscite**, prima dell’aggiunta del registro. |
| `pnpm build`, `build-initial.log` | 0 | Compilazione precedente al registro riuscita. |
| Suite registro, `access-audit-before.log` | 1 | **6 fallite** prima di introdurre campi e registro. Due tentativi preliminari non avevano avviato Vitest per il cambio del CLI globale; risolti usando il CLI locale già presente. |
| `pnpm test:db`, `test-db-audit.log` | 1 | **173 riuscite, 2 fallite**: il trigger nuovo anticipava il codice RLS per utenti fuori ambito. Aggiunto il controllo dell’azienda prima del controllo di autoassegnazione. |
| `pnpm db:reset`, `reset-residues.log`, `reset-documents.log`, `reset-fix.log`, `reset-audit.log` | 0 ciascuno | Migrazioni applicate nella pila locale durante lo sviluppo; ultimo reset completo riportato sopra. |
| `pnpm db:types`, `types.log`, `types-documents.log` | 0 ciascuno | Tipi aggiornati dopo i passaggi intermedi. |

Le uscite non nulle di sviluppo sono esplicite; **nessun comando richiesto resta non riuscito nel giro finale**.

## Schermate e differenze dai PNG

Letti `tokens.json` e `note.txt`; guardati `f0-07-documenti.png` e, per le citazioni, `f0-05-stanza-condivisa.png`. Verificate visivamente le catture Playwright `.local/phase03/documenti.png`, `ricerca.png` e `registro.png`.

- Conservati Geist, colori del tema, barra da 260 px, intestazione e pannello laterale da 372 px. Il pannello di caricamento resta allineato in alto; testo visibile in italiano, senza punti di separazione.
- L’elenco aggiunge lo stato di elaborazione; la scheda espone versioni, accessi, errori, avvisi, download e archiviazione reali. Il caricamento usa il selettore file nativo accessibile invece della rappresentazione statica del PDF.
- La scelta degli accessi comprende più persone/reparti e il permesso separato di aggiornare. Le spiegazioni sui reparti non riservati occupano spazio aggiuntivo rispetto al disegno.
- I soli formati attivi sono quelli del mandato: non appaiono finti documenti Word/Excel, collegamenti esterni o documenti generati. Titoli e persone vengono dai dati di prova.
- La casella di ricerca mostra pezzi con citazione e avviso, sotto l’elenco. Non simula la risposta di una chat né la stanza del PNG; da quel riferimento riprende la citazione identificabile.
- Documenti assegnati nella scheda Agenti e registro in Azienda sono sezioni operative aggiunte dal mandato. Le voci ancora future mantengono i segnaposto esistenti.
- Verificati viewport desktop e larghezza 390 px senza scorrimento orizzontale nella pagina Documenti; campi etichettati, stato vuoto, errori, conferme e passaggio da tastiera con fuoco visibile. Non eseguiti confronto pixel per pixel o audit completo con lettore di schermo.

## Limiti e stato della consegna

Non costruiti chat, stanze, tracce, banco di prova, memoria, motore separato di elaborazione, connettori, OCR o generazione di testo. Nessun documento reale utilizzato. La gestione della cancellazione dell’intera azienda resta alla fase 6.

L’elaborazione è sincrona sul server: un arresto del processo dopo la presa in carico può lasciare lo stato in elaborazione. Recupero dei tentativi interrotti e pianificazione durevole appartengono al motore della fase 1; il pulsante attuale riprova gli stati `failed`. Un errore di trasferimento senza file disponibile resta esplicito e non viene mascherato da un risultato pronto.

La revoca impedisce la ricerca successiva e l’emissione di un nuovo collegamento; una firma già emessa resta valida fino alla scadenza massima di 60 secondi. Non si possono revocare copie già scaricate. Resta inoltre il rischio accettato del secondo account amministrativo nei reparti non riservati, descritto sopra.

Non provati servizi remoti o produzione, altri browser, dispositivi fisici, carichi elevati, prestazioni dell’indice su grandi raccolte o ogni possibile PDF anomalo. La prova Ollama riguarda il collegamento reale e la forma dei vettori; le integrazioni deterministiche provano permessi e citazioni, non misurano la qualità semantica del modello.

Dopo le prove: **0 aziende, 0 utenti Auth, 0 documenti, 0 pezzi e 0 oggetti Storage** delle fixture residue. Le migrazioni e il bucket configurato restano. Supabase restituito ai cinque servizi iniziali: database, REST, Auth, Kong e raccoglitore di posta; Storage avviato per le prove e poi fermato. `pnpm db:start` comprende Storage per il prossimo utilizzo del passo 0.3. Nessun server di sviluppo sulla porta 3000. File generato `apps/web/next-env.d.ts` ripristinato; tipi dello schema conservati perché parte dell’implementazione. Commit convenzionali, nessun file di lavoro o segreto aggiunto al repository.
