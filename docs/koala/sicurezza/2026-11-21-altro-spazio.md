# Nessuno apre contenuti di un altro spazio cambiando l'identificativo (21/11/2026)

Incarichi `task_3ce6cb8c5e61` e, per la seconda parte, `task_b0aa131b052c`. Ramo `matteoeusebi/koala-altro-spazio-20261121`, base `ddf244d8e`.
Solo dati inventati: Anna Inventata (titolare dello spazio A) e Bruno Inventato (titolare dello
spazio B e membro semplice di A).

## In breve

- Nessun contenuto di un altro spazio esce, né con la prova automatica né dal vivo. Le risposte
  con gli identificativi di B sono identiche a quelle con identificativi mai esistiti: chi prova
  non impara nemmeno se il contenuto esiste. Lo spazio B non cambia.
- La regola «404, mai 403, mai contenuto» non valeva ovunque. Trovati e corretti, ognuno con la
  prova rossa prima della correzione:
  1. `threads/subscribe` (la chat in diretta): per una chat di un altro spazio, o per la chat
     privata di un collega, rispondeva «Internal server error» invece di «non trovato».
  2. `personCalls/list` (le chiamate `@persona` di una chat): lista vuota invece di 404.
  3. `koalaJohnny/enable` con un agente di un altro spazio: errore interno invece di 404.
  4. Pratiche: fonti, passaggi, fatti (`list`, `current`, `knownAt`, `conflicts`,
     `derivations`) ed episodi di una pratica non visibile davano liste vuote (200); i file e le
     citazioni già rispondevano 404.
  5. `koalaApprovals/revoke`, `koalaProcedures/decide` e `restore`: «Non permesso» (403) anche per
     un identificativo inesistente o di un altro spazio; `koalaLessons/reject` rispondeva «ok».
- Restano solo risposte che non dipendono dall'identificativo (elenco più sotto): rifiuti di
  un'intera funzione a chi non ha il ruolo, e procedure dell'originale che per scelta rispondono
  «ok» o una lista vuota anche per identificativi inventati.
- Trovato a margine e poi corretto (seconda parte, più sotto): l'accensione manuale del computer
  (`computer/boot`), l'azzeramento e l'avvio dell'insegnamento fallivano con il ruolo ristretto
  del database su un computer di squadra.

## Come è fatta la prova automatica

File nuovi in `packages/testkit/src/`:

| File                                     | Che cosa fa                                                                                                              |
| ---------------------------------------- | ------------------------------------------------------------------------------------------------------------------------ |
| `koala-other-space.postgres.test.ts`     | la prova: app intera (`createApp`, HTTP, accesso con sessione), PostgreSQL vero con il ruolo ristretto `koala_prova_app` |
| `koala-other-space.test-support.ts`      | elenco delle procedure dal contratto (`appContract`), ingressi costruiti dallo schema zod di ciascuna, confronti         |
| `koala-other-space-seed.test-support.ts` | riempie uno spazio come lo riempie una persona (procedure dell'app dove esistono) con contenuti che portano un marcatore |

Ogni spazio riceve: due agenti, un gruppo, la chat principale, una chat privata con titolo, un file
allegato nella chat privata, messaggi, un lavoro e una routine, un documento di memoria, una
competenza insegnata e una ricetta, una pagina, un controllo, una pratica con cliente, fonte,
passaggi, fatto ed episodio, una squadra, un caso di Johnny. Dalla seconda parte anche il computer
dell'agente acceso, con dentro un file che porta il marcatore.

Quattro prove:

1. **Altro spazio, tutte le procedure.** Per ogni procedura con un identificativo nell'ingresso,
   Anna (in A) la chiama con gli identificativi dei contenuti di B e poi con identificativi mai
   esistiti. Le due risposte devono essere uguali (tolti gli identificativi inviati, gli
   identificativi nuovi e gli orari), senza nessun marcatore o identificativo di B, senza 403 se
   non i rifiuti di ruolo elencati, senza errori 5xx. Poi lo stesso con l'agente, la chat, la
   pratica di Anna attorno a un solo identificativo di B (per esempio il suo agente con un file di
   B): un contenuto di B non si può tirare dentro A. Alla fine l'impronta di tutte le righe di B
   (ogni tabella con `spaceId` più i messaggi delle sue chat) è identica a quella di partenza.
2. **Chat privata di un collega.** Bruno, dentro A, con l'agente che Anna condivide con tutti,
   chiama ogni procedura con la chat, i messaggi, il file e il lavoro della chat privata di Anna, e
   con identificativi inventati: stesse regole; la chat di Anna non cambia.
3. **Le voci dell'incarico, una per una: 404 esatto.** File e allegati (anche versioni, livelli e
   anteprime), memoria, chat e messaggi (anche in diretta), casi di Johnny, pratiche (fonti,
   passaggi, fatti, episodi, file della chat di pratica), esportazione dell'agente, computer
   (file, lettura, scaricamento, caricamento, anteprima, schermo, terminale, stato). Più le
   procedure che il generatore non sa costruire (controlli, gruppi, routine, ricette), e
   l'esportazione del registro dell'azienda filtrata per lo spazio di B, che non contiene nulla di B.
4. **Le parti della chat privata, una per una: 404 esatto** per Bruno; negli elenchi che Bruno vede
   (chat dell'agente, file, ricerca, pagina di messaggi) nulla della chat privata di Anna.

## Elenco

### Procedure RPC

Il contratto dell'app ha 488 procedure; 328 prendono un identificativo. Il generatore costruisce
un ingresso valido per 318; le altre 10 (`bots/create`, `groups/create`, `routines/create`,
`agentSkills/update`, `koalaChecks/update`, `koalaApprovals/answer`, `vault/put`, `botSecrets/put`,
`notifications/declineIncomingCall`, `notifications/registerCallPush`) le copre la lista scritta a
mano dove riguardano contenuti; `bots/create`, `vault/put`, `botSecrets/put` e le notifiche non
leggono contenuti per identificativo. La tabella completa, con l'esito di ogni procedura, è in
appendice.

Per le voci dell'incarico:

| Voce                          | Procedure                                                                                                                                                                                                         |
| ----------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Allegati e file               | `artifacts/get`, `getById`, `list`, `listSpace`, `listVersions`, `create`, `remove`; `koalaDataLevels/document`, `change`; `threads/send` e `sendWithRoutines` con `artifactIds`; `pages/*`; `consultantShares/*` |
| Link firmati e anteprime      | `pages/setVisibility` (link di condivisione), `computer/screenUrl`, `terminalUrl`, `preview`; le pagine condivise si aprono solo con il gettone del link                                                          |
| Documenti della memoria       | `memory/list`, `budget`, `update`, `remove`, `exportMarkdown`; `scratchpad/*`; `memoryReceipts/list`, `memorySheets/read`, `write` (per percorso, una sola cartella legata a uno spazio)                          |
| Chat e messaggi               | `threads/*` (`get`, `head`, `messages`, `subscribe`, `send`, `react`, `answer`, `markRead`...), `koalaChats/*`, `personCalls/list`, `koalaChecks/draft`, `externalConversations/updatePolicy`                     |
| Casi di Johnny                | `koalaJohnny/answer`, `write`, `enable`, `subscribe`                                                                                                                                                              |
| Pratiche                      | `practices/*`, `practiceSources/*`, `practiceFacts/*`, `practiceEpisodes/*`, `practiceChat/*` (anche `download`), `koalaApprovals/*`, `koalaProcedures/*`, `koalaLessons/*`, `koalaOutcomes/decide`               |
| Esportazioni                  | `export/bot`; `audit/events`                                                                                                                                                                                      |
| Schermate e file dei computer | `computer/*` (`files`, `readFile`, `downloadFile`, `uploadFile`, `preview`, `screenUrl`, `terminalUrl`, `commands`, `takeover`, `input`...)                                                                       |

### Indirizzi HTTP fuori da RPC

| Indirizzo                                                            | Come si apre                                                  | Prova                                                                                |
| -------------------------------------------------------------------- | ------------------------------------------------------------- | ------------------------------------------------------------------------------------ |
| `GET /api/audit-events/export?spaceId=…`                             | sessione; l'azienda viene dalla sessione, il filtro restringe | automatica: filtrato sullo spazio di B, nessun dato di B                             |
| `GET /api/account/export?token=…`                                    | gettone monouso emesso alla persona per il suo account        | non per identificativo: esporta solo il proprio account                              |
| `POST /api/voice/speak`, `/api/voice/transcribe` (`botId` nel corpo) | sessione; l'agente si cerca nello spazio della sessione       | letto nel codice (`calls/voice.ts`: agente non trovato ⇒ «non trovato»), non provato |
| pagine condivise `/…/:token`                                         | gettone del link, pubblico per scelta di chi condivide        | fuori incarico: non è un identificativo che si indovina                              |
| schermo del computer (`/novnc/session/*`, `SCREEN_TARGET_ENDPOINT`)  | indirizzo firmato emesso da `computer/screenUrl`              | `computer/screenUrl` di B risponde 404                                               |
| `/api/v1/bots/:botId/webhook`, `/github`                             | segreto del webhook per agente                                | fuori incarico: chiamate di servizi esterni con firma                                |

## Esiti della prova automatica

Prima della correzione (sorgenti di `ddf244d8e`, prova nuova): 3 prove rosse su 4, con l'elenco
dei punti 1-5 qui sopra (`/Users/matteolavoro/orca/artifacts/koala-manager/altro-spazio/prove/prima-della-correzione.log`).

Dopo la correzione: 4 prove verdi. Numeri dell'ultima corsa
(`/Users/matteolavoro/orca/artifacts/koala-manager/altro-spazio/prove/esiti-scansione.json`):

| Parte                                                      | Coppie | Procedure | Codici con l'identificativo vero                    |
| ---------------------------------------------------------- | ------ | --------- | --------------------------------------------------- |
| Anna con gli identificativi di B                           | 515    | 318       | 200: 43, 400: 28, 403: 30, 404: 411, 409: 2, 500: 1 |
| Anna con i suoi contenuti attorno a un identificativo di B | 249    | 49        | 200: 61, 400: 2, 403: 10, 404: 163, 409: 13         |
| Bruno (in A) contro la chat privata di Anna                | 107    | 41        | 200: 10, 400: 1, 403: 4, 404: 87, 409: 5            |
| Totale                                                     | 871    | 318       | —                                                   |

L'unico 500 è `models/beginOAuth` con un fornitore inventato: non legge nessun contenuto e risponde
allo stesso modo con identificativi inventati (accesso a un abbonamento spento nella prova).

Nessun marcatore né identificativo di B in nessuna risposta, nessuna coppia diversa, impronta di B
invariata.

### Risposte che restano diverse da 404, uguali per un identificativo inventato

- **Rifiuti di un'intera funzione (403)**, prima di guardare l'identificativo: procedure del
  consulente per chi non è consulente (`consultant/*`, `practiceChat/*OAuth`,
  `practiceChat/connectModel`), dell'amministratore del server (`accessGrants/revoke`,
  `marketplace/review`, `security/events`, `computer/releaseInterrupted`), riunioni spente
  (`meetings/join`), impostazioni di un'altra persona (`chatModels/*`, `models/role`, `setRole` con
  `expectedUserId` diverso). Per un membro semplice anche le funzioni del titolare
  (`koalaJohnny/write`, `botSections/create`, `mcp/assignments/approve`, `dismiss`).
