# Passo 1a — Marchio Koala e separazione dall'originale

Data: 13 novembre 2026. Base dell'incarico: `d44c3da20`; originale: `5c57f459c759839b86f3c52590a667b17ed5b9db`.

## Esito e perimetro

**Esito tecnico:** modifiche consegnate e controlli finali descritti sotto. **Esito operativo non pienamente conforme:** un test ha causato il download automatico di Electron, poi rimosso; il fatto resta segnalato anche nella consegna.

Implementate le parti A, B, C e D sul ramo di lavoro, senza pubblicare, creare PR o modificare `LICENSE`, copyright, identificatori di protocollo, nomi dei pacchetti, variabili esistenti o tabelle. Nessuna funzione organizzativa nuova e nessuna traduzione del prodotto: la sola frase italiana aggiunta è quella richiesta per il collegamento Claude ritirato.

Il collaudo usa dati inventati, runtime `scripted`, nessuna chiave di un fornitore e nessun invio email. Le catture sono state aperte e controllate. Il marchio animato sostituito è quello del renderer web richiesto; desktop e mobile non sono stati costruiti. Le configurazioni native non hanno più servizi di distribuzione dell'originale predefiniti.

**Incidente da segnalare:** la prima serie estesa di prove ha importato indirettamente Electron da `linux-update-signature.test.ts`, attraverso il modulo di segnalazione errori. Il pacchetto ha eseguito automaticamente il proprio `install.js` e creato nella cache `electron-v45.2.3-darwin-arm64.zip` (121.208.238 byte) alle 18:37. Questo contrasta con il vincolo sui download: non lo considero un controllo conforme. Le esecuzioni successive hanno `ELECTRON_SKIP_BINARY_DOWNLOAD=1`; la prova ora simula il modulo di segnalazione, evitando l'importazione di Electron. Il runtime, il file di percorso e la copia scaricata sono stati rimossi nella pulizia finale. Non è stato avviato Electron, né installato un browser per le catture: è stato usato Chrome già presente.

## A — Nome del prodotto

`packages/contracts/src/brand.ts` definisce `BRAND_NAME` e `BRAND_FULL_NAME`. Il precedente percorso di importazione web riesporta quel modulo. La sostituzione dei valori dei cataloghi avviene prima dell'interpolazione: chiavi, variabili e testo fornito dalla persona non vengono riscritti. I cataloghi sorgente dell'originale restano disponibili per adottarne singoli aggiornamenti.

La resa delle email usa il nome completo, compresi oggetto, intestazione e firma; sono stati rimossi firma personale e inviti dell'autore. `EMAIL_FROM` e `EMAIL_REPLY_TO` erano già impostazioni: gli esempi ora usano `koalamanager.com`. I testi diretti di API, notifiche, errori e istruzioni di sistema dei bot importano il modulo comune. Titolo HTML, manifest, pagina di accesso e nomi dichiarati delle app usano «Koala Manager»; le frasi ordinarie usano «Koala». Anche i cataloghi di desktop e mobile passano dalla sostituzione comune.

Le prove controllano tutti i valori compilati dei cataloghi web, i cataloghi email e le email rese, il manifest e `index.html`. Controllano inoltre che gli identificatori dei messaggi e gli argomenti interpolati restino intatti. Le sole eccezioni **visibili** ammesse sono `LICENSE` e le note di copyright originali. Commenti, fixture, chiavi dei cataloghi e identificatori storici (`@rakazo/*`, `RAKAZO_*`, `RakazoPage`, valore persistito del registro plugin) non sono rinominati: non sono nomi promozionali mostrati dal controllo.

## B — Disegno e animazione

Le sei parti vengono dalle coordinate di `assets-koala/logo/animato/koala-parti.svg`, conservate in `packages/core/src/koala-logo.ts`. Nessuna forma è stata inventata. `LogoAvatar` mantiene le proprietà pubbliche e le informazioni di attività/visibilità usate dal resto dell'app; il vecchio disegno non viene più renderizzato sul web né nelle notifiche con questo stile.

