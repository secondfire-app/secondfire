# Passo 1b — Koala in italiano

Rapporto del 14 novembre 2026, relativo alla consegna del 13 novembre. Lavoro sul ramo `matteoeusebi/koala-fork-passo-1b`, partendo da `9c3d03025`, che comprende già il passo 1a e le successive correzioni. Nessun push, merge, rilascio o pull request.

## Risultato

L'italiano (`it`) è disponibile insieme alle altre quindici lingue ed è la lingua iniziale di web, mobile, desktop ed email. Browser, sistema operativo e intestazione `Accept-Language` non scelgono più la lingua iniziale. La scelta locale vale prima dell’accesso e durante la sessione; all’uscita viene cancellata per non passare alla persona successiva. Al nuovo accesso, senza una nuova scelta locale, prevale la lingua salvata sull’account. Restano disponibili gli override espliciti di distribuzione `VITE_DEFAULT_UI_LOCALE` ed `EXPO_PUBLIC_DEFAULT_UI_LOCALE`, subordinati alla scelta salvata.

L'errore della connessione Claude con abbonamento ritirata conserva ora il messaggio riconoscibile e `recovery: "connection"`. In italiano appare «Questo collegamento non è più disponibile: usa una chiave API». L'azione «Collega un modello» usa il percorso già esistente verso le impostazioni dei modelli. La stessa classificazione funziona per un turno nuovo e per un checkpoint serializzato e ripreso.

## Dove è stato aggiunto l'italiano

| Parte                                                                 | Modifica                                                                               |                       Testi italiani |
| --------------------------------------------------------------------- | -------------------------------------------------------------------------------------- | -----------------------------------: |
| `packages/contracts/src/domain.ts` e `packages/core/src/ui-locale.ts` | Codice `it`, etichetta `Italiano`, riconoscimento dei tag regionali                    |         1 lingua aggiunta, 16 totali |
| `packages/i18n/locales/it/messages.po`                                | Catalogo condiviso da web e mobile, registrato in `lingui.config.ts`                   |           2.241 messaggi, 19 plurali |
| `packages/auth/src/locales/it.ts`                                     | Accesso, verifica, password, identità, eliminazione, benvenuto e altre email esistenti |                                   55 |
| `apps/desktop/src/locales/it.ts`                                      | Menu, dialoghi, aggiornamenti e primo avvio                                            |                                  166 |
| `packages/page-kit/src/kit/locales/it.ts`                             | Controlli, grafici, calendario e galleria delle pagine                                 | 63 voci, 69 forme contando i plurali |
| `apps/mobile/locales/it.json`                                         | Permessi iOS, registrati in `app.json`                                                 |                                    6 |
| `apps/desktop/assets/it.lproj/InfoPlist.strings`                      | Permessi macOS, inclusi nelle risorse del pacchetto                                    |                                    2 |
| Android, cartella `values-it`                                         | Notifiche e chiamate                                                                   |                               13 + 5 |
| `packages/i18n/src/run-error.ts`                                      | Messaggio della connessione ritirata, con identificatore persistito invariato          |    1 messaggio in tutte le 16 lingue |

Web carica il nuovo PO; mobile usa lo stesso catalogo, senza una seconda copia. Page Kit seleziona l'italiano dal `lang` della pagina o dal contesto dell'app. Il suo fallback autonomo per pagine prive anche del contesto dell'app resta quello originale.

`packages/core/src/cron.ts` aggiunge le forme «Ogni minuto», «Ogni 2 ore», «Ogni 5 giorni»; web e mobile usano quel helper, come già accade per polacco e russo. Il riconoscimento vocale usa `it-IT`, conservando una variante italiana del parlante, per esempio `it-CH`. Il fallback di `Intl.PluralRules` su mobile riconosce anche `many` ai multipli interi del milione. Le forme italiane `many` hanno lo stesso testo di `other`. I comandi esistenti per fermare un agente riconoscono anche «Fermati», «Fermati subito» e «Basta».

## Lingua iniziale e testi del servizio

I risolutori web e mobile usano scelta salvata, eventuale default esplicito di distribuzione, poi italiano. Desktop usa la scelta salvata, poi italiano. `index.html` parte con `lang="it"`; il codice già presente aggiorna `lang` e direzione quando cambia la lingua. Nessun nome di chiave di archiviazione è stato cambiato.

`emailLocale` usa la lingua salvata dell’account, poi la scelta esplicita inviata con `x-koala-ui-locale`, infine `it`; ignora `Accept-Language` e le preferenze del browser. Tutti i generatori di email hanno il default italiano. Le prove coprono intestazioni inglesi, tedesche e assenti, scelta `en` e tag `it-IT`.

Il contesto del turno carica la lingua dell'account insieme al fuso orario e indica al modello di rispondere in quella lingua, salvo diversa richiesta della persona. La prova usa l'esecutore effettivo, anche alla ripresa, con italiano implicito, italiano scelto, inglese e tedesco. Le istruzioni interne rimangono in inglese. Nessuna chiamata a un modello reale è stata fatta.

Errori e domande iniziali che passano dai cataloghi ricevono le traduzioni italiane. Nella cattura iniziale la domanda è «Da cosa vuoi che inizi?» con le quattro risposte italiane. `Chief` e `Personal` restano i nomi dei record che l'originale crea direttamente, fuori dai cataloghi: non sono stati rinominati né sono state introdotte migrazioni dei dati. Anche nomi di modelli, fornitori, servizi e contenuti scritti dalle persone restano dati. Questa distinzione segue il perimetro della consegna sui testi che già passano dai cataloghi; non è una traduzione di ogni stringa grezza presente nel servizio.

Date, orari e numeri continuano a usare i formattatori della lingua attiva. Verificati il formato a 24 ore, calendario italiano e numeri come `12.345,5`; non è stata cambiata la scelta del fuso orario.

## Marchio e cataloghi

Nel PO italiano resta `Rakazo` quando compare nel testo sorgente. Il modulo del marchio lo sostituisce alla lettura. La prova del passo 1a importa tutti i cataloghi tramite glob, quindi comprende anche l'italiano; una nuova prova controlla inoltre ogni traduzione italiana. Nessun `msgid` inglese è stato modificato, e nessun catalogo delle altre lingue è stato modificato. La compilazione genera solo i bundle ignorati da Git.

Nei nuovi permessi nativi si usa «L'app», evitando nomi del prodotto scritti a mano. Il nome reso nell'email è `Koala Manager` attraverso il modulo del marchio.

