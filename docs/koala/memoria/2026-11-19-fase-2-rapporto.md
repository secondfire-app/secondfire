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
