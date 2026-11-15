# Pagina Memoria: consegna del 15 novembre 2026

Ramo: `matteoeusebi/koala-pagina-memoria-20261115`, base `f8ff341ee`.
Prima consegna: `48da73689`; primo giro di correzioni: `5f15e4aff`; secondo giro: un nuovo commit sopra `5f15e4aff`, senza riscrivere la storia.
Contratto letto: `consegna/nota.txt`, revisione 3, e relativi disegni nella cartella di Leonardo.
La cartella dei disegni è stata usata solo in lettura.

## Comportamento consegnato

- Pagina web `/app/memory` dentro la shell esistente. La riga fissa Memoria appare sotto la testata del menu soltanto nello spazio abilitato; nessun agente è attivo quando la pagina è aperta. Le figure degli agenti non sono state cambiate.
- Vista Fogli con cartelle apribili, ricerca nel titolo, nella descrizione e nel testo, lettura, origine, rimandi e collegamenti entranti/uscenti riuniti. Modifica nello stesso pannello, creazione anche da memoria vuota e conservazione della bozza quando il server segnala un conflitto.
- Vista Mappa con gruppi per agente, dimensione dei punti legata ai collegamenti, selezione, pannello destro, ricerca, zoom, trascinamento e legenda filtrante. Posizioni deterministiche calcolate all'arrivo dei fogli; nessuna simulazione durante l'interazione. Le etichette evitano le sovrapposizioni. Oltre 400 fogli si usa direttamente la disposizione a spirale, senza rilassamento quadratico.
- Schermi stretti: prima elenco, poi foglio e collegamenti in fondo, senza mappa. Impostazioni rinominate Note e regole con rimando condizionale alla pagina.
- Testi italiani e nuove voci in tutti i 16 cataloghi esistenti. Nessuna dipendenza aggiunta: mappa SVG e algoritmo locale; parser e renderer markdown riusati dalle dipendenze già presenti.

## File principali

- `packages/contracts/src/memory-sheets.ts`: contratto RPC `memorySheets.status/list/read/write`, tipi e limiti.
- `apps/api/src/env.ts`, `app.ts`, `router.ts`, `routes/shared.ts`: attivazione, composizione e indicatore nel bootstrap.
- `apps/api/src/routes/memory-sheets.ts`: sessione umana, appartenenza allo spazio, colori e provenienza dei fogli nuovi.
- `apps/api/src/memory-files.ts`: accesso limitato ai file, enumerazione, ricerca, revisioni e scrittura atomica.
- `packages/core/src/memory-sheet.ts`: metadati, collegamenti relativi CommonMark e colore della cartella.
- `apps/web/src/pages/memory/`: pagina, mappa, stile e prove; integrazione in `App.tsx`, `Shell.tsx`, `shell-sidebar.tsx`, `use-space-roster.ts` e impostazioni.
- `packages/chat-ui/src/document-markdown.web.tsx`: renderer senza HTML eseguibile né caricamento di immagini remote.
- `packages/i18n/locales/*/messages.po`: sole voci nuove, senza riallineamenti estranei.
- `packages/testkit/src/authorization.test.ts`: nuove chiamate incluse nell'elenco esaustivo delle API protette, con 404 quando disabilitate.
- `apps/web/e2e/memory.spec.ts` e `e2e/fixtures/memory.*`: prove browser con contenuti inventati.

Nessuna tabella, migrazione, modifica mobile, automazione GitHub o modifica al modo in cui scrivono gli agenti. Manifesti e lockfile delle dipendenze invariati.

## Configurazione e formato

Entrambe le variabili sono necessarie:

```dotenv
KOALA_MEMORY_DIR=/srv/koala-memory
KOALA_MEMORY_SPACE_ID=identificatore-dello-spazio
```

Con Docker, la cartella dei fogli va anche montata nel contenitore dell’API, nel percorso indicato da `KOALA_MEMORY_DIR`.

La cartella deve esistere, essere assoluta e consentire al processo API di leggere e scrivere. All’avvio il codice verifica anche che la cartella esista e sia una directory; se è impostata una sola variabile scrive un avviso nei registri. Se manca una variabile, la funzione resta spenta, il bootstrap non aggiunge l'indicatore e tutte le chiamate Memoria valide restituiscono 404. La persona deve avere una sessione valida, usare quello spazio ed esserne membro senza ruolo ospite, né nello spazio né nell’organizzazione; contesti senza sessione, compresi quelli degli agenti, non accedono. L’indicatore del bootstrap applica la stessa esclusione degli ospiti. Le impostazioni usano questo indicatore senza interrogare `memorySheets.status()`. A funzione spenta `/app/memory` ricade nella stessa rotta generica `/app/:botId` presente prima di questo lavoro.