Il nuovo errore usa una tabella di una sola voce tradotta in tutte le lingue, accanto al traduttore degli errori. La chiave persistita italiana preesistente resta stabile. Questo evita sia di alterare i vecchi cataloghi sia di perdere il riconoscimento di un errore salvato prima del riavvio. I test usano gettoni inventati e verificano che non compaiano negli eventi, nel messaggio salvato o nel logger; non parte alcuna richiesta al fornitore.

## Parole aggiunte

Oltre al glossario della consegna, sono state usate queste scelte ricorrenti:

| Inglese           | Italiano                           |
| ----------------- | ---------------------------------- |
| artifact          | risultato                          |
| task              | attività                           |
| routine           | attività programmata               |
| vault             | cassaforte                         |
| backup model      | modello di riserva                 |
| main model        | modello principale                 |
| approval model    | modello per le approvazioni        |
| usage             | utilizzo                           |
| connection        | collegamento                       |
| connector         | collegamento                       |
| connected app     | app collegata                      |
| marketplace       | catalogo                           |
| tool              | strumento                          |
| run               | esecuzione                         |
| token             | gettone                            |
| credential        | credenziale                        |
| trigger           | condizione di avvio                |
| permission        | permesso                           |
| notification      | notifica                           |
| shared            | condiviso                          |
| draft             | bozza                              |
| retry / try again | riprova                            |
| skip              | salta                              |
| dismiss           | ignora                             |
| sidebar           | menu laterale                      |
| shortcut          | scorciatoia                        |
| appearance        | aspetto                            |
| theme             | tema                               |
| light / dark      | chiaro / scuro                     |
| stream replies    | mostra le risposte mentre arrivano |
| timezone          | fuso orario                        |
| webhook           | webhook                            |
| passkey           | passkey                            |

«Webhook» e «passkey» sono mantenuti per rendere riconoscibili le relative impostazioni; quando serve, la frase ne spiega la funzione. Gli identificatori nei testi di configurazione, come `bot-`, le variabili e i nomi dei protocolli restano identici.

## Eccezioni identiche all'inglese

La lista verificabile è `packages/i18n/italian-exceptions.json`: 39 testi distinti, con motivazione per ciascuno. Le due occorrenze contestuali di `Email` condividono la stessa eccezione. Non vi sono traduzioni vuote.

| Motivo                                          | Testi                                                                                                                                                                     |
| ----------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Parole correnti anche nell'interfaccia italiana | `Account`, `Chat`, `Cloud`, `Computer`, `Email`, `File`, `Link`, `Marketing`, `Passkey`, `Password`, `Server`                                                             |
| Protocolli, formati e nomi riconoscibili        | `Bearer`, `Chat Completions`, `Cron`, `Docker`, `OAuth`, `SSO`, `Webhook`                                                                                                 |
| Nome sorgente sostituito dal modulo del marchio | `Rakazo`                                                                                                                                                                  |
| Valori di esempio, non testo da tradurre        | `http://127.0.0.1:8000/v1`, `https://example.com/graphql`, `https://example.com/mcp`, `https://example.com/openapi.json`, `sk-…`                                          |
| Soli segnaposto o notazione                     | `{0} {unitLabel}`, `{amount} / {period}`, `{channel} {id}`, `{channel} {id}, {date}`, `{n} {unit}`, `{title}, {label}`, `@{0}`, `@{name}`, `OTA {id}`, `OTA {id}, {date}` |
| Unità di misura                                 | `{0} GB`, `{0} KB`, `{0} MB`, `{0} TB`, `{size} B`                                                                                                                        |

Nel catalogo desktop l'unica voce uguale alla chiave inglese è `File`. Nessuna voce dell'email resta uguale alla chiave inglese. Nomi propri e valori forniti dall'utente non sono inclusi nel confronto delle frasi tradotte.

La prova del PO verifica: identici identificatori e contesti, zero testi vuoti, nomi e numero di segnaposto e tag, sole eccezioni autorizzate, presenza di `one`, `many` e `other`, uguaglianza di `many` e `other`, resa dei plurali con 0, 1, 2, 21, 1,5 e un milione. Le risorse Android confrontano anche i segnaposto posizionali `%1$s`, `%2$d` con l'inglese.

## Comandi e risultati

Node `24.22.3`, pnpm `12.18.0`. Fin dall'installazione tutti i comandi Node/pnpm sono passati dal runner locale ignorato `artifacts/passo-1b/run.sh`, che imposta:

```sh
export ELECTRON_SKIP_BINARY_DOWNLOAD=1
export PLAYWRIGHT_SKIP_BROWSER_DOWNLOAD=1
export TURBO_TELEMETRY_DISABLED=1 CHECKPOINT_DISABLE=1 DO_NOT_TRACK=1
source /Users/matteolavoro/.nvm/nvm.sh
nvm use 24
```

Installazione: `corepack pnpm install --offline --frozen-lockfile --ignore-scripts`, uscita **0**. Nessun pacchetto scaricato e nessun nuovo script di installazione approvato.

La serie estesa richiesta è stata eseguita con questo comando, aggiungendo anche i test di i18n e Page Kit:

```sh
corepack pnpm exec vitest run packages/ui-web/src packages/auth/src packages/adapters/src packages/core/src packages/contracts/src packages/logging/src apps/web/src apps/api/src apps/worker/src apps/desktop/src apps/mobile/lib apps/mobile/plugins infra/updater/src packages/i18n/src packages/page-kit/src --maxWorkers=2 --testTimeout=60000
```

Per le selezioni mirate della tabella il prefisso è `corepack pnpm exec vitest run`, con `--maxWorkers=2`, salvo le ripetizioni isolate indicate sotto. I comandi esatti, con file selezionati e log associato, sono registrati in `artifacts/passo-1b/comandi-vitest.txt`; i log completi e i dettagli degli errori restano nella stessa cartella. La prova browser usa `corepack pnpm --filter @rakazo/web exec playwright test --config ../../artifacts/passo-1b/playwright.config.ts`.

