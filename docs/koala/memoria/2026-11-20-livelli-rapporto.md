# Livelli di riservatezza: Pubblico, Privato, Riservato

Incarico del 20 novembre 2026. Base: fork `matteoeusebi/koala-manager-fork` a `3cb782197`. Ramo: `matteoeusebi/koala-livelli-20261120`. Solo dati inventati, nessun servizio esterno nuovo, nessuna dipendenza nuova, nessun push.

## Decisioni applicate

Decisioni di Jack del 20/11, riportate dall'owner:

- Tre livelli, in quest'ordine: **Pubblico** < **Privato** < **Riservato**. Il livello «molto riservato» e le classi C0-C3 non ci sono più.
- Un documento di livello sconosciuto è **Privato**.
- Il livello lo sceglie la persona che carica il documento.
- Ancora aperto, e quindi non deciso qui: quali livelli possono andare a Claude, ChatGPT o Grok, e se servono solo server europei. La regola oggi ammette tutto.

## Scelte prese durante il lavoro, da confermare

1. **Ciò che non ha un livello vale Privato, anche il testo della chat.** La storia della chat, la memoria dello spazio e il testo scritto non hanno un livello scelto: valgono Privato come un documento sconosciuto. Quindi una chiamata non scende mai sotto Privato, salvo quando chi chiama dichiara che tutto ciò che manda è Pubblico (oggi nessuna chiamata del prodotto lo fa). È la lettura prudente della regola «sconosciuto = Privato». Il pavimento è una sola costante (`KOALA_DEFAULT_DATA_LEVEL`) se owner e Jack decidono altrimenti.
2. **«Solo server in Europa» ammette solo il server locale.** Koala Gateway non sa dove stanno i server di un fornitore: con «sì» un fornitore esterno è rifiutato con il motivo «non è verificabile». Serve un elenco di fornitori o indirizzi europei quando owner e Jack decideranno.
3. **Il livello è di ogni versione di un file.** Ogni caricamento è una scelta di chi carica; una versione nuova dello stesso documento porta la sua. La schermata dei file mostra il livello della versione aperta.
4. **Chi ha caricato un file prima dei livelli** può sceglierne il livello una volta (il database lo riconosce come autore: `artifacts.userId` di un file che nessun agente ha fatto, o chi ha portato una fonte). Un file arrivato da email, WhatsApp, web o da un agente non ha un autore: solo titolare e amministratori lo cambiano.
5. **La rilettura dei risultati della memoria di una pratica** prende il livello più alto fra tutte le fonti della pratica, perché i risultati possono venire da ognuna. Confronto, domanda e risposta con prove prendono quello esatto delle versioni che mandano.
6. **La tabella delle regole ha solo le chiamate, non una schermata.** Titolare e amministratori la cambiano con `koalaDataLevels.updateRule`; la schermata si farà quando owner e Jack decideranno le destinazioni.

## Che cosa è cambiato

| Blocco | Commit      | Che cosa                                                                                      |
| ------ | ----------- | --------------------------------------------------------------------------------------------- |
| 1 e 4  | `067903d33` | Migrazione, registro, livello nel Gateway, tabella delle regole, rifiuto chiaro senza riserva |
| 3      | `534baaa31` | Livello di una chiamata: esecuzione, strumenti, memoria delle pratiche                        |
| 2      | `86f49c06e` | Scelta al caricamento, livello sul documento, cambio con eventi, chiamate, testi              |
| 2      | `57dd0ad7e` | Pagina di prova e schermate a 393 e 1280, chiaro e scuro                                      |
| 5      | `5a392359d` | Documentazione e rapporto                                                                     |
| prove  | `9f10689c3` | Seme della prova delle barriere delle chat per `koala_run_levels` (trovato dalla serie larga) |
| esiti  | (questo)    | Esiti delle verifiche nel rapporto                                                            |

### 1. Il campo

Migrazione `29990124000000_koala_data_levels`:

- `koala_model_decisions."dataClass"`: le righe «non classificato» diventano «privato»; predefinito «privato»; un vincolo ammette solo i tre livelli. Nessuna riga cancellata.
- `koala_artifact_levels`: il livello di un file (allegato della chat, file della schermata «File», file di una fonte di pratica). Nessuna riga vuol dire nessuna scelta: il file è Privato. Lettura per chi vede il file; scelta e cambio solo di una persona in persona (mai un agente o il sistema), come autore del file o come titolare o amministratore. Autore, spazio e file non si spostano.
- `koala_artifact_level_events`: ogni scelta e ogni cambio, con da, a, nome e ora. Lo scrive solo il trigger del database, con il nome della persona della richiesta.
- `koala_level_rules`: per spazio e livello, fornitori ammessi (vuoto = tutti quelli che il Gateway già ammette) e «solo server in Europa». Tre righe «ammesso» per ogni spazio esistente e per ogni spazio nuovo (trigger). Le cambiano solo titolare e amministratori; aggiungere o togliere righe solo il sistema.
- `koala_run_levels`, `koala_run_data_level()`, `koala_run_level_raise()`: il livello che un'esecuzione ha raggiunto con i suoi strumenti (solo il lavoratore lo alza, mai lo abbassa) e il livello di una chiamata.
- Le funzioni con i diritti del proprietario non sono eseguibili da PUBLIC.

### 2. Dove si sceglie

- Casella di scrittura: ogni file in attesa ha il suo menu «Livello di riservatezza di …» (componente `OptionSelect` del prodotto), che parte da **Privato**. Il file parte con il livello scelto; se il livello cambia dopo un invio fallito, il file si carica di nuovo a quel livello.
- `artifacts.create` e `practiceSources.add` ricevono il livello e lo salvano nella stessa transazione del file. Per una fonte, solo se a portarla è una persona.
- Schermata «File»: il documento aperto mostra il livello. Chi può cambiarlo vede il menu, gli altri il livello con la sua icona. Sotto, la storia: «Marta Bianchi l'ha cambiato da Privato a Riservato · 20/11/26, 10:32», «Paolo Verdi ha scelto Privato al caricamento · …». Un documento che nessuno ha scelto dice «Nessuno l'ha scelto: un livello sconosciuto vale come Privato.»
- Chiamate nuove `koalaDataLevels.document`, `change`, `rules`, `updateRule`: chiuse al consulente, nell'elenco delle chiamate protette.
- Email, WhatsApp, web, agenti: nessuna riga, quindi Privato.

### 3. La classe di una chiamata

- Ogni chiamata di un'esecuzione porta al Gateway la sua esecuzione. Il livello è il massimo fra Privato, i file della chat, i file delle chat delle esecuzioni che l'hanno delegata (un aiutante eredita quello di chi lo ha chiamato) e ciò che gli strumenti hanno portato.
- `search_history` e `read_history` che portano la storia o i file di un'altra chat alzano il livello dell'esecuzione e delle chiamate successive della stessa chat.
- Memoria delle pratiche: confronto e domanda prendono il livello delle versioni delle fonti che mandano; la rilettura quello più alto delle fonti della pratica; la risposta con prove quello delle citazioni del pacchetto.
- Le altre chiamate fuori da un'esecuzione (riassunti delle chiamate, custode della memoria, controlli di consenso, lettura immagini, strumenti MCP) valgono Privato.
- Il Gateway scrive il livello nel registro (`dataClass`) per ogni decisione: ammessa, negata o precontrollo.

### 4. La regola

- La regola del livello si legge a ogni chiamata dalla tabella dello spazio. Oggi ogni livello ammette tutto.
- Un fornitore non nell'elenco del livello, o un fornitore esterno con «solo server in Europa», ferma la chiamata prima che parta (`KoalaLevelDeniedError`, un tipo di `KoalaModelDeniedError`). Il registro scrive «denied» con il motivo e il livello.
- Nessun ripiego silenzioso: il rifiuto non è un errore che sposta l'esecuzione su un modello di riserva o la ripete, e la chat mostra «Messaggio non inviato: livello Riservato non ammesso verso anthropic dalla regola dello spazio. Il modello non ha ricevuto nulla e nessun altro modello è stato provato. Il titolare o un amministratore può cambiare la regola del livello, oppure si può cambiare il livello del documento.»

### 5. Documentazione