Esempio inventato di `legale/cliente.md`:

```markdown
Detto da: Marta Bianchi
Quando: 2026-11-15

# Un accordo inventato

Breve descrizione del foglio.

## Dettagli

Vedi le [lezioni](lezioni.md) e le [fatture](../amministrazione/fatture.md).
```

Titolo dal primo `#`, descrizione dal primo paragrafo, provenienza dalle righe iniziali. In mancanza del titolo si usa il nome del file. La cartella dell'agente è il primo segmento del percorso; il nome si confronta senza distinguere maiuscole e minuscole. Il colore usa la stessa risoluzione delle figure del prodotto, inclusi i valori storici; senza corrispondenza è grigio. Un foglio alla radice compare in Senza cartella. I collegamenti della mappa sono soltanto quelli verso file esistenti; immagini, blocchi di codice, HTML e URL esterni non diventano archi.

Alla creazione il server antepone il nome della persona autenticata e la data UTC. Nell'editor la persona può modificare l'intero markdown, compresa la provenienza dei fogli esistenti.

## Sicurezza e concorrenza

Solo `.md`, massimo 262.144 byte per foglio e 2.000 fogli. Percorsi assoluti, `..`, segmenti nascosti, separatori Windows, caratteri di controllo e destinazioni non regolari sono rifiutati. Tutti i collegamenti simbolici sono rifiutati, anche quelli interni; l'elenco li salta. Il percorso accetta al massimo otto segmenti, nome del file compreso. La scansione salta le cartelle oltre questo limite, mantiene il limite sul numero di cartelle e legge i fogli in sequenza. Le cartelle nuove vengono create dopo i controlli e rimosse, se ancora vuote, quando la scrittura non viene pubblicata.

Lettura con `O_NOFOLLOW`, limite verificato sui byte effettivi e controllo dei metadati prima e dopo. La revisione incorpora contenuto, inode e tempi del file. Le sostituzioni usano file temporaneo, `fsync` e rinomina. La prima creazione pubblica atomicamente il temporaneo tramite hard link e poi lo rimuove: questo evita di sovrascrivere un file creato nel frattempo. I temporanei sono nella stessa cartella della destinazione. Il temporaneo prende i permessi del file sostituito prima della rinomina; nuovi fogli e nuove cartelle usano rispettivamente 0666 e 0777, mascherati dalla umask. Una radice mancante o non valida a runtime restituisce `NOT_FOUND` con «Memoria non trovata».

Un lock per percorso serializza anche istanze API distinte. Il lock viene rilasciato in un `finally` dedicato anche se fallisce la pulizia del temporaneo. Un lock più vecchio di 60 secondi si considera abbandonato: viene rinominato con suffisso `.stale-<uuid>` e il suo inode viene confrontato con quello osservato prima della rinomina. Se un altro scrittore lo ha sostituito, il tentativo restituisce occupato; la cartella rinominata viene rimossa. Il rilascio ignora `ENOENT`. Un lock più recente restituisce `MEMORY_BUSY`, HTTP 423, con un invito a riprovare distinto dal conflitto di contenuto. Il confronto della revisione viene ripetuto prima della pubblicazione. È un controllo ottimistico: uno scrittore esterno che ignora il lock può ancora modificare il file nella stretta finestra fra l'ultimo confronto e la rinomina. Non è una transazione condivisa con gli agenti e non sono stati cambiati i loro strumenti.

L’elenco restituisce ora `{ sheets, skipped }`. Un file troppo grande, non valido, ancora in modifica oppure illeggibile con `EACCES`, `EPERM` o `EISDIR` non impedisce di leggere gli altri e aumenta il conteggio dei fogli saltati; un conflitto di lettura viene ritentato una sola volta. Un foglio scomparso tra scansione e lettura (`NOT_FOUND`) viene ignorato senza aumentare il conteggio. La pagina mostra il numero dei fogli saltati con una riga discreta, anche durante la ricerca.