| Esecuzione / log                                                                                                                                                                               | Uscita | Conteggi letti dall'uscita                                                                                         |
| ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -----: | ------------------------------------------------------------------------------------------------------------------ |
| Nuove prove prima dell'implementazione, `red-initial-fixed.log`                                                                                                                                |      1 | 4 file falliti; 11 prove fallite, 1 passata                                                                        |
| Catalogo ancora assente, `red-catalog.log`                                                                                                                                                     |      1 | 1 file e 1 prova falliti                                                                                           |
| Risorse native ancora assenti, `first-green-native-red.log`                                                                                                                                    |      1 | 2 file falliti, 5 passati; 2 prove fallite, 18 passate                                                             |
| Prima serie italiana, `italian-initial-green.log`                                                                                                                                              |      0 | 8 file, 23 prove passati                                                                                           |
| Runtime Claude nuovo e ripreso, normalizzazione precedente, `red-real-runtime.log`                                                                                                             |      1 | 2 file falliti; 5 prove fallite, 4 passate                                                                         |
| Contesto linguistico e cron prima delle modifiche, `red-language-context.log`                                                                                                                  |      1 | 4 file falliti; 13 prove fallite, 92 passate                                                                       |
| Cron, esecutore, runtime Claude, email e desktop, `green-language-runtime.log`                                                                                                                 |      0 | 9 file, 268 prove passati                                                                                          |
| Regole plurali italiane native prima della correzione, `red-native-plurals.log`                                                                                                                |      1 | 1 file fallito; 2 prove fallite, 47 passate                                                                        |
| Regole native e risorse Android, `green-native-plurals.log`                                                                                                                                    |      0 | 2 file, 53 prove passati                                                                                           |
| PO con conteggio dei segnaposto e Page Kit, `catalog-counted-placeholders.log`                                                                                                                 |      0 | 2 file, 23 prove passati                                                                                           |
| Fixture desktop, mobile ed email rese esplicitamente inglesi, `default-fixtures-green.log`                                                                                                     |      0 | 5 file, 174 prove passati                                                                                          |
| `api-server.test.ts` con lingua esplicita, `api-server-fixture-green.log`                                                                                                                      |      0 | 1 file, 67 prove passati                                                                                           |
| Marchio, cataloghi e azione di recupero, `italian-brand-final.log`                                                                                                                             |      0 | 4 file, 19 prove passati                                                                                           |
| Prima serie estesa, `extended-1.log`                                                                                                                                                           |      1 | 34 file falliti, 1.255 passati, 81 saltati; 432 prove fallite, 21.524 passate, 625 saltate; 4 errori non gestiti   |
| Seconda serie estesa, `extended-2.log`                                                                                                                                                         |      1 | 3 file falliti, 1.287 passati, 81 saltati; 4 prove fallite, 21.980 passate, 625 saltate; 1 errore di avvio worker  |
| Prove temporizzate e i18n mobile isolate, `isolated-rerun.log`                                                                                                                                 |      0 | 3 file passati; 200 prove passate, 10 saltate                                                                      |
| Worker mobile rieseguito, `worker-start-rerun.log`                                                                                                                                             |      0 | 1 file, 20 prove passati                                                                                           |
| Serie estesa finale, `extended-3.log`                                                                                                                                                          |      1 | 1 file fallito, 1.290 passati, 81 saltati; 1 prova fallita, 22.003 passate, 625 saltate; nessun errore non gestito |
| `corepack pnpm check --concurrency=2`, `check-complete.log`                                                                                                                                    |      0 | 24 compiti riusciti su 24, 18 dalla cache                                                                          |
| `corepack pnpm lint`, `lint-complete.log`                                                                                                                                                      |      0 | 4.182 file controllati; 0 errori, 36 avvisi, 21 informazioni                                                       |
| `corepack pnpm exec lingui compile --workers 2`, `compile.log`                                                                                                                                 |      0 | Cataloghi compilati                                                                                                |
| Playwright, `italian-locale.spec.ts`, `playwright.log`                                                                                                                                         |      0 | 2 prove passate, Chrome installato, 1 worker                                                                       |
| Flusso reale impostazioni, uscita e rientro, `browser-final-3.log`                                                                                                                             |      0 | Inglese conservato dopo uscita e rientro; ritorno all'italiano; email resa                                         |
| Schermo da 390 px, `browser-mobile-width.log`                                                                                                                                                  |      0 | `Horizontal overflow false`                                                                                        |
| `plutil -lint apps/desktop/assets/it.lproj/InfoPlist.strings`                                                                                                                                  |      0 | Risorsa macOS valida                                                                                               |
| `xmllint --noout apps/mobile/modules/rakazo-notifications/android/src/main/res/values-it/strings.xml apps/mobile/modules/rakazo-notifications/android/src/main/res/values-it/call_strings.xml` |      0 | Due risorse Android valide                                                                                         |

La prima serie estesa ha evidenziato soprattutto prove che assumevano implicitamente l'inglese. Ora queste fixture scelgono esplicitamente `en`; le nuove prove controllano invece il default italiano. Il caso «a save stopped by a session change stores the last Space selected during its repair» di `api-server.test.ts` era rimasto sospeso: il worker è stato ispezionato e terminato per ottenere il riepilogo. La prova è stata poi rieseguita integralmente con esito positivo. La prima serie non viene presentata come un'esecuzione completata senza interruzioni.

La seconda serie estesa ha avuto tre fallimenti temporizzati in file invariati: due attese `expect.poll` in `computer-idle.test.ts` e l'attesa del log dell'installatore simulato in `mcp-package-installer.test.ts`. Questi due file, rieseguiti con `apps/mobile/lib/i18n.test.ts` e `--maxWorkers=1 --testTimeout=60000`, sono passati senza modifiche. Anche `apps/mobile/lib/run-error-sheet.test.tsx`, il cui worker non era riuscito ad avviarsi entro il limite, è passato separatamente con gli stessi parametri. Il controllo dei tipi e il lint erano stati eseguiti contemporaneamente a parte della seconda serie; le verifiche successive sono state eseguite in sequenza per ridurre il carico.

Altri tentativi intermedi, conservati nei log: `locales-regressions.log` (uscita 1, 31 fallite e 350 passate), `locales-regressions-2.log` (uscita 1, 6 fallite e 427 passate), `english-fixtures-green.log` (uscita 1, 1 fallita e 573 passate: attesa della separazione delle migliaia a quattro cifre corretta usando cinque cifre). I primi tre controlli dei tipi sono usciti con 1 per fixture incomplete: rispettivamente 19/23, 15/19 e 18/23 compiti riusciti; `check-4.log` è poi passato con 24/24. Un successivo giro (`check-final.log`, uscita 2, 21/23 compiti) ha segnalato un cast incompleto nella nuova fixture di localizzazione nativa, poi corretto. Il primo tentativo del catalogo con lista di eccezioni ancora vuota è fallito come previsto (`catalog-first.log`, 1 prova).