Mappatura: `idle` → fermo, `writing` → scrive, `error` → errore; lettura, computer, attesa, lavoro e pensiero → pensa. Il CSS fornito conserva durate e trasformazioni. Con `prefers-reduced-motion` non ci sono animazioni; a 16–20 px il segno resta fermo dentro il riquadro. Il logo del prodotto ha il riquadro nero. La scritta SVG minuscola originale viene usata in entrambi i temi, anche all'accesso.

Decisione provvisoria del coordinatore: il colore del bot rimane soltanto nel riquadro; il koala conserva i grigi e sceglie la palette chiara/scura in base al contrasto. Verificate quattro tinte, comprese `#FAFAFA` e `#101014`; da far rivedere a Leonardo nel prodotto. Foto e forme scelte manualmente, e lo stile alternativo «Original», mantengono il comportamento precedente. Il renderer nativo mobile del personaggio non è stato ridisegnato in questo passo web; resta un punto da completare prima di distribuire l'app mobile con il marchio Koala.

Le notifiche rispettano il limite di 1.050 byte: il nuovo segno più dettagliato scende a 64 px quando necessario, senza aumentare il carico delle notifiche. Le prove verificano la stessa geometria tra chat e notifiche, contrasto, stati e stabilità degli elementi durante gli aggiornamenti.

## C — Collegamenti e servizi dell'originale

| Che cosa                                     | Dove                                                                                   | Che cosa ho fatto                                                                                                                                                                   |
| -------------------------------------------- | -------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| App mobile e Docs nel menu                   | `SidebarFooter.tsx`                                                                    | Voci rimosse; prove aggiornate anche per Android.                                                                                                                                   |
| Invito GitHub                                | `GitHubStarPrompt.tsx`                                                                 | Componente reso inattivo; non conta più messaggi né mostra inviti. Interfaccia e chiavi storiche conservate.                                                                        |
| Sondaggio iniziale                           | `Onboarding.tsx`, risposta `me`                                                        | Passaggio e offerta disattivati. Codice e dati del sondaggio conservati.                                                                                                            |
| Documentazione suggerita ai bot              | `builtin-skills.ts`, `run-instructions.ts`                                             | Rimossa la ricetta dell'originale e l'autorizzazione implicita ai suoi URL; conservata la ricetta generica Interrogate.                                                             |
| Aiuto per computer/MCP                       | `ComputersUnavailableHint.tsx`, `core/user-error.ts`                                   | Rimossi i collegamenti alla guida dell'originale; errori e azioni locali restano.                                                                                                   |
| Inviti nelle email                           | `welcome-email.tsx`, `referral-email.tsx`                                              | Rimossi download, Discord, stella, firma e collegamenti personali dell'autore.                                                                                                      |
| Invio plugin e pagine del catalogo originale | `contracts/domain.ts`, `plugin-browse.tsx`                                             | Invito esterno disattivato; le pagine citate usano percorsi locali. Il portale pubblico dell'originale non viene contattato.                                                        |
| Cloud desktop                                | `setup-config.ts`, `setup.js`, `passkeys.ts`                                           | Nessun indirizzo predefinito. Senza `RAKAZO_CLOUD_URL` si apre la configurazione; nessun dominio passkey implicito.                                                                 |
| Aggiornamenti desktop                        | `package.json`, `main.ts`, `linux-update-signature.ts`                                 | `build.publish=[]`; aggiornamenti spenti salvo abilitazione esplicita; feed firma richiesto tramite `RAKAZO_RELEASES_URL`.                                                          |
| Expo e store mobile                          | `app.json`, `contracts/client-build.ts`                                                | Tolti owner/progetto/URL Expo; `updates.enabled=false`; URL degli store originali vuoti.                                                                                            |
| Privacy e termini originali                  | `contracts/ai-consent.ts`, API consenso, paywall mobile                                | URL originali rimossi; la privacy usa l'impostazione esistente `PRIVACY_POLICY_URL`.                                                                                                |
| Repository aggiornamento e immagini          | `core/self-update.ts`, `compose-update.ts`, manifest Compose, adapter Kubernetes/Incus | Nessun repository ufficiale implicito; sostituiti gli indirizzi `ghcr.io/elie222/rakazo` con nomi di immagini locali configurabili. Nessuna immagine dei bot costruita o scaricata. |
| Installatore Compose                         | `infra/compose/install-images.sh`                                                      | Richiede `RAKAZO_DOWNLOAD_BASE` soltanto per scaricare file; nessuna sorgente remota predefinita. Conservata la modalità offline. Sei smoke test usano Docker/curl simulati.        |
| Presentazione nella ricerca web              | `keyless-http-web.ts`, `web-ssrf.ts`, adapter Parallel/Keenable                        | User-Agent `Koala/0.1`, senza dominio o repository dell'autore.                                                                                                                     |
| Attribuzione OpenRouter                      | `openrouter-usage.ts`                                                                  | Nome Koala Manager; referer inviato solo con `PUBLIC_PRODUCT_URL`.                                                                                                                  |
| Analisi d'uso e segnalazioni                 | Configurazione analytics, Sentry e prove esistenti                                     | Confermato l'avvio solo con impostazioni esplicite; nessuna nuova destinazione o chiave.                                                                                            |
| Crediti, piani e Stripe                      | `SettingsOverlay`, onboarding, configurazione server                                   | Conservati i controlli già presenti su `billingEnabled` e `modelCreditsEnabled`: senza configurazione Stripe le voci non vengono offerte. Codice commerciale conservato.            |
| Pubblicazioni automatiche native             | Prove desktop/mobile dei workflow                                                      | Sostituite le 12 prove di workflow già eliminati dal fork con due controlli che impediscono il ritorno di pubblicazioni e feed predefiniti. Nessun workflow aggiunto.               |

