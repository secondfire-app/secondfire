# Regole comuni dello spazio

Data: 14 novembre 2026. Base: `3ecdc7bd4`. Implementazione iniziale nel commit locale `3508e01c8`; le quattro correzioni successive sono descritte nella sezione **Correzioni**. Nessun push.

## Risultato e file

- `packages/db/src/space-rules.ts`, `spaces.ts` e `bootstrap-user.ts`: documento riservato `RULES.md`, ambito `user`, `botId: null`, contenuto iniziale vuoto. Si usano le tabelle esistenti, senza migrazioni.
- `apps/api/src/routes/memory.ts`: la prima lettura dell'elenco della memoria comune crea il documento se manca. Aggiornamenti e revisioni usano la normale API `memory.update`; la cancellazione è rifiutata. `memory.budget` accetta anche una richiesta senza agente e riporta il bilancio separato delle regole.
- `packages/adapters/src/memory-context.ts`, `executor.ts` e `run-instructions.ts`: un solo collegamento nel percorso comune dell'esecuzione. Le regole seguono le istruzioni proprie dell'agente, con il titolo `Space rules`; non entrano in `<durable_memory>`. Si caricano anche nelle chat esterne dove la memoria ordinaria è esclusa.
- `packages/memory/src/index.ts`: rifiuto delle scritture attribuite ad agenti o esecuzioni, verifica dell'appartenenza della persona allo spazio nella transazione, divieto di cancellare il documento. Anche l'importazione Markdown passa dalla stessa protezione. La lettura della memoria `user` seleziona documenti senza agente.
- `packages/adapters/src/builtin-tools.ts` e `run-tools-files.ts`: `save_shared_memory` e `write_file` rifiutano il percorso riservato, comprese varianti come `./RULES.md` e `notes/../RULES.md`. `remember` continua a scrivere soltanto `MEMORY.md` del proprio agente; la memoria semantica non modifica il documento riservato.
- Schermate Memoria web e mobile esistenti: voce apribile anche se vuota, descrizione, modifica e salvataggio con revisione; nessun comando di cancellazione. Avviso immediato quando la bozza supera il limite.
- Contratti condivisi: percorso riservato, limite e bilancio; cataloghi `en` e `it`: tre voci nuove. Nei soli cataloghi `pl`, `zh-CN`, `zh-TW` le stesse tre voci usano il testo inglese come ripiego, secondo la convenzione già presente. Nessun'altra voce è stata modificata.
- `docs/memory.md`: documentazione inglese di finalità, permessi, disponibilità e limite.

## Creazione negli spazi esistenti

La schermata comune chiama `memory.list` senza agente. Prima di restituire i documenti, il server cerca `RULES.md` nello spazio corrente e lo crea vuoto soltanto se manca. Lo stesso codice è usato quando nasce uno spazio, compreso quello iniziale dell'organizzazione.

La prova con PostgreSQL ha mostrato che l'indice composto esistente consente duplicati quando `botId` è nullo. Il nuovo documento usa quindi l'identificativo stabile `space-rules:<spaceId>` e un inserimento che ignora i duplicati della chiave primaria. Aperture simultanee convergono sullo stesso documento. Una ricerca preliminare conserva anche un eventuale `RULES.md` già esistente con un altro identificativo. Le aperture successive non sovrascrivono contenuto né revisione.

## Limite e confine di scrittura

Il contenuto inviato al modello occupa al massimo 8.192 byte UTF-8, senza spezzare caratteri. Titolo e avviso `[Space rules truncated at 8 KB]` sono aggiunti fuori da tale contenuto. Il testo completo rimane nel database e nell'editor. Il bilancio indica byte totali, byte inclusi e troncamento, separatamente dai 32 KB della memoria ordinaria.

I file del computer dell'agente e i documenti di memoria sono depositi distinti: shell, allegati e file del computer non alimentano le istruzioni comuni. La protezione non dipende da una richiesta testuale al modello: gli strumenti e il deposito applicano il rifiuto nel codice. Nessuna modifica a modelli, fornitori, accesso, server MCP o `KOALA_MODEL_PROVIDERS`.

## Prove rosse e verdi