Lint iniziale: 8 errori, 36 avvisi e 21 informazioni; dopo la formattazione dei file cambiati restava un solo errore, la tabella Markdown del documento della consegna. È stata soltanto allineata dal formatter, senza modificarne le parole. Gli avvisi preesistenti non sono stati corretti fuori perimetro. `lingui compile --locale it` non è un'opzione di questa versione: tentativo uscito con 1, seguito dal comando supportato riportato sopra. Il primissimo giro rosso aveva anche un percorso di import di prova errato, corretto prima del giro `red-initial-fixed.log`.

La prova `infra/updater/src/compose-service.test.ts`, «runs the apt security helper smoke, including the copy equality check», fallisce perché su questo Mac manca `dpkg`: il log riporta `dpkg: command not found` e `FAIL: expected bookworm 2.6.2 to pass`. È l’unico fallimento della terza serie completa (uscita 1); tutti gli altri errori del secondo giro sono scomparsi senza modificare quelle prove. La prova e gli script non sono stati modificati; non sono stati installati programmi né aggirati i controlli.

`packages/adapters/src/linux-desktop.focus.test.ts` non è fallita nelle serie eseguite: non è stato necessario ripeterla da sola.

## Catture aperte e controllate

Tutte in `artifacts/passo-1b/`; tutte le immagini elencate sono state aperte e osservate:

- `accesso.png`: browser `en-US`, interfaccia italiana, titolo della scheda e marchio Koala.
- `principale-menu.png`: menu laterale, menu dell'account e domanda iniziale tradotta. `principale.png` conserva anche la vista prima della domanda.
- `impostazioni-generali.png`: account, aspetto, lingua, fuso e preferenze.
- `impostazioni-modelli.png`: modello principale, modello delle approvazioni e fornitori; sostituisce la prima cattura presa durante il caricamento.
- `scelta-lingua.png`: tutte le sedici lingue; italiano selezionato.
- `impostazioni-inglese.png`: cambio effettivo all'inglese.
- `primo-avvio.png`: passo iniziale «Collega un modello».
- `email-accesso.png` e `email-accesso.html`: email di accesso con codice inventato, resa localmente; nessun invio.
- `impostazioni-schermo-stretto.png`: 390 × 844; i controlli si dispongono su più righe. La barra delle sezioni scorre come già previsto dal componente.

A 1440 × 1050 non sono stati osservati pulsanti o menu rotti, testo tagliato o sovrapposizioni. A 390 px non c'è fuoriuscita orizzontale. Nessuna riduzione del carattere o modifica grafica è stata necessaria. L'inglese visibile nelle catture italiane è limitato a parole ammesse, nomi propri e nomi dei record descritti sopra. I primi script browser hanno avuto attese errate per pulsanti che cambiano nome: «Continua» diventa «Accedi» quando si inserisce la password; il menu inglese usa «Log out». Sono stati corretti negli script, senza cambiare il prodotto.

## Ambiente isolato e pulizia

PostgreSQL 18 era già presente. Container `koala-passo1b-postgres`, avviato con `--pull=never`, porta `127.0.0.1:54429`; database iniziale `koala_passo1b` e copia di ramo `koala_passo1b_matteoeusebi_koala_fork_passo_1b_60faed30`. Applicazione sulle porte web 5184, API 3111 e supervisore 7102. Runtime `scripted`, computer disabilitati, nessuna chiave di fornitore, account inventato `prova-italiano@example.test`. Bootstrap tramite il comando già presente nel repository; migrazioni applicate soltanto al database temporaneo.

Un primo avvio di Vite ha usato per errore 5173 perché il processo web non riceveva le variabili del file `.env` attraverso l'ambiente. È stato arrestato prima di aprire il browser e rilanciato con l'ambiente esplicito. Non è stata effettuata una richiesta browser verso quell'avvio né verso il database dell'owner. Un riavvio immediato ha incontrato processi figli ancora attivi sulle nostre porte: sono stati fermati per PID e appartenenza allo spazio. Tutte le prove browser effettive usano 5184 e il proxy 3111.

Al termine sono stati fermati i 34 processi dell'ultimo ambiente di sviluppo, rimosso il solo container temporaneo con i volumi, eliminati `.env`, sessione browser e dati temporanei. Il controllo delle porte mostra ancora i servizi dell'owner su 5173, 3100 e 7091; le nostre quattro porte sono libere. I browser di prova sono stati chiusi con `finally`. Restano soltanto log, script e catture nella cartella ignorata degli artefatti.

## Limiti e aggiornamenti futuri

Non sono state costruite né installate app Electron, iOS o Android. Cataloghi e risorse native sono stati controllati con prove e tipi, non su dispositivi. Non sono stati scaricati browser, Electron o immagini Docker. Non sono state inviate email, chiamati fornitori IA, usati account reali o attivato il computer dell'host. Le prove che richiedono servizi reali restano saltate secondo le condizioni del repository; i relativi conteggi sono riportati senza presentarli come successi.

`apps/www`, licenza, copyright, identificatori dei pacchetti e database, automazioni GitHub e cataloghi delle altre lingue restano invariati. Il documento della consegna ha ricevuto solo la formattazione necessaria al lint.

Punti probabili di conflitto con futuri aggiornamenti dell'originale: enum delle lingue e mappe di registrazione; default di avvio; generatori di email; contesto dell'esecutore; classificazione degli errori; elenchi di risorse native; test che assumono implicitamente l'inglese. Le nuove traduzioni sono in file `it` separati. La tabella dell'errore ritirato va mantenuta allineata alle lingue supportate e al suo identificatore persistito.

Per aggiornare il catalogo dopo l'aggiunta di testi nell'originale:

1. Adottare soltanto le modifiche approvate dall'owner. Non ripristinare skill o istruzioni dell'originale.
2. Eseguire `corepack pnpm intl:extract`; controllare il diff generato in tutti i cataloghi. Il catalogo centrale è ora `packages/i18n/locales`, non il vecchio percorso web.
3. Tradurre a mano le nuove voci italiane; conservare contesto, segnaposto, tag, identificatori e nome sorgente del marchio. Usare `one`, `many`, `other`, con `many` uguale a `other`.
4. Aggiornare le eventuali nuove chiavi dei cataloghi manuali desktop, auth, Page Kit e risorse native. Aggiungere un'eccezione identica all'inglese solo con una motivazione precisa.
5. Eseguire `corepack pnpm intl:compile`, le prove dei cataloghi e del marchio, i controlli richiesti e le catture delle schermate toccate.

