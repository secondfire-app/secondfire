# Fornitori di modelli ammessi — 14 novembre 2026

Le sezioni iniziali documentano la consegna `474f4c944`. Le sezioni **Correzioni**
e **Seconda revisione** riportano gli interventi successivi e rettificano le conclusioni
incomplete delle consegne precedenti. La sezione finale **Recupero minimo da
92f94b7e8** descrive il ramo attuale e restringe il supporto alle sole connessioni
personali: le affermazioni precedenti sui modelli del server vanno lette con i
limiti espliciti di quella sezione.

## Risultato e configurazione

Implementata la variabile server `KOALA_MODEL_PROVIDERS`. Il ramo parte da `6229fd53e`.
Il valore per ammettere soltanto gli abbonamenti ChatGPT e Grok è:

```dotenv
KOALA_MODEL_PROVIDERS=openai-codex:oauth,xai:oauth
```

Gli identificativi sono quelli di `SUBSCRIPTION_SIGN_IN_PROVIDERS` in
`packages/adapters/src/pi-oauth.ts`: `openai-codex` indica ChatGPT Plus/Pro, `xai`
indica SuperGrok / X Premium. Il tipo esistente nel catalogo è `oauth`, non `sign-in`;
l'altro tipo ammesso è `api-key`. La forma interna dei segreti resta `api_key`,
`openai_compatible` oppure `oauth`.

Impostare lo stesso valore su API e worker e riavviarli. Non ho cambiato l'ambiente
né riavviato la copia del titolare. Il valore vuoto, assente o composto da soli spazi
mantiene il comportamento precedente. Spazi intorno alle voci e duplicati sono ammessi;
nomi e tipi restano sensibili alle maiuscole. Voci sconosciute, tipi non offerti,
virgole con voci vuote e sintassi errata fanno fallire la lettura della configurazione,
con il nome della voce sbagliata.

## Regola sulle connessioni già salvate

Le connessioni e i segreti restano salvati. Una credenziale personale non ammessa
non viene usata per avviare nuove esecuzioni o rinnovare l'autenticazione.
Il messaggio è «Questo fornitore o tipo di collegamento non è consentito.
Collega un fornitore ammesso nelle Impostazioni.», riconosciuto con
`recovery: "connection"`. È disponibile anche la traduzione inglese.
L'errore è terminale durante la preparazione del modello, quindi non provoca tentativi
ripetuti di preparazione. Un eventuale modello di riserva ammesso può ancora essere usato.

Togliere il limite rende nuovamente utilizzabili le connessioni conservate, se le
credenziali restano valide. Una richiesta che aveva già risolto le credenziali non viene
annullata retroattivamente. Le connessioni salvate restano visibili nella gestione;
il menu per aggiungerne altre offre solo i fornitori ammessi.

`PI_DEFAULT_PROVIDER`, `PI_DEFAULT_MODEL`, le chiavi del server e le credenziali dell'host
mantengono il comportamento precedente. La restrizione riguarda le connessioni personali:
il modello del server può quindi ancora funzionare anche se il relativo fornitore non
compare nel menu personale. `resolveDeploymentModel` non è stato modificato.

## Modifiche

- `packages/adapters/src/model-provider-policy.ts`: validazione condivisa, errore dedicato,
  controllo di fornitore/tipo e filtro finale del catalogo, compresi modelli live e di approvazione.
  Il catalogo interno completo resta disponibile; nessun fornitore è stato cancellato.
- `apps/api/src/routes/context.ts`: applicazione del filtro al catalogo comune
  `models.list` e `models.forRole`, dopo l'unione dei cataloghi. I metadati `auth` e
  `signIn` consentono di offrire soltanto uno dei due modi di collegamento.
- `apps/api/src/routes/models.ts`, `apps/api/src/model-credentials.ts` e
  `packages/adapters/src/model-connect.ts`: rifiuto delle richieste dirette, delle prove
  di connessione e della conclusione di un accesso iniziato prima della restrizione.
  Gli aggiornamenti delle impostazioni di un abbonamento ammesso restano possibili;
  sostituirlo con una chiave non ammessa viene rifiutato.
- `packages/adapters/src/pi-oauth.ts`: blocco prima dell'avvio OAuth e prima dell'uso
  o del rinnovo delle credenziali salvate. Il controllo precedente sui token Claude
  resta prima del nuovo controllo.
- `packages/adapters/src/run-model.ts`: classificazione del rifiuto come errore
  terminale di configurazione del modello.
- `apps/api/src/env.ts`, `packages/adapters/src/run-runtime.ts`,
  `apps/worker/src/index.ts`: validazione all'avvio; il worker legge la configurazione
  prima di aprire il database e avviare i servizi.
- `packages/contracts/src/model-connections.ts`, `packages/core/src/run-error.ts`,
  `packages/i18n/src/run-error.ts`: messaggio italiano, recupero della connessione
  e nuova traduzione inglese. Il commit `70fb47332` ha inoltre aggiunto una voce
  nei cataloghi `pl`, `zh-CN` e `zh-TW`, con autorizzazione documentata sotto.
- `.env.example`, `docs/self-host-models.md`: documentazione inglese della variabile,
  degli identificativi, dell'avvio rigoroso e dell'eccezione per il modello del server.
- I tre file Compose (`docker-compose.yml`, `docker-compose.images.yml`,
  `docker-compose.prod.yml`) passano la variabile ad API e worker.

Web onboarding e Impostazioni leggono `rpc.models.list`; mobile legge `models/list`.
Desktop usa l'interfaccia web. Non sono stati aggiunti filtri duplicati nelle schermate.

## Rosso e verde

Le prove sono state scritte prima del codice. La prima esecuzione valida ha mostrato
**32 fallimenti e 498 successi**, codice **1**; dopo la modifica, **530 successi**, codice **0**.
Sono 40 prove nuove: 32 dimostrano la funzionalità mancante e otto proteggono invarianti
che erano già corretti prima della modifica. Questi otto non vengono dichiarati falsamente rossi.

