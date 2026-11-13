# Passo 0.4a — Chat personali e stanze condivise

Data: 13 novembre 2026. Ramo: `matteoeusebi/koala-manager-fase0-fondamenta`. Base trovata: `533f5ea`. Implementazione verificata: `1dc83a5d2394b9650368ac7e4cd36eb574dcd671`.

## Esito

**Implementazione locale completata: 359 prove superate**, composte da 99 prove unitarie, 244 integrazioni sul database, 15 percorsi browser e una prova PDF con avvio di produzione. Tutti i comandi richiesti hanno un’ultima esecuzione con codice **0**; nessuna prova finale fallita o saltata. Consegna al director per la rilettura, senza push, merge o PR.

## Parte A — Residui del passo 0.3

Le prove database dei residui e la prova unitaria del limite PDF sono state scritte e viste fallire prima delle correzioni. La prova di produzione e le prove browser sono state aggiunte insieme all’implementazione, non prima. `part-a-before.log`: codice **1**, **7 fallite e 207 riuscite**, 214 prove in 15 file. `unit-before.log`: codice **1**, **1 fallita e 93 riuscite**, 94 prove in 8 file; cinque PDF partivano insieme invece dei due ammessi. I log sono nella cartella locale `.local/phase04/`, ignorata da git.

| Residuo | Correzione e prova |
| --- | --- |
| Uscita dall’azienda con reparti riservati | Nuova versione di `guard_membership`: solo un titolare rimuove la persona. L’amministratore riceve `KM005`, lo stesso messaggio dei reparti riservati. Aggiornata la prova che prima consentiva la rimozione; mantenuti i blocchi concorrenti e la protezione dell’ultimo titolare. |
| PDF prima dei controlli | `uploadDocument` prenota la versione nel database prima di chiamare l’estrattore. Appartenenza, accesso, scrittura e limite sono quindi già verificati. Un errore di estrazione lascia una versione fallita, conteggiata nel limite; non un caricamento invisibile al limite. Provati non membro, quota esaurita, persona/reparto di altra azienda con PDF invalido: il rifiuto dei permessi precede l’errore PDF. |
| Massimo due estrazioni | Due directory acquisite con `mkdir` atomico nella cartella temporanea dell’utente del server limitano anche processi Node distinti. Il terzo riceve «Sono già in lettura due PDF. Attendi qualche secondo e riprova.». Prova unitaria: due riusciti e tre rifiutati su cinque simultanei; integrazione: cinque caricamenti PDF reali paralleli con saturazione del limite. Nessuna coda senza limite. |
| Presa in carico | `claim_document_processing` controlla anche la scrittura della persona per cui opera il servizio, usando il predicato interno comune. Un membro con sola lettura viene rifiutato anche se il servizio tenta direttamente la presa in carico. |
| Nomi storici | Le fotografie `before` e `after` degli accessi conservano `department_name` e `person_name` letti dal database. La pagina preferisce questi nomi. Prova SQL con successive rinomine, prova unitaria della resa e prova browser del registro con nome storico diverso da quello corrente. Gli eventi più vecchi senza nome conservano il comportamento compatibile; non vengono inventati nomi storici. |
| Elaborazioni lunghe | Ogni lotto, fino a 32 pezzi, rinnova la presa in carico prima e dopo la richiesta di vettori. La funzione richiede il token del tentativo attuale. Provato che una presa in carico vecchia ma rinnovata non è più riprovabile e che i client non chiamano il rinnovo. |
| Processo PDF in produzione | `outputFileTracingIncludes` include processo separato, manifesto del pacchetto e dipendenze PDF.js. Risoluzione del percorso compatibile con Turbopack. La prova `tests/production/pdf.ts` controlla il manifesto della build e poi usa `next start`, accesso reale, caricamento PDF, pezzi indicizzati e download identico ai byte inviati. |

**Il tetto di memoria del sistema operativo va fissato alla messa in rete.** L’heap Node di 256 MB non limita tutta la memoria del processo. Restano tempo massimo, uscita limitata, nessuna variabile del server nel processo PDF e massimo due processi. Dopo un arresto forzato gli slot restano occupati per sicurezza: il README spiega come liberarli solo a server fermo, senza processi PDF attivi. La prova parallela non sostituisce una verifica di carico su più macchine.