Come riferimento è stato letto con `git show` il vecchio `.agents/skills/translate/SKILL.md` al commit `koala-fork-base`, senza ripristinarlo. Il commit polacco `104a5dd67` è stato usato per confrontare i punti di registrazione e le prove.

## Correzioni

Questa sezione documenta il secondo intervento, commit `a6ba65aad` sopra `f5fe214dc`, senza riscrivere la storia. Gli esiti sotto sono quelli osservati allora; le ulteriori correzioni sono nella sezione «Revisione dopo a6ba65aad». Corregge le conclusioni iniziali sulla precedenza delle lingue: ignorare `Accept-Language` evita che il browser scelga la lingua, ma non deve cancellare una scelta esplicita fatta nell'app. I nuovi log sono in `artifacts/passo-1b/correzioni/`.

### 1. Lingua delle email prima del salvataggio sull'account

L'ordine è ora: lingua salvata sull'account, scelta esplicita del client, italiano. Il client web e quello mobile inviano la scelta con `x-koala-ui-locale`, definita nei contratti; il server accetta soltanto un codice supportato. `Accept-Language` resta ignorata dal server, anche quando contiene inglese o tedesco. Mobile continua a inviarla per compatibilità con i vecchi server, ma la nuova intestazione è presente soltanto dopo una scelta della persona o il ripristino della sua scelta locale.

Le prove usano il client di autenticazione web effettivo con trasporto simulato, le richieste mobile di codice e recupero password e il risolutore delle email. Il rosso riproduce la perdita delle scelte `en`, `es` e `de`; il verde controlla anche che una lingua già salvata sull'account prevalga e che un'intestazione non valida non cambi il default italiano. Non è stata aggiunta alcuna richiesta di rete: cambia soltanto un'intestazione di richieste già esistenti.

### 2. Lingua dell'account al primo accesso da un dispositivo

Web e mobile distinguono la lingua mostrata dalla scelta esplicita. Senza scelta locale adottano la lingua dell'account senza scriverla nelle preferenze locali e senza inviare `preferences/update`. Solo una scelta esplicita può aggiornare il server; la scelta locale prevale prima dell’accesso e durante la sessione della persona che l’ha fatta. Anche una scelta mantenuta in memoria dopo un errore di archiviazione resta esplicita.

La prova web monta il componente che sincronizza la lingua e copre anche il ponte desktop: il catalogo attivo, `<html lang>` e i menu nativi seguono la lingua adottata. Desktop usa la stessa pagina web; non ha un secondo sincronizzatore dell'account da modificare. La prova mobile monta `useHomeInbox`, controlla che il default italiano non sovrascriva il server e ripete l'accesso allo stesso account con una nuova sessione. La riconciliazione mobile è ora legata a server, sessione e account, non al solo identificatore dell'account.

### 3. Prova italiana con il lanciatore del progetto

In quel commit la prova usava Chrome già installato e il comando del repository, senza configurazioni private di Playwright; la revisione successiva elimina questo cambio di canale. Il lanciatore mantiene `VITE_DEFAULT_UI_LOCALE=en` per le prove ordinarie; per `--spec=italian-locale.spec.ts` rimuove l'override, verificando il vero default del prodotto. Un giro completo senza filtri esegue i due gruppi in sequenza. In quel commit i giri con `--grep` o `--shard` escludevano erroneamente la prova italiana senza `--spec`; il difetto è corretto nella revisione successiva.

I rapporti e le tracce del gruppo italiano hanno una sottocartella `italian`, per non cancellare quelli inglesi. Le prove del pianificatore verificano il mantenimento dell'inglese, il giro italiano e la selezione dei gruppi. La prova browser prima della correzione fallisce cercando «Accedi» nella pagina inglese; dopo la correzione passa, insieme alla prova della scelta inglese conservata.

Comando browser, preceduto dal runner che imposta Node 24 e i due blocchi dei download:

```sh
env CI_POSTGRES_URL=postgresql://postgres:invented-local-passo1b@127.0.0.1:54429/koala_corrections API_PORT=3111 WEB_PORT=5184 E2E_WORKERS=2 corepack pnpm exec tsx packages/testkit/src/cli/harness.ts --e2e --spec=italian-locale.spec.ts
```

Il valore di accesso nel comando è inventato e appartiene soltanto al database temporaneo. PostgreSQL usa l'immagine `postgres:18` già presente, con `--pull=never`, nel container `koala-passo1b-correzioni-postgres`; nessun accesso al container o al database dell'owner. Il lanciatore avvia e arresta da sé API e Vite sulle porte indicate.

### 4. Copertura ripristinata

La prova desktop confronta di nuovo l'intero catalogo attivo, questa volta con il catalogo italiano completo. La dettatura verifica sia il default italiano con browser spagnolo sia una scelta esplicita spagnola: controlla il valore restituito e il campo `language` nella richiesta al servizio di trascrizione.

Qui il comportamento produttivo era già corretto: il difetto era la copertura ridotta. Per provarlo sono state introdotte temporaneamente due mutazioni, rimosse subito dopo il giro rosso: eliminazione di `Close Window` dal catalogo desktop restituito e trascrizione forzata sempre in italiano. Le tre asserzioni ripristinate falliscono; ripristinato il codice produttivo, passano. Nessuna delle mutazioni è inclusa nel commit.

### 5. Abbonamento Claude ritirato negli elenchi

Il catalogo del servizio già offriva Anthropic soltanto con chiave API. L'opzione rimasta nell'avvio nasceva dalla voce statica `anthropic:sign-in` in `MAIN_PROVIDER_OPTIONS`: la voce è stata rimossa alla fonte. Nelle impostazioni web, il nome proposto per una nuova connessione ora viene dal fornitore, senza ereditare il tipo OAuth di una vecchia connessione salvata. Su mobile il pulsante di accesso Claude viene escluso anche se un vecchio catalogo contiene ancora `signIn`.

Le prove aprono l'elenco dell'avvio, l'elenco «Add provider» con una vecchia connessione Claude e il modulo mobile con catalogo obsoleto. Verificano l'assenza dell'abbonamento e la presenza del campo per la chiave Anthropic; ChatGPT resta disponibile. La prova del catalogo effettivo del servizio controlla inoltre che tutte le voci Anthropic offrano `auth: "api-key"` e nessun `signIn`. Le vecchie connessioni conservano identificatore e messaggio di ritiro, azione di recupero e possibilità di rimozione già coperte dalle prove precedenti. Desktop condivide gli elenchi web.

### Esiti delle correzioni