Comando della serie mirata, identico per rosso e verde:

```sh
corepack pnpm exec vitest run apps/api/src/env.test.ts apps/api/src/models-backups.test.ts packages/adapters/src/model-provider-policy.test.ts packages/adapters/src/run-runtime.test.ts packages/i18n/src/run-error.test.ts apps/api/src/router.test.ts --maxWorkers=2 --testTimeout=60000
```

| Punto                                  | Rosso osservato                                                                                                 | Verde e copertura                                                                                                                                                                      |
| -------------------------------------- | --------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1. Variabile e identificativi reali    | Catalogo ancora completo; tipo `sign-in` accettato dalla lettura dell'ambiente perché la variabile era ignorata | Catalogo limitato a `openai-codex` e `xai`, entrambi `oauth`; `sign-in` rifiutato; configurazione con spazi e duplicati valida                                                         |
| 2. Variabile vuota o assente           | Invariante già verde prima della modifica                                                                       | Tre confronti del catalogo con valore assente, vuoto e spazi, senza cambiamenti                                                                                                        |
| 3. Elenco comune                       | I due endpoint restituivano altri fornitori e Grok manteneva entrambe le modalità                               | `models/list` e `models/forRole` filtrati anche con crediti gestiti; sola chiave xAI nasconde l'accesso con abbonamento                                                                |
| 4. Rifiuto API                         | Collegamenti e conclusione OAuth non respinti dal limite; probe eseguito                                        | Risposte HTTP 400 italiane, nessun salvataggio o avvio OAuth; probe bloccato prima della rete; chiave non ammessa rifiutata anche per un fornitore ammesso con OAuth                   |
| 5. Connessioni salvate                 | Chiavi salvate ancora risolte; OAuth raggiungeva il rinnovo; nessun recupero `connection`                       | Risolutore condiviso rifiuta chiavi, abbonamento e endpoint compatibile; callback di rinnovo, salvataggio e ritiro mai chiamate; messaggio e recupero verificati in italiano e inglese |
| 6. Modello del server                  | Invariante già verde prima della modifica                                                                       | Cinque confronti dell'intero ambiente risolto, comprese chiave e impostazioni del modello del server; nessun cambiamento                                                               |
| 7. Avvio rigoroso                      | Nove valori errati accettati dall'API e uno dal worker                                                          | Lettori di configurazione rifiutano i valori e nominano la voce errata; compreso `anthropic:oauth`                                                                                     |
| 8. Documentazione e passaggio ambiente | Variabile assente nei due documenti; quattro test Compose fallivano sulla chiave mancante                       | Documenti aggiunti e riletti; test Compose tutti verdi, nessun test artificiale sul testo della documentazione                                                                         |

Per Compose:

```sh
corepack pnpm exec vitest run infra/updater/src/compose-env.test.ts --maxWorkers=2 --testTimeout=60000
```

Rosso: **4 fallimenti, 10 successi**, codice **1**.
Verde: **14 successi**, codice **0**. Comprende anche la sovrapposizione del Compose di produzione.

## Verifiche finali richieste

Tutti i codici sono letti direttamente dall'esecuzione o dal completamento della sua
sessione, non dopo una pipe. Serie complete eseguite una alla volta.

| Comando                               | Codice | Risultato                                                                                                             |
| ------------------------------------- | ------ | --------------------------------------------------------------------------------------------------------------------- |
| `corepack pnpm check --concurrency=2` | 0      | 24 attività riuscite; Astro segnala un suggerimento di deprecazione; Expo controlla le dipendenze in modalità offline |
| `corepack pnpm lint`                  | 0      | 4188 file controllati; 36 avvisi e 21 note; nessuna correzione automatica generale                                    |
| Suite Vitest sotto riportata          | 0      | 1271 file riusciti, 81 esclusi; 21714 test riusciti, 625 esclusi; durata 378,87 secondi                               |

```sh
corepack pnpm exec vitest run packages/ui-web/src packages/auth/src packages/adapters/src packages/core/src packages/contracts/src packages/logging/src packages/i18n/src apps/web/src apps/api/src apps/worker/src apps/desktop/src apps/mobile/lib apps/mobile/plugins --maxWorkers=2 --testTimeout=60000
```

La suite completa non ha registrato fallimenti. Segnala mappe dei sorgenti Expo mancanti
e un `MaxListenersExceededWarning`; sono avvisi, non errori di test. I 625 test esclusi
restano non verificati in questa configurazione.

Le due prove indicate come instabili sono state comunque ripetute singolarmente:

```sh
corepack pnpm exec vitest run packages/adapters/src/computer-idle.test.ts --maxWorkers=2 --testTimeout=60000
corepack pnpm exec vitest run packages/adapters/src/linux-desktop.focus.test.ts --maxWorkers=2 --testTimeout=60000
```

`computer-idle.test.ts`: codice **0**, 133 test riusciti e 10 esclusi.
`linux-desktop.focus.test.ts`: codice **0**, 7 test riusciti e uno escluso.
Non è stato necessario invocare l'eccezione per un fallimento instabile.

## Ambiente e limiti della verifica

- Node `v24.22.3`, pnpm `12.18.0`, tramite `nvm use 24` e `corepack pnpm`.
- Dal primo comando: `TURBO_TELEMETRY_DISABLED=1`, `CHECKPOINT_DISABLE=1`,
  `DO_NOT_TRACK=1`, `COREPACK_ENABLE_DOWNLOAD_PROMPT=0`,
  `ELECTRON_SKIP_BINARY_DOWNLOAD=1`, `PLAYWRIGHT_SKIP_BROWSER_DOWNLOAD=1`.