## Primo giro di correzioni (`5f15e4aff`)

- Ridotta la differenza di `Shell.tsx` rispetto a `f8ff341ee` a **36 righe aggiunte e 12 tolte**, identiche nei conteggi con e senza `-w`; ripristinata l’indentazione del JSX preesistente.
- La chiave della shell dipende soltanto dallo spazio. Entrando in Memoria vengono conservati i parametri dell’ultima chat e nascosti colonna, casella e pannello laterale della chat; la riga dell’agente resta inattiva. I callback del roster leggono il valore corrente di `preserveRoute` senza richiedere un rimontaggio.
- Aggiunte voci proprie per «Senza cartella», segnaposto tradotto, file saltati e salvataggio occupato in tutti i 16 cataloghi.
- Spostata l’esportazione del renderer dopo gli import. Rimosse dal nuovo stato del repository le sette immagini, conservate nella cartella di artefatti indicata sotto; il commit precedente resta intatto.
- Le prove di percorsi non validi richiedono `BAD_REQUEST` e verificano che non compaiano file fuori dalla radice temporanea. Le altre prove nuove coprono tentativo aggiuntivo di lettura, lock scaduti e attivi, pulizia fallita, otto segmenti, cartelle profonde, radice indisponibile, ospiti, bootstrap, umask, avviso in pagina, bozza occupata e navigazione senza rimontare la shell.

### Verifiche del primo giro di correzioni

Un solo comando pesante alla volta; controlli limitati ai sei pacchetti toccati, `--concurrency=1` e `--maxWorkers=1`. Nessuna suite completa del repository o del testkit.

- Prima del codice: prove API **19 fallite / 24 riuscite** e prove web **13 fallite / 23 riuscite**, come atteso; i cinque controlli strutturali erano rossi.
- Dopo le correzioni: **43 prove API riuscite** e **36 prove web mirate riuscite**. Il primo controllo tipi ha rilevato un’assegnazione a una proprietà Prisma di sola lettura nella fixture; la fixture è stata corretta prima del rilancio.
- `corepack pnpm exec turbo check --filter=@rakazo/api --filter=@rakazo/web --filter=@rakazo/core --filter=@rakazo/contracts --filter=@rakazo/chat-ui --filter=@rakazo/i18n --concurrency=1 --only`: **6 attività riuscite su 6**, ultimo rilancio 8,683 s (cinque risultati da cache, web ricontrollato dopo l’ultimo aggiornamento delle fixture).
- `corepack pnpm exec biome check` sui 26 file TypeScript, TSX e CSS modificati: **uscita 0, nessun rilievo**.
- `corepack pnpm exec vitest run apps/api/src apps/web/src packages/core/src packages/contracts/src packages/i18n/src packages/chat-ui/src --maxWorkers=1`: **8.530 prove riuscite, 412 saltate; 550 file riusciti e 56 saltati**, nessun fallimento, 293,34 s.
- `PLAYWRIGHT_BASE_URL=http://127.0.0.1:5188 WEB_PORT=5188 API_PORT=3118 corepack pnpm --filter @rakazo/web exec playwright test e2e/memory.spec.ts --config=/tmp/koala-memory-review-playwright.config.ts`: **3 prove riuscite**, Chrome, un worker, 12,0 s. Playwright ha avviato e spento Vite isolato sulla porta 5188; nessuna API avviata e nessun processo di prova rimasto.
- Copie dei log `koala-memory-review-*.log`, del controllo strutturale Python e della configurazione Playwright sono conservate nella stessa cartella degli artefatti. Le sette immagini trasferite sono state confrontate byte per byte con `48da73689`: identiche.
- Controllo strutturale e `git diff --check`: riusciti; chiave stabile, dimensione del diff, posizione dell’export e trasferimento degli artefatti verificati.

## Secondo giro di correzioni (sopra `5f15e4aff`)

Solo i quattro punti richiesti; nessuna nuova dipendenza, modifica ai cataloghi o rifattorizzazione.

