# Errore «Computers unavailable» in chat (20/11/2026)

Ramo `matteoeusebi/koala-computer-spento-20261120`, partito da `matteoeusebi/koala-manager-fork` a `a9293b6f5`. Commit della correzione `f157185e5`. Niente push. Solo dati inventati; non ho letto `~/.koala-manager/` né la copia owner.

## Che cosa succedeva

Il 20/11 alle 12:55 un turno dell'agente «Koala Manager» nella copia owner è finito `failed` con il testo del fornitore `none` e la chat ha mostrato «Il fornitore del modello ha restituito un errore». Ricostruito dal codice, sul commit `a9293b6f5`:

1. Con `SANDBOX_PROVIDER=none` all'agente si offrono comunque gli strumenti del suo computer (`shell`, `read_file`, `write_file`, `list_files`, `attach_file`, `render_plot`, `computer_*`, `browser_*`, `open_path`, `launch_app`, `request_takeover`) e le istruzioni gli dicono che ha un computer.
2. Il modello chiama uno di questi strumenti. Il computer si avvia solo al primo uso (`lazyRunComputer`): prima prende la prenotazione del computer, che scrive `computerUseStartedAt` (`packages/adapters/src/computers/computer-lifecycle.ts:861` e `:960`), poi chiama `provisionComputer` (`run-assembly-capabilities.ts:295`). Il fornitore `none` rifiuta con il testo di `packages/adapters/src/providers/computer/none/none-sandbox.ts:15`.
3. Il fallimento dell'avvio ferma l'intero turno: `lazyRunComputer` chiama `onFailure` (`packages/adapters/src/runs/assembly/run-computer.ts:24`), che è `runAbortController.abort()` (`run-assembly-capabilities.ts:310`).
4. A fine turno `failRun` (`packages/adapters/src/runs/lifecycle/run-fail.ts:105`) e `completeRun` (`run-complete.ts:122`) chiamano `throwIfFailed()`, che rilancia l'errore del computer. Solo i limiti del conto (`SandboxRateLimitError`, `SandboxAllowanceUsedError`, `SandboxProviderAccountError`) vengono trattati come fallimento del turno; ogni altro errore esce come guasto di preparazione.
5. L'esecutore lo passa a `retryRunSetup` (`packages/adapters/src/runs/executor/executor.ts:103`), che rimette la run in coda e ripete tutto il turno, chiamate al modello comprese. Al tentativo numero 8 (`RUN_SETUP_FAILURE_LIMIT`, `run-lifecycle.ts:173` e `:517`) la run finisce `failed` con il testo del fornitore in `runs.error`. Questo spiega perché le chiamate al modello risultano riuscite nel registro del Gateway: il modello ha risposto ogni volta, è il computer che manca.
6. In chat `normalizeRunError` (`packages/core/src/runs/run-error.ts:407`) non riconosce il testo e ripiega sul riassunto generico «The model provider returned an error.», tradotto «Il fornitore del modello ha restituito un errore.».

### L'unione Rakazo `e7096b13f`

Non ha cambiato questo comportamento. L'unione è `cc7426caa` (19/11). Nel suo diff non cambiano `run-computer.ts`, `run-fail.ts`, `run-lifecycle.ts`, `run-error.ts`, il fornitore `none` né `sandbox-factory.ts`. `computer-lifecycle.ts` cambia solo per misurare i tempi nel registro e per un messaggio di `ComputerBusyError`. `run-complete.ts` aggiunge solo la cancellazione delle routine usate una volta. `run-tool-selection.ts` aggiunge filtri per altri strumenti (`post_to_group`, `user_computer_list`, trascrizioni), non per quelli del computer. Il percorso «avvio fallito → turno fermato → errore rilanciato → nuovo tentativo» viene da Rakazo `45290a199` del 18/10 («Start computers only when used»), già presente nel fork prima dell'unione.

## Correzione

### 1. Il turno non fallisce più per questo

Nuovo `packages/adapters/src/koala-no-computer.ts`, agganciato in tre punti:

- **Nessun computer, riconosciuto per agente.** `koalaBotHasNoComputer` vale solo quando sono `none` sia il fornitore scelto per quell'agente (`provisionKind`) sia quello dell'installazione (`describe().id`). Un computer salvato con un'impostazione precedente, o un conto con un fornitore suo, resta acceso. Vale anche per un fornitore scelto senza la sua chiave, che il prodotto sostituisce con `none`.
- **Strumenti non offerti** (`run-assembly-capabilities.ts`, `resolveRunCapabilities`). I 14 strumenti del computer dell'agente si aggiungono agli strumenti spenti della run, quindi non arrivano al modello e le istruzioni che dipendono da loro spariscono. Gli strumenti `user_computer_*` restano: lavorano sul computer della persona, che è un altro.
- **Istruzioni** (`loadComputerInstructions`). Al posto delle istruzioni del computer e dello spazio di lavoro, l'agente legge: «You have no computer in this installation: you cannot run commands, read or write files, or use a browser. When a request needs a computer, say so in one sentence, then do what you can without one, such as writing the content or the steps in your reply.»
- **Strumento chiamato lo stesso** (`run-tools.ts`, `dispatchTool`). Se il modello chiama uno di quegli strumenti, riceve come risultato l'errore `computer_unavailable` con un testo chiaro e il turno continua. Il controllo guarda prima il nome, quindi gli altri strumenti non leggono mai lo stato del computer.
- **Avvio del computer** (`prepareRunComputer` e `run-computer.ts`). Con nessun computer l'avvio non prende la prenotazione e non chiama il fornitore, quindi `computerUseStartedAt` resta vuoto. Se un fornitore risponde comunque con il messaggio `none`, l'errore diventa quello chiaro per il modello. `lazyRunComputer` ha un terzo argomento, `keepsRunGoing`: un errore che quella funzione accetta resta l'errore dello strumento che ha chiesto il computer. Non ferma il turno, non viene rilanciato da `throwIfFailed` e i tentativi successivi ricevono lo stesso errore senza riprovare l'avvio. Gli usi indiretti del computer, come gli allegati di `message_*` e il controllo degli acquisti, già intercettavano l'errore e restano come sono.

### 2. Messaggio giusto

Nuovo `packages/core/src/runs/koala-no-computer.ts`. `isKoalaNoComputerRunError` riconosce i due testi del fornitore `none`: «Computers unavailable. Set SANDBOX_PROVIDER=…» e «Computers unavailable: <CHIAVE> is required for SANDBOX_PROVIDER=…». Riconosce anche il testo che legge il modello. `normalizeRunError` restituisce allora il riassunto «This agent has no computer turned on in this installation. Ask for something that does not need a computer, or ask the administrator to turn computers on.», senza azione di recupero e senza `kind`. I dettagli restano il testo originale, quindi il nome della variabile compare solo in «Dettagli».

Traduzione nel catalogo italiano: «Questo agente non ha un computer acceso in questa installazione. Chiedi un lavoro che non richiede un computer, oppure chiedi all'amministratore di accendere i computer.» La voce c'è in tutti i 16 cataloghi: in inglese uguale alla chiave, nelle altre 14 lingue vuota, con ripiego sull'inglese, come vuole la regola. `translateRunError` in `packages/i18n/src/run-error.ts` ha il caso nuovo. Vale anche per l'app per telefono e per lo storico delle routine, che usano la stessa funzione.

## Prove

| Prova     | File                                                                                                  | Che cosa dimostra                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| --------- | ----------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Turno     | `packages/adapters/src/runs/executor/executor-koala-no-computer.test.ts`                              | Chat dell'owner con «Crea un file e mostrami il contenuto». Fornitore `none`: gli strumenti del computer non sono offerti e le istruzioni dicono che il computer manca. Il modello chiama lo stesso `write_file` e `shell`: entrambi rispondono con l'errore chiaro, il computer non si avvia e non si prenota, la run finisce `completed` senza essere rimessa in coda. Terzo caso: il computer sembra disponibile ma il fornitore risponde con il messaggio `none`. Due `list_files` ricevono l'errore chiaro, l'avvio si tenta una volta sola e la run finisce `completed`. |
| Messaggio | `apps/web/src/pages/shell/composer-koala-no-computer.test.tsx`                                        | In italiano, con `runs.error` uguale al testo del 20/11, il riquadro dice «Questo agente non ha un computer acceso in questa installazione.» con che cosa fare. Non dice «Il fornitore del modello…», non offre «Scegli un modello» e non nomina `SANDBOX_PROVIDER`. «Dettagli» mostra il testo originale.                                                                                                                                                                                                                                                                     |
| Unità     | `packages/core/src/runs/koala-no-computer.test.ts`, `packages/adapters/src/koala-no-computer.test.ts` | Riconoscimento dei due testi, compreso quello vero prodotto da `createSandboxProvider("e2b", {})`. Gli errori dei fornitori di modelli restano come prima. I 14 nomi sono strumenti veri.                                                                                                                                                                                                                                                                                                                                                                                      |

