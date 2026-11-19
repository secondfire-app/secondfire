# Memoria e modelli Koala — fase 1

Base del ramo al 19 novembre 2026: `978e305f3`. Tutte le prove descritte usano credenziali e dati inventati.

## A. Ruolo PostgreSQL all’avvio

API e worker verificano il ruolo prima di mettersi in ascolto o prendere lavori. Il controllo esamina sia il login iniziale sia il ruolo corrente. Rifiuta superuser, BYPASSRLS, proprietari diretti o per eredità di tabelle negli schemi applicativi e il login delle migrazioni. Per identificare quest’ultimo usa il nome nella configurazione, quando disponibile, e il proprietario del registro Prisma nel database. L’errore in italiano indica come configurare i due ruoli. Una volta superato il controllo, entrambi i servizi verificano la copertura delle barriere di accesso e chat.

| File | Modifica |
| --- | --- |
| `packages/db/src/database/database-access.ts` | Controllo condiviso sui ruoli, sul registro delle migrazioni e sui proprietari delle tabelle. |
| `apps/api/src/app.ts`, `apps/worker/src/index.ts` | Il rifiuto interrompe l’avvio e chiude il pool aperto dal servizio. |
| `packages/db/src/database/database-access.test.ts`, `packages/db/src/koala-runtime-login.postgres.test.ts` | Prove sui quattro motivi di rifiuto e sul login ristretto. |
| `docs/self-host-configuration.md`, `docs/self-host-upgrading.md` | Istruzioni per installazioni nuove e per quelle che in passato avevano abilitato BYPASSRLS. |

La compilazione dell’intero spazio supera 24 attività su 24. Biome accetta i cinque file TypeScript. Le prove unitarie superano 21 casi su 21. PostgreSQL 18 supera 6 casi su 6, compresa la copertura di una nuova tabella. Con gli entry point reali, API e worker raggiungono rispettivamente `api listening` e `worker ready` col membro ristretto di `rakazo_app`. Entrambi escono con codice 1 e indicazioni in italiano usando il migratore.

`verifica-db.sh` passa già `DATABASE_URL` con il login ristretto alla serie larga e alle prove Koala. Il preparatore usa separatamente il proprietario per le migrazioni e le tabelle di prova. Registri ripetibili nella cartella dell’incarico: `blocco-a-check.log`, `blocco-a-unit.log`, `blocco-a-ruoli/`, `verifica-login.sh`, `smoke-login.py`. Nel primo tentativo la prova unitaria con il modulo PostgreSQL simulato è stata eseguita insieme al preparatore per database reale, che precarica il modulo. Rieseguita nel suo ambiente unitario ordinario, supera tutti i casi.

## B. Modello richiesto e riserve esplicite

La preferenza personale della chat, una scelta fissata sul turno, il modello dell’agente e il modello principale mantengono la propria identità anche quando la connessione manca. Aprire il menu conserva la scelta. Solo la persona può cancellarla. Il modello predefinito dell’installazione si applica quando manca una scelta. Anche il giudice delle chat conserva il modello richiesto. Il runtime Pi rifiuta il segnaposto del simulatore. Le riserve abilitate dalla persona o dal gestore restano ordinate come in configurazione.

Con un modello inutilizzabile il turno registra il motivo e scrive in chat modello richiesto, motivo e alternative. Una riserva esplicita viene registrata sul turno e segnalata nella risposta. Il salvataggio del turno conserva la segnalazione anche durante una pausa. La scelta del modello per le immagini e per «Correggi e ricorda» segue lo stesso esito della chat.

