# Passo 1b — Koala in italiano

Rapporto del 14 novembre 2026, relativo alla consegna del 13 novembre. Lavoro sul ramo `matteoeusebi/koala-fork-passo-1b`, partendo da `9c3d03025`, che comprende già il passo 1a e le successive correzioni. Nessun push, merge, rilascio o pull request.

## Risultato

L'italiano (`it`) è disponibile insieme alle altre quindici lingue ed è la lingua iniziale di web, mobile, desktop ed email. Browser, sistema operativo e intestazione `Accept-Language` non scelgono più la lingua iniziale. Una scelta salvata prevale; resta anche dopo uscita e rientro. Restano disponibili gli override espliciti di distribuzione `VITE_DEFAULT_UI_LOCALE` ed `EXPO_PUBLIC_DEFAULT_UI_LOCALE`, subordinati alla scelta salvata.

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

`emailLocale` usa la lingua salvata dell'account, poi `it`; ignora le preferenze del browser. Tutti i generatori di email hanno il default italiano. Le prove coprono intestazioni inglesi, tedesche e assenti, scelta `en` e tag `it-IT`.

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