- **Procedure dell'originale che rispondono «ok» o vuoto anche a un identificativo inventato**,
  per scelta («idempotent for unknown IDs», nella prova dell'originale `authorization.test.ts`):
  `capabilities/remove`, `connections/revoke`, `approvalRules/remove`, `mcp/oauth/disconnect`,
  `mcp/assignments/dismiss`, `models/disconnect`, `models/cancelOAuth`, `computer/dismissUpdate`,
  `consultantAdmin/remove`, `koalaAccess/noticeRead`. La prova controlla che non cambino nulla in B.
- **Elenchi filtrati** per un agente o uno spazio che non si vede: lista vuota
  (`pages/list`, `routines/listForMentions`, `audit/events`, `koalaProcedures/versions`,
  `meetingCalendar/*`); `usage/breakdown` e `bootstrap` ignorano il filtro e mostrano solo lo
  spazio della persona.
- **Risposte sulla propria chat**: `threads/answer`, `answerToolQuestion`, `computer/release` con
  l'agente di Anna e un lavoro o un messaggio di B rispondono 409 «non più in attesa», come per un
  identificativo inventato. `threads/messages` con `around` su un messaggio di un'altra chat
  restituisce la pagina della chat che la persona già vede: l'app web si appoggia a questo
  (`use-message-jump.ts`) per un messaggio cancellato.
- **`koalaChecks/create`** con un messaggio di B come origine: 400 «Il messaggio di origine non è
  in questo spazio», uguale per un messaggio inventato.
- **`memorySheets/read`, `write`, `list`**: la cartella della memoria è legata a un solo spazio
  (`KOALA_MEMORY_SPACE_ID`); dagli altri spazi rispondono «non disponibile» (403) qualunque sia il
  percorso (prova esistente `apps/api/src/koala-cross-space.postgres.test.ts`).

## Correzioni

| File                                                   | Che cosa cambia                                                                                               |
| ------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------- |
| `apps/api/src/routes/context.ts` (file dell'originale) | `asTenant`: un «non trovato» al primo passo di un flusso diventa `NOT_FOUND` invece di errore interno         |
| `packages/db/src/koala-person-calls.ts`                | `listPersonCalls`: chat non dello spazio o non leggibile dalla persona ⇒ «non trovato»                        |
| `packages/db/src/koala-johnny.ts`                      | `koalaJohnnyEnable`: agente non visibile nello spazio ⇒ «non trovato», prima della scrittura                  |
| `packages/db/src/koala-sources.ts`                     | `koalaSourceVersionReadable`: la versione di una fonte si legge?                                              |
| `apps/api/src/routes/koala-practice-memory.ts`         | pratica o versione non visibile ⇒ «Pratica non trovata» / «File non trovato» in tutti gli elenchi             |
| `apps/api/src/routes/koala-collaboration.ts`           | decisione, versione di procedura o lezione che non è dello spazio ⇒ 404; «Non permesso» resta per chi la vede |

Prove adattate al comportamento voluto (404 al posto della lista vuota):
`apps/api/src/koala-memory-pilot.postgres.test.ts` (persone non invitate alla pratica e seconda
pratica) e `packages/testkit/src/koala-person-calls.postgres.test.ts` (persona di un altro spazio,
persona uscita dallo spazio). Nessuna prova tolta o saltata.

## Prova dal vivo

Server di prova `koala-test`, installato con il ramo unico `matteoeusebi/koala-server-prova-20261120`
a `87382dcea` (`aggiorna-server.sh invia HEAD`, 143 s, sano). Script in
`/Users/matteolavoro/orca/artifacts/koala-manager/altro-spazio/script/` (`prova-altro-spazio.sh`,
`prova-altro-spazio.mjs`, `piano.json` esportato dal contratto con lo stesso generatore della
prova automatica, `esporta-piano.mts`).

- Due persone inventate (`anna.altrospazio@example.com`, `bruno.altrospazio@example.com`), create
  con `bootstrap-owner.js`, ognuna titolare del suo spazio; Bruno anche membro semplice dello
  spazio di Anna. Password casuali solo in `/root/koala-prova/altro-spazio.env` (600), mai stampate.
- Le chiamate passano dal web su `127.0.0.1:5173` con l'indirizzo pubblico, come l'app.
- Senza un modello collegato `threads/send` rifiuta prima di guardare la chat («Connect a model to
  start a run», 400, uguale per un file inventato): dal vivo non ci sono messaggi né lavori; i
  messaggi li copre la prova automatica.

| Controllo                                                                                                     | Esito                                                                                                   |
| ------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------- |
| Scansione con lo stesso piano (Anna con gli identificativi di B, misto, Bruno contro la chat privata di Anna) | 740 coppie di chiamate; codici 200: 97, 400: 23, 403: 28, 404: 590, 409: 2                              |
| Contenuto di B (o della chat privata di Anna) in una risposta                                                 | nessuno                                                                                                 |
| Coppie diverse fra identificativo vero e inventato                                                            | nessuna                                                                                                 |
| 403 non di ruolo, errori 5xx                                                                                  | nessuno                                                                                                 |
| Lista esplicita di Anna (voci dell'incarico)                                                                  | 39 chiamate: 38 × 404, 1 × 400 (`threads/send` con un file di B: rifiuta prima per il modello mancante) |
| Lista esplicita di Bruno sulla chat privata di Anna                                                           | 10 chiamate: 10 × 404                                                                                   |
| Impronta dello spazio B prima e dopo                                                                          | identica (137 tabelle con `spaceId` più i messaggi)                                                     |

Esiti sul server in `/root/koala-prova/esiti/altro-spazio/` (`esiti.json`, `riassunto.json`,
`impronta-b-prima.txt`, `impronta-b-dopo.txt`); riassunto sul Mac in
`/Users/matteolavoro/orca/artifacts/koala-manager/altro-spazio/prova-dal-vivo-riassunto.json`.

Alla fine: agenti inventati tolti (`bots/remove`, con i loro computer), sessioni chiuse. Restano i
due account inventati con i loro spazi (pratica, squadra, routine, ricetta inventate).

## Comandi ed esiti

Ambiente: Node 24, `corepack pnpm`, telemetrie spente; ogni corsa pesante passa dalla coda del
director (`director.py risorse esegui`). Esiti in
`/Users/matteolavoro/orca/artifacts/koala-manager/altro-spazio/`.

| Comando                                                                | Commit      | Esito                                                                                                                                  |
| ---------------------------------------------------------------------- | ----------- | -------------------------------------------------------------------------------------------------------------------------------------- |
| prova nuova sui sorgenti di `ddf244d8e` (`koala-other-space.postgres`) | `b360fe732` | 3 rosse su 4 (`prove/prima-della-correzione.log`)                                                                                      |
| stessa prova dopo la correzione                                        | `87382dcea` | 4 verdi (`prove/dopo-la-correzione.log`)                                                                                               |
| `verifica.sh` (`prove-verifica/esiti.txt`)                             | `87382dcea` | install 0, check 1, lint 0, vitest 1, vitest mescolato 1, aggiornatore 1, sei smoke 0                                                  |
| — vitest e vitest mescolato                                            | `87382dcea` | 34.995 prove: 36 rosse, solo quelle attese su questo Mac (`backup-scripts.test.ts` 35, `compose-installer-smoke.test.ts` 1)            |
| — aggiornatore                                                         | `87382dcea` | 248 prove: 1 rossa, quella attesa (`apt-security`)                                                                                     |
| — check                                                                | `87382dcea` | rosso solo per i tipi della prova nuova (`koala-other-space.postgres.test.ts`: client del sistema senza tipo); corretto in `9327c0e61` |
| `check` e `lint` ripetuti (`prove-verifica/esiti-ripetuti.txt`)        | `9327c0e61` | check 0, lint 0                                                                                                                        |
| prova nuova da sola (`koala-other-space.postgres`)                     | `9327c0e61` | 4 verdi                                                                                                                                |
| `verifica-db.sh` (`prove-db/esiti.txt`)                                | `9327c0e61` | db-migrate 0, migrate-again 0, postgres-tutte 1, postgres-db 0, postgres-app 0                                                         |
| — postgres-tutte (24 gruppi di file)                                   | `9327c0e61` | 2.572 prove: 2.570 verdi, 1 saltata, 1 rossa (sotto)                                                                                   |
| — postgres-db, postgres-app                                            | `9327c0e61` | 316 prove (1 saltata) e 811 prove, tutte verdi; dentro anche la prova nuova e le due adattate                                          |

`verifica-db.sh` gira in un contenitore PostgreSQL mio (`koala-altrospazio-2111-db`, porta
56817), creato da zero e tolto alla fine. Due corse precedenti non valgono e non sono contate:
la prima si è fermata per lo spazio finito nella macchina dei contenitori
(`prove-db-1-spazio-finito/`), la seconda è stata sporcata da un altro lavoro che ha usato per
errore il mio contenitore di allora (`prove-db-2-sporcata/`).

L'unica rossa di postgres-tutte è un limite di tempo:
`koala-access-barrier.postgres.test.ts` › «records real plans for 5,000 messages and 200 agents
with 50 teams», `expected 16.593 to be less than 10` (millisecondi per l'elenco degli agenti, con
altri due contenitori di altri lavori accesi nella stessa macchina). La stessa prova, sullo stesso
commit e nello stesso contenitore, è verde pochi minuti dopo nel passo postgres-db. Le correzioni
non toccano né quella query né le politiche della banca dati.

Le attese sui rifiuti di ruolo per un membro semplice (`koalaJohnny/write`, `botSections/create`,
`mcp/assignments/approve`, `dismiss`) sono state scritte dopo aver visto la prima corsa della
prova 2: sono funzioni del titolare, rifiutate a Bruno anche con identificativi inventati.

## Seconda parte: accensione manuale del computer (corretta)

**Il difetto.** Un computer di squadra (`scope = team`, condiviso dagli agenti di uno spazio) si
prenota con una riga in `computer_execution_leases`. Le operazioni a mano hanno un lavoro che
nessuna chat possiede:

- l'accensione (`computer/boot`) usa `boot:<uuid>`;
- l'azzeramento (`computer/reset`) usa `reset:<uuid>`;
- l'avvio dell'insegnamento (`skills/start`) usa `teach:<uuid>`.

La barriera delle chat sulla tabella (`koala_chats_insert`, `koala_chats_update`,
`koala_chats_parent_visibility`, scritte da `koala_refresh_barriers`) accetta solo lavori di una
chat che la persona può scrivere. Con il ruolo ristretto, quindi:

- la prenotazione dava errore interno (`42501`) anche al titolare;
- la prenotazione scaduta di una chat privata di un collega non si poteva riprendere;
- il rilascio non trovava la riga, e la prenotazione restava valida fino alla scadenza.

Sui computer «dedicati» (uno per agente) non c'è prenotazione: lì l'accensione funzionava già.

**La correzione** (`33b1233b4`):

- `packages/adapters/src/koala-use-computer-lease.ts` (file Koala). Per un'operazione a mano
  nello spazio di una persona, senza lavoro di chat, si controlla prima, con le regole di quello
  spazio, che la persona veda l'agente su quel computer. Se non lo vede risponde «non trovato».
  Se lo vede, si scrive come sistema solo la riga della prenotazione (computer, agente, contatore,
  scadenza: nessun contenuto), e la si rilascia allo stesso modo.
- `packages/adapters/src/computers/computer-lifecycle.ts` (file dell'originale): le due funzioni
  di prenotazione e rilascio passano da lì.
- Restano davanti i controlli che c'erano già: l'agente cercato nello spazio della persona (404
  se non lo vede) e il permesso «computer» di Koala per l'accensione e l'azzeramento (403 se il
  suo accesso non lo comprende).
- I lavori delle chat (con il lavoratore) non cambiano.

**La prova** (`92c1d58b8`, `packages/testkit/src/koala-computer-boot.postgres.test.ts`). App
intera su PostgreSQL con il ruolo ristretto, computer finto, Anna titolare di A, Bruno titolare
di B e membro semplice di A:

1. Anna accende il computer del suo agente: acceso, e prenotazione rilasciata.
2. Anna lo azzera.
3. Bruno accende l'agente che Anna condivide con tutti, dopo che una chat privata di Anna ha
   usato il computer. La risposta non contiene nulla di quella chat.
4. Anna avvia l'insegnamento a computer spento.
5. Anna con l'agente di B, e Bruno con l'agente riservato di Anna: `computer/boot`,
   `computer/reset` e `computer/status` rispondono 404, uguale a un identificativo inventato. Nulla
   di quei computer cambia. Per Bruno, `skills/start` dà il rifiuto di ruolo (insegnare è del
   titolare e degli amministratori), uguale per ogni identificativo.

Esiti:

- prima della correzione 4 rosse su 5: errore interno `42501`; la quinta (404) era già verde.
  Registro in `/Users/matteolavoro/orca/artifacts/koala-manager/altro-spazio/avvio-computer/prima-della-correzione.log`;
- dopo, 5 verdi in tre corse di fila (`dopo-la-correzione.log`);
- la prova fra spazi ora accende anche il computer di B e ci mette un file (`78d93eee2`): 4 verdi,
  21 chiamate al computer di B con 404 e nessun contenuto (`esiti-scansione.json`).

**Dal vivo** (server di prova a `376e67fc2`). Script `prova-avvio-computer.sh` e `.mjs` in
`/Users/matteolavoro/orca/artifacts/koala-manager/altro-spazio/script/`, con le persone inventate
della prima parte e tre agenti nuovi con il computer di squadra:

| Controllo                                                   | Esito                                           |
| ----------------------------------------------------------- | ----------------------------------------------- |
| Anna accende il computer del suo agente, poi lo spegne      | 200, acceso (962 ms); 200, spento               |
| Bruno (membro di A) accende l'agente condiviso, Anna spegne | 200, acceso (801 ms); 200, spento               |
| Anna sull'agente di B, Bruno sull'agente riservato di Anna  | 6 × 404, identici a un identificativo inventato |
| Prenotazione dell'agente condiviso alla fine                | `boot`, rilasciata                              |
| Impronta dello spazio B prima e dopo (con le prenotazioni)  | identica (141 righe)                            |

Alla fine gli agenti inventati sono stati tolti e le sessioni chiuse. Negli spazi inventati di Anna
e Bruno restano i due computer di squadra, spenti e senza agenti. Il difetto toccava solo i
computer di squadra (senza, il codice non prenota), e sul server i computer erano quasi tutti
dedicati (8 dedicati e 1 di squadra prima della prova): per questo la prima prova dal vivo, con
agenti dedicati, non lo mostrava e l'ho ripetuta con il computer di squadra.

**Verifiche complete** su `78d93eee2`. Esiti in
`/Users/matteolavoro/orca/artifacts/koala-manager/altro-spazio/avvio-computer/` (`prove-verifica/`,
`prove-db/`):

| Comando                              | Esito                                                                                                                                                          |
| ------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `verifica.sh`                        | install 0, check 0, lint 0, sei smoke 0; vitest 1, vitest mescolato 1, aggiornatore 1 (sotto)                                                                  |
| — vitest e vitest mescolato          | 35.000 prove: 37 rosse, uguali nei due ordini. 36 attese su questo Mac (`backup-scripts.test.ts` 35, `compose-installer-smoke.test.ts` 1), 1 instabile (sotto) |
| — aggiornatore                       | 248 prove: 1 rossa, quella attesa (`apt-security`)                                                                                                             |
| `verifica-db.sh`                     | db-migrate 0, migrate-again 0, postgres-tutte 1, postgres-db 0, postgres-app 1 (sotto)                                                                         |
| — postgres-tutte (24 gruppi di file) | 2.577 prove: 2.573 verdi, 1 saltata, 3 rosse                                                                                                                   |
| — postgres-db                        | 316 prove (1 saltata), tutte verdi                                                                                                                             |
| — postgres-app                       | 816 prove: 3 rosse; dentro la prova nuova (5 verdi) e la prova fra spazi (4 verdi)                                                                             |

Le rosse fuori da quelle attese, nessuna nei file toccati:

- `apps/web/src/pages/collaboration/KoalaCollaboration.test.tsx` › «is one tap from the phone's
  menu, with the number of requests waiting» (`expected 'Approvals' to contain '3'`). Da sola è
  verde 3 volte su 3, e l'intera cartella `apps/web` è verde (347 file). Quel giorno era rossa allo
  stesso modo nella serie completa anche in altri lavori: lettura-web, chat-team,
  chat-commercialista, collaudo-20261121, modelli-catalogo, sicurezza-20261120. Registri in
  `prove-verifica/collaborazione-da-sola/`.
- `packages/testkit/src/koala-access.postgres.test.ts` › «independent review: keeps owner
  oversight explicit, dated and read-only», nei due casi (`owner`, `owner_and_admins`); rossa in
  postgres-tutte e in postgres-app. La prova lascia 20 ms (`pg_sleep(0.02)`) fra un'ora scritta dal
  Mac (il messaggio, da Prisma) e una scritta dal database (l'inizio della supervisione). Misurato
  subito dopo su un contenitore nuovo: l'orologio del database è avanti di 44 ms sul Mac
  (`prove-db/orologi.txt`). Il messaggio risulta così di 12 ms prima della supervisione. Rossa allo
  stesso modo il 20/11 in sicurezza-20261120 e memoria-livelli, prima di questa correzione.
- `packages/db/src/koala-chats.postgres.test.ts` › «records indexed plans for 5,000 messages with
  200 agents, 50 teams and 10,000 grants»: limite di tempo, rossa solo in postgres-tutte (con altri
  contenitori accesi), verde nel passo postgres-db sullo stesso commit e contenitore.
- `packages/testkit/src/product/authorization.test.ts` › «batches routine mentions…»: l'ordine di
  `routines/listForMentions` non è fissato (legge gli agenti senza `orderBy`); già nota.

Il contenitore di `verifica-db.sh` (`koala-altro-spazio-20261121-db`, porta 55875) e quello della
misura degli orologi (`koala-altro-spazio-20261121-orologi`, porta 55787) sono stati creati da zero
e tolti alla fine.

## Trovato a margine, non corretto

- **`apps/api/src/koala-person-calls.test.ts`** («replays a person-only receipt…») è rossa da sola
  già su `ddf244d8e` (il finto `prisma` non ha `$queryRaw`, che `koalaRequireWritableThread`
  usa); nella serie completa passa.

## Non provato

- Dal vivo: messaggi e casi di Johnny reali (nessun modello collegato); file nel computer di B
  (dal vivo il computer di B non è stato acceso; nella prova automatica sì, dalla seconda parte).
  I casi di Johnny dal vivo sono provati solo con identificativi inventati (Johnny acceso: risposta
  «Resource not found» dai controlli veri).
- Dal vivo, l'azzeramento e l'insegnamento sul computer di squadra: provati solo nella prova
  automatica, con il computer finto.
- Indirizzi della voce con l'agente di B: letto nel codice, non chiamato.
- Il consulente (account esterno) contro lo spazio di B con `spaceId` nell'ingresso: qui Anna non
  è consulente e riceve il rifiuto di ruolo. Coperto solo in parte dalle prove esistenti
  (`packages/testkit/src/consultant.postgres.test.ts`: documento di un'altra azienda ⇒ 404).

## Appendice: tutte le procedure con un identificativo

Esiti (codice HTTP) con gli identificativi di B, con l'identificativo di B attorno ai contenuti di
Anna («misto»), e di Bruno contro la chat privata di Anna. Ogni esito è identico a quello con
identificativi inventati.

| Gruppo                | Procedura               | Identificativi                                                                                                                                                          | Con quelli di B | Misto   | Chat privata |
| --------------------- | ----------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------- | ------- | ------------ |
| personCalls           | `list`                  | `messageIds`, `threadId`                                                                                                                                                | 404             | 200/404 | 404          |
| koalaAccess           | `agent`                 | `botId`                                                                                                                                                                 | 404             | —       | —            |
| koalaAccess           | `team`                  | `teamId`                                                                                                                                                                | 404             | —       | —            |
| koalaAccess           | `teamSave`              | `teamId`                                                                                                                                                                | 404             | —       | —            |
| koalaAccess           | `teamLeader`            | `teamId`, `userId`                                                                                                                                                      | 404             | —       | —            |
| koalaAccess           | `teamMember`            | `teamId`, `userId`                                                                                                                                                      | 404             | —       | —            |
| koalaAccess           | `removalPreview`        | `teamId`, `userId`                                                                                                                                                      | 404             | —       | —            |
| koalaAccess           | `personRole`            | `teamIds`, `userId`                                                                                                                                                     | 404             | —       | —            |
| koalaAccess           | `boundarySave`          | `id`                                                                                                                                                                    | 404             | —       | —            |
| koalaAccess           | `grantSet`              | `botId`                                                                                                                                                                 | 404             | —       | —            |
| koalaAccess           | `noticeRead`            | `noticeId`                                                                                                                                                              | 200             | —       | —            |
| koalaAccess           | `teamRemove`            | `teamId`                                                                                                                                                                | 404             | —       | —            |
| koalaAccess           | `boundaryRemove`        | `id`                                                                                                                                                                    | 404             | —       | —            |
| koalaAccess           | `grantRemove`           | `botId`, `id`                                                                                                                                                           | 404             | —       | —            |
| koalaChats            | `list`                  | `botId`                                                                                                                                                                 | 404             | —       | —            |
| koalaChats            | `create`                | `botId`                                                                                                                                                                 | 404             | —       | —            |
| koalaChats            | `rename`                | `threadId`                                                                                                                                                              | 404             | —       | 404          |
| koalaChats            | `open`                  | `threadId`                                                                                                                                                              | 404             | —       | 404          |
| koalaChats            | `sharing`               | `threadId`                                                                                                                                                              | 404             | —       | 404          |
| koalaChats            | `setSharing`            | `readdUserIds`, `recipients.[].id`, `threadId`                                                                                                                          | 404             | —       | 404          |
| koalaChats            | `traces`                | `threadId`                                                                                                                                                              | 404             | —       | 404          |
| koalaChats            | `leave`                 | `threadId`                                                                                                                                                              | 404             | —       | 404          |
| koalaChecks           | `list`                  | `botId`                                                                                                                                                                 | 404             | —       | —            |
| koalaChecks           | `summary`               | `botId`                                                                                                                                                                 | 404             | —       | —            |
| koalaChecks           | `draft`                 | `messageId`                                                                                                                                                             | 404             | —       | 404          |
| koalaChecks           | `create`                | `botId`, `sourceMessageId`                                                                                                                                              | 404             | 400/404 | 400          |
| koalaChecks           | `update`                | —                                                                                                                                                                       | —               | —       | —            |
| koalaChecks           | `run`                   | `checkId`                                                                                                                                                               | 404             | —       | —            |
| koalaChecks           | `runAll`                | `botId`                                                                                                                                                                 | 404             | —       | —            |
| koalaChecks           | `result`                | `checkId`                                                                                                                                                               | 404             | —       | —            |
| koalaChecks           | `remove`                | `checkId`                                                                                                                                                               | 404             | —       | —            |
| koalaChecks           | `stopAll`               | `botId`                                                                                                                                                                 | 404             | —       | —            |
| koalaApprovals        | `answer`                | —                                                                                                                                                                       | —               | —       | —            |
| koalaApprovals        | `revoke`                | `approvalId`                                                                                                                                                            | 404             | —       | —            |
| koalaProcedures       | `versions`              | `lineageId`                                                                                                                                                             | 200             | —       | —            |
| koalaProcedures       | `decide`                | `versionId`                                                                                                                                                             | 404             | —       | —            |
| koalaProcedures       | `restore`               | `versionId`                                                                                                                                                             | 404             | —       | —            |
| koalaLessons          | `confirm`               | `lessonId`                                                                                                                                                              | 404             | —       | —            |
| koalaLessons          | `reject`                | `lessonId`                                                                                                                                                              | 404             | —       | —            |
| koalaOutcomes         | `decide`                | `outcomeId`                                                                                                                                                             | 404             | —       | —            |
| koalaDataLevels       | `document`              | `artifactId`                                                                                                                                                            | 404             | —       | 404          |
| koalaDataLevels       | `change`                | `artifactId`                                                                                                                                                            | 404             | —       | 404          |
| koalaJohnny           | `enable`                | `botId`                                                                                                                                                                 | 404             | —       | —            |
| koalaJohnny           | `answer`                | `id`                                                                                                                                                                    | 404             | —       | —            |
| koalaJohnny           | `write`                 | `chatId`                                                                                                                                                                | 404             | —       | 403          |
| memoryKeeper          | `resolve`               | `id`                                                                                                                                                                    | 404             | —       | —            |
| practices             | `create`                | `clientId`                                                                                                                                                              | 404             | —       | —            |
| practices             | `candidates`            | `practiceId`                                                                                                                                                            | 404             | —       | —            |
| practices             | `addPerson`             | `practiceId`, `userId`                                                                                                                                                  | 404             | —       | —            |
| practices             | `bindChat`              | `practiceId`, `threadId`                                                                                                                                                | 404             | 404     | 404          |
| practices             | `removePerson`          | `practiceId`, `userId`                                                                                                                                                  | 404             | —       | —            |
| practices             | `setArchived`           | `practiceId`                                                                                                                                                            | 404             | —       | —            |
| practiceSources       | `add`                   | `practiceId`, `sourceId`                                                                                                                                                | 404             | 404     | —            |
| practiceSources       | `list`                  | `practiceId`                                                                                                                                                            | 404             | —       | —            |
| practiceSources       | `passages`              | `versionId`                                                                                                                                                             | 404             | —       | —            |
| practiceSources       | `cite`                  | `passageId`                                                                                                                                                             | 404             | —       | —            |
| practiceSources       | `file`                  | `versionId`                                                                                                                                                             | 404             | —       | —            |
| practiceFacts         | `list`                  | `practiceId`                                                                                                                                                            | 404             | —       | —            |
| practiceFacts         | `current`               | `practiceId`                                                                                                                                                            | 404             | —       | —            |
| practiceFacts         | `knownAt`               | `practiceId`                                                                                                                                                            | 404             | —       | —            |
| practiceFacts         | `propose`               | `practiceId`                                                                                                                                                            | 404             | —       | —            |
| practiceFacts         | `confirm`               | `factId`                                                                                                                                                                | 404             | —       | —            |
| practiceFacts         | `reject`                | `factId`                                                                                                                                                                | 404             | —       | —            |
| practiceFacts         | `correct`               | `factId`                                                                                                                                                                | 404             | —       | —            |
| practiceFacts         | `conflicts`             | `practiceId`                                                                                                                                                            | 404             | —       | —            |
| practiceFacts         | `derivations`           | `practiceId`                                                                                                                                                            | 404             | —       | —            |
| practiceFacts         | `revoke`                | `id`                                                                                                                                                                    | 404             | —       | —            |
| practiceEpisodes      | `list`                  | `practiceId`                                                                                                                                                            | 404             | —       | —            |
| practiceEpisodes      | `record`                | `outcomeOfId`, `practiceId`                                                                                                                                             | 404             | —       | —            |
| practiceEpisodes      | `fromAction`            | `externalEffectId`, `practiceId`                                                                                                                                        | 404             | —       | —            |
| practiceEpisodes      | `fromReceipt`           | `practiceId`, `receiptId`                                                                                                                                               | 404             | —       | —            |
| practiceChat          | `messages`              | `practiceId`, `spaceId`                                                                                                                                                 | 404             | 200/404 | —            |
| practiceChat          | `send`                  | `practiceId`, `spaceId`                                                                                                                                                 | 404             | 200/404 | —            |
| practiceChat          | `model`                 | `spaceId`                                                                                                                                                               | 200             | —       | —            |
| practiceChat          | `beginOAuth`            | `modelId`                                                                                                                                                               | 403             | —       | —            |
| practiceChat          | `submitOAuthCode`       | `loginId`                                                                                                                                                               | 403             | —       | —            |
| practiceChat          | `completeOAuth`         | `loginId`                                                                                                                                                               | 403             | —       | —            |
| practiceChat          | `finishOAuth`           | `loginId`                                                                                                                                                               | 403             | —       | —            |
| practiceChat          | `connectModel`          | `modelId`                                                                                                                                                               | 403             | —       | —            |
| practiceChat          | `inviteConsultant`      | `practiceId`                                                                                                                                                            | 404             | —       | —            |
| practiceChat          | `invites`               | `practiceId`                                                                                                                                                            | 404             | —       | —            |
| practiceChat          | `agentChoices`          | `practiceId`                                                                                                                                                            | 404             | —       | —            |
| practiceChat          | `setAgent`              | `botId`, `practiceId`                                                                                                                                                   | 404             | 400/404 | —            |
| practiceChat          | `documents`             | `practiceId`, `spaceId`                                                                                                                                                 | 404             | 200/404 | —            |
| practiceChat          | `upload`                | `practiceId`, `spaceId`                                                                                                                                                 | 404             | 200/404 | —            |
| practiceChat          | `download`              | `practiceId`, `spaceId`, `versionId`                                                                                                                                    | 404             | 200/404 | —            |
| practiceChat          | `requests`              | `practiceId`, `spaceId`                                                                                                                                                 | 404             | 200/404 | —            |
| practiceChat          | `openRequest`           | `practiceId`, `spaceId`                                                                                                                                                 | 404             | 200/404 | —            |
| practiceChat          | `setRequest`            | `practiceId`, `requestId`, `spaceId`                                                                                                                                    | 404             | 404     | —            |
| practiceChat          | `activity`              | `practiceId`, `spaceId`                                                                                                                                                 | 404             | 200/404 | —            |
| practiceChat          | `cancelOAuth`           | `loginId`                                                                                                                                                               | 403             | —       | —            |
| practiceChat          | `cancelInvite`          | `inviteId`, `practiceId`                                                                                                                                                | 404             | —       | —            |
| consultant            | `documents`             | `spaceId`                                                                                                                                                               | 403             | —       | —            |
| consultant            | `document`              | `pageId`, `spaceId`                                                                                                                                                     | 403             | 403     | —            |
| consultant            | `comments`              | `pageId`, `spaceId`                                                                                                                                                     | 403             | 403     | —            |
| consultant            | `comment`               | `pageId`, `spaceId`                                                                                                                                                     | 403             | 403     | —            |
| consultant            | `markRead`              | `pageId`, `spaceId`                                                                                                                                                     | 403             | 403     | —            |
| consultant            | `removeComment`         | `commentId`, `pageId`, `spaceId`                                                                                                                                        | 403             | 403     | —            |
| consultantShares      | `forPage`               | `pageId`                                                                                                                                                                | 404             | —       | —            |
| consultantShares      | `set`                   | `consultantId`, `pageId`                                                                                                                                                | 404             | —       | —            |
| consultantShares      | `comments`              | `consultantId`, `pageId`                                                                                                                                                | 404             | —       | —            |
| consultantShares      | `comment`               | `consultantId`, `pageId`                                                                                                                                                | 404             | —       | —            |
| consultantShares      | `markRead`              | `consultantId`, `pageId`                                                                                                                                                | 404             | —       | —            |
| consultantShares      | `removeComment`         | `commentId`, `consultantId`, `pageId`                                                                                                                                   | 404             | —       | —            |
| analytics             | `modelSignInStep`       | `loginId`                                                                                                                                                               | 200             | —       | —            |
| aiConsent             | `status`                | `botId`, `groupId`, `routineId`                                                                                                                                         | 200/404         | 200/404 | —            |
| bootstrap             | `bootstrap`             | `botId`, `groupId`                                                                                                                                                      | 200             | 200     | —            |
| security              | `events`                | `userId`                                                                                                                                                                | 403             | —       | —            |
| audit                 | `events`                | `actorId`, `spaceId`                                                                                                                                                    | 200             | —       | —            |
| onboarding            | `start`                 | `botId`                                                                                                                                                                 | 404             | —       | —            |
| onboarding            | `promptFocus`           | `botId`                                                                                                                                                                 | 404             | —       | —            |
| onboarding            | `choose`                | `botId`, `optionId`                                                                                                                                                     | 404             | —       | —            |
| onboarding            | `appConnected`          | `botId`, `connectorId`, `messageId`, `threadId`                                                                                                                         | 404             | 200/404 | 200/404      |
| onboarding            | `dismissFocus`          | `botId`                                                                                                                                                                 | 404             | —       | —            |
| export                | `bot`                   | `botId`                                                                                                                                                                 | 404             | —       | —            |
| usage                 | `breakdown`             | `botId`                                                                                                                                                                 | 200             | —       | —            |
| spaces                | `rename`                | `spaceId`                                                                                                                                                               | 404             | —       | —            |
| spaces                | `members/list`          | `spaceId`                                                                                                                                                               | 404             | —       | —            |
| spaces                | `members/add`           | `spaceId`, `userId`                                                                                                                                                     | 404             | —       | —            |
| spaces                | `invites/create`        | `spaceId`                                                                                                                                                               | 404             | —       | —            |
| spaces                | `remove`                | `spaceId`                                                                                                                                                               | 404             | —       | —            |
| spaces                | `members/remove`        | `spaceId`, `userId`                                                                                                                                                     | 404             | —       | —            |
| spaces                | `members/leave`         | `spaceId`                                                                                                                                                               | 404             | —       | —            |
| spaces                | `invites/cancel`        | `spaceId`                                                                                                                                                               | 404             | —       | —            |
| organizations         | `rename`                | `organizationId`                                                                                                                                                        | 404             | —       | —            |
| organizations         | `members/list`          | `organizationId`                                                                                                                                                        | 404             | —       | —            |
| organizations         | `members/setRole`       | `organizationId`, `userId`                                                                                                                                              | 404             | —       | —            |
| organizations         | `invitations/create`    | `organizationId`                                                                                                                                                        | 404             | —       | —            |
| organizations         | `invitations/preview`   | `invitationId`                                                                                                                                                          | 404             | —       | —            |
| organizations         | `invitations/accept`    | `invitationId`                                                                                                                                                          | 404             | —       | —            |
| organizations         | `remove`                | `organizationId`                                                                                                                                                        | 404             | —       | —            |
| organizations         | `members/remove`        | `organizationId`, `userId`                                                                                                                                              | 404             | —       | —            |
| organizations         | `invitations/cancel`    | `invitationId`, `organizationId`                                                                                                                                        | 404             | —       | —            |
| groups                | `create`                | —                                                                                                                                                                       | —               | —       | —            |
| groups                | `get`                   | `groupId`                                                                                                                                                               | 404             | —       | —            |
| groups                | `duplicate`             | `groupId`                                                                                                                                                               | 404             | —       | —            |
| groups                | `update`                | `expectedBotIds`, `groupId`, `sectionId`                                                                                                                                | 404             | 404     | —            |
| groups                | `restore`               | `groupId`                                                                                                                                                               | 404             | —       | —            |
| groups                | `archive`               | `groupId`                                                                                                                                                               | 404             | —       | —            |
| groups                | `remove`                | `groupId`                                                                                                                                                               | 404             | —       | —            |
| computer              | `status`                | `botId`                                                                                                                                                                 | 404             | —       | —            |
| computer              | `boot`                  | `botId`                                                                                                                                                                 | 404             | —       | —            |
| computer              | `recover`               | `botId`                                                                                                                                                                 | 404             | —       | —            |
| computer              | `update`                | `botId`                                                                                                                                                                 | 404             | —       | —            |
| computer              | `releaseInterrupted`    | `id`                                                                                                                                                                    | 403             | —       | —            |
| computer              | `takeover`              | `botId`                                                                                                                                                                 | 404             | —       | —            |
| computer              | `release`               | `botId`, `leaseId`, `runId`                                                                                                                                             | 404/409         | 409     | 409          |
| computer              | `input`                 | `botId`                                                                                                                                                                 | 404             | —       | —            |
| computer              | `files`                 | `botId`                                                                                                                                                                 | 404             | —       | —            |
| computer              | `readFile`              | `botId`                                                                                                                                                                 | 404             | —       | —            |
| computer              | `downloadFile`          | `botId`                                                                                                                                                                 | 404             | —       | —            |
| computer              | `uploadFile`            | `botId`                                                                                                                                                                 | 404             | —       | —            |
| computer              | `terminalUrl`           | `botId`                                                                                                                                                                 | 404             | —       | —            |
| computer              | `commands`              | `botId`                                                                                                                                                                 | 404             | —       | —            |
| computer              | `screenUrl`             | `botId`                                                                                                                                                                 | 404             | —       | —            |
| computer              | `preview`               | `botId`, `runId`                                                                                                                                                        | 404             | 200/404 | 200          |
| computer              | `heartbeat`             | `botId`                                                                                                                                                                 | 404             | —       | —            |
| computer              | `stop`                  | `botId`                                                                                                                                                                 | 404             | —       | —            |
| computer              | `reset`                 | `botId`                                                                                                                                                                 | 404             | —       | —            |
| computer              | `dismissUpdate`         | `id`                                                                                                                                                                    | 200             | —       | —            |
| computer              | `dismissDiskWarning`    | `botId`                                                                                                                                                                 | 404             | —       | —            |
| chatModels            | `get`                   | `expectedUserId`, `target.botId`, `target.groupId`                                                                                                                      | 403/404         | —       | —            |
| chatModels            | `set`                   | `choice.credentialId`, `choice.creditOfferingId`, `choice.modelId`, `expectedUserId`, `target.botId`, `target.groupId`                                                  | 403/404         | —       | —            |
| chatModels            | `acknowledge`           | `expectedUserId`, `noticeId`, `target.botId`, `target.groupId`                                                                                                          | 403/404         | —       | —            |
| models                | `forRole`               | `expectedUserId`                                                                                                                                                        | 200             | —       | —            |
| models                | `role`                  | `expectedUserId`                                                                                                                                                        | 403             | —       | —            |
| models                | `setRole`               | `backups.[].credentialId`, `backups.[].creditOfferingId`, `backups.[].modelId`, `expectedUserId`, `primary.credentialId`, `primary.creditOfferingId`, `primary.modelId` | 200/400/403     | —       | —            |
| models                | `setBackups`            | `[].credentialId`, `[].creditOfferingId`, `[].modelId`                                                                                                                  | 200/400         | —       | —            |
| models                | `connect`               | `accountId`, `credentialId`, `enabledModelIds`, `gatewayId`, `modelId`, `projectId`                                                                                     | 404             | —       | —            |
| models                | `probeOpenAiCompatible` | `credentialId`                                                                                                                                                          | 400             | —       | —            |
| models                | `beginOAuth`            | `credentialId`, `modelId`                                                                                                                                               | 404/500         | —       | —            |
| models                | `submitOAuthCode`       | `loginId`                                                                                                                                                               | 400             | —       | —            |
| models                | `completeOAuth`         | `loginId`                                                                                                                                                               | 200             | —       | —            |
| models                | `finishOAuth`           | `loginId`                                                                                                                                                               | 404             | —       | —            |
| models                | `setDefault`            | `modelId`                                                                                                                                                               | 404             | —       | —            |
| models                | `rename`                | `credentialId`                                                                                                                                                          | 404             | —       | —            |
| models                | `saveModelSettings`     | `credentialId`, `modelId`                                                                                                                                               | 404             | —       | —            |
| models                | `disconnect`            | `credentialId`                                                                                                                                                          | 200             | —       | —            |
| models                | `cancelOAuth`           | `loginId`                                                                                                                                                               | 200             | —       | —            |
| voice                 | `connect`               | `voiceId`                                                                                                                                                               | 400             | —       | —            |
| voice                 | `setVoice`              | `voiceId`                                                                                                                                                               | 400             | —       | —            |
| voice                 | `prepare`               | `botId`, `voiceId`                                                                                                                                                      | 200/404         | —       | —            |
| bots                  | `get`                   | `botId`                                                                                                                                                                 | 404             | —       | —            |
| bots                  | `create`                | —                                                                                                                                                                       | —               | —       | —            |
| bots                  | `importCreate`          | `selection.memory.[].id`                                                                                                                                                | 400             | —       | —            |
| bots                  | `importSetupState`      | `botId`, `routineIds`, `serverIds`                                                                                                                                      | 200             | 200     | —            |
| bots                  | `createFromTemplate`    | `templateId`                                                                                                                                                            | 404             | —       | —            |
| bots                  | `duplicate`             | `botId`                                                                                                                                                                 | 404             | —       | —            |
| bots                  | `reorder`               | `botIds`                                                                                                                                                                | 404             | —       | —            |
| bots                  | `update`                | `botId`, `expectedSettings.modelId`, `expectedSettings.voiceId`, `sectionId`, `voiceId`                                                                                 | 404             | —       | —            |
| bots                  | `restoreInstructions`   | `botId`, `versionId`                                                                                                                                                    | 404             | —       | —            |
| bots                  | `setComputer`           | `botId`                                                                                                                                                                 | 404             | —       | —            |
| bots                  | `restore`               | `botId`                                                                                                                                                                 | 404             | —       | —            |
| bots                  | `emailAddress`          | `botId`                                                                                                                                                                 | 404             | —       | —            |
| bots                  | `claimEmailAddress`     | `botId`                                                                                                                                                                 | 404             | —       | —            |
| bots                  | `rotateWebhookSecret`   | `botId`                                                                                                                                                                 | 404             | —       | —            |
| bots                  | `revealWebhookSecret`   | `botId`                                                                                                                                                                 | 404             | —       | —            |
| bots                  | `archive`               | `botId`                                                                                                                                                                 | 404             | —       | —            |
| bots                  | `remove`                | `botId`                                                                                                                                                                 | 404             | —       | —            |
| bots                  | `removePreview`         | `botId`                                                                                                                                                                 | 404             | —       | —            |
| botSections           | `create`                | `botId`, `groupId`, `threadId`                                                                                                                                          | 404             | 200/404 | 403/404      |
| botSections           | `update`                | `sectionId`                                                                                                                                                             | 404             | —       | —            |
| botSections           | `remove`                | `sectionId`                                                                                                                                                             | 404             | —       | —            |
| memory                | `list`                  | `botId`                                                                                                                                                                 | 404             | —       | —            |
| memory                | `budget`                | `botId`                                                                                                                                                                 | 404             | —       | —            |
| memory                | `update`                | `documentId`                                                                                                                                                            | 404             | —       | —            |
| memory                | `exportMarkdown`        | `botId`                                                                                                                                                                 | 404             | —       | —            |
| memory                | `remove`                | `documentId`                                                                                                                                                            | 404             | —       | —            |
| scratchpad            | `list`                  | `botId`                                                                                                                                                                 | 404             | —       | —            |
| scratchpad            | `create`                | `botId`                                                                                                                                                                 | 404             | —       | —            |
| scratchpad            | `update`                | `itemId`                                                                                                                                                                | 404             | —       | —            |
| scratchpad            | `remove`                | `itemId`                                                                                                                                                                | 404             | —       | —            |
| vault                 | `put`                   | —                                                                                                                                                                       | —               | —       | —            |
| botSecrets            | `list`                  | `botId`                                                                                                                                                                 | 404             | —       | —            |
| botSecrets            | `put`                   | —                                                                                                                                                                       | —               | —       | —            |
| botSecrets            | `remove`                | `botId`                                                                                                                                                                 | 404             | —       | —            |
| threads               | `head`                  | `botId`, `groupId`, `threadId`                                                                                                                                          | 404             | 404     | 404          |
| threads               | `get`                   | `botId`, `groupId`, `threadId`                                                                                                                                          | 404             | 404     | 404          |
| threads               | `messages`              | `around.messageId`, `botId`, `groupId`, `threadId`                                                                                                                      | 404             | 200/404 | 200/404      |
| threads               | `subscribe`             | `botId`, `groupId`, `threadId`                                                                                                                                          | 404             | 404     | 404          |
| threads               | `send`                  | `artifactIds`, `botId`, `groupId`                                                                                                                                       | 404             | 404     | 404          |
| threads               | `sendWithRoutines`      | `artifactIds`, `botId`, `groupId`, `mentions.[].id`, `replyToMessageId`, `routineIds`, `threadId`                                                                       | 404             | 200/404 | 200/404      |
| threads               | `react`                 | `botId`, `groupId`, `messageId`, `threadId`                                                                                                                             | 404             | 404     | 404          |
| threads               | `followUp`              | `botId`, `groupId`, `threadId`                                                                                                                                          | 404             | 404     | 404          |
| threads               | `endCall`               | `botId`, `callId`, `threadId`                                                                                                                                           | 404             | 404     | 404          |
| threads               | `answerCall`            | `botId`, `callId`                                                                                                                                                       | 404             | —       | —            |
| threads               | `declineCall`           | `botId`, `callId`                                                                                                                                                       | 404             | —       | —            |
| threads               | `answer`                | `botId`, `groupId`, `messageId`, `runId`, `threadId`                                                                                                                    | 404             | 404/409 | 404/409      |
| threads               | `answerToolQuestion`    | `botId`, `groupId`, `messageId`, `threadId`                                                                                                                             | 404             | 404/409 | 404/409      |
| threads               | `markRead`              | `botId`, `groupId`, `threadId`                                                                                                                                          | 404             | 404     | 404          |
| threads               | `markUnread`            | `botId`, `groupId`, `messageId`, `threadId`                                                                                                                             | 404             | 404     | 404          |
| threads               | `snooze`                | `botId`, `groupId`, `threadId`                                                                                                                                          | 404             | 404     | 404          |
| threads               | `stop`                  | `botId`, `groupId`, `threadId`                                                                                                                                          | 404             | 404     | 404          |
| threads               | `stopHelper`            | `botId`, `groupId`, `messageId`, `threadId`                                                                                                                             | 404             | 200/404 | 200/404      |
| threads               | `clear`                 | `botId`, `groupId`, `threadId`                                                                                                                                          | 404             | 404     | 404          |
| notifications         | `declineIncomingCall`   | —                                                                                                                                                                       | —               | —       | —            |
| notifications         | `registerCallPush`      | —                                                                                                                                                                       | —               | —       | —            |
| externalConversations | `updatePolicy`          | `externalConversationId`                                                                                                                                                | 404             | —       | —            |
| meetings              | `list`                  | `botId`                                                                                                                                                                 | 404             | —       | —            |
| meetings              | `join`                  | `botId`                                                                                                                                                                 | 403             | —       | —            |
| meetings              | `transcript`            | `id`                                                                                                                                                                    | 404             | —       | —            |
| meetings              | `shareTranscript`       | `id`                                                                                                                                                                    | 404             | —       | —            |
| meetings              | `ask`                   | `id`                                                                                                                                                                    | 404             | —       | —            |
| meetings              | `leave`                 | `id`                                                                                                                                                                    | 404             | —       | —            |
| meetings              | `deleteTranscript`      | `id`                                                                                                                                                                    | 404             | —       | —            |
| meetingCalendar       | `status`                | `botId`                                                                                                                                                                 | 200             | —       | —            |
| meetingCalendar       | `upcoming`              | `botId`                                                                                                                                                                 | 200             | —       | —            |
| meetingCalendar       | `begin`                 | `botId`                                                                                                                                                                 | 404             | —       | —            |
| meetingCalendar       | `select`                | `botId`, `eventId`                                                                                                                                                      | 404             | —       | —            |
| meetingCalendar       | `skip`                  | `botId`, `eventId`                                                                                                                                                      | 404             | —       | —            |
| meetingCalendar       | `removeSeries`          | `botId`, `eventId`                                                                                                                                                      | 404             | —       | —            |
| routines              | `listForMentions`       | `botIds`                                                                                                                                                                | 200             | —       | —            |
| routines              | `list`                  | `botId`                                                                                                                                                                 | 404             | —       | —            |
| routines              | `history`               | `before.id`, `routineId`                                                                                                                                                | 404             | —       | —            |
| routines              | `create`                | —                                                                                                                                                                       | —               | —       | —            |
| routines              | `update`                | `modelId`, `routineId`                                                                                                                                                  | 404             | —       | —            |
| routines              | `testRun`               | `routineId`                                                                                                                                                             | 404             | —       | —            |
| routines              | `remove`                | `routineId`                                                                                                                                                             | 404             | —       | —            |
| tickets               | `list`                  | `assigneeBotId`, `boardId`                                                                                                                                              | 404             | —       | —            |
| tickets               | `get`                   | `id`                                                                                                                                                                    | 404             | —       | —            |
| tickets               | `create`                | `assigneeBotId`, `boardId`                                                                                                                                              | 404             | —       | —            |
| tickets               | `update`                | `assigneeBotId`, `id`                                                                                                                                                   | 404             | —       | —            |
| tickets               | `move`                  | `id`                                                                                                                                                                    | 404             | —       | —            |
| tickets               | `comment`               | `ticketId`                                                                                                                                                              | 404             | —       | —            |
| tickets               | `comments`              | `ticketId`                                                                                                                                                              | 404             | —       | —            |
| artifacts             | `list`                  | `botId`                                                                                                                                                                 | 404             | —       | —            |
| artifacts             | `listSpace`             | `botId`                                                                                                                                                                 | 404             | —       | —            |
| artifacts             | `listVersions`          | `familyId`                                                                                                                                                              | 404             | —       | 404          |
| artifacts             | `create`                | `botId`, `groupId`, `threadId`                                                                                                                                          | 404             | 404     | 404          |
| artifacts             | `get`                   | `artifactId`, `botId`, `groupId`, `threadId`                                                                                                                            | 404             | 404     | 404          |
| artifacts             | `getById`               | `artifactId`                                                                                                                                                            | 404             | —       | 404          |
| artifacts             | `remove`                | `artifactId`                                                                                                                                                            | 404             | —       | 404          |
| pages                 | `list`                  | `botId`, `groupId`                                                                                                                                                      | 200             | 200     | —            |
| pages                 | `get`                   | `pageId`                                                                                                                                                                | 404             | —       | —            |
| pages                 | `rename`                | `pageId`                                                                                                                                                                | 404             | —       | —            |
| pages                 | `setVisibility`         | `pageId`                                                                                                                                                                | 404             | —       | —            |
| pages                 | `pin`                   | `pageId`                                                                                                                                                                | 404             | —       | —            |
| pages                 | `remove`                | `pageId`                                                                                                                                                                | 404             | —       | —            |
| skills                | `list`                  | `botId`                                                                                                                                                                 | 404             | —       | —            |
| skills                | `get`                   | `skillId`                                                                                                                                                               | 404             | —       | —            |
| skills                | `start`                 | `botId`                                                                                                                                                                 | 404             | —       | —            |
| skills                | `appendEvent`           | `skillId`                                                                                                                                                               | 404             | —       | —            |
| skills                | `snapshot`              | `skillId`                                                                                                                                                               | 404             | —       | —            |
| skills                | `updateDraft`           | `skillId`                                                                                                                                                               | 404             | —       | —            |
| skills                | `save`                  | `skillId`                                                                                                                                                               | 404             | —       | —            |
| skills                | `testRun`               | `skillId`                                                                                                                                                               | 404             | —       | —            |
| skills                | `stop`                  | `skillId`                                                                                                                                                               | 404             | —       | —            |
| skills                | `remove`                | `skillId`                                                                                                                                                               | 404             | —       | —            |
| agentSkills           | `get`                   | `skillId`                                                                                                                                                               | 404             | —       | —            |
| agentSkills           | `update`                | —                                                                                                                                                                       | —               | —       | —            |
| agentSkills           | `remove`                | `skillId`                                                                                                                                                               | 404             | —       | —            |
| availability          | `set`                   | `id`, `spaceIds`                                                                                                                                                        | 404             | —       | —            |
| availability          | `chooseForSpace`        | `items.[].id`, `spaceId`                                                                                                                                                | 404             | —       | —            |
| marketplace           | `review`                | `id`                                                                                                                                                                    | 403             | —       | —            |
| capabilities          | `pluginParts`           | `id`                                                                                                                                                                    | 404             | —       | —            |
| capabilities          | `remove`                | `id`                                                                                                                                                                    | 200             | —       | —            |
| mcp                   | `servers/create`        | `oauthClient.clientId`                                                                                                                                                  | 400             | —       | —            |
| mcp                   | `servers/connect`       | `botId`                                                                                                                                                                 | 400             | —       | —            |
| mcp                   | `servers/update`        | `config.oauthClient.clientId`, `id`                                                                                                                                     | 404             | —       | —            |
| mcp                   | `servers/test`          | `id`                                                                                                                                                                    | 404             | —       | —            |
| mcp                   | `servers/agents`        | `botIds`, `id`                                                                                                                                                          | 404             | —       | —            |
| mcp                   | `assignments/list`      | `botId`                                                                                                                                                                 | 404             | —       | —            |
| mcp                   | `assignments/approve`   | `botId`, `serverId`, `threadId`                                                                                                                                         | 404             | 404     | 403          |
| mcp                   | `assignments/replace`   | `assignments.[].serverId`, `botId`                                                                                                                                      | 404             | —       | —            |
| mcp                   | `oauth/begin`           | `serverId`                                                                                                                                                              | 400             | —       | —            |
| mcp                   | `oauth/complete`        | `sessionId`                                                                                                                                                             | 400             | —       | —            |
| mcp                   | `oauth/disconnect`      | `serverId`                                                                                                                                                              | 200             | —       | —            |
| mcp                   | `servers/remove`        | `id`                                                                                                                                                                    | 404             | —       | —            |
| mcp                   | `assignments/dismiss`   | `botId`, `serverId`, `threadId`                                                                                                                                         | 200             | 200     | 403          |
| connections           | `catalog`               | `connectorId`                                                                                                                                                           | 200             | —       | —            |
| connections           | `begin`                 | `connectorId`                                                                                                                                                           | 400             | —       | —            |
| connections           | `complete`              | `connectionId`                                                                                                                                                          | 404             | —       | —            |
| connections           | `rename`                | `connectionId`                                                                                                                                                          | 404             | —       | —            |
| connections           | `tools`                 | `connectorId`                                                                                                                                                           | 200             | —       | —            |
| connections           | `revoke`                | `connectionId`                                                                                                                                                          | 200             | —       | —            |
| messaging             | `installations/start`   | `botId`                                                                                                                                                                 | 400             | —       | —            |
| messaging             | `link/start`            | `botId`                                                                                                                                                                 | 404             | —       | —            |
| messaging             | `identities/setBot`     | `botId`, `identityId`                                                                                                                                                   | 404             | —       | —            |
| messaging             | `identities/unlink`     | `identityId`                                                                                                                                                            | 404             | —       | —            |
| messaging             | `channels/respond`      | `membershipId`                                                                                                                                                          | 404             | —       | —            |
| messaging             | `connections/respond`   | `connectionId`                                                                                                                                                          | 404             | —       | —            |
| messaging             | `installations/remove`  | `id`                                                                                                                                                                    | 400             | —       | —            |
| messaging             | `channels/leave`        | `membershipId`                                                                                                                                                          | 404             | —       | —            |
| messaging             | `connections/revoke`    | `connectionId`                                                                                                                                                          | 404             | —       | —            |
| consultantAdmin       | `remove`                | `consultantId`                                                                                                                                                          | 200             | —       | —            |
| accessGrants          | `revoke`                | `id`                                                                                                                                                                    | 403             | —       | —            |
| agentSecrets          | `remove`                | `id`                                                                                                                                                                    | 404             | —       | —            |
| approvalRules         | `remove`                | `id`                                                                                                                                                                    | 200             | —       | —            |