Tutti i controlli completi sono stati eseguiti uno alla volta. Anche i comandi mirati usano il runner con `ELECTRON_SKIP_BINARY_DOWNLOAD=1` e `PLAYWRIGHT_SKIP_BROWSER_DOWNLOAD=1`; Vitest usa al massimo due worker. Nessun catalogo, testo sorgente inglese dell'interfaccia, dipendenza o flusso GitHub è stato cambiato.

| Prova / log                                                                             | Uscita | Risultato effettivo                                                                                      |
| --------------------------------------------------------------------------------------- | -----: | -------------------------------------------------------------------------------------------------------- |
| Email e sincronizzazione web, `red-auth-web.log`                                        |      1 | 4 file falliti; 11 prove fallite, 195 passate                                                            |
| Sincronizzazione mobile, `red-mobile.log`                                               |      1 | 1 file fallito; 2 prove fallite, 1 passata                                                               |
| Email, web, mobile e scelta della lingua, `green-auth-locale.log`                       |      0 | 8 file, 267 prove passati                                                                                |
| Nuovo accesso mobile allo stesso account, `red-mobile-relogin.log`                      |      1 | 1 file fallito; 1 prova fallita, 3 passate                                                               |
| Copertura ripristinata con mutazioni temporanee, `red-restored-coverage.log`            |      1 | 2 file falliti; 3 prove fallite, 148 passate                                                             |
| Copertura ripristinata e pianificatore e2e, `green-restored-coverage.log`               |      0 | 3 file, 154 prove passati                                                                                |
| Elenchi dei fornitori, `red-provider-options-corrected.log`                             |      1 | 3 file falliti; 3 prove fallite, 80 passate                                                              |
| Elenchi, catalogo reale e nuovo accesso mobile, `green-provider-options.log`            |      0 | 5 file, 113 prove passati                                                                                |
| Lanciatore e2e prima della correzione, `red-e2e.log`                                    |      1 | 1 prova fallita, 1 passata                                                                               |
| Lanciatore e2e dopo la correzione, `green-e2e.log`                                      |      0 | 2 prove passate                                                                                          |
| Controllo dei tipi iniziale, `check.log`                                                |      1 | 21 compiti riusciti su 24; parametro `context` senza tipo nel callback del client auth, poi corretto     |
| Controllo dei tipi prima delle ultime fixture, `check-before-fixtures.log`              |      0 | 24 compiti riusciti su 24; 19 dalla cache                                                                |
| `corepack pnpm check --concurrency=2`, `check-final.log`                                |      0 | 24 compiti riusciti su 24; 20 dalla cache                                                                |
| Prima serie Vitest completa, `vitest-first.log`                                         |      1 | 4 file falliti, 1.290 passati, 81 saltati; 19 prove fallite, 22.013 passate, 625 saltate                 |
| Preparazione esplicita della lingua e sincronizzazione web, `green-locale-fixtures.log` |      0 | 4 file, 30 prove passati                                                                                 |
| Serie Vitest finale, `vitest-final.log`                                                 |      1 | 1.293 file passati, 1 fallito, 81 saltati; 22.031 prove passate, 1 fallita (`apt-security`), 625 saltate |
| Lanciatore e2e finale, `e2e-final.log`                                                  |      0 | 2 prove passate, 9,2 secondi; Chrome già installato                                                      |
| `corepack pnpm lint`, `lint-final.log`                                                  |      0 | 4.186 file controllati; nessun errore, 36 avvisi, 21 informazioni                                        |

Il primo tentativo della nuova prova mobile del fornitore usava un selettore errato e non rimontava la pagina al cambio della richiesta: corretto il test, il rosso riportato sopra mostra il pulsante «Sign in with Claude» realmente presente. Durante il fallimento e2e intenzionale, il diagnostico già esistente del lanciatore ha segnalato anche una lettura `Run.findMany` senza contesto; il percorso di successo non la esegue.

La prima serie completa ha rivelato anche tre prove che assumevano l’inglese senza attivarlo: `apps/mobile/lib/routine.test.ts`, `apps/web/src/lib/user-error.test.ts` e `apps/web/src/lib/relative-time.test.ts`. Il caricamento del catalogo mobile lasciava invece italiano nel singleton Lingui condiviso; l’esito dipendeva dall’ordine dei file. Ora queste prove hanno un ambiente isolato e preparano esplicitamente l’inglese, senza cambiare o ridurre alcuna asserzione. Le 18 asserzioni fallite sono passate nel giro mirato; il diciannovesimo fallimento era `apt-security`. La serie completa è stata ripetuta dopo la correzione.

Comando mirato di questa correzione aggiuntiva:

```sh
corepack pnpm exec vitest run apps/mobile/lib/routine.test.ts apps/web/src/lib/user-error.test.ts apps/web/src/lib/relative-time.test.ts apps/web/src/pages/shell/use-reported-ui-locale.test.tsx --maxWorkers=2 --testTimeout=60000
```

Comando della serie finale, uguale alla serie estesa precedente con in più la nuova prova del pianificatore e2e:

```sh
corepack pnpm exec vitest run packages/ui-web/src packages/auth/src packages/adapters/src packages/core/src packages/contracts/src packages/logging/src apps/web/src apps/api/src apps/worker/src apps/desktop/src apps/mobile/lib apps/mobile/plugins infra/updater/src packages/i18n/src packages/page-kit/src packages/testkit/src/cli/e2e-locales.test.ts --maxWorkers=2 --testTimeout=60000
```

La serie finale termina con codice 1 esclusivamente per `infra/updater/src/compose-service.test.ts`, prova `apt-security`: su questo Mac manca `dpkg`, come previsto nella consegna. Il test e lo script non sono stati modificati. `linux-desktop.focus.test.ts` non ha fallito in nessuno dei due giri completi di questa correzione. Il log Vitest contiene anche un `MaxListenersExceededWarning`; non è un ulteriore test fallito.

Non sono state costruite o installate le app native, né eseguita l’intera suite e2e inglese: la prova browser richiesta è quella italiana, mentre il mantenimento del pin inglese è verificato nel pianificatore. Restano i limiti già indicati per servizi reali, email effettivamente inviate e dispositivi fisici. Nessun nuovo download, account reale o collegamento a fornitori esterni.

Al termine, il lanciatore ha arrestato API, Vite e Chrome; il solo container `koala-passo1b-correzioni-postgres` è stato rimosso con i suoi volumi. Le porte 3111, 5184 e 54429 risultano libere e non restano processi applicativi o di prova di questo spazio. I servizi e il database dell’owner non sono stati usati.