| Punto                                     | Rosso osservato prima della modifica                                                                                                                 | Verde e copertura                                                                                                                                                                                                                                                                                                        |
| ----------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| 1. Documento riservato senza schema nuovo | Prova PostgreSQL: nessun `RULES.md` dopo creazione di uno spazio.                                                                                    | Documento vuoto, `scope: user`, `botId: null` in spazi nuovi e iniziali; prove sul deposito e sulla selezione del documento condiviso.                                                                                                                                                                                   |
| 2. Istruzioni comuni per tutti            | `memory-context.test.ts`: mancava `spaceRules` e il testo rimaneva nella memoria; `executor.test.ts`: mancava la sezione dopo le istruzioni proprie. | Prove dei costruttori e dell'esecutore completo: agente esistente, agente appena creato, altro membro, gruppo, canale esterno e routine; contenuto presente una sola volta.                                                                                                                                              |
| 3. Assenza o vuoto senza variazioni       | Con `RULES.md` vuoto o contenente solo spazi il vecchio costruttore aggiungeva il documento al blocco memoria, cambiandone i byte.                   | Confronto diretto con i due file originali di `3ecdc7bd4`: sei combinazioni identiche; regressioni permanenti sui costruttori e sull'esecutore.                                                                                                                                                                          |
| 4. Limite di 8 KB visibile                | Mancavano sezione troncata, marcatore e bilancio; gli editor non mostravano l'avviso.                                                                | Prova con 12.000 byte di emoji: 8.192 inclusi, nessun carattere spezzato; API del bilancio e avviso durante la modifica web/mobile.                                                                                                                                                                                      |
| 5. Solo persone membri                    | Le prove del deposito risolvevano la promessa invece di rifiutarla; `save_shared_memory` restituiva successo su `RULES.md`.                          | Rifiuti per creazione, sostituzione, cancellazione, importazione e attribuzione a un'esecuzione; rifiuto di persona non membro; prove negative dei due strumenti e varianti del percorso. L'API PostgreSQL permette la modifica a un secondo membro, rifiuta un altro spazio, la cancellazione e una revisione superata. |
| 6. Schermate e traduzioni                 | Nessuna voce `Space rules` negli editor; prova italiana: `undefined` invece di `Regole comuni`; API: nessun documento alla prima apertura.           | Editor web/mobile apribili e salvabili, documento vuoto visibile, descrizione, limite e assenza del comando elimina; apertura simultanea e riapertura preservano una sola copia; parità dei cataloghi.                                                                                                                   |
| 7. Documentazione                         | Verifica manuale iniziale: `docs/memory.md` non conteneva né `RULES.md` né una sezione sulle regole comuni.                                          | Sezione inglese aggiunta e riletta rispetto a implementazione, permessi e prove. Nessun test automatico sul testo della documentazione.                                                                                                                                                                                  |

La prima esecuzione mirata ha registrato **13 prove fallite e 203 riuscite**. La prima prova SQL, corretti gli errori di preparazione della fixture, ha registrato **2 fallite e 1 riuscita** per il documento mancante. La prova delle traduzioni ha registrato **1 fallita e 1 riuscita**. Durante il verde la prova SQL ha trovato i duplicati con `botId: null`: il caso è rimasto come regressione ed è passato dopo l'identificativo stabile. Un primo controllo TypeScript ha rilevato tipi incompleti in due fixture nuove; sono stati corretti prima del controllo finale.

La prima serie completa ha registrato 5 fallimenti in `packages/adapters/src/executor-team-chat-sender.test.ts`: i quattro casi “keep the owner's memory and notes” (coworker, guest, another app, mixed batch) e “restricts a workspace connected before its installer was recorded”. La fixture restituisce anche `MEMORY.md` quando viene richiesto `RULES.md`; il caricamento riservato ora filtra esplicitamente i risultati per percorso. Le prove di riservatezza sono rimaste attive e controllano anche la presenza delle regole comuni. La regressione mirata successiva ha passato 204 prove. Un controllo lint intermedio ha richiesto soltanto l'allineamento della tabella di questo rapporto, poi applicato dal formatter del repository.

### Confronto byte per byte con la base

Sono stati caricati temporaneamente `run-instructions.ts` e `memory-context.ts` da `git show 3ecdc7bd4:<percorso>`, insieme alle versioni nuove. Un programma locale ha confrontato con `assert.equal` l'intero testo delle istruzioni generato, usando regole assenti, vuote e `" \\n\\t"`, sia senza note sia con una nota comune `MEMORY.md` (`Likes tea.`, revisione 1). I file temporanei nel repository sono stati rimossi.

- Senza note: 4.841 byte, SHA-256 `34b35f4a5d4f5a2991bc3773a8b9d7c8c3f00ff5b24c02006b1442cfa7078d25`, identico in tutti e tre i casi.
- Con la nota: 5.087 byte, SHA-256 `15f4c82cd6c44c298c6cfe59938b9e9d02497aeec1d85b6a40e851c216ba88b7`, identico in tutti e tre i casi.
- Programma di confronto: codice di uscita 0, letto direttamente dal comando.

## Verifica finale

Node `v24.22.3`, pnpm `12.18.0`, invocato con `corepack pnpm`. Dal primo comando sono state impostate tutte le variabili di disattivazione telemetria e download richieste. Installazione dal lockfile: 2.445 pacchetti riusati, nessun pacchetto scaricato; nessuno script aggiuntivo approvato.

Le serie complete sono state eseguite una alla volta. I codici sono quelli restituiti direttamente dai processi, senza pipe; i log sono stati rediretti a file temporanei.

1. `corepack pnpm check --concurrency=2`: **uscita 0**, 24 attività riuscite.
2. `corepack pnpm lint`: **uscita 0**, 4.198 file controllati; 36 avvisi e 21 informazioni preesistenti, nessun errore.
3. Ordine normale, comando esatto:

```sh
corepack pnpm exec vitest run packages/ui-web/src packages/auth/src packages/adapters/src packages/core/src packages/contracts/src packages/logging/src packages/i18n/src apps/web/src apps/api/src apps/worker/src apps/desktop/src apps/mobile/lib apps/mobile/plugins --maxWorkers=2 --testTimeout=60000
```

**Uscita 1**: 1.275 file riusciti, 1 fallito, 81 esclusi; 21.780 prove riuscite, 1 fallita, 627 escluse. Unico fallimento: `packages/adapters/src/linux-desktop.focus.test.ts`, caso `resolves a workspace-relative program when no window matches`, errore `ENOENT` sul file temporaneo `recorded`. È una delle due eccezioni ammesse nell'incarico. Nessun fallimento in `computer-idle.test.ts`.

Ripetizione separata: `corepack pnpm exec vitest run packages/adapters/src/linux-desktop.focus.test.ts --maxWorkers=2 --testTimeout=60000`: **uscita 0**, 7 prove riuscite e 1 esclusa.

4. Ordine casuale, comando esatto:

```sh
corepack pnpm exec vitest run packages/ui-web/src packages/auth/src packages/adapters/src packages/core/src packages/contracts/src packages/logging/src packages/i18n/src apps/web/src apps/api/src apps/worker/src apps/desktop/src apps/mobile/lib apps/mobile/plugins --maxWorkers=2 --testTimeout=60000 --sequence.shuffle.files --sequence.seed=20261114
```

**Uscita 0**, seme `20261114`: 1.276 file riusciti e 81 esclusi; 21.781 prove riuscite e 627 escluse. Anche `linux-desktop.focus.test.ts` e `computer-idle.test.ts` sono passati in questa serie. È comparso un avviso Node `MaxListenersExceededWarning`, senza prove fallite.

5. Verifiche supplementari sui pacchetti modificati e su PostgreSQL:

```sh
VERIFY_DATABASE=1 corepack pnpm exec vitest run apps/api/src/shared-space-content.postgres.test.ts packages/memory/src/index.test.ts packages/memory/src/commit.postgres.test.ts packages/db/src/bootstrap-user.test.ts --maxWorkers=2 --testTimeout=60000
```

**Uscita 0**, 4 file e 23 prove riuscite, nessuna esclusa. Le prove SQL hanno usato un PostgreSQL 18 dedicato, contenitore `koala-rules-test-8db838`, porta `127.0.0.1:55439`, collegamento a Colima e `DOCKER_CONFIG` temporanea con `{}`. Migrazioni esistenti applicate come proprietario; prove eseguite con il login runtime `rakazo_app`, quindi con isolamento delle righe attivo. Sono state verificate apertura simultanea, creazione negli spazi nuovi e iniziali, modifica da altro membro, isolamento fra spazi, rifiuto della cancellazione, conflitti di revisione e bilancio; le prove preesistenti di commit concorrenti della memoria sono rimaste verdi.

La parità dei cataloghi e la traduzione italiana sono comprese nelle serie complete; la verifica mirata dei due file di catalogo ha passato 16 prove. Le schermate sono verificate tramite rendering React e interazioni con l'editor, incluse modifica, avviso e salvataggio.

## Limiti delle prove e pulizia

Non sono stati contattati modelli reali, usati dati del titolare o avviate le sue applicazioni. Il trasferimento delle istruzioni è provato fino alla richiesta effettiva al runtime, con un runtime simulato; non è stata misurata l'obbedienza di un modello reale. Web e mobile sono coperti dai test dei componenti, non da un browser reale o da un dispositivo mobile. Le 627 esclusioni delle serie complete sono quelle previste dalle condizioni della suite; le prove SQL rilevanti sono state eseguite separatamente con PostgreSQL reale.

Il contenitore di prova e il suo volume sono stati rimossi con `docker rm -f -v koala-rules-test-8db838` (uscita 0); è stata rimossa anche la cartella temporanea della configurazione Docker. Le copie temporanee dei file della base sono state eliminate. Nessuna porta riservata, contenitore del titolare o cartella `~/.koala-manager` è stata usata. Nessuna dipendenza, migrazione, chiamata di rete nel prodotto o automazione GitHub è stata aggiunta. Nessun push.

## Differenza dalla base

Output di `git diff 3ecdc7bd4..3508e01c8 --stat` alla chiusura iniziale:

```text
 apps/api/src/routes/memory.ts                      |   7 +-
 apps/api/src/shared-space-content.postgres.test.ts |  96 ++++++++++++++-
 apps/mobile/app/(settings)/memory-note.tsx         |  20 ++-
 apps/mobile/app/(settings)/memory.tsx              |   8 +-
 apps/mobile/lib/memory-note-screen.test.tsx        |  24 ++++
 apps/web/src/lib/italian-catalog.test.ts           |  24 ++++
 apps/web/src/pages/KnowledgeSection.test.tsx       |  61 +++++++++-
 apps/web/src/pages/KnowledgeSection.tsx            |  33 ++++-
 docs/koala/2026-11-14-regole-comuni-rapporto.md    | 135 +++++++++++++++++++++
 docs/memory.md                                     |  24 ++++
 packages/adapter-kit/src/index.ts                  |   1 +
 packages/adapters/src/builtin-tools.ts             |   3 +
 .../adapters/src/executor-team-chat-sender.test.ts |   9 +-
 .../adapters/src/executor-user-progress.test.ts    |  46 ++++++-
 packages/adapters/src/executor.test.ts             |  26 ++++
 packages/adapters/src/executor.ts                  |  15 +--
 packages/adapters/src/memory-context.test.ts       |  51 ++++++++
 packages/adapters/src/memory-context.ts            |  62 ++++++++--
 packages/adapters/src/run-instructions.ts          |   2 +
 packages/adapters/src/run-tools-files.ts           |   3 +-
 packages/adapters/src/run-tools-memory.test.ts     |  40 +++++-
 packages/contracts/src/domain.ts                   |  19 ++-
 packages/contracts/src/rpc.ts                      |   2 +-
 packages/db/src/bootstrap-user.test.ts             |   3 +-
 packages/db/src/bootstrap-user.ts                  |   2 +
 packages/db/src/index.ts                           |   1 +
 packages/db/src/space-rules.ts                     |  31 +++++
 packages/db/src/spaces.ts                          |   2 +
 packages/i18n/locales/en/messages.po               |  15 +++
 packages/i18n/locales/it/messages.po               |  15 +++
 packages/i18n/locales/pl/messages.po               |  15 +++
 packages/i18n/locales/zh-CN/messages.po            |  15 +++
 packages/i18n/locales/zh-TW/messages.po            |  15 +++
 packages/memory/src/index.test.ts                  |  88 ++++++++++++++
 packages/memory/src/index.ts                       |  35 +++++-
 35 files changed, 911 insertions(+), 37 deletions(-)
```

## Correzioni

Le quattro correzioni richieste dopo la verifica di `3508e01c8` sono raccolte in un nuovo commit sopra quella base. Questa sezione aggiorna i comportamenti descritti sopra, in particolare il trattamento dei documenti preesistenti e dei file di lavoro.

### Modifiche e prove prima del codice

1. **Documenti preesistenti.** `packages/db/src/space-rules.ts` controlla le revisioni di ogni documento esatto `user`, senza agente, `RULES.md`. Se almeno una revisione ha `sourceRunId`, la prima apertura della Memoria rinomina il documento in `RULES.agent-saved.<document-id>.md` e crea regole vuote. Identificativo, contenuto, numero di revisione e tutte le revisioni restano intatti; mantenere l'identificativo conserva anche il legame della cifratura. Un documento scritto soltanto da persone resta al suo posto. Se il documento archiviato occupa già l'identificativo deterministico, il nuovo documento usa un suffisso `:rules`, con la stessa convergenza fra aperture simultanee. `packages/memory/src/index.ts` esclude le regole legacy scritte dagli agenti già prima dell'apertura della schermata, impedendone l'uso come istruzioni nell'attesa.
   - Rosso: i due casi legacy con una revisione d'agente, compreso quello con identificativo deterministico, continuavano a essere letti come regole e non venivano archiviati.
   - Verde: prove PostgreSQL con cifratura attiva, ultima revisione scritta da una persona ma prima revisione attribuita a un'esecuzione, confronto integrale della cronologia, doppia apertura simultanea e riapertura. Il caso scritto soltanto da persone resta invariato.
2. **Riserva limitata al documento esatto per le persone.** `isSpaceRulesDocument` nei contratti identifica ambito, agente e percorso. Deposito della memoria, API di cancellazione e schermate web/mobile lo usano per la riserva e per l'etichetta delle regole. `isSpaceRulesPath` resta la verifica larga per gli strumenti della memoria degli agenti.
   - Rosso: l'API negava la cancellazione di `memory/RULES.md` e la modifica del documento `RULES.md` di un agente.
   - Verde: un membro modifica e cancella entrambi tramite API; il contenuto aggiornato e la rimozione sono verificati nel database. Restano verdi i rifiuti degli agenti e i vincoli del documento condiviso esatto.
3. **File del computer.** `packages/adapters/src/run-tools-files.ts` non rifiuta più un file di lavoro per il solo nome `RULES.md`. Le altre protezioni dello strumento restano operative.
   - Rosso: `write_file` rispondeva con l'errore riservato alla memoria.
   - Verde: lo strumento scrive davvero `RULES.md` in una cartella temporanea; la prova legge il contenuto dal disco, verifica che nessuna scrittura della memoria sia stata chiamata e confronta il testo delle regole preparato per il modello prima e dopo. Le prove negative di `save_shared_memory` mantengono anche `./RULES.md` e `notes/../RULES.md`.
4. **Importazione account.** `apps/api/src/account-import.ts` salta il documento condiviso esatto e tutte le sue revisioni. Non esisteva un esito per record saltati: il risultato API aggiunge il campo facoltativo `skippedSpaceRules`, numero di documenti esclusi, omesso quando è zero. I controlli sugli identificativi duplicati restano attivi. Non vengono modificati flusso o schermate d'importazione.
   - Rosso: con documento già inizializzato e con inizializzazione vuota simulata, l'importazione inseriva le istruzioni e non segnalava alcun record saltato.
   - Verde: entrambi i casi conservano rispettivamente regole vuote o assenza del documento; nessuna revisione delle regole viene inserita. I documenti ordinari come `memory/RULES.md` e la relativa cronologia sono importati.