- `apps/api/src/memory-files.ts`: recupero del lock scaduto tramite rinomina e confronto dell’inode, con `MEMORY_BUSY` quando l’inode cambia; rilascio tollerante a `ENOENT`. La prova coordina due istanze sul filesystem temporaneo: entrambe osservano il vecchio lock, una arriva alla pubblicazione, l’altra deve fermarsi; rimane il contenuto del primo scrittore.
- `apps/api/src/memory-files.ts`: `EACCES`, `EPERM` ed `EISDIR` durante la lettura vengono contati come fogli saltati; `NOT_FOUND` non viene contato. Tre prove simulano gli errori di sistema e una elimina davvero un foglio dopo la scansione; il foglio sano resta sempre nell’elenco.
- `Shell.tsx` e `shell/use-chat-read.ts`: Memoria disabilita le letture automatiche, anche dai callback delle risposte e dagli eventi focus/visibilità. Le richieste in coda vengono annullate e le risposte tardive non azzerano il segno di non letto della chat nascosta; tornando alla chat riprende la lettura. Quattro prove coprono questi passaggi per bot e gruppi, mantenendo la stessa istanza del componente.
- `Shell.tsx` e `shell/shell-shortcuts.ts`: Memoria sospende scorciatoie da tastiera, comandi del menu desktop e digitazione per mettere a fuoco. La prova controlla i tasti Cmd/Ctrl+F, un carattere stampabile, il comando `find` e la riattivazione tornando alla chat.
- Il diff di `Shell.tsx` da `f8ff341ee` conta ora **46 righe aggiunte e 13 tolte**, identico con e senza `-w`; la chiave continua a dipendere soltanto dallo spazio.

### Verifiche del secondo giro

Node 24, un solo comando pesante alla volta, soltanto API e web, `--concurrency=1` e `--maxWorkers=1`.

- Prove scritte prima delle correzioni: `corepack pnpm exec vitest run apps/api/src/memory-files.test.ts apps/web/src/pages/shell/use-chat-read.test.tsx apps/web/src/pages/shell/shell-shortcuts.test.ts --maxWorkers=1`: **9 fallite e 59 riuscite**, sui casi nuovi di lettura, chat nascosta e scorciatoie.
- La prova `lets only the owner of the observed stale lock publish when two cleaners race` inizialmente non riproduceva la gara; aggiunta una barriera, è andata in timeout perché il percorso temporaneo macOS aveva un alias. Corretta la fixture usando il percorso canonico, il comando `corepack pnpm exec vitest run apps/api/src/memory-files.test.ts -t 'two cleaners race' --maxWorkers=1` è diventato rosso sul difetto effettivo: il secondo scrittore veniva accettato invece di ricevere `MEMORY_BUSY`.
- Dopo le quattro correzioni, rilancio delle tre suite mirate: **68 prove riuscite, 3 file**, 2,63 s.
- Il primo controllo tipi ha segnalato quattro `TS2550` nella nuova fixture: `Promise.withResolvers` non appartiene al target TypeScript del progetto. Sostituito con una promessa differita locale; nessuna modifica alla configurazione.
- `corepack pnpm exec turbo check --filter=@rakazo/api --filter=@rakazo/web --concurrency=1 --only`: **2 attività riuscite su 2**, senza cache, 19,239 s.
- `corepack pnpm exec vitest run apps/api/src apps/web/src --maxWorkers=1`: **4.136 prove riuscite, 378 saltate; 349 file riusciti e 56 saltati**, nessun fallimento, 251,01 s; comprende anche il rilancio delle tre suite mirate dopo la correzione della fixture TypeScript.
- `corepack pnpm exec biome check` sui sette file TypeScript/TSX modificati: **uscita 0, nessun rilievo**, 79 ms.
- `git diff --check`: **uscita 0**; diff della shell controllato sia normale sia con `-w`.

In questo giro non sono stati avviati server né browser e non sono state ripetute le verifiche visive. Le prove React usano jsdom; la gara usa due istanze reali del servizio e file temporanei inventati, con barriere sulle operazioni filesystem per rendere ripetibile l’ordine. Le immagini e le verifiche browser descritte sotto restano evidenze delle consegne precedenti, non di questo giro. I log `koala-memory-review2-*.log` sono conservati nella cartella esterna degli artefatti indicata sotto.

## Verifiche della prima consegna `48da73689`

Node `24.22.3`, pnpm `12.18.0`. Le prove richieste su configurazione, permessi, percorsi, estrazione, colori e conflitti sono state scritte e avviate prima dell'implementazione; la prima esecuzione era rossa per i moduli ancora assenti. Tutti i file usati dalle prove del server stanno in cartelle temporanee create dalle prove e contengono dati inventati.