| Percorsi | Verifica |
| --- | --- |
| `packages/adapters/src/koala-chat-model.ts`, `koala-check-model.ts`, `models/model-roles.ts`, `messaging/team-chat/team-chat-judge.ts` | Preferenze mancanti, credenziali ritirate, catalogo indisponibile, giudice e modelli finanziati. |
| `packages/adapters/src/runs/assembly/`, `runs/turn/`, `runs/lifecycle/`, `runtime/pi/pi-runtime-models.ts` | Scelta e riserva all’avvio e durante una risposta, scadenza dell’abbonamento, errore mostrato in chat e salvataggio della risposta. |
| `packages/adapters/src/model-provider-policy.ts`, `runtime/pi/models/pi-models.ts`, `.env.example`, `infra/compose/docker-compose*.yml` | Le alternative provengono dal catalogo incorporato. `KOALA_MODEL_IDS` può restringerle a ID esatti. Le aggiunte remote e gli ID inseriti soltanto nell’ambiente restano esclusi dall’elenco. |
| `apps/api/src/koala-image-model-choice.ts`, `threads/thread-image-admission.ts`, `routes/koala-chat-model.ts`, `apps/web/src/pages/shell/koala-composer-model.tsx`, cataloghi italiano e inglese | Lettura delle immagini, scelta esplicita nel menu, testo mostrato per un modello ritirato. |

Compilazione dell’intero spazio: 24 attività superate su 24. Le 446 prove mirate in 18 file coprono anche un’esecuzione reale del codice di selezione con trasporto simulato: la risposta contiene sia la riserva configurata sia il modello richiesto. Esiti ripetibili in `blocco-b-check3.log` e `blocco-b-finale.json` nella cartella dell’incarico.

Con le tre coppie OAuth della copia owner e `KOALA_MODEL_IDS` vuota il catalogo del fork contiene 8 voci OpenAI Codex, 17 Anthropic e 4 xAI. La prova verifica esplicitamente `openai-codex/gpt-6-astra` e `anthropic/claude-opus-5`, identificati nella wiki nella verifica del 16 novembre. Questi due riscontri storici non confermano l’elenco completo degli ID effettivamente in uso il 19 novembre.

## C. Cancello per l’invio ai modelli

API e worker passano al gateway l’identità, lo spazio, l’agente se presente, lo scopo, il modello richiesto e il metodo di autenticazione effettivo. Il cancello applica la regola alla classe «non classificato». Un rifiuto o un registro indisponibile fermano l’invio. I controlli preliminari di consenso e di lettura immagini verificano la credenziale selezionata. Un precontrollo lascia vuoto il modello usato.

| Percorsi | Copertura |
| --- | --- |
| `packages/adapters/src/koala-model-gateway.ts`, `model-provider-policy.ts`, `runtime/pi/`, `approvals/http-decisions.ts` | Catalogo incorporato, identità, metodi, endpoint, riserve, stream, emissione dell’esito e costo se disponibile. Il rifiuto libera la prenotazione di credito. |
| `apps/api/src/account/ai-consent.ts`, `threads/thread-image-admission.ts`, `models/model-credentials.ts`, `apps/worker/src/index.ts`, `packages/adapters/src/runs/` | Collegamento ai percorsi ordinari, inclusi giudici, aiutanti, riassunti e verifica dei collegamenti. |
| `voice/voice-factory.ts`, `apps/api/src/calls/voice.ts`, `apps/api/src/default-transcription.ts`, `memory/memory-provider-factory.ts`, `space-memory-connector.ts`, `mcp/mcp-connector.ts`, `cloud-agents/cloud-agent-poll.ts`, `media/media-generation-factory.ts` | La voce macOS usa il processo locale. Per la sintesi remota occorrono destinatario e modello scelti dal gestore. Per le impostazioni vocali precedenti che contengono solo un modello predefinito ambiguo occorre riselezionarlo. Le operazioni semantiche con modello sconosciuto vengono fermate. |
| `packages/db/prisma/migrations/29990119120000_koala_model_gateway/`, `packages/db/src/database/row-security.ts` | Registro delle decisioni con sicurezza per riga e scrittura riservata al servizio. Il registro conserva metadati, esito, durata e consumi disponibili. |
| `koala-model-gateway{,.postgres}.test.ts`, `koala-model-senders.test.ts`, prove dei trasporti Pi, MCP e voce | Regola finta di rifiuto, assenza di identità o spazio, contenuto escluso, catalogo, trasporto Pi simulato e confronto statico dei punti di invio. |