`docs/memory.md` documenta in inglese archivio legacy, file di lavoro separati e risultato dell'importazione. Nessuna migrazione, dipendenza, voce di traduzione o riferimento di catalogo aggiunto o modificato; nessun intervento su modelli, fornitori, accesso, MCP o automazioni.

La riproduzione iniziale dei quattro punti ha dato **uscita 1: 8 prove fallite, 18 riuscite**, in tre file. Sette fallimenti riproducevano le regressioni richieste; l'ottavo era un'asserzione SQL preesistente dell'importazione che attendeva un solo documento comune e ignorava il nuovo `RULES.md` vuoto. L'asserzione ora seleziona esplicitamente `MEMORY.md`, mentre le nuove prove verificano separatamente le regole. Il primo verde mirato ha dato **uscita 0: 69 prove riuscite**.

La verifica SQL ampliata ha rilevato conflitti serializzabili durante importazioni eseguite insieme alle prove di commit concorrenti: prima 1 prova fallita su 77, poi 2 su 77 durante la diagnosi. I log PostgreSQL mostravano la lettura delle revisioni anche negli spazi nuovi. La ricerca legacy ora carica revisioni soltanto dei documenti `RULES.md` già presenti, evitando quel nuovo accesso quando non ci sono documenti da valutare. La successiva esecuzione identica ha dato **uscita 0: 77 prove riuscite**, senza rimuovere prove o aumentare tentativi.

### Verifica delle correzioni

Node `v24.22.3`, pnpm `12.18.0`, variabili richieste impostate dal primo comando. Nessuna installazione di dipendenze. Tutte le serie complete sono eseguite una alla volta e tutti i codici sotto sono letti direttamente dal processo, senza pipe.

- `corepack pnpm check --concurrency=2`: **uscita 0**, 24 attività riuscite.
- `corepack pnpm lint`: **uscita 0**, 4.198 file controllati, 36 avvisi e 21 informazioni preesistenti.
- Prova supplementare con PostgreSQL, cifratura e login runtime soggetto a isolamento delle righe: **uscita 0**, 9 file e 77 prove riuscite.

```sh
VERIFY_DATABASE=1 corepack pnpm exec vitest run apps/api/src/shared-space-content.postgres.test.ts apps/api/src/account-import.postgres.test.ts packages/memory/src/commit.postgres.test.ts packages/memory/src/index.test.ts packages/db/src/bootstrap-user.test.ts packages/adapters/src/run-tools-memory.test.ts apps/mobile/lib/memory-screen.test.tsx apps/mobile/lib/memory-note-screen.test.tsx apps/web/src/pages/KnowledgeSection.test.tsx --maxWorkers=2 --testTimeout=60000
```

Ordine normale, comando esatto:

```sh
corepack pnpm exec vitest run packages/ui-web/src packages/auth/src packages/adapters/src packages/core/src packages/contracts/src packages/logging/src packages/i18n/src apps/web/src apps/api/src apps/worker/src apps/desktop/src apps/mobile/lib apps/mobile/plugins --maxWorkers=2 --testTimeout=60000
```

**Uscita 0**, 1.276 file riusciti e 81 esclusi; **21.782 prove riuscite, 634 escluse**, durata 299,32 secondi. Nessun fallimento in `computer-idle.test.ts` o `linux-desktop.focus.test.ts`; nessuna ripetizione separata necessaria. Avviso Node `MaxListenersExceededWarning`, senza prove fallite.

Ordine mescolato, comando esatto:

```sh
corepack pnpm exec vitest run packages/ui-web/src packages/auth/src packages/adapters/src packages/core/src packages/contracts/src packages/logging/src packages/i18n/src apps/web/src apps/api/src apps/worker/src apps/desktop/src apps/mobile/lib apps/mobile/plugins --maxWorkers=2 --testTimeout=60000 --sequence.shuffle.files --sequence.seed=20261115
```

**Uscita 0**, seme `20261115`, 1.276 file riusciti e 81 esclusi; **21.782 prove riuscite, 634 escluse**, durata 367,44 secondi. Anche i due file instabili sono passati; nessuna ripetizione separata necessaria. Avviso Node `MaxListenersExceededWarning`, senza prove fallite.

### Limiti e pulizia delle correzioni

Le prove SQL hanno usato PostgreSQL 18 dedicato: contenitore `koala-rules-fixes-ed3c14`, porta `127.0.0.1:55440`, Colima e `DOCKER_CONFIG` temporanea contenente soltanto `{}`. Sono state applicate le migrazioni esistenti; le prove hanno usato il login runtime `rakazo_app`. Contenitore e volume sono stati rimossi con `docker rm -f -v koala-rules-fixes-ed3c14`; anche la configurazione temporanea è stata rimossa, comando di pulizia concluso con uscita 0.

