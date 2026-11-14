# Fornitori di modelli ammessi — 14 novembre 2026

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
  e nuova traduzione inglese. Nessun catalogo di altre lingue modificato.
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
- Nessuna modifica a workflow GitHub, licenza, copyright o cataloghi delle altre lingue.
  Claude con abbonamento resta ritirato; i controlli `sk-ant-oat` restano intatti.
- Consegna in un solo commit `feat: ...`, senza push. Il commit è comunicato al coordinatore;
  la configurazione della copia in uso resta a sua cura.