- Dipendenze inizialmente assenti: primo tentativo Vitest non eseguibile, codice 1.
  Eseguito `corepack pnpm install --frozen-lockfile`, codice 0, con i soli script
  già autorizzati da `pnpm-workspace.yaml`. Client Prisma inizialmente non generato:
  eseguito `corepack pnpm --filter @rakazo/db generate`, codice 0. Nessuna modifica
  alle dipendenze, al lockfile o alle autorizzazioni degli script.
- I test dei nuovi messaggi localizzati attivano esplicitamente italiano e inglese.
  Le risposte server italiane sono messaggi stabili, indipendenti dalla lingua globale.
- Solo credenziali e dati inventati. Nessun accesso reale a ChatGPT/Grok, nessuna spesa,
  nessuna prova con dati dell'owner o del suo database. Non verificati OAuth reale,
  esecuzione reale di un modello e navigazione manuale dei client.
- Nessun `pnpm dev`, nessun servizio o contenitore avviato, nessuna porta del titolare
  usata, nessun accesso a `~/.koala-manager` o a `rakazo-dev-postgres`.
- Docker indirizzato a Colima con `DOCKER_CONFIG` temporaneo contenente soltanto `{}`.
  Il tentativo facoltativo `docker compose ... config` ha restituito codice 125
  (`unknown flag: --env-file`): il comando Compose non era disponibile in quel contesto.
  La propagazione è stata verificata con i test YAML già presenti, senza installare
  strumenti o avviare Docker. Non provato l'avvio completo dei contenitori.
- Nessuna modifica a workflow GitHub, licenza o copyright. Il commit `70fb47332`
  ha aggiunto una voce nei cataloghi `pl`, `zh-CN` e `zh-TW`; quindi la precedente
  affermazione «nessun catalogo di altre lingue modificato» era falsa per il ramo completo.
  Claude con abbonamento resta ritirato; i controlli `sk-ant-oat` restano intatti.
- Consegna in un solo commit `feat: ...`, senza push. Il commit è comunicato al coordinatore;
  la configurazione della copia in uso resta a sua cura.

## Correzioni

Intervento successivo alla revisione indipendente, nello stesso ramo e sopra
`474f4c944`, senza riscrivere la storia. La configurazione resta:

```dotenv
KOALA_MODEL_PROVIDERS=openai-codex:oauth,xai:oauth
```

### Comportamento corretto e file

1. `packages/adapters/src/model-selection.ts` esclude le credenziali personali non
   ammesse dalle mappe condivise di autenticazione. `model-choice.ts` usa queste mappe
   per le scelte dell'agente e rifiuta anche gli identificativi espliciti o prefissati;
   i suggerimenti di collegamento consultano il catalogo ammesso. Le convalide dei
   modelli dei bot, dei collegamenti e dei ruoli applicano la stessa regola anche se
   il fornitore è ammesso con un altro tipo di credenziale.
2. `model-provider-policy.ts` e `apps/api/src/routes/context.ts` conservano nel catalogo
   i modelli gestiti e il fornitore predefinito del server, compreso `local`. Il nuovo
   metadato contrattuale `personalConnectionAllowed: false` distingue un modello
   visibile da un collegamento personale vietato. `personalModelCatalog` in
   `packages/core/src/model-providers.ts` serve ai menu di collegamento di onboarding,
   impostazioni web/desktop e mobile; la politica resta decisa sul server.
   Un modello gestito rimane selezionabile senza credenziale personale. L'opzione
   predefinita del server conserva il precedente significato; non vengono concessi
   crediti gestiti a chi non ne dispone.
3. `pi-live-catalog.ts`, `pi-codex-catalog.ts` e `plan-limits.ts` fermano letture,
   sonde, accesso ai token e callback di rinnovo delle credenziali escluse, prima
   dell'accesso alla rete. I controlli coprono anche cache e cataloghi iniettati.
4. `MODEL_PROVIDER_NOT_ALLOWED_MESSAGE` in `packages/contracts/src/model-connections.ts`
   è ora l'identificativo inglese stabile:
   `This provider or connection type is not allowed. Connect an allowed provider in Settings.`
   `packages/i18n/src/run-error.ts` usa un descrittore Lingui esplicito. La traduzione
   italiana è nel catalogo `it/messages.po`; aggiunta anche la voce del catalogo inglese.
   `apps/web/src/lib/user-error.ts` e `apps/mobile/lib/user-error.ts` traducono lo stesso
   errore RPC nella lingua attiva della persona. L'API e gli errori persistiti trasportano
   l'identificativo inglese, come gli altri errori tradotti sul client: non una stringa
   sempre italiana né una scelta di lingua globale del server. Nessuna nuova dipendenza.
   Il precedente identificativo del collegamento Claude ritirato resta intatto.
5. `apps/api/src/routes/models.ts` converte anche `ModelProviderNotAllowedError` in
   HTTP 400 su `submitOAuthCode`. La prova riprende un handoff persistito mediante
   `PiOAuthLogins` reale: il login del fornitore non viene chiamato.
6. `packages/adapters/src/run-model-start.test.ts` verifica l'avvio sul modello del
   server senza credenziale personale, sia con chiave sia locale, e il ripiego su
   Google ammesso dopo il rifiuto della primaria e di una prima riserva escluse.
   Non sostituisce i risolutori di autenticazione con mock. In `apps/api/src/env.test.ts`
   il confronto dell'intero ambiente, che non provava l'uso del modello del server,
   è sostituito da una prova limitata e correttamente denominata di validazione
   della configurazione; l'indipendenza del server è verificata durante l'avvio del modello.

Le connessioni escluse rimangono salvate. Non avviano nuove esecuzioni personali,
non aggiornano cataloghi o limiti usando i loro segreti e non rinnovano i token.
Resta `recovery: "connection"`; una riserva ammessa può partire. Le chiavi del server,
`PI_DEFAULT_PROVIDER`, i modelli gestiti e il modello locale restano indipendenti.
`docs/self-host-models.md` documenta queste distinzioni. Nessun servizio dell'owner
è stato modificato o riavviato.

