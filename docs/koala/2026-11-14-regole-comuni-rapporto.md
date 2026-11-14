# Regole comuni dello spazio

Data: 14 novembre 2026. Base: `3ecdc7bd4`. Un solo commit locale `feat:`, senza push.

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

Output di `git diff 3ecdc7bd4..HEAD --stat`:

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