Gli esempi delle nuove impostazioni usano `koalamanager.com`. Non sono stati creati account o servizi per tali indirizzi. `apps/www` (sito marketing/documentazione dell'originale) non viene pubblicato né collegato dal prodotto e non è stato riscritto.

## D — Abbonamento Claude

Eliminati `pi-anthropic-oauth.ts` e la sua prova dedicata: verificavano esclusivamente il flusso rimosso. `anthropic` non compare più in `SUBSCRIPTION_SIGN_IN_PROVIDERS`, non carica un gestore OAuth e non può iniziare o riprendere quel login. Il catalogo offre Claude tramite API key.

La lettura di un segreto salvato e la costruzione del deposito delle credenziali del runtime rifiutano OAuth Anthropic prima di conversione, rinnovo o chiamate al fornitore. La connessione rimane elencata con `reconnectRequired`; l'interfaccia mostra «Questo collegamento non è più disponibile: usa una chiave API» e permette di eliminarla. La web app rifiuta il bottone anche se riceve un catalogo precedente. Anche il lettore dei limiti di abbonamento esclude Anthropic prima di leggere il segreto: non interroga il vecchio endpoint di utilizzo e non avvia rinnovi, con gettoni validi o scaduti. Il parser puro dei vecchi payload rimane, senza alcun collegamento di rete. ChatGPT, GitHub Copilot e SuperGrok restano nel registro e mantengono i loro flussi.

Le prove coprono assenza del fornitore dai login offerti, chiamata diretta al login, gettoni validi e scaduti, assenza di rinnovo/conversione, API key, connessione preesistente e rimozione dall'interfaccia. Due prove generiche dell'interfaccia che usavano Claude come fixture ora usano xAI.

## Verifiche eseguite

Node `v24.22.3`, pnpm `12.18.0`; telemetria disattivata con `TURBO_TELEMETRY_DISABLED=1 CHECKPOINT_DISABLE=1 DO_NOT_TRACK=1`. Log in `artifacts/passo-1a/`, ignorata da git. I numeri sotto sono letti dall'uscita dei comandi, non stimati.

| Comando/verifica                                                                        | Uscita | Risultato                                                                                                                                                                                         |
| --------------------------------------------------------------------------------------- | -----: | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `corepack pnpm install --frozen-lockfile` con download Playwright/Electron disabilitato |      0 | Dipendenze disponibili; nessuna nuova approvazione a script di installazione.                                                                                                                     |
| `corepack pnpm --filter @rakazo/db generate`                                            |      0 | Client Prisma generato.                                                                                                                                                                           |
| `corepack pnpm check --concurrency=2` — ultima esecuzione                               |      0 | 24 attività riuscite su 24; 16 da cache; 21,579s. Astro: 183 file, zero errori e warning, un hint. Expo controllato offline.                                                                      |
| `corepack pnpm lint` — verifica completa                                                |      0 | 4.163 file controllati; zero errori, 35 warning e 21 informazioni.                                                                                                                                |
| `bash -n infra/compose/install-images.sh`                                               |      0 | Sintassi valida; nessuna installazione reale eseguita.                                                                                                                                            |
| Prima serie estesa Vitest                                                               |      1 | 1.196 file passati, 50 falliti, 81 saltati; 21.281 prove passate, 90 fallite, 625 saltate. Comprende attese del marchio precedente, workflow assenti e timeout durante il collaudo parallelo.     |
| Ripetizione mirata, `tests-2.log`                                                       |      1 | 45 file passati, 7 falliti; 2.596 prove passate, 8 fallite.                                                                                                                                       |
| Correzioni mirate, `tests-3.log`                                                        |      0 | 9 file e 560 prove passati. Anche la prova di acquisto browser precedentemente intermittente passa senza modificare la funzione.                                                                  |
| Guardie analytics/email/cataloghi, `tests-4.log`                                        |      1 | 6 file passati, 2 falliti; 303 prove passate, 18 fallite: mock Wordmark mancante e attese di identità dei cataloghi ora copiati.                                                                  |
| Correzione delle due suite, `tests-5.log`                                               |      0 | 2 file e 68 prove passati.                                                                                                                                                                        |
| Stato Claude nell'interfaccia, `tests-6.log`                                            |      0 | 5 file e 69 prove passati.                                                                                                                                                                        |
| Compatibilità mobile e firme desktop, `tests-7.log`                                     |      0 | 2 file e 68 prove passati.                                                                                                                                                                        |
| Traduzione server e attribuzione, `tests-8.log`                                         |      0 | 3 file e 41 prove passati.                                                                                                                                                                        |
| Serie estesa dopo le correzioni, `tests-final.log`                                      |      1 | 1.256 file passati, 2 falliti, 81 saltati; 21.492 prove passate, 17 fallite, 625 saltate; 1.383,13s. Le due suite erano già caricate prima delle ultime correzioni, poi verificate separatamente. |
| Tutte le suite client dopo le ultime correzioni, `tests-clients-final.log`              |      0 | 554 file passati, uno saltato; 6.174 prove passate, una saltata; 124,48s.                                                                                                                         |
| Blocco dei limiti Claude e flussi OAuth, `tests-plan-limits-2.log`                      |      0 | 4 file e 160 prove passati, comprese le due nuove prove contro chiamate e rinnovi dei limiti Claude.                                                                                              |
| Firma desktop senza runtime Electron, `tests-no-electron.log`                           |      0 | Un file e 19 prove passati dopo aver rimosso runtime e archivio dalla cache; nessun nuovo download.                                                                                               |
| Avvio isolato, bootstrap e catture                                                      |      0 | 252 migrazioni sul solo database di prova; account inventato verificato; catture descritte sotto.                                                                                                 |

La serie estesa usa `corepack pnpm exec vitest run packages/ui-web/src packages/auth/src packages/adapters/src packages/core/src packages/contracts/src packages/logging/src apps/web/src apps/api/src apps/worker/src apps/desktop/src apps/mobile/lib apps/mobile/plugins --maxWorkers=2 --testTimeout=60000`. La ripetizione client usa `vitest run apps/web/src apps/desktop/src apps/mobile/lib apps/mobile/plugins --maxWorkers=2 --testTimeout=60000`; il controllo finale OAuth usa i quattro file `plan-limits.test.ts`, `claude-subscription-disabled.test.ts`, `pi-oauth.test.ts`, `pi-credentials.test.ts`. Le prove Postgres condizionali rimangono saltate senza `COPY_TEST_DATABASE`; l'avvio reale ha comunque verificato migrazioni, bootstrap, login, creazione bot e preferenze con PostgreSQL dedicato. Non eseguiti canary con fornitori, acquisti, test su computer dei bot, build desktop/mobile o build di immagini.

Ulteriori tentativi di controllo, conservati per rendere leggibile l'intero percorso:

| Log e comando                                                                    | Uscita | Conteggi effettivi                                                                      |
| -------------------------------------------------------------------------------- | -----: | --------------------------------------------------------------------------------------- |
| `initial-tests.log`, Vitest mirato prima dell'installazione                      |      1 | Eseguibile Vitest non trovato; nessuna prova eseguita.                                  |
| `initial-tests-2.log`, tre suite brand/email/avatar                              |      1 | 2 file passati, uno fallito; 67 prove passate, 2 fallite.                               |
| `check-1.log`, `pnpm check --concurrency=2`                                      |      1 | 6 attività riuscite su 8; zero da cache.                                                |
| `check-2.log`, stesso comando                                                    |      1 | 14 attività riuscite su 18; 2 da cache.                                                 |
| `check-3.log`, stesso comando                                                    |      0 | 24 attività riuscite su 24; 12 da cache.                                                |
| `check-4.log`, stesso comando                                                    |      0 | 24 attività riuscite su 24; 2 da cache; 1m34,439s.                                      |
| `format-initial.log`, Biome sui file modificati                                  |      1 | 79 file controllati, 55 corretti, un errore e 3 warning.                                |
| `format-2.log` / `format-3.log` / `format-4.log`, stesso controllo con `--write` |      0 | 90/136/138 file controllati; 10/16/1 corretti; 3 warning per esecuzione.                |
| `format-5.log` / `format-6.log` / `format-7.log`                                 |      0 | 139/140/145 file controllati; 1/0/4 corretti; 4 warning per esecuzione.                 |
| `format-assets.log`, Biome sul CSS fornito                                       |      0 | Un file controllato e formattato, un warning; nessuna trasformazione o misura cambiata. |
| `lint-1.log`, `pnpm lint`                                                        |      1 | 4.162 file, 19 errori, 35 warning, 21 informazioni.                                     |
| `lint-2.log` / `lint-3.log`, stesso comando                                      |      1 | 4.162 file, un errore, 35 warning, 21 informazioni per esecuzione.                      |
| `lint-errors.log` / `lint-errors-2.log`, Biome con `--diagnostic-level=error`    |      1 | 4.162 file, un errore di formato per esecuzione.                                        |
| `format-final.log`, Biome sui file modificati                                    |      0 | 145 file controllati, nessuna correzione, 4 warning.                                    |
| `lint-delivery.log`, `pnpm lint`                                                 |      1 | 4.163 file, un errore di formato nel rapporto Markdown, 35 warning, 21 informazioni.    |
| `lint-errors-final.log`, Biome con `--diagnostic-level=error`                    |      1 | 4.163 file, lo stesso errore di formato del rapporto.                                   |

Prima dell'ultima verifica dei tipi sono stati risolti due errori (inferenza delle parti SVG e chiamata rimasta dopo rimozione della ricetta). I tentativi iniziali di lint e prove mirate sono conservati nei log, compresi il primo tentativo senza dipendenze e le correzioni di formato. Non sono state cancellate prove di funzioni ancora presenti.

`check-final.log` è uscito con 0 (24 attività riuscite, 5 da cache, 6m10,938s); l’ultima esecuzione è `check-delivery.log`, riportata nella tabella principale. `format-report.log` è uscito con 0: un file Markdown controllato e formattato.

Ulteriori controlli finali: `tests-plan-limits.log` è uscito con 1 (un file passato, uno fallito; 15 prove passate e una fallita per una fixture ChatGPT senza account id); la ripetizione corretta è riportata sopra. `format-plan-limits.log` è uscito con 0: due file controllati e formattati. `tests-no-electron.log` usa `vitest run apps/desktop/src/linux-update-signature.test.ts --maxWorkers=1` con il download esplicitamente disabilitato.

Sei comandi `bash infra/compose/install-images-<nome>.smoke.sh` sono usciti tutti con **0**: `pull-never`, `image-cleanup`, `curl-proxy`, `env-proxy`, `egress`, `key-notice`. Cinque stampano `ok`, quello egress stampa `install-images egress smoke checks passed.`; questi script non emettono un conteggio delle singole asserzioni. Docker e le richieste di rete sono simulati. Le vecchie attese sulla distribuzione ricavata dal tag sono state sostituite con prove della base esplicita, assenza di richieste senza configurazione e funzionamento offline senza base. Non è stato eseguito alcun installatore scaricato dalla rete.

## Collaudo visivo e isolamento

Container temporaneo `koala-passo1a-postgres`, immagine PostgreSQL 18 già presente, porta 54428. Database con prefisso `koala_passo1a`; `pnpm dev` ha creato la sua copia di ramo. Porte applicative 5183, 3110 e 7101, distinte da 5173, 3100 e 7091 dell'owner. Bootstrap tramite `apps/api/src/cli/bootstrap-owner.ts`; segreti generati in `.env` ignorato, mai nel repository.

Un primo tentativo di accesso ha ricevuto `Invalid origin`: mancava `API_PROXY_TARGET` nell'ambiente esportato e Vite usava il target predefinito 3100. Non è stata aperta una sessione dell'owner; corretto il proxy a 3110 prima di continuare. Non sono stati eseguiti accessi diretti o migrazioni al database dell'owner. Un tentativo di riavvio senza esportare `.env` è stato fermato dal controllo della porta già occupata; non ha sostituito il servizio esistente.

Catture aperte e controllate, tutte in `artifacts/passo-1a/`:

- `accesso.png` e `accesso-scuro.png`: scritta minuscola fornita e titolo completo nei due temi.
- `principale.png` e `principale-animato.png`: cinque bot inventati; quattro colori di confronto e quattro stati del componente.
- `principale-movimento-ridotto.png`: nessuna animazione, verificata anche mediante `getComputedStyle` su sei SVG.
- `menu-account.png`: nessun invito allo store, Docs o GitHub.
- `impostazioni-modelli.png`, `modelli-fornitori.png`, `modelli-claude-api.png`: nessuna offerta di crediti senza billing e Claude collegabile solo con API key.

Le pose della cattura animata sono state alimentate con eventi di prova nella stessa proiezione client usata dai feed reali; non simulano chiamate a modelli esterni. Le forme non sono state alterate per la cattura. La sessione browser viene chiusa dallo script anche in caso di errore.

## Dimensioni e aggiornamenti futuri

Attribuzione primaria dei file di questo incarico, senza contarli due volte quando servono più parti: A — 64; B — 15; C — 62; D — 18; rapporto — 1. Totale: 160 file. La parte A comprende anche le attese aggiornate nelle prove dei testi; B include geometria, SVG e prove; C comprende configurazioni e prove di servizi disattivati; D comprende rifiuto credenziali, interfaccia e lettura dei limiti.

Differenza di questo incarico rispetto a `d44c3da20`, rapporto compreso: **160 file, 1.951 righe aggiunte e 2.314 rimosse**. Differenza complessiva rispetto all’originale `5c57f459c759839b86f3c52590a667b17ed5b9db`: **232 file, 2.401 righe aggiunte e 8.097 rimosse**; questa seconda misura comprende anche i precedenti interventi del fork, tra cui la rimozione delle automazioni originali e le icone. Conteggi da `git diff --cached --shortstat` e dallo stesso comando con il riferimento originale; i file binari contano come file, senza righe testuali.

I conflitti più probabili sono nei punti di passaggio centrali: cataloghi e resa email, catalogo OAuth e risoluzione credenziali, `LogoAvatar`/CSS, onboarding e menu, configurazioni di distribuzione. I cataloghi sorgente, gli identificatori e il database non sono stati rinominati. L'adozione di novità dell'originale resta selettiva: verificare in particolare che non rientrino il login Claude, feed di aggiornamento, link promozionali o il vecchio disegno web.

Pulizia finale: arrestati i processi di sviluppo di questo spazio; rimosso il solo container PostgreSQL temporaneo con i suoi volumi. Rimossi `.env`, sessione browser, dati del ramo di prova, runtime e archivio Electron scaricati dal test. Log e catture restano nella cartella ignorata. Le porte 5173, 3100 e 7091 dell’istanza dell’owner risultano ancora attive; nessun processo di questo spazio rimane in ascolto sulle porte 5183, 3110 o 7101. Stato git e SHA vengono verificati dopo il commit; nessun push.