### Prove rosse e verdi delle correzioni

Le prove dei difetti sono state aggiunte prima delle rispettive correzioni.
Le prove di comportamenti già corretti sono indicate come invarianti, non come falsi rossi.
I codici seguenti provengono direttamente dalle esecuzioni, senza pipe.

| Revisione                        | Rosso osservato                                                                                                                                                                                                                          | Verde e significato                                                                                                                                                                                |
| -------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1. Scelte dell'agente            | Cinque prove fallivano: elenco, fornitore esplicito, prefisso, tipo non ammesso e suggerimenti                                                                                                                                           | Elenco e risoluzione filtrati; nessun consiglio di collegare un fornitore escluso                                                                                                                  |
| 2. Modelli del server e gestiti  | Il filtro precedente eliminava modelli gestiti e default; selezione gestita 400. Dopo aver completato le fixture con la chiave del server e il catalogo locale, ripristinata temporaneamente la vecchia regola: cinque prove API fallite | Cataloghi e selezione gestita corretti; default OpenRouter e locale conservati; due ulteriori prove core/mobile falliscono rimuovendo il filtro dei soli collegamenti, poi passano ripristinandolo |
| 3. Richieste con segreti esclusi | Quattro prove: catalogo ordinario, Codex, limiti con token valido e scaduto; callback e sonde venivano eseguite                                                                                                                          | Nessun fetch/probe, lettura di token o callback di rinnovo per quei percorsi                                                                                                                       |
| 4. Lingua                        | Identificativo e risposte RPC ancora italiani; interfacce non tradotte; descrittore non usava il catalogo attivo                                                                                                                         | Identificativo inglese, traduzione italiana caricata dal vero catalogo Lingui, risposta UI verificata in entrambe le lingue; catalogo di prova dimostra che non è una traduzione codificata a mano |
| 5. OAuth ripreso                 | Handoff reale trasformava il rifiuto in HTTP 500                                                                                                                                                                                         | HTTP 400 con identificativo inglese; funzione di login mai chiamata                                                                                                                                |
| 6. Avvio e riserva               | Tre invarianti già verdi: il risolutore del precedente commit li gestiva correttamente; mancavano le prove                                                                                                                               | Tre prove nuove su `startRunModel` e `runModelBackups`, con i veri risolutori; eliminato il confronto non probante in `env.test.ts`                                                                |

Prima serie mirata: **12 fallimenti, 186 successi**, codice **1**; poi
**198 successi**, codice **0**. Le fixture gestite iniziali erano prive della chiave
richiesta dal codice: sono state corrette e verificate di nuovo contro la vecchia
regola, come descritto nella tabella.

```sh
corepack pnpm exec vitest run packages/adapters/src/model-choice.test.ts packages/adapters/src/pi-live-catalog.test.ts packages/adapters/src/pi-codex-catalog.test.ts packages/adapters/src/plan-limits.test.ts apps/api/src/models-backups.test.ts --maxWorkers=2 --testTimeout=60000
```

Serie lingua/API: **22 fallimenti, 419 successi**, codice **1**:

```sh
corepack pnpm exec vitest run packages/i18n/src/run-error.test.ts apps/web/src/lib/user-error.test.ts apps/mobile/lib/user-error.test.ts apps/api/src/router.test.ts packages/adapters/src/model-provider-policy.test.ts --maxWorkers=2 --testTimeout=60000
```

Serie aggiuntiva per connessione salvata e catalogo personale: **4 fallimenti,
119 successi**, codice **1**; includeva una fixture locale poi corretta per dichiarare
il modello prima della costruzione del catalogo. Verde aggregato successivo:
**567 successi**, codice **0**:

```sh
corepack pnpm exec vitest run packages/adapters/src/run-model-start.test.ts packages/core/src/model-providers.test.ts packages/adapters/src/model-selection.test.ts apps/api/src/models-backups.test.ts packages/i18n/src/run-error.test.ts apps/web/src/lib/user-error.test.ts apps/mobile/lib/user-error.test.ts apps/api/src/router.test.ts packages/adapters/src/model-provider-policy.test.ts --maxWorkers=2 --testTimeout=60000
```

Verifica supplementare con fixture definitive: ripristinata temporaneamente la
vecchia eliminazione dei modelli gestiti/default e disattivato il filtro personale
condiviso; **7 fallimenti, 94 successi**, codice **1**. Ripristinate le correzioni:
**101 successi**, codice **0**, stesso comando:

```sh
corepack pnpm exec vitest run apps/api/src/models-backups.test.ts packages/core/src/model-providers.test.ts apps/mobile/lib/model-settings.test.tsx --maxWorkers=2 --testTimeout=60000
```

Le prove di testi localizzati attivano esplicitamente italiano o inglese; anche
la fixture della schermata mobile attiva esplicitamente l'inglese.

### Verifiche finali delle correzioni

Serie complete eseguite una alla volta. Tutti i codici sono letti direttamente dal
completamento del comando, non dopo una pipe.

| Comando                               | Codice finale | Risultato                                                                        |
| ------------------------------------- | ------------- | -------------------------------------------------------------------------------- |
| `corepack pnpm check --concurrency=2` | 0             | 24 attività riuscite, 19 dalla cache                                             |
| `corepack pnpm lint`                  | 0             | 4191 file; 36 avvisi e 21 note preesistenti; nessun errore                       |
| Suite Vitest qui sotto                | 0             | 1272 file riusciti, 81 esclusi; 21739 test riusciti, 625 esclusi; 295,64 secondi |