Rosso prima della correzione, verde dopo: tolte per un momento le modifiche a `run-assembly-capabilities.ts`, `run-computer.ts` e `run-tools.ts`, le 3 prove del turno falliscono. Tolto il ramo nuovo di `run-error.ts`, falliscono le 5 prove del messaggio, e la chat dice «Il fornitore del modello ha restituito un errore.». Con la correzione passano tutte. Comando:

```
corepack pnpm exec vitest run --maxWorkers=2 packages/adapters/src/runs packages/adapters/src/koala-no-computer.test.ts packages/core/src/runs packages/i18n/src apps/web/src/lib/locale apps/web/src/pages/shell/composer apps/web/src/pages/shell/composer-koala-no-computer.test.tsx
```

Esito: uscita 0, 113 file passati e 10 saltati, 2669 prove passate e 85 saltate. Il primo tentativo aveva 16 rossi in `run-tools.test.ts`, perché i contesti di prova non hanno `ctx.computer`. Li ho corretti facendo guardare prima il nome dello strumento, senza toccare le prove.

## Verifiche

Su `f157185e5`, una alla volta, con la coda dei lavori pesanti.

`verifica.sh` (seme `20261120`, esiti in `/Users/matteolavoro/orca/artifacts/koala-manager/computer-spento/verifica/`):

| Comando                                                                                                  | Uscita | Nota                                                                                                                                                                                        |
| -------------------------------------------------------------------------------------------------------- | ------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| install                                                                                                  | 0      |                                                                                                                                                                                             |
| check                                                                                                    | 0      |                                                                                                                                                                                             |
| lint                                                                                                     | 0      |                                                                                                                                                                                             |
| vitest                                                                                                   | 1      | 36 rossi, tutti nei due file attesi su questo Mac: `packages/testkit/src/infra/backup-scripts.test.ts` (35) e `packages/testkit/src/infra/compose-installer-smoke.test.ts` (1); 31898 verdi |
| vitest-mescolato                                                                                         | 1      | stessi 36 rossi negli stessi due file                                                                                                                                                       |
| updater                                                                                                  | 1      | solo `apt-security` (`compose-service.test.ts`), atteso                                                                                                                                     |
| smoke-pull-never, smoke-image-cleanup, smoke-curl-proxy, smoke-env-proxy, smoke-egress, smoke-key-notice | 0      |                                                                                                                                                                                             |

Albero pulito alla fine (0 file cambiati).

`verifica-db.sh`:

- Prima esecuzione (`computer-spento/verifica-db/`): interrotta da fuori. Il contenitore `koala-prova-db` è sparito alle 14:59, durante il gruppo `ap`, con «Connection terminated unexpectedly» e poi `ECONNREFUSED 127.0.0.1:55451`. Prima di partire avevo controllato: il contenitore era fermo, lasciato da un altro lavoro, e nessun altro `verifica-db.sh` era in corso. Il nome e la porta fissi dello script sono condivisi fra i lavori: un'esecuzione parallela di un altro lavoro lo ha tolto. Risultati non validi.
- Seconda esecuzione (`computer-spento/verifica-db-2/`): `db-migrate 0`, `migrate-again 0`, `postgres-tutte 0` (tutti i file `.postgres.test.ts`, nessun rosso), `postgres-db 0` (291 verdi), `postgres-app 1` con 2 rossi su 764. I rossi sono `authorization.test.ts` «batches routine mentions with the same space and archive isolation as per-bot reads» e `koala-checks.postgres.test.ts` «caps active checks at 30, runs them all one at a time, and stops on request». Entrambi sono corse di tempi già note dai rapporti della tappa 1 degli accessi. Gli stessi file passano nella serie larga.
- Riprova delle due prove da sole, tre volte, su una banca dati nuova con lo stesso ambiente (`computer-spento/riprova-app/`): 3 volte su 3 verdi, 48 prove ciascuna. Il contenitore è stato tolto alla fine.

## Proposta, non attivata: un computer per gli agenti con `SANDBOX_PROVIDER=docker`

