# Pagina Memoria: consegna del 15 novembre 2026

Ramo: `matteoeusebi/koala-pagina-memoria-20261115`, base `f8ff341ee`.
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

La cartella deve esistere, essere assoluta e consentire al processo API di leggere e scrivere. Il codice valida la configurazione all'avvio. Se manca una variabile, la funzione resta spenta, il bootstrap non aggiunge l'indicatore e tutte le chiamate Memoria valide restituiscono 404. La persona deve avere una sessione valida, usare quello spazio ed esserne membro; contesti senza sessione, compresi quelli degli agenti, non accedono.

Esempio inventato di `legale/cliente.md`:

```markdown
Detto da: Marta Bianchi
Quando: 2026-11-15

# Un accordo inventato

Breve descrizione del foglio.

## Dettagli

Vedi le [lezioni](lezioni.md) e le [fatture](../amministrazione/fatture.md).
```

Titolo dal primo `#`, descrizione dal primo paragrafo, provenienza dalle righe iniziali. In mancanza del titolo si usa il nome del file. La cartella dell'agente è il primo segmento del percorso; il nome si confronta senza distinguere maiuscole e minuscole. Il colore usa la stessa risoluzione delle figure del prodotto, inclusi i valori storici; senza corrispondenza è grigio. Un foglio alla radice compare in Generale. I collegamenti della mappa sono soltanto quelli verso file esistenti; immagini, blocchi di codice, HTML e URL esterni non diventano archi.

Alla creazione il server antepone il nome della persona autenticata e la data UTC. Nell'editor la persona può modificare l'intero markdown, compresa la provenienza dei fogli esistenti.

## Sicurezza e concorrenza

Solo `.md`, massimo 262.144 byte per foglio e 2.000 fogli. Percorsi assoluti, `..`, segmenti nascosti, separatori Windows, caratteri di controllo e destinazioni non regolari sono rifiutati. Tutti i collegamenti simbolici sono rifiutati, anche quelli interni; l'elenco li salta. La scansione limita anche cartelle e profondità, e legge i fogli in sequenza.

Lettura con `O_NOFOLLOW`, limite verificato sui byte effettivi e controllo dei metadati prima e dopo. La revisione incorpora contenuto, inode e tempi del file. Le sostituzioni usano file temporaneo, `fsync` e rinomina. La prima creazione pubblica atomicamente il temporaneo tramite hard link e poi lo rimuove: questo evita di sovrascrivere un file creato nel frattempo. I temporanei sono nella stessa cartella della destinazione.

Un lock per percorso serializza anche istanze API distinte. Un lock rimasto dopo un arresto improvviso causa un conflitto e richiede verifica operativa prima della rimozione. Il confronto della revisione viene ripetuto prima della pubblicazione. È un controllo ottimistico: uno scrittore esterno che ignora il lock può ancora modificare il file nella stretta finestra fra l'ultimo confronto e la rinomina. Non è una transazione condivisa con gli agenti e non sono stati cambiati i loro strumenti.

## Verifiche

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

Sette catture in [`evidence-memory/`](evidence-memory/): Fogli, Mappa, Mappa con 300 fogli, filtro per agente, stato vuoto, elenco stretto e foglio stretto. Catture ottenute dal componente reale e controllate visivamente, con fixture browser di 0, 42 e 300 fogli. L'E2E verifica modifica, creazione, selezione conservata fra viste, posizioni ferme durante il filtro, zoom, ricerca e assenza di overflow a 390 px.

La fixture simula RPC e colonna laterale: **non è una sessione completa contro API e database**, né una prova visiva della sidebar reale o dei permessi attraverso HTTP. Autorizzazione e filesystem sono provati separatamente nei test delle route e del servizio. Non sono stati provati Safari, Firefox, il dispositivo fisico, filesystem di rete o prestazioni sotto carico concorrente. Non è stata misurata una frequenza dei fotogrammi: verificati i 300 punti, la loro stabilità e le interazioni in Chrome.

Non è stata letta né modificata `~/.koala-manager/`. È stato avviato soltanto Vite isolato su `127.0.0.1:5188`, con riferimento API non usato a 3118; nessuna delle porte vietate è stata usata. Il server di prova è stato spento dopo le catture. Nessun push, rilascio o pubblicazione.