```sh
corepack pnpm exec vitest run packages/ui-web/src packages/auth/src packages/adapters/src packages/core/src packages/contracts/src packages/logging/src packages/i18n/src apps/web/src apps/api/src apps/worker/src apps/desktop/src apps/mobile/lib apps/mobile/plugins --maxWorkers=2 --testTimeout=60000
```

La suite finale non ha fallimenti. Rimane un `MaxListenersExceededWarning`; i 625 test
esclusi non sono stati verificati in questa configurazione. Sono 25 test riusciti in più
rispetto alla precedente consegna, compresa una nuova suite per l'avvio del modello.

Ripetizioni isolate richieste, entrambe con codice **0**:

```sh
corepack pnpm exec vitest run packages/adapters/src/computer-idle.test.ts --maxWorkers=2 --testTimeout=60000
corepack pnpm exec vitest run packages/adapters/src/linux-desktop.focus.test.ts --maxWorkers=2 --testTimeout=60000
```

`computer-idle.test.ts`: 133 test riusciti e 10 esclusi.
`linux-desktop.focus.test.ts`: 7 test riusciti e uno escluso.
Nessuna eccezione per instabilità è stata necessaria.

Prima del verde, tre tentativi di `corepack pnpm check --concurrency=2` avevano
restituito codice 1 per tipi delle nuove fixture: vincolo generico del catalogo,
campi della credenziale di prova e tipo del catalogo PO nel test web. Tutti corretti.
Un primo `corepack pnpm lint` aveva restituito codice 1 per la formattazione delle
tabelle del rapporto, poi applicata con Biome. Il primo fallimento della suite
completa riguardava invece la parità dei tre cataloghi ed è documentato nell'eccezione
qui sotto, con la decisione del coordinatore.

### Limiti della verifica delle correzioni

Solo test offline con dati e credenziali inventati. Non provati accessi OAuth reali,
modelli esterni reali, navigazione manuale o avvio dell'intero deployment. Le prove
`startRunModel` coprono la preparazione effettiva del modello e della sua credenziale,
non generano una risposta da un fornitore esterno. Nessun `pnpm dev`, servizio,
contenitore, porta riservata o dato della copia in uso utilizzato. Nessuna nuova
dipendenza, chiamata di rete produttiva, modifica a workflow GitHub o cataloghi diversi
da quelli autorizzati, descritti sotto. Claude con abbonamento e i controlli `sk-ant-oat` restano intatti.
Node `v24.22.3`, pnpm `12.18.0`, flag prescritti attivi e Docker indirizzato a Colima
con una configurazione temporanea contenente soltanto `{}`. Nessun push.

### Eccezione autorizzata per tre cataloghi

La prima suite completa delle correzioni ha restituito codice **1**: **21736 test
riusciti, 3 falliti, 625 esclusi**; **1271 file riusciti, un file fallito, 81 esclusi**,
durata **297,11 secondi**. I tre fallimenti erano in
`apps/web/src/lib/i18n-catalog.test.ts:408`: il test richiede gli stessi identificativi
in inglese, cinese semplificato, cinese tradizionale e polacco, con traduzioni non vuote.

Ho chiesto al coordinatore come conciliare quel vincolo con il divieto di modificare
altre lingue (`msg_52de8a7e9571`). La risposta `msg_aa394d815209` autorizza esclusivamente
questa nuova voce nei cataloghi `zh-CN`, `zh-TW` e `pl` e richiede di lasciare intatta
la prova di parità. Ho applicato questa eccezione senza indebolire il test.

Estrazione con lo strumento già usato dal progetto, codice **0**:

```sh
corepack pnpm exec lingui extract --locale zh-CN,zh-TW,pl --workers 2 packages/i18n/src/run-error.ts
```

L'estrattore ha prodotto la nuova voce e riordinato alcune voci esistenti. Ho conservato
automaticamente solo il nuovo blocco generato, ripristinando byte per byte le voci
preesistenti e le intestazioni. Poiché la prova del progetto impone `msgstr` non vuoto,
il testo delle tre lingue è quello inglese, senza traduzioni cinesi o polacche inventate.
Il diff di ciascuno dei tre file contiene **5 righe aggiunte e nessuna rimossa**:

- `packages/i18n/locales/zh-CN/messages.po`
- `packages/i18n/locales/zh-TW/messages.po`
- `packages/i18n/locales/pl/messages.po`

Unico blocco aggiunto in ciascun catalogo, preceduto da una riga vuota:

```po
#. js-lingui-explicit-id
#: packages/i18n/src/run-error.ts
msgid "This provider or connection type is not allowed. Connect an allowed provider in Settings."
msgstr "This provider or connection type is not allowed. Connect an allowed provider in Settings."
```

Nessuna intestazione rigenerata rimane nel diff. Le altre lingue restano intatte;
l'italiano conserva la traduzione prevista. Dopo l'estrazione, questa verifica mirata
passa con codice **0**, **41 test riusciti**:

```sh
corepack pnpm exec vitest run apps/web/src/lib/i18n-catalog.test.ts packages/i18n/src/run-error.test.ts apps/web/src/lib/user-error.test.ts apps/mobile/lib/user-error.test.ts --maxWorkers=2 --testTimeout=60000
```

## Seconda revisione: ordine delle prove e ripiego del server

Nuovo intervento sopra `70fb47332`, senza riscrivere i due commit precedenti.
La politica resta `KOALA_MODEL_PROVIDERS=openai-codex:oauth,xai:oauth` per i soli
abbonamenti ChatGPT e Grok. Nessun catalogo linguistico modificato in questo intervento.

### Modifiche A–D

- **A — Lingua delle prove:** `packages/testkit/src/pin-test-env.ts`, già configurato
  come `setupFiles` comune in `vitest.config.ts`, carica e attiva l'inglese a ogni file,
  lo ripristina in `beforeAll` dopo gli import applicativi e in `afterAll`.
  Questo copre anche il progetto `shared` con `isolate: false`; non sono stati
  modificati i due file che fallivano. La nuova prova `apps/mobile/lib/test-locale.test.ts`
  importa l'inizializzazione mobile che attiva l'italiano, verifica l'inglese prima
  delle prove e dimostra che una prova può comunque attivare esplicitamente l'italiano.
