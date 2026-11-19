# Memoria Koala — fase 2: memoria affidabile

Base del ramo: `d27aa772a` del fork (404 migrazioni). Ramo: `matteoeusebi/koala-memoria-fase-2-20261119`. Tutte le prove usano dati inventati. Nessuna dipendenza nuova, nessun servizio esterno, nessuna cancellazione automatica di dati.

## A. Pratiche e clienti

Una pratica appartiene a un cliente di un'azienda (lo spazio). La vede chi è assegnato, più titolare e amministratori dell'azienda. Ospiti e consulenti la vedono solo se invitati a quella pratica. Il confine sta nel database: la funzione `koala_visible_practices()` è l'unico insieme che decide, e le politiche per riga delle tabelle nuove la usano. Il permesso si controlla prima di leggere.

Il lavoro in background vede solo le pratiche del suo incarico. Il worker apre ogni lavoro con un ambito (`app.koala_work_practices`, forma `scope:<id>`). Per le risposte degli agenti l'ambito sono le pratiche date alla chat o alla routine, e per un aiutante quelle del lavoro che l'ha delegato. Ogni altro lavoro in background riceve un ambito vuoto e non vede alcuna pratica. L'ambito restringe soltanto: non allarga mai ciò che la persona vedrebbe. Le prove dei controlli lanciate dall'API seguono la stessa regola. Una richiesta di una persona non ha ambito, e solo una richiesta di una persona può creare, assegnare o archiviare.

| File                                                                                                                                             | Che cosa fa                                                                                                                                                                                   |
| ------------------------------------------------------------------------------------------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `packages/db/prisma/migrations/29990120000000_koala_practices/`                                                                                  | Tabelle `koala_clients`, `koala_practices`, `koala_practice_members`, `koala_practice_work`. Funzioni di visibilità, controllo dell'identità di chi viene aggiunto, creatore assegnato da sé. |
| `packages/db/src/database/row-security.ts`                                                                                                       | Contesto `tenant` con `workPractices` facoltativo. Una chiamata annidata per la stessa persona eredita l'ambito più stretto.                                                                  |
| `packages/db/src/koala-practices.ts`                                                                                                             | Servizio: creare, elencare, assegnare, invitare, togliere (con data), archiviare e riaprire, dare una chat a una pratica, ambito del lavoro in background.                                    |
| `packages/adapters/src/runs/wakeups/background-job-handlers.ts`, `packages/adapters/src/koala-checks-service.ts`                                 | Ambito delle pratiche per risposte, routine, nuovi tentativi e prove dei controlli. Ambito vuoto per gli altri lavori.                                                                        |
| `packages/contracts/src/koala-practices.ts`, `apps/api/src/routes/koala-practices.ts`                                                            | Chiamate `practices/*`. Una pratica mancante e una non visibile danno la stessa risposta.                                                                                                     |
| `apps/web/src/pages/practices/KoalaPractices.tsx`, `apps/web/src/pages/Shell.tsx`, `apps/web/src/App.tsx`, cataloghi in `packages/i18n/locales/` | Schermata minima «Pratiche» nella barra laterale: aprire una pratica, assegnare persone, invitare ospite o consulente, togliere, archiviare e riaprire. Testi in italiano, polacco e cinese.  |

I nomi dei clienti e i titoli delle pratiche sono cifrati con la chiave dell'azienda quando la cifratura dei contenuti è accesa (`koalaText`).

Prove:

- `packages/db/src/koala-practices.postgres.test.ts`, su PostgreSQL 18 con il login ristretto: 5 prove superate. Coprono il creatore e il titolare che vedono, le altre persone che non vedono nemmeno il cliente, l'altra azienda che non vede nulla, ospite e consulente invitati e non invitati. Coprono anche un ospite fatto passare per persona dell'azienda (rifiutato), una persona di un'altra azienda (rifiutata), ospite e consulente che non possono gestire, l'ambito del lavoro in background (vuoto, di una chat, di un aiutante delegato), la rimozione con data e l'archiviazione senza cancellare.
- `packages/adapters/src/runs/wakeups/background-job-handlers.test.ts`: le attese sul contesto ora comprendono l'ambito (`workPractices`).
- `packages/testkit/src/product/authorization.test.ts`: le chiamate `practices/*` sono nell'elenco delle chiamate protette.
- `apps/web/src/pages/practices/KoalaPractices.test.tsx`: 3 prove superate. Mostra pratica, cliente, persone e ruoli. Mostra i comandi solo a chi gestisce. Apre una pratica per un cliente nuovo.
- Controllo dei tipi: 24 attività su 24.