Comandi eseguiti dalla radice, dopo `nvm use 24`:

1. `corepack pnpm check --concurrency=2`: **24 attività riuscite su 24**, ultima esecuzione 41,673 s.
2. `corepack pnpm lint`: **uscita 0**, 4.444 file, 37 avvisi e 21 informazioni, nessun errore.
3. `corepack pnpm exec vitest run apps/api/src/memory-files.test.ts apps/api/src/memory-sheets.test.ts packages/core/src/memory-sheet.test.ts apps/web/src/pages/memory --maxWorkers=2`: **39 prove riuscite, 7 file**.
4. `corepack pnpm exec vitest run apps/api/src apps/web/src packages/core/src packages/contracts/src packages/i18n/src packages/chat-ui/src --maxWorkers=2`: **8.504 prove riuscite, 412 saltate, nessun fallimento; 549 file riusciti e 56 saltati**, ultima esecuzione 317,93 s. Include la nuova prova dei cataloghi e il controllo della scala tipografica corretto.
5. `corepack pnpm exec vitest run packages/testkit/src --maxWorkers=2`: **661 riuscite, 26 fallite, 306 saltate; 72 file riusciti, 4 falliti, 42 saltati**. Falliscono i due file già previsti su questo Mac, `backup-scripts.test.ts` e `compose-installer-smoke.test.ts`; inoltre il primo giro aveva due timeout in `deploy-script.test.ts` ed `evals/cli.test.ts`.
6. Rilancio dei due timeout: `corepack pnpm exec vitest run packages/testkit/src/deploy-script.test.ts packages/testkit/src/evals/cli.test.ts --maxWorkers=1`: **40 prove riuscite, 2 file, 77,17 s**, senza cambiamenti ai loro sorgenti. Non si dichiara verde l'intera suite testkit. Le prove che richiedono un database restano saltate senza `VERIFY_DATABASE`.
7. `PLAYWRIGHT_BASE_URL=http://127.0.0.1:5188 WEB_PORT=5188 corepack pnpm --filter @rakazo/web exec playwright test e2e/memory.spec.ts --config=/tmp/koala-memory-playwright.config.ts`: **3 prove riuscite, 8,2 s**, Chrome installato, un worker. Copia temporanea della configurazione esistente con `channel: "chrome"`, video disattivato, viewport 1440×1050; il browser Chromium e ffmpeg richiesti dalla configurazione predefinita non erano installati. Non sono stati scaricati.

Nel primo giro esteso delle prove web falliva `apps/web/src/type-scale.test.ts` per i 13,5 px richiesti dalla riga del menu. La dimensione approvata è ora accompagnata dal commento previsto dal controllo. I log completi locali sono `/tmp/koala-memory-{check-delivery,lint-delivery,focused-final,package-tests-delivery,testkit,testkit-timeouts,e2e-delivery}.log`.

## Resa a schermo e limiti della verifica

Le sette catture della prima consegna sono ora fuori dal repository, in [`artifacts/koala-manager/memoria-20261115/`](/Users/matteolavoro/orca/artifacts/koala-manager/memoria-20261115/): Fogli, Mappa, Mappa con 300 fogli, filtro per agente, stato vuoto, elenco stretto e foglio stretto. Catture ottenute dal componente reale e controllate visivamente, con fixture browser di 0, 42 e 300 fogli. L'E2E verifica modifica, creazione, selezione conservata fra viste, posizioni ferme durante il filtro, zoom, ricerca e assenza di overflow a 390 px.

La fixture simula RPC e colonna laterale: **non è una sessione completa contro API e database**, né una prova visiva della sidebar reale o dei permessi attraverso HTTP. Autorizzazione e filesystem sono provati separatamente nei test delle route e del servizio. Non sono stati provati Safari, Firefox, il dispositivo fisico, filesystem di rete o prestazioni sotto carico concorrente. Non è stata misurata una frequenza dei fotogrammi: verificati i 300 punti, la loro stabilità e le interazioni in Chrome.

Non è stata letta né modificata `~/.koala-manager/`. È stato avviato soltanto Vite isolato su `127.0.0.1:5188`, con riferimento API non usato a 3118; nessuna delle porte vietate è stata usata. Il server di prova è stato spento dopo le catture. Nessun push, rilascio o pubblicazione.