Non sono stati usati dati reali, modelli reali, computer del titolare o dispositivi mobili. La prova di `write_file` usa un adattatore simulato che scrive su disco in una cartella temporanea, rimossa al termine; non misura l'obbedienza di un modello. Le prove web/mobile usano componenti React. Le 634 esclusioni delle serie complete includono i sette nuovi casi PostgreSQL, tutti eseguiti nella verifica supplementare reale. Nessuna porta riservata, contenitore del titolare o cartella `~/.koala-manager` è stata usata. Nessun aiutante, nessun push.

### Differenza dopo le quattro correzioni

Output di `git diff 3ecdc7bd4..da9987e96 --stat`, comprese implementazione iniziale e quattro correzioni:

```text
 apps/api/src/account-import.postgres.test.ts       |  95 +++++++-
 apps/api/src/account-import.ts                     |  14 ++
 apps/api/src/routes/memory.ts                      |   9 +-
 apps/api/src/shared-space-content.postgres.test.ts | 212 +++++++++++++++++-
 apps/mobile/app/(settings)/memory-note.tsx         |  22 +-
 apps/mobile/app/(settings)/memory.tsx              |   8 +-
 apps/mobile/lib/memory-note-screen.test.tsx        |  24 +++
 apps/web/src/lib/italian-catalog.test.ts           |  24 +++
 apps/web/src/pages/KnowledgeSection.test.tsx       |  61 +++++-
 apps/web/src/pages/KnowledgeSection.tsx            |  35 ++-
 docs/koala/2026-11-14-regole-comuni-rapporto.md    | 239 +++++++++++++++++++++
 docs/memory.md                                     |  30 +++
 packages/adapter-kit/src/index.ts                  |   1 +
 packages/adapters/src/builtin-tools.ts             |   3 +
 .../adapters/src/executor-team-chat-sender.test.ts |   9 +-
 .../adapters/src/executor-user-progress.test.ts    |  46 +++-
 packages/adapters/src/executor.test.ts             |  26 +++
 packages/adapters/src/executor.ts                  |  15 +-
 packages/adapters/src/memory-context.test.ts       |  51 +++++
 packages/adapters/src/memory-context.ts            |  62 +++++-
 packages/adapters/src/run-instructions.ts          |   2 +
 packages/adapters/src/run-tools-memory.test.ts     |  89 +++++++-
 packages/contracts/src/account-export.ts           |   1 +
 packages/contracts/src/domain.ts                   |  32 ++-
 packages/contracts/src/rpc.ts                      |   2 +-
 packages/db/src/bootstrap-user.test.ts             |  10 +-
 packages/db/src/bootstrap-user.ts                  |   2 +
 packages/db/src/index.ts                           |   1 +
 packages/db/src/space-rules.ts                     |  54 +++++
 packages/db/src/spaces.ts                          |   2 +
 packages/i18n/locales/en/messages.po               |  15 ++
 packages/i18n/locales/it/messages.po               |  15 ++
 packages/i18n/locales/pl/messages.po               |  15 ++
 packages/i18n/locales/zh-CN/messages.po            |  15 ++
 packages/i18n/locales/zh-TW/messages.po            |  15 ++
 packages/memory/src/index.test.ts                  |  94 ++++++++
 packages/memory/src/index.ts                       |  37 +++-
 37 files changed, 1340 insertions(+), 47 deletions(-)
```

## Strumenti interni disattivati per l’installazione

Base di questo incarico: `da9987e96`. Un nuovo commit locale sopra quella base, senza push. Le sezioni precedenti descrivono l'implementazione delle regole comuni e le quattro correzioni già concluse.

### Modifica minima

- `KOALA_DISABLED_BUILTIN_TOOLS` accetta nomi separati da virgole, con spazi facoltativi e duplicati eliminati. Il parser in `packages/contracts/src/builtin-tools.ts` riusa la validazione esistente di `BUILTIN_TOOL_NAMES`.
- `apps/api/src/env.ts` e `packages/adapters/src/run-runtime.ts` validano la variabile all'avvio. Con valore assente, vuoto o composto da spazi non aggiungono alcuna proprietà alla configurazione esistente. Il costruttore comune `createRunRuntime` passa la lista all'esecutore per API e worker.
- `packages/adapters/src/executor.ts` unisce la lista dell'installazione e quella dell'agente nel punto che già costruiva l'insieme effettivo degli strumenti disattivati. Selezione degli strumenti, istruzioni e controllo sulle chiamate usano quell'insieme. Nessun percorso d'esecuzione nuovo, nessun dato dell'agente modificato.
- I tre file Compose inoltrano la variabile attraverso l'elenco comune di API e worker: una riga ciascuno. Nessun cambio a fornitori, modelli, accesso, server MCP o regole dello spazio.
- Il punto sull'interfaccia è rimasto piccolo: il pannello web leggeva già `me`. La stessa risposta riceve il campo facoltativo `installationDisabledBuiltinTools`; la lista esistente mostra l'unione, disabilita il comando per riattivare gli strumenti imposti dall'installazione e mostra **Disabled for this entire installation.**. Le preferenze inviate a `bots.update` restano soltanto quelle del singolo agente. Mobile non mostra oggi un elenco degli strumenti interni, quindi non è stato modificato.
- Una sola voce nuova per catalogo: testo inglese in `en`, **Disattivato per tutta l’installazione.** in `it`, ripiego inglese in `pl`, `zh-CN` e `zh-TW`. L'estrazione del progetto è stata eseguita con due worker; sono stati esclusi i suoi aggiornamenti estranei, conservando soltanto questa voce e il suo riferimento.
- `.env.example` e `docs/self-host-integrations.md` documentano in inglese nomi ammessi, esempio `remember,save_shared_memory,update_bot`, riavvio di API e worker, comportamento con valore vuoto, errore per nomi sconosciuti e interfaccia.