Resta: il consulente non ha ancora una sua schermata delle pratiche. Le chiamate `practices/*` restano chiuse al consulente come tutte quelle fuori dal suo elenco, ma il database lo lascia già leggere le pratiche a cui è invitato.

## B. Fonti con versioni

Un file caricato da una persona della pratica, o arrivato con un lavoro in background che ha quella pratica, entra come fonte. Ogni fonte registra la versione, la data che porta il documento, la data di arrivo, chi l'ha portata, la strada (`upload`, `email`, `web`, `agent`) e chi ne risponde (`person`, `agent`, `external`). Solo una richiesta di una persona può dire «ne risponde una persona». Una versione nuova dello stesso documento è una riga nuova: la vecchia resta. Versioni e passaggi non si riscrivono, nemmeno con il contesto di sistema: il database lo vieta con un trigger. Si può solo segnare una revoca, una volta.

Ogni passaggio citabile ha un identificativo stabile, la posizione leggibile («pagina 2, passaggio 1», «paragrafo 4») e l'impronta SHA-256 del testo. Una citazione riapre esattamente quel passaggio di quella versione e ne verifica l'impronta.

Il file resta cifrato come oggi. Passa da `ArtifactStore` con la chiave dell'azienda e ha la sua riga in `artifacts`, così lo spostamento dell'archivio e la rotazione delle chiavi lo trattano come ogni altro file. Una politica restrittiva nuova su `artifacts` lo tiene fuori da ogni schermata, ricerca e cancellazione ordinaria dei file, anche per le persone della pratica. Lo legge solo il servizio delle fonti, dopo il controllo della pratica. Un file nominato da una versione non si può cancellare.

Lettura dei documenti, nel processo e senza dipendenze nuove: il PDF letto nel processo non c'era. C'erano l'anteprima nel browser e `pdftotext` sul computer dell'agente. Ho scritto un lettore minimo con `fflate`, già nel lockfile. Legge flussi non compressi o `FlateDecode` e gli operatori di testo `Tj`, `TJ`, `'` e `"`. Una pagina scansionata o un carattere con una codifica propria non danno testo: la fonte resta con meno passaggi, senza testo inventato. Il Word `.docx` si legge con `fflate` e la parte `word/document.xml`. Il testo semplice si divide per paragrafi. Sono limitati la dimensione decompressa e il rapporto di compressione, contro gli archivi «bomba». Chi guida ha approvato questo lettore il 19/11. Restano non letti i PDF scansionati e quelli con caratteri CID. Una libreria completa (`unpdf` o `pdfjs-dist`) sarebbe una dipendenza nuova, ancora da approvare.

| File                                                                                              | Che cosa fa                                                                                                                                                                                                                                    |
| ------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `packages/db/prisma/migrations/29990120010000_koala_sources/`                                     | Tabelle `koala_sources`, `koala_source_versions`, `koala_source_passages`. Chiavi composte che legano passaggio, versione, fonte e pratica. Trigger di immutabilità e del file, barriere, politica `koala_practice_visibility` su `artifacts`. |
| `packages/core/src/koala-sources/`                                                                | Lettore di PDF, Word e testo, con passaggi e posizioni. Generatori di PDF e Word inventati per le prove (`fixtures.test-support.ts`).                                                                                                          |
| `packages/db/src/koala-sources.ts`                                                                | Aggiungere una fonte o una versione, elencare, riaprire una citazione, leggere i passaggi di una pratica, trovare il file di una versione leggibile.                                                                                           |
| `packages/contracts/src/koala-practice-memory.ts`, `apps/api/src/routes/koala-practice-memory.ts` | Chiamate `practiceSources/add`, `list`, `passages`, `cite`, `file`. Il file arriva in base64, fino a 10 MB.                                                                                                                                    |

I titoli delle fonti e il testo dei passaggi sono cifrati con la chiave dell'azienda quando la cifratura dei contenuti è accesa.

Prove:

- `packages/core/src/koala-sources/source-text.test.ts`: 6 prove superate, per PDF compresso su due pagine, Word con il testo diviso in più pezzi, testo lungo diviso senza perdere parole, operatori PDF, formato sconosciuto, file rovinati e archivio «bomba».
- `packages/db/src/koala-sources.postgres.test.ts`, su PostgreSQL 18 con il login ristretto: 5 prove superate. Il PDF entra con versione 1, data e persona. La versione 2 in Word non cancella la 1, e la citazione della 1 riapre il suo testo. Le persone fuori dalla pratica non vedono nulla, file compreso, e nemmeno il lavoro in background senza la pratica. Ospite, consulente e persona non assegnata non possono aggiungere. Il lavoro in background non può dire che ne risponde una persona. Versioni e passaggi non si riscrivono, e il file non si cancella.

I riassunti e le impronte di una fonte sono nella tabella delle derivazioni del blocco C: chi non vede la fonte non li vede.

Resta: nessuna schermata per caricare le fonti, che entrano dall'API. L'arrivo automatico dalle email non è collegato, mentre il database e il servizio lo ammettono già (`channel = 'email'`, `origin = 'external'`).

## C. Fatti con due date e ciclo di vita

Ogni fatto porta «valido da … a …» (`validFrom`, `validTo`, quando è vero nel mondo) e «saputo il …» (`learnedAt`, quando Koala l'ha appreso). Il database scrive `learnedAt` al momento della riga, e nessuno può retrodatarlo. Ogni fatto porta anche spazio, cliente, pratica, agente e persona. Il cliente lo ricava il database dalla pratica. Un fatto senza pratica è memoria di livello spazio: la vedono le persone dell'azienda, non ospiti né consulenti. Le memorie esistenti (`memory_documents`) restano dove sono, a livello spazio. Un fatto può indicare il documento di memoria da cui nasce (`memoryDocumentId`).

Il ciclo di vita lo applica un trigger per ogni chiamante, sistema compreso. Un fatto nuovo nasce «proposto». Diventa «confermato» o «rifiutato», poi «attivo», poi «superato» o «revocato». Agenti, routine, aiutanti e contenuti esterni possono solo proporre. Confermare, rifiutare, attivare e correggere spetta a una persona autorizzata della pratica, cioè titolare, amministratore o persona dell'azienda assegnata, che chiede di persona. Revocare spetta a chi gestisce la pratica. Il registro `koala_memory_fact_events` annota ogni passaggio, con chi l'ha fatto e se era una persona. Il contenuto di un fatto non cambia mai: una modifica è una versione nuova della stessa linea, e la vecchia diventa «superata».

Koala risponde a due domande. «Qual è il valore di oggi?» (`koalaCurrentFacts`) dà i fatti attivi e veri nel mondo in quel momento. «Cosa sapevamo il <data>?» (`koalaFactsKnownAt`) dà i fatti in vigore per Koala a quella data, superati compresi, e a richiesta solo quelli veri in un certo momento del mondo. Un fatto revocato non torna in nessuna delle due risposte.

Conflitti: due fatti validi sullo stesso argomento che dicono cose diverse in periodi che si sovrappongono restano entrambi. Il servizio li segna in un unico conflitto aperto per argomento. Confermare una parte del conflitto non la rende attiva. La fonte più recente non vince da sola: il conflitto lo chiude la correzione di una persona. La correzione rifiuta le proposte rimaste e supera i fatti attivi del conflitto. Due valori si confrontano per significato, senza badare a spazi e maiuscole.

Derivazioni e revoca: riassunti, impronte, collegamenti e lezioni stanno in `koala_memory_derivations`. Che cosa nasce da che cosa sta in `koala_memory_links`, la tabella delle derivazioni, e i collegamenti `cites` sono anche le citazioni dei fatti. Una revoca (`koala_memory_revoke`) segue i collegamenti e toglie da ogni risposta l'oggetto e tutto ciò che ne deriva: versioni, passaggi, fatti, derivazioni, lezioni ed episodi. Le righe restano, segnate. `koalaMemoryRetentionCandidates` è il punto dove si attaccherà la conservazione decisa da owner e Jack: elenca ciò che è revocato, superato o rifiutato, e non cancella nulla.

| File                                                                                              | Che cosa fa                                                                                                                                                    |
| ------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `packages/db/prisma/migrations/29990120020000_koala_memory_facts/`                                | Tabelle di fatti, eventi, conflitti, derivazioni e collegamenti. Trigger del ciclo di vita, del proprietario e di sola aggiunta, funzione di revoca, barriere. |
| `packages/db/src/koala-memory-facts.ts`, `packages/db/src/koala-memory-derivations.ts`            | Proporre, confermare, rifiutare, correggere, conflitti, «oggi», «cosa sapevamo», derivazioni, revoca e candidati alla conservazione.                           |
| `packages/contracts/src/koala-practice-memory.ts`, `apps/api/src/routes/koala-practice-memory.ts` | Chiamate `practiceFacts/*`: `list`, `current`, `knownAt`, `propose` (della persona), `confirm`, `reject`, `correct`, `conflicts`, `derivations`, `revoke`.     |

Testi di fatti e derivazioni cifrati con la chiave dell'azienda quando la cifratura dei contenuti è accesa.

Prove: `packages/db/src/koala-memory-facts.postgres.test.ts`, su PostgreSQL 18 con il login ristretto, 6 prove superate.

- L'agente propone con la citazione della versione 1. Agente, ospite, consulente e perfino il sistema non possono confermare. Un fatto esterno non può nascere «attivo». La persona conferma, e il registro mostra proposto, confermato e attivo.
- Contano le due date: il fatto vale dal 1° febbraio e il 15 gennaio non c'è.
- Due versioni che si contraddicono finiscono in un conflitto aperto. La proposta confermata resta «confermata» e il fatto vecchio resta il valore di oggi, segnato in conflitto.
- La correzione della persona diventa la versione 3 attiva. La versione 1 risulta superata, la proposta rifiutata, il conflitto chiuso. «Cosa sapevamo» prima della correzione dà 12 mesi, adesso 24, e le tre righe ci sono ancora.
- Riassunto e lezione li vede chi vede la pratica, gli altri no. La revoca della versione 1 toglie i suoi passaggi, il fatto che la cita, il riassunto e la lezione nata dal riassunto. La correzione, che cita la versione 2, resta.
- I fatti di livello spazio li vedono le persone dell'azienda, non ospite e consulente.

Regola di partenza, decisa da chi guida il 19/11 (scelta A): la barriera degli agenti vale anche dentro una pratica. Un consulente invitato vede ciò che un agente ha prodotto solo se ha accesso anche a quell'agente. Oggi il consulente non vede alcun agente, quindi vede solo la memoria che nessun agente ha prodotto. L'ospite vede gli agenti condivisi con tutti. Owner e Jack potranno allargare la regola più avanti.

Resta: le tabelle nuove non sono nel catalogo della conversione della cifratura (`koala-content-migration.ts`). I trigger di immutabilità rifiuterebbero la riscrittura del testo cifrato, e servirebbe un'eccezione controllata. Le righe scritte con la cifratura accesa sono già cifrate. Quelle scritte con la cifratura spenta restano in chiaro finché non si aggiunge questa conversione.

## D. Episodi

Un episodio è una decisione, un'azione o un esito, con le sue fonti: un resoconto breve (titolo fino a 200 caratteri, descrizione fino a 2000), mai una trascrizione. Sta sempre in una pratica e porta azienda, cliente, pratica, agente, persona e lavoro. Nasce dal registro delle azioni (`external_effects`) e dalle ricevute della memoria (`koala_memory_receipts`) così come sono oggi. Di quelle righe legge solo tipo, stato, orari e percorso, mai il contenuto delle richieste o dei risultati, e non le modifica. Se l'azione è finita, accanto all'episodio dell'azione nasce quello dell'esito (completata, non riuscita, negata, rifiutata), collegato all'azione. Una persona può registrare anche una decisione con le sue citazioni. Un episodio non si riscrive. Un agente non può registrare a nome di una persona. Lo stesso episodio non si registra due volte per la stessa azione o ricevuta.

Gli episodi seguono la pratica e le barriere del fork: quella degli agenti, e quella delle chat attraverso il lavoro che li ha prodotti. La revoca segue i collegamenti anche negli episodi: un episodio che cita una fonte revocata esce dalle risposte, con l'esito che ne deriva.

| File                                                                                              | Che cosa fa                                                                                                                  |
| ------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------- |
| `packages/db/prisma/migrations/29990120030000_koala_memory_episodes/`                             | Tabella `koala_memory_episodes`, trigger del proprietario e di scrittura unica, barriere, revoca estesa agli episodi.        |
| `packages/db/src/koala-memory-episodes.ts`                                                        | Episodio da un'azione del registro (con l'esito), da una ricevuta, decisione registrata, elenco con citazioni e provenienza. |
| `packages/contracts/src/koala-practice-memory.ts`, `apps/api/src/routes/koala-practice-memory.ts` | Chiamate `practiceEpisodes/list`, `record`, `fromAction`, `fromReceipt` per una persona.                                     |