- **B — Salvataggi invariati:** `validateBotModelChange` in `model-selection.ts`
  separa il controllo locale della politica dalla convalida di una scelta nuova.
  Il modello invariato non interroga crediti, cataloghi dal vivo o rinnovi OAuth.
  Il nuovo `modelCredentialPolicyError` controlla soltanto fornitore e tipo del segreto;
  le normali verifiche dei campi, come il livello di ragionamento, restano locali.
  Una configurazione gestita invariata può essere rinominata anche con crediti finiti.
  Una connessione personale invariata ma vietata resta rifiutata.
- **C — Ripiego:** `findConnectedModelCredential` accetta l'opzione interna
  `ignoreDisabled`. `model-roles.ts`, `run-model.ts` ed `executor.ts` la usano prima
  di scegliere il modello principale o quello del bot. Una connessione personale
  esclusa equivale così a una connessione assente; può vincere il modello predefinito
  del server con la sua chiave. Le righe e i segreti personali restano salvati.
  Le scelte esplicitamente fissate su un'esecuzione conservano i precedenti controlli
  di connessione mancante: il ripiego non aggira questi controlli.
- **D — Dettagli:** `model-choice.ts` distingue un fornitore ammesso ma scollegato
  da una credenziale esistente esclusa dalla politica. Nel primo caso restituisce
  `Connect that model provider first`. La schermata mobile `model-connection.tsx`
  applica `personalModelCatalog` quando riceve il catalogo e usa quel risultato per
  campi, modelli e preset; non offre una chiave personale per un modello solo gestito.
  `model-provider-policy.ts` conserva la politica già analizzata per il valore
  configurato: i controlli successivi riusano lo stesso insieme senza scorrere il
  catalogo. Un cambiamento di valore invalida la cache; un valore errato non viene
  memorizzato e continua a fallire nominando la voce.

### Scelte gestite e crediti

Il salvataggio di una scelta gestita memorizza una configurazione, non prenota credito.
È quindi consentito anche quando il credito può non bastare all'esecuzione successiva.
All'esecuzione rimangono i controlli di accesso e di credito esistenti; se il credito
non basta l'esecuzione può essere rifiutata per questo motivo. La connessione personale
non ammessa viene ignorata prima della scelta del modello, quindi non impedisce più
l'accesso al percorso del server con un errore di politica. Questa distinzione è
annotata in `apps/api/src/routes/context.ts` e in `docs/self-host-models.md`.
Nessun credito viene concesso o addebitato da un salvataggio o da una rinomina.

### Rosso e verde

Prove aggiunte prima delle correzioni. Primo giro: **9 fallimenti, 131 successi**,
codice **1**, sui sei file seguenti:

```sh
corepack pnpm exec vitest run apps/mobile/lib/test-locale.test.ts packages/adapters/src/model-selection.test.ts packages/adapters/src/model-choice.test.ts packages/adapters/src/model-provider-policy.test.ts packages/adapters/src/run-model-start.test.ts apps/mobile/lib/model-settings.test.tsx --maxWorkers=2 --testTimeout=60000
```

I fallimenti dimostravano: lingua italiana dopo gli import; lettura del catalogo
Codex durante un salvataggio invariato; rifiuto della rinomina con crediti finiti;
connessione personale esclusa che impediva il ripiego, con e senza modello del bot;
chiave ancora proposta nella schermata mobile; due risposte errate per un fornitore
ammesso ma scollegato; politica ricostruita a ogni chiamata.

Dopo la correzione e aggiungendo i tre file coinvolti nella contaminazione linguistica:
**160 successi**, codice **0**. Estese poi le prove a un tipo non ammesso di un fornitore
ammesso, sia nel ripiego sia nel rifiuto di una connessione invariata: **163 successi**,
codice **0**:

```sh
corepack pnpm exec vitest run apps/mobile/lib/test-locale.test.ts apps/mobile/lib/import-setup.test.ts apps/web/src/lib/computer-sandbox.test.ts apps/mobile/lib/routine-draft.test.ts packages/adapters/src/model-selection.test.ts packages/adapters/src/model-choice.test.ts packages/adapters/src/model-provider-policy.test.ts packages/adapters/src/run-model-start.test.ts apps/mobile/lib/model-settings.test.tsx --maxWorkers=2 --testTimeout=60000
```

### Verifiche della seconda revisione

Vitest `5.1.0` supporta `--sequence.shuffle.files` e `--sequence.seed`, verificati
tramite `corepack pnpm exec vitest --help --sequence`. I due semi scelti sono
`20261114` e `20261115`; il log di ciascun giro riporta il seme effettivo.
Non viene mescolato l'ordine delle prove dentro un file: la regressione riguardava
lo stato condiviso fra file.

Fra il primo e il secondo giro mescolato ho precisato una sola fixture dei crediti,
indicando la modalità reale `byok` al posto del valore generico `own`, sempre con
saldo zero. La verifica mirata di `model-selection.test.ts` è rimasta verde;
nessun codice applicativo né il setup delle lingue è cambiato fra i due ordini.

Tutti i codici sono letti direttamente dal completamento del comando, non dopo una
pipe. Nessuna serie completa eseguita in parallelo con un'altra.