## Parte B — Dati e permessi

Cinque migrazioni nuove; le quattordici precedenti non sono state modificate. Le cinque nuove tabelle sono `conversations`, `conversation_members`, `conversation_agents`, `messages` e `message_sources`: tutte con `company_id`, RLS e collegamenti composti dove il riferimento è aziendale. L’inventario pubblico passa a **20 tabelle**. Scritture dirette negate; operazioni tramite funzioni con controllo della persona e blocco della riga conversazione. Nessun ruolo amministrativo supera l’appartenenza.

- Chat personale: tipo, titolo, creatore, agente opzionale, stato e date; un solo membro. Le API non aggiungono membri e non permettono neppure l’uscita tramite i comandi delle stanze. Collega, amministratore e titolare esterni non la elencano e non ne leggono i dati.
- Stanze: ogni membro aggiunge colleghi della stessa azienda e agenti pubblicati. Creatore e titolare membro tolgono persone e agenti; ciascuno può uscire. Non serve il permesso dell’officina. Agenti di altra azienda e bozze sono rifiutati.
- Messaggi: autore e nome fotografato, testo, data, pubblico, destinatario, riferimento alla risposta, agenti chiamati. Esistono i tipi `person`, `agent`, `system`; questo passo scrive solo `person` e gli eventi `system` della stanza. I messaggi sono immutabili; la cancellazione dell’autore salva `body = NULL` e lascia il segnaposto e le fonti.
- Eliminazione di un account: i riferimenti ad autore e destinatario diventano null soltanto dopo la cancellazione del profilo. Testo, nome storico e pubblico restano immutati; il messaggio privato non diventa pubblico. La prova aggiuntiva è fallita prima della correzione (`account-before.log`: codice 1, 1 fallita e 23 riuscite); il tentativo di azzerare riferimenti a profili ancora esistenti rimane vietato.
- Fonti: documento, versione e pezzo opzionale, con vincoli che impediscono collegamenti fra documenti o aziende diversi. Una fonte può essere citata soltanto da chi la legge. Le risposte registrate tramite API ereditano anche le fonti del messaggio a cui rispondono.
- Il predicato unico dei documenti ha un nucleo interno per una lista esplicita di persone e l’ingresso pubblico con l’identità della sessione. La nuova forma `conversation` richiede appartenenza attuale per tutti, compreso chi ha caricato e il titolare. Nessuna concessione esterna può sostituire l’accesso della conversazione.
- `can_read_message` richiede appartenenza, pubblico del messaggio e leggibilità di tutte le fonti. La stessa regola filtra righe, fonti, relazioni annidate e conteggi. La lista recente usa soltanto l’attività leggibile dalla persona: un messaggio nascosto non sposta la stanza per lei.
- File e testi allegati sono documenti del passo 0.3. Stessa prenotazione, archivio privato, estrazione, indice, ricerca e limiti. I membri entrati dopo li vedono; chi esce li perde dalle API, dalla ricerca e dalle nuove richieste di download. Il titolare esterno non vede neppure la scheda del documento.
- L’anteprima d’ingresso restituisce un solo intero: quanti messaggi resteranno nascosti. Considera già visibili gli allegati della stanza a cui la persona sta per accedere. L’avviso sulla citazione verifica tutti i membri e viene ricontrollato dal server prima dell’invio.
- Ingresso e uscita producono messaggi di sistema e voci nel registro del titolare. Nel registro restano persona e data; nessun titolo, identificativo o contenuto della stanza. Gli eventi delle chat personali non vengono registrati come ingressi in stanze.

## Tempo reale: scelta e motivazione

Usato **Supabase Broadcast privato per persona e azienda**, con autorizzazione RLS su `realtime.messages`. Il topic è `koala:<company_id>:<user_id>`; una sessione può autorizzare soltanto il proprio topic in un’azienda di cui è membro. Non esiste una policy di pubblicazione per i client, né si pubblicano le nuove tabelle tramite Postgres Changes.