- `docs/koala/memoria/destinatari-dei-dati.md`: sezione «Livelli di riservatezza».
- `docs/koala/memoria/2026-11-19-fase-1-rapporto.md`: la classe «non classificato» sostituita dai tre livelli.
- `docs/koala/memoria/2026-11-19-fase-5-rapporto.md`: nota sulle classi C0-C3 sostituite.

## Prove

### Su PostgreSQL vero (login ristretto dell'app)

| Richiesta                                       | Prova                                                                                                                                                                                                                                   |
| ----------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| livello predefinito                             | `apps/api/src/koala-data-levels.postgres.test.ts` «a file nobody labelled is Privato; a file from email or an agent too»                                                                                                                |
| scelta al caricamento                           | stesso file, «stores the uploader's choice with the file, as an event with name and time»; fonti: «gives a source of a practice the level its bringer chose»                                                                            |
| cambio solo per chi può                         | stesso file, «lets only the uploader, the owner and an administrator change it» (anche con SQL diretto)                                                                                                                                 |
| livello della chiamata uguale al massimo        | stesso file, «gives a call the highest level of what it sends» (chat, aiutante, storia di un'altra chat)                                                                                                                                |
| registro                                        | stesso file, stessa prova: `dataClass` riservato, privato, pubblico; il vincolo rifiuta «non classificato»                                                                                                                              |
| regola finta che blocca                         | stesso file, «blocks Riservato towards a provider a fake rule does not admit…»: Riservato verso anthropic negato, Privato ammesso, server locale ammesso, «solo Europa» negato                                                          |
| isolamento fra spazi della tabella delle regole | stesso file, «keeps the rule table per space…»                                                                                                                                                                                          |
| aggiornamento dal fork `3cb782197`              | `packages/db/src/koala-levels-upgrade.postgres.test.ts`: storia di 425 migrazioni fissata con l'impronta, dati inventati, due «non classificato» diventano «privato», nessuna riga cancellata, catalogo uguale a un'installazione nuova |

### Altre prove nuove o adattate

- `packages/adapters/src/koala-model-gateway.test.ts`: livello predefinito e massimo, regola finta, tabella, rifiuto che non porta a una riserva.
- `packages/adapters/src/runs/executor/executor-user-progress.test.ts`: il messaggio chiaro in chat.
- `apps/web/src/pages/space/koala-document-level.test.tsx`, `apps/web/src/pages/shell/composer/use-composer-actions.test.tsx`: menu e invio con il livello.
- Adattate al comportamento voluto del fork: `koala-model-gateway.postgres.test.ts` (registro «privato»), `koala-practice-retrieval.test.ts` (lettura dei livelli), `Artifacts.test.tsx` (pannello del livello sostituito), `authorization.test.ts` (chiamate nuove nell'elenco).

### Schermate

`/Users/matteolavoro/orca/artifacts/koala-manager/memoria-livelli/schermate/`: `caricamento-{393,1280}-{chiaro,scuro}.png` e `documento-{393,1280}-{chiaro,scuro}.png`, dalla prova `apps/web/e2e/koala-levels.spec.ts` (8 su 8) sulla pagina di prova con i componenti del prodotto.

### Verifiche

Lanciate una alla volta, dalle copie con contenitore, porte e cartella Docker miei (`memoria-livelli/verifica-copia.sh`, `verifica-db-copia.sh`: contenitore `koala-livelli-prova-db`, porte 55491-55493, immagine `postgres:18`; il contenitore del titolare non è stato toccato).

**`verifica.sh`** su `5a392359d`, seme 20261120, cartella `memoria-livelli/prove-completa/`:

| Comando                         | Uscita | Note                                                                                                                                      |
| ------------------------------- | ------ | ----------------------------------------------------------------------------------------------------------------------------------------- |
| install                         | 0      |                                                                                                                                           |
| check                           | 0      |                                                                                                                                           |
| lint                            | 0      |                                                                                                                                           |
| vitest                          | 1      | 31.884 superate, 36 rosse, solo le attese: `backup-scripts.test.ts` (35) e `compose-installer-smoke.test.ts` (1), script per server Linux |
| vitest mescolato                | 1      | stesse 36 rosse negli stessi due file                                                                                                     |
| updater                         | 1      | 247 su 248: rossa solo `apt-security`, attesa                                                                                             |
| sei controlli dell'installatore | 0      | tutti                                                                                                                                     |

Albero pulito alla fine. Il commit successivo `9f10689c3` tocca solo un file di supporto delle prove PostgreSQL (saltate senza banca dati).

**`verifica-db.sh`**, primo giro su `5a392359d` (`memoria-livelli/prove-db-1/`): migrazioni 0 e 0; `postgres-db` 0 (291 superate); `postgres-app` 0 (764 su 764); serie larga 1 con tre rosse. Due erano mie: la prova «independent review» di `koala-chats.postgres.test.ts` semina una riga in ogni tabella che punta a una chat e non conosceva il vincolo di livello di `koala_run_levels`. Corretto in `9f10689c3`. La terza era un tempo: `koala-chats-performance` (13,5 ms contro 10).

**`verifica-db.sh`**, secondo giro su `9f10689c3` (`memoria-livelli/prove-db/`): migrazioni 0 e 0; `postgres-db` 0 (291 superate); serie larga 1 e `postgres-app` 1, con rosse solo di tempo o di orologio:

- `koala-chats-performance.postgres.test.ts`: letture di `events` e `artifacts` oltre il budget (17 ms contro 10, 33 contro 30), col computer sotto pressione di memoria (semaforo giallo). Le politiche di `artifacts` ed `events` non cambiano con la migrazione dei livelli (nessuna nomina livelli). Ripetuta da sola tre volte: verde due volte su tre.
- `packages/testkit/src/koala-access.postgres.test.ts`, «keeps owner oversight explicit, dated and read-only» (due casi): verde nel primo giro e nella serie larga del secondo, rossa nel `postgres-app` del secondo e da sola. La prova lascia 20 ms fra un messaggio scritto con l'ora del Mac e l'inizio della supervisione scritto con l'ora del database; l'orologio del Mac è avanti di circa 50 ms rispetto a quello del contenitore (`prove-db/orologi.txt`). Non riguarda i livelli e non ho toccato la macchina virtuale condivisa.

Nessuna altra rossa. Nessun contenitore mio resta acceso.

## Migrazione

| Migrazione                         | Che cosa fa                                                                                                                                            | Reversibile                                                                                                                   |
| ---------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------- |
| `29990124000000_koala_data_levels` | Righe «non classificato» del registro a «privato», vincolo sui tre livelli; quattro tabelle nuove, funzioni, trigger, tre regole «ammesso» per spazio. | Le tabelle nuove sì. Il cambio «non classificato» → «privato» non distingue più le righe vecchie: l'anteprima le conta prima. |

Anteprima in sola lettura: `/Users/matteolavoro/orca/artifacts/koala-manager/memoria-livelli/anteprima.sql`.

## File dell'originale modificati

`apps/api/src/content/artifacts.ts`, `apps/api/src/router.ts`, `apps/web/src/pages/Shell.tsx`, `apps/web/src/pages/shell/chat/chat-shared.ts`, `apps/web/src/pages/shell/composer/composer-parts.tsx`, `composer.tsx`, `use-composer-actions.ts` e la sua prova, `apps/web/src/pages/space/Artifacts.tsx` e la sua prova, `packages/adapters/src/runtime/pi/pi-runtime.ts`, `packages/adapters/src/runs/lifecycle/run-fail.ts`, `packages/adapters/src/runs/tools/run-tools-memory.ts`, `packages/adapters/src/runs/executor/executor-user-progress.test.ts`, `packages/contracts/src/artifacts/artifacts-rpc.ts`, `packages/contracts/src/index.ts`, `packages/contracts/src/rpc/app-contract.ts`, `packages/db/src/index.ts`, `packages/db/src/database/row-security.ts`, i 16 cataloghi `packages/i18n/locales/*/messages.po`, `packages/testkit/src/product/authorization.test.ts`. Ogni commit li elenca.

## Che cosa resta

- Destinazioni per livello e «solo server in Europa»: decisione di owner e Jack. Poi la schermata della tabella delle regole.
- L'app del telefono (Expo) non ha il menu: un file caricato da lì è Privato e si cambia dalla schermata «File».
- Le fonti delle pratiche non hanno ancora una schermata di caricamento (entrano dall'API, che riceve già il livello).
- Gli strumenti MCP e le chiamate fuori da un'esecuzione valgono Privato senza leggere il livello della chat.