| Verifica                                        | Codice | Risultato                                                                        |
| ----------------------------------------------- | ------ | -------------------------------------------------------------------------------- |
| `corepack pnpm check --concurrency=2`           | 0      | 24 attività riuscite, 16 dalla cache                                             |
| `corepack pnpm lint`                            | 0      | 4192 file; 36 avvisi e 21 note preesistenti; nessun errore                       |
| Serie completa normale                          | 0      | 1273 file riusciti, 81 esclusi; 21752 test riusciti, 625 esclusi; 297,92 secondi |
| Serie completa, file mescolati, seme `20261114` | 0      | 1273 file riusciti, 81 esclusi; 21752 test riusciti, 625 esclusi; 373,69 secondi |
| Serie completa, file mescolati, seme `20261115` | 0      | 1273 file riusciti, 81 esclusi; 21752 test riusciti, 625 esclusi; 372,28 secondi |

Comandi completi, nell'ordine di esecuzione:

```sh
corepack pnpm exec vitest run packages/ui-web/src packages/auth/src packages/adapters/src packages/core/src packages/contracts/src packages/logging/src packages/i18n/src apps/web/src apps/api/src apps/worker/src apps/desktop/src apps/mobile/lib apps/mobile/plugins --maxWorkers=2 --testTimeout=60000
corepack pnpm exec vitest run packages/ui-web/src packages/auth/src packages/adapters/src packages/core/src packages/contracts/src packages/logging/src packages/i18n/src apps/web/src apps/api/src apps/worker/src apps/desktop/src apps/mobile/lib apps/mobile/plugins --maxWorkers=2 --testTimeout=60000 --sequence.shuffle.files --sequence.seed=20261114
corepack pnpm exec vitest run packages/ui-web/src packages/auth/src packages/adapters/src packages/core/src packages/contracts/src packages/logging/src packages/i18n/src apps/web/src apps/api/src apps/worker/src apps/desktop/src apps/mobile/lib apps/mobile/plugins --maxWorkers=2 --testTimeout=60000 --sequence.shuffle.files --sequence.seed=20261115
```

Le due prove segnalate dal coordinatore (`import-setup.test.ts` e
`computer-sandbox.test.ts`) passano in tutti e tre i giri, senza modifiche locali.
Rimane il `MaxListenersExceededWarning` già noto; nessun fallimento nelle tre serie.
I 625 test esclusi restano non verificati in questa configurazione. Rispetto a
`70fb47332` ci sono 13 test riusciti in più.

La fixture `byok` è stata inoltre verificata da sola con codice **0**, 54 test riusciti:

```sh
corepack pnpm exec vitest run packages/adapters/src/model-selection.test.ts --maxWorkers=2 --testTimeout=60000
```

Ripetute anche le due prove note per instabilità, entrambe con codice **0**:

```sh
corepack pnpm exec vitest run packages/adapters/src/computer-idle.test.ts --maxWorkers=2 --testTimeout=60000
corepack pnpm exec vitest run packages/adapters/src/linux-desktop.focus.test.ts --maxWorkers=2 --testTimeout=60000
```

`computer-idle.test.ts`: 133 riusciti e 10 esclusi.
`linux-desktop.focus.test.ts`: 7 riusciti e uno escluso.
Nessuna eccezione per instabilità è stata necessaria.

Nessun servizio avviato, nessuna porta o banca dati del titolare usata, nessun push.
Solo dati e credenziali inventati; nessuna chiamata a un fornitore reale. Le prove
coprono preparazione, selezione e credenziali del modello, non una risposta reale
prodotta da un fornitore. Node 24 e pnpm tramite `corepack`, flag prescritti attivi;
serie complete una alla volta. Restano intatti i controlli Claude e `sk-ant-oat`.

## Recupero minimo da 92f94b7e8

Il commit `efe87a37f` è stato respinto e non viene riportato nel fork. Il ramo
`matteoeusebi/koala-fornitori-ammessi` resta intatto a quel commit. Il recupero
avviene nel nuovo ramo `matteoeusebi/koala-fornitori-recupero`, creato direttamente
da `92f94b7e8`, con un solo commit e senza push.

### Campo effettivamente supportato

Questa sezione restringe le dichiarazioni precedenti: `KOALA_MODEL_PROVIDERS` è
supportata per installazioni con sole connessioni personali. Un modello predefinito
del server configurato o i crediti attivi mantengono limiti noti, ora dichiarati
esplicitamente in inglese in `.env.example` e `docs/self-host-models.md`:

- A crediti spenti, la rinomina di un agente sul fornitore predefinito del server
  può essere rifiutata mentre l'esecuzione ripiega già sul modello predefinito
  (`model-selection.ts:668`).
- Approvazioni, riserve e modalità computer rifiutano connessioni personali non
  ammesse anziché ignorarle (`run-auto-review.ts:34`, `executor.ts:1189`,
  `run-model.ts:452`).
- `ai-consent.ts` e `thread-image-admission.ts` contengono ricerche non filtrate.

Non si amplia l'accesso ai modelli sulla chiave del server. Rimangono identici a
`92f94b7e8` i file `model-roles.ts`, `model-selection.ts`, `run-model.ts`,
`run-auto-review.ts`, `executor.ts`, `team-chat-judge.ts`, `routes/context.ts` e
`routes/shared.ts`. Anche i controlli Claude e `sk-ant-oat` rimangono intatti.
La configurazione per i soli abbonamenti resta
`KOALA_MODEL_PROVIDERS=openai-codex:oauth,xai:oauth`.

### Due sole correzioni funzionali

1. Il setup comune richiama `resetApplicationLocalesForTests`, esportata da
   `@rakazo/core/test-locale`, prima di ogni file, dopo gli import e alla fine.
   Mobile e web ripristinano lingua attiva e preferenza esplicita; desktop ripristina
   il proprio predefinito di produzione, restituito da `resolveDesktopLocale(null,
   undefined)`, attualmente italiano. Il ripristino rifiuta esplicitamente un
   `NODE_ENV` diverso da `test`, compreso quello assente. La registrazione dei callback
   nei moduli delle app resta inattiva in produzione, senza modificare le loro
   inizializzazioni. Le prove della dettatura selezionano esplicitamente la lingua
   richiesta; non dipendono dal valore ereditato da un altro file.