### Rosso e verde

Prima del codice, corrette due omissioni nelle fixture nuove (percorso obbligatorio della memoria e metodo del gruppo simulato), la serie mirata ha dato **uscita 1: 10 prove fallite, 373 riuscite**, in cinque file.

| Requisito                       | Rosso prima della modifica                                                                         | Verde                                                                                                                                                                                                         |
| ------------------------------- | -------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Variabile e nomi validi         | API e worker ignoravano la variabile e non esponevano la lista validata.                           | Entrambi leggono gli stessi nomi, rimuovono spazi e duplicati.                                                                                                                                                |
| Assente o vuota                 | I casi di compatibilità passavano già sulla base.                                                  | Restano identici i risultati dei parser e l'elenco degli strumenti offerti; la scrittura autorizzata della memoria ha lo stesso risultato. La prova storica dei valori del worker resta invariata e passa.    |
| Unione e rifiuto delle chiamate | Le restrizioni globali non impedivano `remember` e non erano applicate alle chiamate dirette.      | Chat singola, gruppo, attività a orario e aiutante: strumenti globali assenti dall'offerta e chiamate dirette rifiutate prima di effetti o scritture; resta disattivato anche `read_file` scelto dall'agente. |
| Errore all'avvio                | I parser accettavano `remembr` senza errore.                                                       | Entrambi rifiutano il nome; anche i veri punti d'ingresso di API e worker terminano con uscita 1 nominando `remembr`.                                                                                         |
| Impostazioni                    | La risposta `me` non riportava la lista; il comando di riattivazione rimaneva utilizzabile.        | Lista visibile, comandi bloccati, spiegazione presente; nessun salvataggio provocato dal comando bloccato né copia delle scelte globali nelle preferenze dell'agente.                                         |
| Traduzione e distribuzione      | Prova della nuova traduzione: uscita 1; quattro prove Compose rilevano la variabile non inoltrata. | Traduzione italiana, parità dei cataloghi e tutte le configurazioni Compose passano. Documentazione riletta rispetto al codice.                                                                               |

La serie mirata finale ha dato **uscita 0: 414 prove riuscite**, otto file, con questo comando:

```sh
corepack pnpm exec vitest run apps/api/src/env.test.ts packages/adapters/src/run-runtime.test.ts packages/adapters/src/executor-readonly-approval.test.ts apps/web/src/pages/shell/bot-settings.test.tsx apps/api/src/installation-disabled-tools.test.ts infra/updater/src/compose-env.test.ts apps/web/src/lib/italian-catalog.test.ts apps/web/src/lib/i18n-catalog.test.ts --maxWorkers=2 --testTimeout=60000
```

Le prove negative aggiuntive hanno avviato separatamente i veri punti d'ingresso con un ambiente isolato, senza database configurato, `NODE_ENV=test` (quindi senza caricare `.env`) e le variabili richieste di disattivazione telemetria/download. Comandi esatti, dopo `nvm use 24`:

```sh
env -i PATH="$PATH" HOME="$HOME" NODE_ENV=test TURBO_TELEMETRY_DISABLED=1 CHECKPOINT_DISABLE=1 DO_NOT_TRACK=1 COREPACK_ENABLE_DOWNLOAD_PROMPT=0 ELECTRON_SKIP_BINARY_DOWNLOAD=1 PLAYWRIGHT_SKIP_BROWSER_DOWNLOAD=1 KOALA_DISABLED_BUILTIN_TOOLS=remember,remembr node --import tsx apps/api/src/index.ts
env -i PATH="$PATH" HOME="$HOME" NODE_ENV=test TURBO_TELEMETRY_DISABLED=1 CHECKPOINT_DISABLE=1 DO_NOT_TRACK=1 COREPACK_ENABLE_DOWNLOAD_PROMPT=0 ELECTRON_SKIP_BINARY_DOWNLOAD=1 PLAYWRIGHT_SKIP_BROWSER_DOWNLOAD=1 KOALA_DISABLED_BUILTIN_TOOLS=remember,remembr node --import tsx apps/worker/src/index.ts
```