Prove: `packages/db/src/koala-memory-episodes.postgres.test.ts`, su PostgreSQL 18 con il login ristretto, 4 prove superate. Un'azione del registro diventa azione ed esito con la citazione, senza copiarne il contenuto, e una seconda volta è rifiutata. Ricevuta e decisione di una persona entrano nella pratica, e un agente non può fingersi persona. Le persone della pratica vedono gli episodi, chi ne è fuori no, e un episodio non si riscrive nemmeno col sistema. La revoca della fonte toglie gli episodi che la citano e l'esito che segue. La ricevuta, che non la cita, resta.

Resta: gli episodi non nascono ancora da soli a ogni azione dell'agente. Servizio e chiamate ci sono, manca l'aggancio automatico nel ciclo del lavoro.

## E. Prova pilota con dati inventati

Il caso inventato sta tutto in `apps/api/src/koala-memory-pilot.fixture.ts`, facile da sostituire con il caso vero di Jack e dell'owner. Due clienti nella stessa azienda: «Officine Inventate S.r.l.», con un contratto di manutenzione in due stesure che si contraddicono, e «Panificio Immaginario», con un suo ordine. La prima stesura è un PDF di due pagine del 15 gennaio. La seconda è un Word del 1° marzo: la durata passa da dodici a ventiquattro mesi, il preavviso da sessanta a trenta giorni.