2. In `model-choice.ts`, un identificativo di segreto salvato non basta più per
   dichiarare vietato il tipo di connessione. Solo nel ramo d'errore si usa
   `loadStoredModelSecret`, già presente nella base: un segreto non decifrabile o
   mancante produce `Connect that model provider first`; un segreto leggibile di
   tipo non ammesso conserva il rifiuto di politica. Nessuna modifica alla ricerca
   delle connessioni, ai ripieghi o alle credenziali usate nell'esecuzione.

Corretto anche il resoconto storico: **`70fb47332` ha aggiunto una voce a `pl`,
`zh-CN` e `zh-TW`**. Questo recupero non modifica alcun catalogo.

### Prove rosse e verdi

Prima delle correzioni, la serie mirata ha restituito **codice 1**, con **7 fallimenti
e 40 successi**: segreto illeggibile classificato come vietato, mancato ripristino
dei tre stati applicativi e preparazione che non rifiutava tre valori non validi
di `NODE_ENV`. Per quest'ultimo caso il registro era quello copiato da `efe87a37f`,
ancora privo del controllo esplicito.

```sh
corepack pnpm exec vitest run packages/core/src/test-locale.test.ts packages/adapters/src/model-choice.test.ts apps/mobile/lib/test-locale.test.ts apps/web/src/lib/test-locale.test.ts apps/desktop/src/test-locale.test.ts --maxWorkers=2 --testTimeout=60000
```

Dopo le correzioni: **codice 0, 6 file e 147 test riusciti**. Le prove mantengono
il rifiuto del tipo realmente vietato e verificano che la registrazione dei callback
resti inattiva in produzione.

```sh
corepack pnpm exec vitest run packages/core/src/test-locale.test.ts packages/adapters/src/model-choice.test.ts apps/mobile/lib/test-locale.test.ts apps/web/src/lib/test-locale.test.ts apps/desktop/src/test-locale.test.ts apps/web/src/lib/dictation.test.ts --maxWorkers=2 --testTimeout=60000
```

### Chiusura sul ramo di recupero

Comandi esatti, eseguiti con Node 24, pnpm tramite `corepack`, i flag richiesti e
serie complete una alla volta. Codici letti direttamente dai processi, senza pipe.

```sh
corepack pnpm check --concurrency=2
corepack pnpm lint
corepack pnpm exec vitest run packages/ui-web/src packages/auth/src packages/adapters/src packages/core/src packages/contracts/src packages/logging/src packages/i18n/src apps/web/src apps/api/src apps/worker/src apps/desktop/src apps/mobile/lib apps/mobile/plugins --maxWorkers=2 --testTimeout=60000
corepack pnpm exec vitest run packages/ui-web/src packages/auth/src packages/adapters/src packages/core/src packages/contracts/src packages/logging/src packages/i18n/src apps/web/src apps/api/src apps/worker/src apps/desktop/src apps/mobile/lib apps/mobile/plugins --maxWorkers=2 --testTimeout=60000 --sequence.shuffle.files --sequence.seed=20261118
```

| Comando                               | Codice | Esito                                                                            |
| ------------------------------------- | ------ | -------------------------------------------------------------------------------- |
| `corepack pnpm check --concurrency=2` | 0      | 24 attività riuscite                                                             |
| `corepack pnpm lint`                  | 0      | Nessun errore; restano 36 avvisi e 21 note preesistenti                          |
| Vitest completo, ordine normale       | 0      | 1276 file riusciti, 81 esclusi; 21759 test riusciti, 625 esclusi; 299.03 secondi |
| Vitest completo, seme `20261118`      | 0      | 1276 file riusciti, 81 esclusi; 21759 test riusciti, 625 esclusi; 370.22 secondi |

Il log conferma il seme `20261118`; resta il `MaxListenersExceededWarning` già noto.
Entrambe le serie complete sono verdi;
nessuna eccezione per instabilità è stata necessaria. I 625 test esclusi restano
non verificati in questa configurazione. Rispetto a `92f94b7e8`, le sette nuove
prove coprono il messaggio del segreto illeggibile, i reset applicativi aggiuntivi
e il rifiuto esplicito della preparazione fuori dall'ambiente di test.

### Differenza dalla base approvata

Output di `git diff 92f94b7e8..HEAD --stat` per l'unico commit del recupero:

```text
 .env.example                                       |  10 +-
 apps/desktop/src/i18n.ts                           |   8 ++
 apps/desktop/src/test-locale.test.ts               |   9 ++
 apps/mobile/lib/i18n.ts                            |   3 +
 apps/mobile/lib/test-locale.test.ts                |  15 ++-
 apps/web/src/lib/dictation.test.ts                 |   9 ++
 apps/web/src/lib/i18n.ts                           |  15 +++
 apps/web/src/lib/test-locale.test.ts               |  10 ++
 .../koala/2026-11-14-fornitori-ammessi-rapporto.md | 137 ++++++++++++++++++++-
 docs/self-host-models.md                           |  34 +++--
 packages/adapters/src/model-choice.test.ts         |  23 +++-
 packages/adapters/src/model-choice.ts              |   9 +-
 packages/core/package.json                         |   5 +
 packages/core/src/test-locale.test.ts              |  26 ++++
 packages/core/src/test-locale.ts                   |  14 +++
 packages/testkit/src/pin-test-env.ts               |   2 +
 16 files changed, 314 insertions(+), 15 deletions(-)
```

Nessun servizio o contenitore avviato; nessun uso delle porte o delle cartelle
riservate al titolare. Nessuna nuova dipendenza, installazione, chiamata a fornitori
reali, automazione GitHub o push. Solo dati inventati; restano non provati gli
accessi OAuth reali, le risposte dei fornitori e i test esclusi dalla configurazione.