Negli aggiornamenti futuri occorre conservare la distinzione tra lingua attiva e scelta esplicita, mantenere allineata l’intestazione tra server e client e preservare i due gruppi del lanciatore e2e. Le vecchie connessioni Claude devono continuare a mostrare il recupero previsto, pur restando escluse dalle nuove proposte.

## Revisione dopo a6ba65aad

Questa revisione segue la verifica indipendente del coordinatore e aggiunge un commit sopra `a6ba65aad`, senza riscrivere la storia. Gli artefatti sono in `artifacts/passo-1b/revisione-2/`. Ogni comando usa Node 24 e imposta `ELECTRON_SKIP_BINARY_DOWNLOAD=1` e `PLAYWRIGHT_SKIP_BROWSER_DOWNLOAD=1`; le serie sono eseguite una alla volta, con al massimo due worker. I codici riportati vengono dal processo eseguito direttamente o da `subprocess.run(...).returncode`, mai dall’ultimo comando di una pipe.

### 0. Prove mobile indipendenti dall’ordine

La serie precedente comprendeva `apps/mobile/lib`, quindi anche `ask-action-label.test.ts`. Il risultato verde osservato non dimostrava però che ogni file funzionasse da solo: il progetto Vitest condivide alcuni moduli fra file. `i18n.ts` attiva l’italiano al caricamento; `ask-action-label.test.ts` ripristinava l’inglese soltanto in `afterEach`, lasciando il primo caso in italiano se nessun file precedente aveva già cambiato il singleton Lingui.

Sono stati eseguiti separatamente tutti i **289 file** di test in `apps/mobile/lib`, sul codice produttivo di `a6ba65aad`. **287 comandi sono usciti con 0**. Fallivano soltanto:

- `ask-action-label.test.ts`: uscita 1, 16 prove passate e 1 fallita (`Create space` contro `Crea spazio`).
- `inbox.test.ts`: uscita 1, 4 prove passate e 2 fallite (`Tuesday` contro `martedì`, `Jul 24` contro `24 lug`).

Totale prima della correzione: **3.494 passate, 3 fallite, nessuna saltata**. Entrambi i file ora impostano l’inglese in `beforeEach` e usano un ambiente isolato. Nessuna attesa è stata tradotta in italiano, rimossa o indebolita. L’audit completo è stato ripetuto dopo la correzione: **289 comandi con uscita 0, 3.499 prove passate, nessuna fallita o saltata**.

Comando eseguito per ciascun file, con il percorso reale al posto di `<file>`:

```sh
corepack pnpm exec vitest run <file> --maxWorkers=2
```

I 289 comandi esatti, i rispettivi codici e conteggi si trovano in `mobile-isolati-prima/esiti.jsonl` e `mobile-isolati-dopo/esiti.jsonl`; ciascuno ha il proprio log. Il codice 0 del programma che raccoglie l’audit non è usato per dichiarare verdi i singoli comandi.

### a. Due schede e lingua adottata

La prova mantiene in B la lingua adottata dall’account e simula la scelta di A scrivendo nel `localStorage` condiviso: B adotta `de`, A salva `en`, poi riparte l’effetto di B. Copre sia il caso in cui il server ha già `en`, sia quello in cui mostra ancora `de`, oltre a una vecchia scelta esplicita in B. B ora riporta solo il valore esplicito corrente; non invia mai la lingua adottata.

Le scritture riuscite si rileggono dall’archivio condiviso; la memoria locale è il ripiego quando il salvataggio non riesce. La sincronizzazione mantiene una sola richiesta in corso e recupera eventuali scelte successive senza richieste duplicate. La pulizia dell’effetto interrompe nuovi invii dopo il cambio di sessione. I menu desktop continuano a seguire la lingua attiva attraverso il ponte già esistente.

### b. Una scelta appartiene alla persona

Regola scelta: la preferenza locale vale nella pagina di accesso e nella sessione corrente; **all’uscita riuscita si cancella**, insieme al valore in memoria. Non vengono introdotte nuove chiavi o associazioni persistenti. La lingua salvata sull’account resta disponibile e viene adottata al successivo accesso, se la persona non ha fatto una nuova scelta nella pagina di accesso.

Web cancella `rakazo.uiLocale` prima di lasciare la pagina. Se la richiesta di uscita fallisce, conserva la scelta finché la sessione risulta attiva; se il ricaricamento conferma l’uscita, la cancella. Mobile cancella la chiave in SecureStore all’uscita e alla cancellazione dell’account. La cancellazione viene accodata dopo le scritture del selettore, così una scrittura ancora in corso non può ricreare la scelta della persona uscita. Se la rimozione fallisce, prova a sovrascrivere con un valore vuoto; se anche questa operazione fallisce, l’uscita segnala l’errore già esistente.

Le prove coprono due persone successive sullo stesso dispositivo, riavvio del catalogo mobile, scelta fatta prima dell’accesso, uscita web fallita e scrittura mobile ancora in corso. La vecchia prova che conservava la lingua dopo l’uscita è stata sostituita dalla verifica della cancellazione; quella di sincronizzazione distingue ora la scelta nella pagina di accesso dal cambio di persona.

### c. Browser del progetto e filtri e2e

La prova italiana non forza più `channel: "chrome"`: usa il progetto `chromium` come le altre. Il lanciatore mantiene il pin inglese per il gruppo ordinario e rimuove l’override soltanto nel gruppo italiano. Passa a entrambi gli stessi filtri di file, `--grep` e `--shard`; il gruppo italiano è limitato alla propria prova nella configurazione Playwright.

Prima di eseguire ciascun gruppo, il lanciatore usa `--list --reporter=json` di Playwright per leggere la selezione effettiva. Un gruppo inglese vuoto non blocca una selezione italiana; una selezione complessivamente vuota resta un errore. Non viene mantenuta una copia dei titoli dei test nel lanciatore.

Sette verifiche con il vero elenco Playwright, tutte con uscita 0, mostrano: italiano senza filtri 2 prove; `--grep 'Italian despite'` 1; `--shard 1/2` e `2/2` una prova ciascuno; filtro non corrispondente 0; italiano nel gruppo inglese 0; `onboarding-model-required.spec.ts` nel gruppo inglese 3. `filtri-e2e.log` contiene i comandi esatti e i risultati; i documenti JSON sono conservati accanto al log.