Che cosa fa l'agente, `packages/adapters/src/koala-practice-agent.ts`. `koalaCompareSourceVersions` confronta due versioni con le citazioni. Ogni differenza diventa un fatto proposto che cita il passaggio nuovo, e accanto al fatto in vigore apre un conflitto. Il confronto lascia anche un riassunto e un episodio. Una citazione inventata dal modello, o presa dalla versione sbagliata, fa scartare quella differenza. `koalaAnswerPracticeQuestion` risponde a una domanda sulla pratica partendo dai fatti in vigore oggi, o noti a una data. Al modello arrivano solo quei fatti e i passaggi che citano, e le citazioni che non erano nel contesto vengono tolte. Ogni chiamata passa da Koala Gateway (`gateway.call`) e lascia la sua riga in `koala_model_decisions`. Nella prova il modello è finto, locale, e risponde solo da ciò che riceve.

Prova `apps/api/src/koala-memory-pilot.postgres.test.ts`, su PostgreSQL 18 con il login ristretto, attraverso le vere chiamate RPC e il vero cancello. 7 prove superate:

1. Il contratto entra come fonte dalla chiamata `practiceSources/add`: versione 1 in PDF e versione 2 in Word, ciascuna con data, persona e 6 passaggi. Una persona registra e conferma i quattro fatti della prima stesura.
2. L'agente, nel lavoro della chat data alla pratica, confronta le versioni. Propone durata e preavviso nuovi con le citazioni, e apre due conflitti. Il modello che inventa una citazione non lascia proposte. Il cancello registra due decisioni completate col modello finto. L'agente non può confermare la propria proposta.
3. e 4. La persona corregge durata e preavviso. Le correzioni sono attive e i conflitti chiusi. La durata ha tre righe: la versione 1 superata, la proposta dell'agente rifiutata, la correzione attiva. Il canone, uguale nelle due stesure, resta com'era.
4. La domanda «Qual è la durata del contratto oggi?» risponde 24 mesi e cita la versione 2, paragrafo 2. Nel testo mandato al modello non compaiono «12 mesi», «dodici», «60 giorni» né «sessanta». «Cosa sapevamo prima della correzione» risponde 12 mesi e cita la versione 1.
5. La persona del secondo cliente, l'ospite non invitato e il consulente non invitato non vedono nulla. Non vedono la pratica, le fonti, le citazioni, i file, i fatti di oggi o di sempre, i riassunti e gli episodi, e la ricerca dello spazio non trova la parola unica del contratto. Il consulente non invitato è fermato dalla barriera del consulente e, nel database, non vede fonti. Il consulente invitato le vede. Un aiutante avviato per il secondo cliente vede la sua pratica e nulla della prima, anche se lavora per una persona della prima. Nemmeno la prima pratica vede la fonte del secondo cliente.
6. La revoca del contratto toglie versioni, passaggi, fatti, riassunti ed episodi. La domanda successiva risponde «non ho informazioni», senza citazioni. Le righe restano, segnate come revocate.