La documentazione ufficiale spiega che l’autorizzazione viene verificata all’ingresso e mantenuta nella connessione: un semplice canale di stanza non basta per revoche e pubblico diverso di ciascun messaggio. Per questo il database ricalcola i destinatari con `can_read_message` a ogni invio, anche per connessioni già aperte. Fonte consultata: [Realtime Authorization](https://supabase.com/docs/guides/realtime/authorization).

Il trigger del messaggio è differito alla fine della transazione: controlla le fonti già inserite. Chi non può leggere il messaggio non riceve neppure la notifica. A chi può leggerlo arriva solo `changed: true`; `realtime.send` aggiunge un UUID casuale di trasporto, verificato sia nella funzione locale sia nelle prove. Nessun testo, autore, titolo, ID di stanza, documento, messaggio o conteggio viene trasportato. Il browser rilegge tramite la propria sessione e RLS. Fonte: [Broadcast dal database e canali privati](https://supabase.com/docs/guides/realtime/broadcast).

I cambiamenti delle versioni degli allegati e degli accessi alle fonti notificano i lettori correnti; concedere una fonte rende leggibile la storia. La revoca impedisce le successive notifiche al destinatario escluso. La UI rinnova il token, aggiorna al ritorno del fuoco e offre un pulsante di ricaricamento in caso di errore. Non pretende di cancellare informazioni già lette o copie già scaricate.

`pnpm db:start` ora avvia anche Realtime. La CLI usata è quella del progetto, **3.1.0**; i comandi di avvio e reset usano `DOCKER_CONFIG="$PWD/.local/docker"` e `DOCKER_HOST="unix://$HOME/.colima/default/docker.sock"` come da README. Nessun modello scaricato e nessun programma di sistema installato.

## Schermate e prova di uscita

Guardati `f0-02-guscio.png`, `f0-05-stanza-condivisa.png`, `f0-05b-stanza-risposta-privata.png`, `f0-06-chat-personale.png`; letti token e note. Nuova pagina iniziale `/chat`, chat personale `/chat/[id]`, elenco e creazione `/stanze`, stanza `/stanze/[id]`. Conservati Geist, colori, barra da 260 px e pannello da 372 px. Catture locali: `.local/phase04/home.png`, `room.png`, `personal.png`.

La prova browser usa tre contesti distinti: Sara crea la stanza, aggiunge Luca e un agente pubblicato, scrive con completamento `@`, allega un file; Luca riceve messaggio e file senza ricaricare, risponde e allega un testo; Fabio esterno non trova né apre la stanza. Sara apre poi una chat personale dal campo iniziale; Luca non la elenca e non la apre. Secondo percorso: avviso sulle fonti, messaggio nascosto al terzo, messaggio privato e cancellazione senza testo residuo nel database.

Differenze dichiarate rispetto ai disegni:

- Dati reali delle fixture inventate, eventi di sistema e stati di attesa al posto delle risposte degli agenti. Nessuna risposta simulata. Il riquadro privato è usato per i messaggi umani privati; la risposta privata dell’agente resta al passo 0.4b.
- Controlli operativi nei pannelli espandibili: ingresso con conteggio, scelta agente, uscita, rimozione, file e testo. I moduli aperti allungano la pagina rispetto alla tavola statica. Il file usa il selettore nativo; il testo allegato compare anche nella cronologia, fino al limite del messaggio, con il documento completo collegato.
- Citazione tramite scelta del documento/versione; il pezzo preciso è supportato e provato nelle API e nei dati. Non è stato aggiunto un selettore grafico dei singoli pezzi né un comando grafico per rispondere a uno specifico messaggio.
- Scelta del destinatario privato aggiunta al compositore; i campi sono disabilitati durante l’invio e il destinatario resta selezionato. Cancellazione compatta sotto i propri messaggi. Gli agenti chiamati hanno uno stato sotto il messaggio, non una riga finta in cronologia.
- Stati vuoti, caricamento ed errore, campi etichettati, fuoco visibile, Invio e Maiusc+Invio. Verificata la chat a 390 px senza scorrimento orizzontale. Nessun «·» nei testi applicativi. Non svolti confronto pixel per pixel, audit completo con lettore di schermo o prove su altri browser.

## Prove e comandi

I conteggi seguenti sono letti dall’uscita effettiva. I log sono locali in `.local/phase04/`; non sono inclusi nel repository, perché l’avvio Supabase contiene anche le chiavi della pila locale.

| Comando | Codice | Uscita effettiva |
| --- | --- | --- |
| `pnpm db:reset` | **0** | **19 migrazioni**, pila locale ricreata; `reset-delivery.log`. |
| `pnpm db:types` | **0** | Tipi generati dal database locale; `types-final.log`. |
| `pnpm lint` | **0** | Nessun errore o avviso ESLint; `lint-delivery.log`. |
| `pnpm typecheck` | **0** | **5 pacchetti**, tipi delle route Next, script e prove; `typecheck-delivery.log`. |
| `pnpm test` | **0** | **9 file, 99 prove**, 3,28 secondi; `unit-final.log`. |
| `pnpm test:db` | **0** | **17 file, 244 prove**, 43,46 secondi; `db-delivery.log`. Include **5** prove WebSocket reali e la regressione aggiuntiva della cancellazione account. |
| `pnpm test:e2e` | **0** | **15 prove**, 1,3 minuti; `e2e-verified.log`. Il successivo adeguamento delle sole chiavi esterne dopo cancellazione account è verificato nell’ultima suite database completa. |
| `pnpm build` | **0** | **17 route più proxy**, generazione **15/15**, build completata; `build-final.log`. Le route autenticate sono dinamiche. |
| `pnpm exec tsx scripts/with-local-env.ts tsx tests/production/pdf.ts` | **0** | **1 prova PDF**, tracciamento, estrazione, indice e download verificati con `next start`; `production-final.log`. |
| `pnpm exec supabase db lint --schema public,private --level warning --fail-on error` | **0** | `No schema errors found`; `sql-lint-delivery.log`. Avvisi CLI preesistenti sulla futura rinomina delle opzioni signup. |
| `pnpm exec tsx scripts/with-local-env.ts tsx scripts/check-client-secrets.ts` | **0** | **22 asset pubblici**, nessuna chiave di servizio; `client-secrets.log`. |

Copertura V8 complessiva: istruzioni **97,42% (340/349)**, rami **94,08% (159/169)**, funzioni **97,22% (70/72)**, righe **99,25% (268/270)**. `packages/core`: **100%** istruzioni, **98,9%** rami, **100%** funzioni, **100%** righe. `packages/documents`: **94,91%**, **86,95%**, **93,93%**, **98,49%** rispettivamente. Soglia configurata dell’80% rispettata; la copertura delle regole SQL è provata funzionalmente, non presentata come copertura V8.

### Esecuzioni intermedie e correzioni

Le uscite non nulle di sviluppo sono esplicite; nessun comando richiesto resta non riuscito nella consegna.

| Esecuzione / log | Codice | Risultato e correzione |
| --- | --- | --- |
| `pnpm test:db`, `part-a-before.log` | 1 | **7 fallite, 207 riuscite** prima della parte A. |
| `pnpm test`, `unit-before.log` | 1 | **1 fallita, 93 riuscite**: limite PDF assente. |
| `pnpm test:db`, `db-a.log` | 1 | **2 fallite, 212 riuscite**: attese precedenti su fotografie senza nomi e scansioni senza prenotazione. Aggiornate alle regole nuove. |
| `pnpm test:db`, `db-b-existing.log`, `db-conversations.log`, `db-final.log` | 0 ciascuno | Rispettivamente **214**, **235**, **243** prove riuscite prima della regressione account aggiuntiva. |
| `pnpm test`, `unit-a.log`, `unit-b.log`, `unit-latest.log` | 0 ciascuno | Rispettivamente **94**, **98**, **98** prove riuscite. |
| `pnpm lint`, `lint-first.log` | 1 | **1 errore**: azzeramento dello stato in un effetto React. Spostato nel completamento dell’azione. |
| `pnpm lint`, `lint-second.log`, `lint-final.log`, `lint-verified.log` | 0 ciascuno | Nessun errore o avviso. |
| `pnpm typecheck`, `typecheck-ui.log`, `typecheck-second.log`, `typecheck-final.log` | 2 ciascuno | Compatibilità di `toSorted` e accessi ad array delle fixture potenzialmente vuoti. Usata copia con `sort`; aggiunte asserzioni dopo il controllo dei conteggi. |
| `pnpm typecheck`, `typecheck-db-tests.log`, `typecheck-verified.log` | 0 ciascuno | Pacchetti e prove verificati. |
| Suite Realtime, `realtime-first.log`, `realtime-second.log` | 1 ciascuno | **3 fallite, 2 riuscite** per giro. Corrette le connessioni di prova duplicate e l’attesa del payload: Supabase aggiunge un ID casuale di trasporto. Nessun ID del messaggio viene inviato. |
| Suite Realtime, `realtime-third.log` | 0 | **5 riuscite**, poi incluse nella suite completa. |
| Suite caricamenti, `pdf-uploads.log` | 0 | **16 riuscite**, compresi PDF paralleli oltre il tetto. |
| `pnpm test:e2e`, `e2e-first.log` | 1 | **6 fallite, 3 riuscite, 6 non eseguite**. Aggiornate le attese del vecchio guscio, etichette dei select e risoluzione del processo PDF nel bundle. |
| `pnpm test:e2e`, `e2e-second.log` | 1 | **1 fallita, 14 riuscite**. L’azzeramento del modulo poteva annullare il destinatario selezionato durante un invio. Campi disabilitati in attesa e destinatario controllato da React. |
| Suite conversazioni browser, `e2e-conversations-final.log` | 0 | **2 riuscite**, 24 secondi. |
| `pnpm test:e2e`, `e2e-final.log` | 1 | **2 fallite, 13 riuscite**. Una sostituzione dell’ordinamento aveva usato `updated_at` sui messaggi; ripristinato `created_at`. Successiva suite completa verde. |
| Suite conversazioni database, `account-before.log` | 1 | **1 fallita, 23 riuscite**: la protezione immutabile impediva il `SET NULL` delle chiavi esterne durante la cancellazione reale dell’account. Corretta l’eccezione esclusivamente per profili già rimossi; ultima suite completa verde. |
| `pnpm build`, `build-first.log`, `build-second.log` | 0 ciascuno | Build intermedie completate. |
| Prova produzione, `production-first.log` | 1 | Estrazione riuscita, prova fermata su URL relativo passato al client HTTP. Corretto il test costruendo l’URL assoluto. |
| Prova produzione, `production-second.log` | 0 | **1 riuscita**, poi ripetuta sulla build finale. |
| `pnpm db:reset`, `reset-a.log` | 0 | **15 migrazioni**, solo residui aggiunti. |
| `pnpm db:reset`, `reset-b.log`, `reset-final.log`, `reset-verified.log` | 0 ciascuno | **19 migrazioni** applicate nei giri intermedi. |
| `pnpm db:types`, `types-a.log`, `types-b.log`, `types-check-b.log` | 0 ciascuno | Tipi aggiornati dopo lo schema. |
| Arresto conservativo e `pnpm db:start`, `stop-for-realtime.log`, `start-realtime.log` | 0 ciascuno | Stessi servizi locali iniziali più Realtime. |


## Limiti della consegna

Nessuna chiamata a modelli che scrivono testo, risposta di agente, traccia, banco di prova o memoria. Nessun servizio remoto, account esterno, chiave acquistata o configurata, push, merge o PR. Nessuna modifica a `wiki/`, `AGENTS.md`, `CLAUDE.md`, design, piani o disegni. Nessun sottoagente.

Il campo `status` contempla `active` e `archived`; non è stata aggiunta una schermata di archiviazione delle conversazioni, non richiesta nell’incarico. La cancellazione dell’intera azienda e la gestione durevole dei lavori restano alle fasi previste. L’elaborazione dei documenti rimane sincrona. Gli eventi storici anteriori a questa migrazione non possono ricevere retroattivamente nomi non conservati.

La revoca nega immediatamente lettura, ricerca, nuove firme e successive notifiche. Resta il limite ereditato del passo 0.3: un URL Storage firmato già emesso vale fino a **60 secondi**. Non è una revoca delle copie già ricevute. Il canale non invia contenuti e non usa l’autorizzazione memorizzata come sostituto del controllo corrente.

La prova di produzione usa il vero pacchetto Next e un servizio HTTP locale di vettori deterministici, avviato e chiuso dalla prova. Non usa il selettore di sviluppo `KOALA_TEST_EMBEDDINGS`, ignorato in produzione, e non chiama Ollama o altri modelli. I dati temporanei della prova vengono rimossi. Non provati distribuzione remota, più macchine, carico elevato o qualità semantica degli embedding; la prova reale facoltativa di Ollama del passo precedente non è stata ripetuta.

## Stato restituito

Verifica finale delle fixture: **0 aziende, 0 utenti Auth, 0 conversazioni, 0 messaggi, 0 documenti e 0 oggetti Storage**. Le porte **3000 e 3001 sono libere**; nessun server di sviluppo o produzione della prova rimane in ascolto. Restano database, Storage, REST, Auth, Kong e raccoglitore di posta trovati all’inizio, più **Realtime**, tutti in esecuzione. Spazio libero finale: circa **16 GiB**.

File generato `apps/web/next-env.d.ts` ripristinato; tipi TypeScript dello schema conservati perché parte del cambiamento. Log, catture e dati temporanei restano ignorati da git. Il rapporto accompagna commit convenzionali; la consegna non include pubblicazione o modifica di servizi remoti.

## Correzioni dopo la rilettura di sicurezza

Tre migrazioni nuove (`20261113142057_phase04_security_predicates.sql`, `20261113142059_phase04_security_messages.sql`, `20261113142101_phase04_security_documents.sql`); nessuna migrazione esistente modificata. Prima le prove, viste fallire per il motivo giusto: `db-before.log` codice **1**, **17 fallite e 6 riuscite** su 23 prove nuove; `unit-before.log` codice **1**, **5 fallite e 80 riuscite** (dopo il rafforzamento, la prova degli slot falliva in 4 casi su 5); prova browser dell’etichetta vista fallire con la resa precedente (`e2e-label-before.log`, codice 1). Log in `.local/phase04-security/`, ignorata da git.

1. **Anteprima dei messaggi nascosti (alta).** `preview_conversation_member` rifiuta con lo stesso errore neutro (`42501`, `Conversation unavailable`) chi chiede per sé, per un membro, per un esterno, da non membro, su stanza inesistente o chat personale; vale solo per i membri di una stanza attiva, cioè chi può aggiungere persone; conta solo i messaggi che chi chiede legge (`can_read_message` per chi chiede) e che la persona non vedrebbe. Prove: `tests/db/conversations-preview.test.ts` «anteprima rifiutata…» e «il conteggio include solo messaggi leggibili da chi chiede» (privato fra due altri membri: la terza ottiene 0).
2. **Risposta a un messaggio nascosto.** La risposta a un messaggio privato diventa privata fra le stesse due persone (rifiutata a chi non è autore né destinatario). Il riferimento non è più una colonna di `messages`: sta in `private.message_replies` e si legge con il campo calcolato `reply_to_id`, che è nullo per chi non può leggere l’originale. Prove: `tests/db/conversations-replies.test.ts` (quattro prove con sessioni reali, compreso un dato storico «per tutti» che risponde a un privato).
3. **Slot PDF.** Ogni slot registra `pid`, ora di avvio e token; viene recuperato se il processo non esiste più o se supera il tempo massimo di estrazione più 30 secondi. Recupero con rinomina atomica; il rilascio tocca solo il proprio slot. README aggiornato. Prova: `packages/documents/src/pdf-slots.test.ts` «recupera i posti lasciati da un processo terminato» e altre quattro.
4. **Prove mancanti.** `tests/db/conversations-hidden.test.ts`: titolare e amministratore non ottengono messaggi, fonti, allegati, pezzi, ricerca e file Storage (firma, download, elenco) della chat personale; i recenti non rivelano messaggi nascosti; allegato di stanza non trovato dal titolare non membro. `tests/db/realtime-security.test.ts`: un client che trasmette sul proprio canale o via REST sul canale di un altro non raggiunge nessun membro, e l’invio REST è rifiutato.
5. **Ordine dei controlli.** `require_conversation` verifica l’appartenenza prima del `FOR UPDATE` e la ricontrolla dopo; inesistente, non membro e non autore danno lo stesso errore; `delete_message` filtra per `author_id = auth.uid()` fin dall’inizio. Prove: `conversations-preview.test.ts` «ID di conversazione o di messaggio non distinguono…» (11 chiamate, stesso codice e messaggio) e «il controllo di appartenenza precede il blocco» (con la riga bloccata il non membro riceve il rifiuto senza attendere).
6. **Notifiche degli allegati.** Due trigger: alla creazione della versione e solo quando cambia `processing_status`; i battiti non notificano. Prova: `realtime-security.test.ts` «i battiti dell’elaborazione non notificano; il cambio di stato sì» (righe in `realtime.messages`).
7. **Limiti.** Al massimo 30 messaggi al minuto e 10 stanze nuove all’ora per persona (`koala.message_rate_limit`, `koala.room_rate_limit`), messaggi italiani `KC005` e `KC006`; elenco dei messaggi a pagine di 100 con cursore (`?prima=<id>`), nessun numero di pagina (schema `messagePageSchema` stretto). Prove: `tests/db/conversations-limits.test.ts` (quattro prove) e `packages/core/src/conversations.test.ts`.
8. **Eventi di sistema.** La UI mostra «Evento della stanza» per `author_type = 'system'`; vincolo `profiles_display_name_reserved` e `displayNameSchema` rifiutano «Sistema» con qualsiasi maiuscola e spazi. Prove: `conversations-limits.test.ts` «il nome “Sistema” è riservato…», `conversations.test.ts` di core, percorso browser `tests/e2e/conversations.spec.ts`.
9. **Contenuto identico.** Il controllo non si applica agli allegati e non li confronta con i documenti aziendali, in nessun senso. Prova: `conversations-limits.test.ts` «un allegato identico a un documento aziendale si allega comunque, nei due sensi».
10. **Agenti.** Un documento di conversazione non si assegna a una versione di agente: `set_agent_document` e un trigger su `agent_version_documents` rifiutano con `KA008`; il selettore dell’officina usa `assignableDocuments`. Prove: `conversations-limits.test.ts` «un documento di conversazione non si assegna…» (RPC e inserimento diretto) e `packages/core/src/documents.test.ts`.
11. **Nuove versioni degli allegati.** Solo chi ha caricato l’allegato, finché è membro; il titolare membro e gli altri membri hanno lettura senza scrittura né gestione. Prova: `conversations-limits.test.ts` «nuove versioni di un allegato solo da chi l’ha caricato…».
12. **Predicati con persona arbitraria.** `private.is_conversation_member(uuid,uuid,uuid)` e `private.can_read_message(uuid,uuid,uuid)` non sono più eseguibili da `authenticated`; le cinque regole usano `private.is_my_conversation` e `private.can_read_my_message`, legate a `auth.uid()`. Prova: `conversations-preview.test.ts` «le varianti con persona arbitraria non sono eseguibili…»; aggiornato il controllo `tests/policy-coverage.ts`.

### Comandi finali

| Comando | Codice | Uscita effettiva |
| --- | --- | --- |
| `pnpm db:reset` | **0** | **22 migrazioni** applicate. |
| `pnpm db:types` | **0** | Tipi rigenerati (`reply_to_id` ora campo calcolato). |
| `pnpm env:local` | **0** | Ambiente locale riscritto. |
| `pnpm lint` | **0** | Nessun errore o avviso. |
| `pnpm typecheck` | **0** | Pacchetti, script e prove. |
| `pnpm test` | **0** | **10 file, 107 prove**; copertura istruzioni 95,51%, rami 90,86%, funzioni 97,61%, righe 98,03%. |
| `pnpm test:db` | **0** | **22 file, 267 prove**, 72,5 secondi. Prima esecuzione completa: 1 fallita (controllo delle regole che non conosceva i nuovi predicati), corretta. |
| `pnpm test:e2e` | **0** | **15 prove**, 2,2 minuti. |
| `pnpm build` | **0** | Generazione **15/15**, build completata. |

### Non fatto e limiti

- Il riferimento di risposta non si ripara retroattivamente: un dato storico «per tutti» che risponde a un privato resta per tutti, ma il riferimento è nullo per chi non legge l’originale. Il database locale non aveva dati di questo tipo.
- Il recupero di uno slot PDF ha una finestra rara: se due processi recuperano insieme lo stesso slot abbandonato, per un momento possono lavorare tre estrazioni. Il tetto di memoria del sistema operativo va comunque fissato alla messa in rete.
- Non ripetute la prova di produzione PDF (`tests/production/pdf.ts`) e il lint SQL: non richiesti in questo giro.
- Dati di prova finali: 0 aziende, 0 utenti, 0 messaggi, 0 oggetti Storage. Porta 3000 libera; Supabase con Realtime in esecuzione come trovato.