La decisione è dell'owner. Non ho acceso niente, non ho costruito l'immagine e non ho toccato la copia owner.

### Supervisore

- Serve il supervisore dei computer, `@rakazo/sandbox-supervisor` (`infra/sandboxes/supervisor`). È un programma Node che parla con Docker attraverso il socket e crea un contenitore per ogni agente. API e worker lo raggiungono a `SANDBOX_SUPERVISOR_URL`. Ogni richiesta deve portare `SANDBOX_SUPERVISOR_TOKEN`, tranne `/health` (`routes.ts:135-145`).
- In sviluppo il gettone ha un valore di ripiego fisso (`resolveSupervisorToken`, `developmentFallback`). In produzione ne serve uno dedicato, diverso da `BETTER_AUTH_SECRET` e `SCREEN_PROXY_SECRET`; senza, il prodotto riparte con `none` (`docker-computer.ts:17-18`). Il worker passa il gettone solo con `SANDBOX_PROVIDER=docker` (`apps/worker/src/index.ts:205`).
- Con Colima il supervisore deve trovare il socket: `DOCKER_HOST=unix://$HOME/.colima/default/docker.sock` oppure `DOCKER_SOCKET`.
- **Terminale `supervisor` nella procedura di avvio:** un terminale a parte non c'è. `pnpm dev` avvia insieme API, worker, web e supervisore (`scripts/dev.mjs:58`), con il supervisore sulla porta 7091 (`dev.mjs:47`, `:123`). Secondo la wiki (`compiti/2026-11-20-stato-fino-al-20-11.md:43`), la scheda Koala della copia owner (`avvia-koala.sh`) occupa le porte 5173, 3100 e 7091. Quindi il supervisore probabilmente parte già insieme al resto, inutilizzato finché `SANDBOX_PROVIDER=none`. Non l'ho verificato: non leggo `~/.koala-manager/`.

### Memoria e disco per computer

- Limiti predefiniti per contenitore: 2 GB di memoria con swap compreso (`RAKAZO_COMPUTER_MEMORY`), 2 CPU (`RAKAZO_COMPUTER_CPUS`), 2048 processi (`RAKAZO_COMPUTER_PIDS_LIMIT`), più 256 MB di memoria condivisa per il browser (`infra/sandboxes/supervisor/src/computer-spec.ts:184-205`, `:746`).
- **Disco senza tetto.** La casa dell'agente (`/home/rakazo`) è una cartella del Mac montata nel contenitore (`computer-spec.ts:742`) o un volume. Cresce con quello che l'agente scarica e installa. Gli avvisi all'85% e al 90% (`computer-disk.ts:8-10`) sono note per l'agente, non limiti.
- Immagine: si costruisce in locale al primo avvio da `infra/sandboxes/computer/Dockerfile`, con Debian bookworm, Xvfb, x11vnc, noVNC, fluxbox, Chromium e Python. Il nome predefinito si costruisce e non si scarica mai (`computer-image.ts:43-58`). Non ho misurato la dimensione perché non l'ho costruita. Per immagini di questo tipo è dell'ordine di 1-2 GB, da verificare.
- **Vincolo vero su questo Mac.** La macchina di Colima ha 4 CPU, 4 GiB di memoria e 20 GiB di disco (`colima list`), e ospita già le banche dati di prova e `rakazo-dev-postgres` con i dati veri. Con i limiti predefiniti ci sta un solo computer acceso alla volta. Il Mac è già in giallo per la memoria (12-13 GB di riserva usata). Per acceso proporrei `RAKAZO_COMPUTER_MEMORY=1536m`, `SANDBOX_MAX_COMPUTERS_PER_USER=1` e `SANDBOX_MAX_COMPUTERS_PER_SPACE=1`, oppure di alzare memoria e disco di Colima: è una decisione dell'owner, perché riavvia la macchina virtuale.

### Che cosa può fare un agente dentro

- Usare un terminale Linux come utente senza privilegi (`computer-spec.ts:82`, `:703`): niente `sudo` nell'immagine, `CapDrop: ALL` e `no-new-privileges` (`:747-748`).
- Leggere e scrivere file nella sua casa, che resta fra un avvio e l'altro, e installare programmi nella sua casa con `pip --user` e `npm` (`:708-711`).
- Usare un desktop grafico con Chromium: aprire siti, compilare moduli, scaricare file. La persona può guardare lo schermo e prendere il controllo.
- Mandare file nella chat (`attach_file`) e fare grafici (`render_plot`).
- Gli strumenti tornano quelli di oggi senza la correzione: `shell`, file, browser, schermo, presa di controllo.

