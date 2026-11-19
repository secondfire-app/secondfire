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
- Controllo dei tipi: 24 attività su 24.

Resta: il consulente non ha ancora una sua schermata delle pratiche. Le chiamate `practices/*` restano chiuse al consulente come tutte quelle fuori dal suo elenco, ma il database lo lascia già leggere le pratiche a cui è invitato.

## B. Fonti con versioni

Un file caricato da una persona della pratica, o arrivato con un lavoro in background che ha quella pratica, entra come fonte. Ogni fonte registra la versione, la data che porta il documento, la data di arrivo, chi l'ha portata, la strada (`upload`, `email`, `web`, `agent`) e chi ne risponde (`person`, `agent`, `external`). Solo una richiesta di una persona può dire «ne risponde una persona». Una versione nuova dello stesso documento è una riga nuova: la vecchia resta. Versioni e passaggi non si riscrivono, nemmeno con il contesto di sistema: il database lo vieta con un trigger. Si può solo segnare una revoca, una volta.

Ogni passaggio citabile ha un identificativo stabile, la posizione leggibile («pagina 2, passaggio 1», «paragrafo 4») e l'impronta SHA-256 del testo. Una citazione riapre esattamente quel passaggio di quella versione e ne verifica l'impronta.

Il file resta cifrato come oggi. Passa da `ArtifactStore` con la chiave dell'azienda e ha la sua riga in `artifacts`, così lo spostamento dell'archivio e la rotazione delle chiavi lo trattano come ogni altro file. Una politica restrittiva nuova su `artifacts` lo tiene fuori da ogni schermata, ricerca e cancellazione ordinaria dei file, anche per le persone della pratica. Lo legge solo il servizio delle fonti, dopo il controllo della pratica. Un file nominato da una versione non si può cancellare.

Lettura dei documenti, nel processo e senza dipendenze nuove: il PDF letto nel processo non c'era. C'erano l'anteprima nel browser e `pdftotext` sul computer dell'agente. Ho scritto un lettore minimo con `fflate`, già nel lockfile. Legge flussi non compressi o `FlateDecode` e gli operatori di testo `Tj`, `TJ`, `'` e `"`. Una pagina scansionata o un carattere con una codifica propria non danno testo: la fonte resta con meno passaggi, senza testo inventato. Il Word `.docx` si legge con `fflate` e la parte `word/document.xml`. Il testo semplice si divide per paragrafi. Sono limitati la dimensione decompressa e il rapporto di compressione, contro gli archivi «bomba».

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