Il coordinatore ha confermato i quattro modelli in uso da verificare. Le prove ammettono `openai-codex/gpt-6-luna`, `openai-codex/gpt-6-astra`, `anthropic/claude-opus-5-5` e `anthropic/claude-opus-5` con OAuth. Verificata anche la configurazione locale dichiarata `local/qwen3-64k`. Le ricerche ordinarie di OpenKnowledge restano operazioni MCP. La verifica del modello per un server MCP dipende dalle operazioni che il server dichiara. Il coordinatore ha confermato che le impronte sono disabilitate su quella installazione.

Prove mirate con dati inventati: 175 superate in `blocco-c-finale.json`, 675 in `blocco-c-correzioni.json`, guardia statica in `blocco-c-guardia.log`. I gruppi si sovrappongono. PostgreSQL 18 ha applicato le migrazioni due volte e superato due prove sul registro e sulla copertura, usando un login applicativo ristretto. Esiti in `blocco-c-pg-finale/`. Controllo dei tipi su 24 attività in `blocco-c-check7.log`.

L’inventario dei destinatari comprende i servizi opzionali e specifica quali dati ricevono, i file che li inviano e le informazioni sulla copia owner confermate dal gestore. [Destinatari dei dati](destinatari-dei-dati.md)

## D. Approvazione delle procedure dopo dati esterni

L’esecutore applica la protezione anche quando un file o un’immagine compare nel messaggio della persona, nella cronologia ripresa o in un messaggio arrivato a turno già avviato. La provenienza dipende dal tipo dell’allegato. Il testo del documento non decide il permesso.

Le prove attraversano l’esecutore con `KOALA_DEFAULT_APPROVAL_MODE=ask`, senza preferenze salvate. Dopo una lettura da un connettore email, una pagina web o un PDF caricato, la creazione della procedura resta in attesa e il database non riceve scritture. Dopo l’approvazione manuale del PDF viene creata una sola procedura. Anche una routine attende l’approvazione. L’aiutante privo dello strumento riceve il rifiuto previsto. Un risultato di aiuto privo di un’origine autorizzata riceve il rifiuto prima del salvataggio.

File interessati: `runs/assembly/run-assembly-capabilities.ts`, `runs/turn/run-model-turn.ts`, `runs/turn/run-turn-images.ts` e `runs/executor/executor-readonly-approval.test.ts` in `packages/adapters/src`. Le prove su esecutore, immagini, permessi e cronologia superano 630 casi. Il controllo dei tipi supera 24 attività. Esiti in `blocco-d-conferma.json` e `blocco-d-check.log`.

## E. Isolamento fra due aziende su PostgreSQL 18

La prova crea due aziende indipendenti e un identificativo sintetico unico. Il titolare trova il testo in memoria, nel messaggio, nel documento, nel foglio Markdown e nel riepilogo. Può anche aprire il file per ID. Nella seconda azienda la stessa ricerca viene ripetuta per un membro, un ospite invitato e un consulente assegnato. Nessuno riceve i contenuti o i byte del file. L’API dei fogli rifiuta sia la ricerca sia l’apertura diretta verso la cartella configurata per la prima azienda.

Per ciascun ruolo, la prova attraversa i gestori del worker per una routine programmata, la continuazione di un lavoro e un aiutante. Nella funzione eseguita dal gestore verifica sul database identità, spazio e assenza di scavalco. Anche un accesso diretto per ID attraverso Prisma lascia nascosti lavoro, file e riepilogo dell’altra azienda.

File: `apps/api/src/koala-cross-space.postgres.test.ts`. Sette prove superate con login ristretto e contenitore PostgreSQL 18 dedicato, compresa la prova positiva del proprietario. La doppia applicazione delle migrazioni e la rimozione del contenitore sono registrate in `blocco-e-pg-finale/`. Controllo dei tipi: 24 attività in `blocco-e-check.log`.

## Lavoro aperto

Restano le correzioni del blocco F e le verifiche complete della fase.