Entrambi: **uscita 1 attesa**, letta direttamente; messaggi `api startup failed` e `worker startup failed`, con `Invalid KOALA_DISABLED_BUILTIN_TOOLS` e `Unknown built-in tool: remembr`. Il rifiuto precede l'apertura del database e delle porte del servizio.

### Verifica finale dell’installazione

Node `v24.22.3`, pnpm `12.18.0`. Nessuna installazione di dipendenze. Serie complete eseguite una alla volta, codici letti direttamente dai processi senza pipe.

- `corepack pnpm check --concurrency=2`: **uscita 0**, 24 attività riuscite.
- `corepack pnpm lint`: **uscita 0**, 4.199 file controllati; 36 avvisi e 21 informazioni preesistenti.

Ordine normale, comando esatto:

```sh
corepack pnpm exec vitest run packages/ui-web/src packages/auth/src packages/adapters/src packages/core/src packages/contracts/src packages/logging/src packages/i18n/src apps/web/src apps/api/src apps/worker/src apps/desktop/src apps/mobile/lib apps/mobile/plugins --maxWorkers=2 --testTimeout=60000
```

**Uscita 0**, 1.277 file riusciti e 81 esclusi; **21.796 prove riuscite e 634 escluse**, durata 297,84 secondi. Anche `computer-idle.test.ts` e `linux-desktop.focus.test.ts` sono passati; nessuna ripetizione separata necessaria. Un avviso Node `MaxListenersExceededWarning`, senza prove fallite.

Ordine mescolato, comando esatto:

```sh
corepack pnpm exec vitest run packages/ui-web/src packages/auth/src packages/adapters/src packages/core/src packages/contracts/src packages/logging/src packages/i18n/src apps/web/src apps/api/src apps/worker/src apps/desktop/src apps/mobile/lib apps/mobile/plugins --maxWorkers=2 --testTimeout=60000 --sequence.shuffle.files --sequence.seed=20261116
```

**Uscita 0**, seme `20261116`, 1.277 file riusciti e 81 esclusi; **21.796 prove riuscite e 634 escluse**, durata 372,38 secondi. Anche i due file instabili sono passati; nessuna ripetizione separata necessaria. Un avviso Node `MaxListenersExceededWarning`, senza prove fallite.

### Limiti delle prove di installazione

Non sono stati contattati modelli o server MCP reali: le prove verificano strumenti offerti,
rifiuto delle chiamate, assenza di effetti e scritture, e comportamento del pannello web.
Non misurano quanto spesso un modello scelga la memoria esterna. Il pannello è provato tramite
rendering React, non tramite browser manuale; su mobile non esiste l'elenco interessato.

Nessuna prova nuova richiede PostgreSQL: API e persistenza sono simulate nelle prove funzionali,
mentre il rifiuto della configurazione è stato verificato anche nei processi reali. Le 634
esclusioni delle serie complete dipendono dalle condizioni della suite. Non sono stati avviati
contenitori, usati dati dell'owner, aperte le porte riservate o toccata `~/.koala-manager`.
Nessuna dipendenza, migrazione, chiamata di rete nel prodotto o automazione GitHub aggiunta.
Nessun aiutante e nessun push.

### Differenza del nuovo incarico

Output di `git diff da9987e96..HEAD --stat`:

```text
 .env.example                                       |   5 +
 apps/api/src/app.ts                                |   1 +
 apps/api/src/env.test.ts                           |  18 ++++
 apps/api/src/env.ts                                |  12 ++-
 apps/api/src/installation-disabled-tools.test.ts   |  41 +++++++
 apps/api/src/router.ts                             |   1 +
 apps/api/src/routes/shared.ts                      |   3 +
 apps/web/src/lib/italian-catalog.test.ts           |  14 +++
 apps/web/src/pages/shell/bot-panel.tsx             |   1 +
 apps/web/src/pages/shell/bot-settings-sections.tsx |  29 +++--
 apps/web/src/pages/shell/bot-settings.test.tsx     |  25 +++++
 docs/koala/2026-11-14-regole-comuni-rapporto.md    | 119 ++++++++++++++++++++-
 docs/self-host-integrations.md                     |  23 ++++
 infra/compose/docker-compose.images.yml            |   1 +
 infra/compose/docker-compose.prod.yml              |   1 +
 infra/compose/docker-compose.yml                   |   1 +
 packages/adapters/src/executor-deps.ts             |   2 +
 .../src/executor-readonly-approval.test.ts         |  66 +++++++++++-
 packages/adapters/src/executor.ts                  |   9 +-
 packages/adapters/src/run-runtime.test.ts          |  28 +++++
 packages/adapters/src/run-runtime.ts               |   8 ++
 packages/contracts/src/builtin-tools.ts            |  16 +++
 packages/contracts/src/domain.ts                   |   1 +
 packages/i18n/locales/en/messages.po               |   4 +
 packages/i18n/locales/it/messages.po               |   4 +
 packages/i18n/locales/pl/messages.po               |   4 +
 packages/i18n/locales/zh-CN/messages.po            |   4 +
 packages/i18n/locales/zh-TW/messages.po            |   4 +
 28 files changed, 428 insertions(+), 17 deletions(-)
```