Il tentativo con il lanciatore del progetto termina con **uscita 1 e 2 prove fallite all’avvio**: Playwright non trova `chromium_headless_shell-1248/chrome-headless-shell-mac-arm64/chrome-headless-shell` nella propria cache. Anche il percorso del Chromium completo restituito da `chromium.executablePath()` risulta assente. Le asserzioni browser non sono state eseguite: questa verifica resta da ripetere in un ambiente che abbia già il browser richiesto. Come chiesto, non sono stati scaricati browser, creati collegamenti sostitutivi o usati canali diversi. Il diagnostico preesistente del lanciatore registra anche `Run.findMany ran outside runAsTenant/runAsSystem` dopo il fallimento, come già nel primo intervento; non è stato modificato.

### Punti minori

Il riepilogo iniziale e il paragrafo su `emailLocale` sono stati allineati alla precedenza attuale e alla cancellazione della scelta all’uscita. Gli esiti delle esecuzioni precedenti restano come dati storici, distinguendoli dai controlli di questa revisione.

`apps/api/src/plugin-submissions.ts` passa già tutte le intestazioni della richiesta a `emailLocale`. Due prove della rotta confermano email italiana con solo `Accept-Language: en-US` ed email inglese con `x-koala-ui-locale: en`: il server riceve e usa l’intestazione quando il chiamante la invia. L’unico modulo di invio trovato è `apps/www/src/components/SubmissionForm.astro`, nel sito originale escluso dal perimetro, senza selettore di lingua; web e mobile non inviano richieste a questa rotta. Non è stata inventata una scelta esplicita dalla lingua del browser, né modificato `apps/www`.

### Porta fissa nella prova MCP

Il primo giro del comando completo richiesto ha trovato un ulteriore problema ambientale in `packages/adapters/src/remote-mcp.test.ts`: il caso `permits verified loopback addresses for localhost HTTP through the guarded Agent lookup` assumeva che `localhost:59999` fosse irraggiungibile. `lsof` ha mostrato che quella porta apparteneva a OpenKnowledge; la richiesta riceveva una risposta e il test falliva aspettando un errore. Il servizio non è stato fermato o modificato.

Dopo il rosso del giro completo, la prova è stata resa indipendente da porte fisse: avvia un proprio server HTTP su `127.0.0.1` e porta assegnata dal sistema, verifica stato, contenuto e percorso della richiesta attraverso lo stesso client protetto, poi chiude client e server. I casi che rifiutano indirizzi non consentiti sono invariati. La prova completa del file passa con 73 casi; il comando del coordinatore è stato ripetuto per intero dopo questa correzione.

### Comandi ed esiti di chiusura

| Controllo / log                                                                | Uscita | Risultato                                                                                                        |
| ------------------------------------------------------------------------------ | -----: | ---------------------------------------------------------------------------------------------------------------- |
| Regressioni iniziali, `rosso-sincronizzazione-uscita-e2e.log`                  |      1 | 4 file falliti; 9 prove fallite, 206 passate; una fixture mobile aveva anche un import dinamico scorretto        |
| Rosso mobile dopo la correzione della fixture, `rosso-mobile-corretto.log`     |      1 | 2 prove fallite, 187 passate; entrambe trovano la lingua ancora salvata dopo l’uscita                            |
| Primo giro dopo la correzione, `verde-lingua.log`                              |      1 | 1 prova fallita, 317 passate: richiesta di lingua duplicata, poi corretta senza cambiare l’asserzione            |
| Regressioni e pianificatore, `verde-lingua-e2e.log`                            |      0 | 10 file, 324 prove passati                                                                                       |
| Rotta delle proposte di estensione, `verifica-estensioni.log`                  |      0 | 1 file, 27 prove passati                                                                                         |
| Controllo dei tipi prima della correzione della porta, `check-prima-porta.log` |      0 | 24 compiti riusciti su 24; 18 dalla cache                                                                        |
| `corepack pnpm check --concurrency=2`, `check.log`                             |      0 | 24 compiti riusciti su 24; 16 dalla cache                                                                        |
| `corepack pnpm lint`, `lint.log`                                               |      0 | 4.186 file controllati; nessun errore, 36 avvisi, 21 informazioni                                                |
| Primo comando completo, `vitest-prima-porta.log`                               |      1 | 1 file fallito, 1.269 passati, 81 saltati; 1 prova fallita sulla porta fissa, 21.673 passate, 625 saltate        |
| Prova MCP su porta propria, `verde-porta.log`                                  |      0 | 1 file, 73 prove passati                                                                                         |
| Comando Vitest del coordinatore, `vitest.log`                                  |      0 | 1.270 file passati, 81 saltati; 21.674 prove passate, 625 saltate; nessun fallimento                             |
| Lanciatore e2e del progetto, `e2e.log`                                         |      1 | 2 prove fallite all’avvio del browser; nessuna asserzione della pagina eseguita, Chromium Headless Shell assente |

Comando mirato dopo il rosso sulla porta fissa:

```sh
corepack pnpm exec vitest run packages/adapters/src/remote-mcp.test.ts --maxWorkers=2
```

Comando Vitest completo richiesto, eseguito senza aggiungere o togliere percorsi:

```sh
corepack pnpm exec vitest run packages/ui-web/src packages/auth/src packages/adapters/src packages/core/src packages/contracts/src packages/logging/src packages/i18n/src apps/web/src apps/api/src apps/worker/src apps/desktop/src apps/mobile/lib apps/mobile/plugins --maxWorkers=2 --testTimeout=60000
```

Comando e2e del progetto, su database e porte temporanei propri:

```sh
env CI_POSTGRES_URL=postgresql://postgres:invented-local-passo1b@127.0.0.1:54429/koala_revision2 API_PORT=3111 WEB_PORT=5184 E2E_WORKERS=2 corepack pnpm exec tsx packages/testkit/src/cli/harness.ts --e2e --spec=italian-locale.spec.ts
```

Il valore di accesso è inventato, valido soltanto per il database temporaneo. È stata usata soltanto l’immagine `postgres:18` già presente, con `--pull=never`, nel container `koala-passo1b-revisione2-postgres`; dopo la prova il container e i suoi volumi sono stati rimossi. Il lanciatore ha fermato API e Vite; le porte 3111, 5184 e 54429 sono libere e non restano processi applicativi o di prova di questo spazio. Le porte 5173, 3100 e 7091 e il database dell’owner non sono stati usati. Nessun catalogo, dipendenza, testo sorgente inglese dell’interfaccia, flusso GitHub, licenza o nota di copyright è stato modificato; nessun push.