### Rete

- Ogni agente ha la sua rete Docker (`rakazo-computer-…`). Lo schermo si pubblica solo su `127.0.0.1` con una porta a caso (`computer-spec.ts:604-616`).
- Uscita: con il supervisore avviato da `pnpm dev` la rete è **aperta** (`docs/self-host-docker-computers.md`, sezione «Restricted computer egress»; commento in `computer-spec.ts:213-225`). Il computer raggiunge internet e, attraverso la macchina virtuale, la rete di casa e probabilmente i servizi del Mac. Quest'ultima parte su Colima è da verificare.
- La modalità ristretta richiede regole `iptables` sull'host Docker e non è supportata su macOS/Docker Desktop. Per una macchina virtuale Linux la documentazione indica un contenitore con `NET_ADMIN` che applica le regole, provato solo su OrbStack e non su Colima.

### Rischi

1. **Il supervisore controlla Docker.** Chi ha il socket controlla tutti i contenitori della macchina virtuale, compreso `rakazo-dev-postgres` con i dati veri. In sviluppo il gettone è un valore noto: servirebbe un gettone dedicato anche in locale.
2. **Rete aperta.** Una pagina web può dare istruzioni all'agente (iniezione di istruzioni) e farlo collegare a servizi locali: API 3100, memoria 4780, trascrizione 4790, banca dati. Può anche fargli mandare fuori file della sua casa.
3. **Risorse.** Memoria e disco di Colima sono stretti: un computer acceso può rallentare o far fermare la copia owner e le prove degli altri lavori.
4. **Disco senza tetto.** Le case e lo strato scrivibile dei contenitori non hanno limiti. Con 20 GiB condivisi, il disco della macchina virtuale si può riempire.
5. **Primo avvio.** Costruire l'immagine scarica pacchetti Debian (e Chrome, se scelto) da internet ed esegue `apt-get` dentro la costruzione. Le regole del progetto vietano installatori scaricati dalla rete senza decisione dell'owner.
6. **Segreti.** I segreti di un agente entrano nell'ambiente dei comandi che li usano. Dentro il computer, i programmi lanciati dall'agente li possono leggere.
7. **Servizi dell'autore.** Nell'immagine e nel supervisore non ho trovato collegamenti a servizi dell'autore (ricerca di `elie222`, domini `rakazo.*`, `ghcr.io`, telemetria).

### Passi, se l'owner decide di sì

1. Gettone dedicato `SANDBOX_SUPERVISOR_TOKEN` per API, worker e supervisore.
2. `SANDBOX_PROVIDER=docker`, il socket di Colima per il supervisore e i limiti indicati sopra.
3. Più memoria e disco a Colima, oppure un solo computer alla volta.
4. Riavvio, poi prima prova con un agente e dati inventati, controllando dove arriva la rete.
5. Se la rete aperta non va bene, regole di uscita nella macchina virtuale, da provare su Colima.

## Che cosa non ho provato

- La copia owner: non l'ho aperta né letta. La ricostruzione viene dal codice e dai fatti nel brief.
- Un turno con un modello vero: le prove usano un modello finto che chiama gli strumenti, come le prove dell'esecutore esistenti.
- I computer Docker: niente immagine costruita e niente supervisore acceso. I dati della proposta vengono dal codice e dalla documentazione del repository.
- Il riquadro d'errore nel browser: provato con React in jsdom, non in un browser vero.
- Un file allegato in chat: la nota che lo descrive all'agente resta com'era. Se l'agente prova a leggerlo con `read_file` riceve l'errore chiaro e il turno continua; leggere gli allegati senza computer non fa parte di questo lavoro.

## File dell'originale modificati

`packages/core/src/index.ts`, `packages/core/src/runs/run-error.ts`, `packages/i18n/src/run-error.ts`, `packages/i18n/locales/*/messages.po` (una voce), `packages/adapters/src/runs/assembly/run-computer.ts`, `packages/adapters/src/runs/assembly/run-assembly-capabilities.ts`, `packages/adapters/src/runs/tools/run-tools.ts`. File nuovi: i due `koala-no-computer.ts` e le quattro prove.