Esame: lo scheletro è in `docs/koala/memoria/esame/`, con il formato spiegato in `README.md` e 10 domande inventate in `domande-esempio.json`. Ci sono casi attuali, storici con data, un caso contraddittorio e casi di isolamento. Il conteggio lo fa `scoreKoalaExam` (`packages/core/src/koala-memory-exam.ts`), verificato con risposte giuste e sbagliate in `packages/core/src/koala-memory-exam.test.ts` (3 prove). Conta i successi, la precisione delle citazioni e gli errori gravi: un valore superato dato per attuale, un dato di un altro cliente, una citazione dove non ce ne sono. Nella prova pilota le 10 domande danno 10 successi su 10, precisione delle citazioni 1 e nessun errore grave. Le circa 50 domande vere le scrive Jack nello stesso formato.

## Migrazioni

| Migrazione                             | Che cosa fa                                                                                       | Righe esistenti                                     |
| -------------------------------------- | ------------------------------------------------------------------------------------------------- | --------------------------------------------------- |
| `29990120000000_koala_practices`       | Clienti, pratiche, persone, lavoro affidato. Funzioni e barriere.                                 | Nessuna toccata.                                    |
| `29990120010000_koala_sources`         | Fonti, versioni, passaggi. Politica restrittiva nuova `koala_practice_visibility` su `artifacts`. | Nessuna toccata. I file esistenti restano visibili. |
| `29990120020000_koala_memory_facts`    | Fatti, eventi, conflitti, derivazioni, collegamenti, revoca.                                      | Nessuna toccata.                                    |
| `29990120030000_koala_memory_episodes` | Episodi, revoca estesa.                                                                           | Nessuna toccata.                                    |

Nessuna migrazione cancella righe o tocca righe esistenti. L'anteprima in sola lettura `anteprima.sql` è comunque nella cartella dell'incarico (`/Users/matteolavoro/orca/artifacts/koala-manager/memoria-fase-2/`). Conta ciò che resta com'è, prima e dopo l'aggiornamento. Le migrazioni le lancia chi guida.

Prova dell'aggiornamento: `packages/db/src/koala-memory-upgrade.postgres.test.ts`, 1 prova superata. Parte dalla storia esatta di `d27aa772a`: 404 migrazioni, con nomi e byte dell'SQL fissati. Su quella base mette dati inventati (azienda, persone, una memoria di spazio, un file), poi applica le migrazioni della fase 2 due volte. Risultano applicate esattamente le quattro nuove. Memorie, file e persone sono identici a prima. Politiche, tabelle e trigger sono identici a un'installazione nuova. Passano i controlli di copertura delle barriere, la memoria resta leggibile a livello spazio e il file resta visibile.

## Cose che restano

- Schermate: c'è solo la schermata delle pratiche. Fonti, fatti, conflitti ed episodi si usano dalle chiamate RPC.
- Il consulente non ha ancora una sua schermata delle pratiche.
- Agganci automatici ancora da fare: l'agente non ha ancora uno strumento che chiami confronto e risposta durante una chat. Gli episodi non nascono da soli a ogni azione. Le fonti che arrivano per email non entrano da sole.
- Conversione della cifratura per le righe nuove scritte a cifratura spenta (vedi C).
- Conservazione e cancellazione: solo il punto in sola lettura, `koalaMemoryRetentionCandidates`. Le decisioni spettano a owner e Jack.
- Lettore PDF: restano non letti i PDF scansionati e quelli con caratteri CID. Una libreria completa sarebbe una dipendenza da approvare.
