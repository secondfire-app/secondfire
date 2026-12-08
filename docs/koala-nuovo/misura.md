# Misura delle unioni

Il 7 dicembre 2026 la testa di `rakazo-ufficiale/main` era ancora `1fda55a9216116284f9c21cdce7f574ab9d10f46`. È la base del pilota. Sono disponibili **zero teste ufficiali successive**. La misura su aggiornamenti successivi resta da fare. La prova storica sotto usa tre basi precedenti.

| Confronto                                          | Commit nuovi dell’originale | File in conflitto | Cataloghi |                                Agganci | Altri |
| -------------------------------------------------- | --------------------------: | ----------------: | --------: | -------------------------------------: | ----: |
| Pilota e testa ufficiale del 7 dicembre, controllo |                           0 |                 0 |         0 |                                      0 |     0 |
| Aggiornamenti ufficiali dopo la base               |               0 disponibili |                 — |         — |                                      — |     — |
| Metodo del Koala di oggi, giri brevi dell’indagine |              Varia per giro |             26–70 |      0–16 | 1–6 nei 12 file campione dell’indagine |     — |

Il controllo con la base conferma che il ramo parte dalla storia voluta. La prima misura del pilota contava 13 file originali modificati. Con Johnny e Officina corretti il registro ne conta 35, di cui 29 servono al comportamento. Nessun catalogo è coinvolto. Git conta sovrapposizioni di file e il collaudo verifica che i collegamenti funzionino ancora.

## Riproduzione

```sh
base=1fda55a9216116284f9c21cdce7f574ab9d10f46
pilota=koala-nuovo/pilota
git ls-remote rakazo-ufficiale refs/heads/main
git rev-list --count "$base"..rakazo-ufficiale/main
git log -3 --first-parent --format='%H' "$base"..rakazo-ufficiale/main
git diff --name-only --diff-filter=M "$base" "$pilota"
git merge-tree --write-tree --name-only --no-messages "$pilota" rakazo-ufficiale/main
```

Per ciascuna futura testa discendente da confrontare, passarne l’identificativo come secondo argomento di `merge-tree`. Il codice 0 indica assenza di conflitti e il codice 1 indica conflitti. Scartare la prima riga, che identifica l’albero prodotto. Dei percorsi unici rimanenti, contare prima i cataloghi `packages/i18n/locales/**/*.po`, poi i file nel registro degli agganci, poi gli eventuali altri. Verificare anche la prova con database nuovo dopo ogni unione.

Fonte del confronto storico: indagine del 7 dicembre, tabella «Cosa misurano i conflitti».

## Aggiornamenti simulati su tre basi storiche

Ho applicato il diff esatto `1fda55a92..9803dced7` su tre rami temporanei. Per ogni soglia ho scelto l’ultimo commit della prima parentela di `1fda55a92` prima delle 00:00 in ora di Roma. I conteggi nella tabella includono tutti i commit dell’intervallo. Sulla sola prima parentela sono 702, 1.099 e 2.309.

| Prima del  | Base storica | Commit fino a `1fda55a92` | Righe adattate | File in conflitto | `pnpm-lock.yaml` | `package.json` | Agganci nel codice | Altri |
| ---------- | ------------ | ------------------------: | -------------: | ----------------: | ---------------: | -------------: | -----------------: | ----: |
| 30/11/2026 | `f3fa7c2e4`  |                       706 |    7 (+6 / −1) |                 2 |                1 |              0 |                  1 |     0 |
| 23/11/2026 | `c37b382a4`  |                     1.118 |  26 (+25 / −1) |                 4 |                1 |              0 |                  3 |     0 |
| 15/11/2026 | `b7226f70a`  |                     2.345 |  49 (+44 / −5) |                 8 |                1 |              0 |                  7 |     0 |

I tre aggiornamenti simulati hanno prodotto **2, 4 e 8 file in conflitto**, tutti sotto i **26–70** dei giri brevi osservati nel Koala di oggi. Le finestre storiche e le funzioni coperte sono diverse. La prova misura il piccolo pilota e lascia aperta la verifica di un aggiornamento reale dopo la base.

Le righe adattate sono la somma di aggiunte e rimozioni rispetto all’applicazione automatica, tenendo il lato storico nei blocchi in conflitto per stabilire il punto di partenza. Una sostituzione vale una rimozione e un’aggiunta. Gli adattamenti includono il riposizionamento manuale di righe rimaste identiche, prima di contare i conflitti dell’aggiornamento.

- **30 novembre.** Ho risolto l’aggancio agli strumenti e mantenuto le versioni storiche nel lockfile, aggiungendo le voci del pilota.
- **23 novembre.** Ho anche riposizionato il plugin Guida e il blocco dei lavori di monitoraggio nel codice dell’epoca. Ho portato nel lockfile le voci del pilota, senza anticipare le dipendenze di Exact.
- **15 novembre.** Ho riportato cinque agganci nei file che li ospitavano allora e montato la route dopo la definizione della sessione. Il motore storico precede il punto di aggancio delle revisioni di pagina. Il manifesto delle prove a processi separati ancora mancava. La configurazione dell’epoca già isolava la prova per l’uso di `vi.stubEnv`.
- **Tutte e tre le basi.** Il controllo della pausa dello spazio legge la colonna se presente. Su queste basi la colonna non esiste ancora. Il controllo conserva lo stesso comportamento anche quando la colonna viene aggiunta.

I conflitti di codice sono cumulativi in questi tre esempi. Sulla base del 30 novembre c’è `run-tools.ts`. Su quella del 23 novembre si aggiungono `vite.config.ts` e `run-routines.ts`. Su quella del 15 novembre si aggiungono `app.ts`, `model-credentials.ts`, `run-runtime.ts` e `pi-local-provider.ts`. Git segnala `run-tools.ts` col percorso storico `packages/adapters/src/run-tools.ts` come conflitto tra modifica e rimozione. In ogni giro c’è anche il lockfile.

### Comandi Git della prova storica

```sh
head=1fda55a92
pilota=9803dced7
snap=$(mktemp -d)
git diff --binary --full-index "$head" "$pilota" > "$snap/pilota.patch"
git clone --shared --no-checkout . "$snap/repo"
for giorno in 30 23 15; do
  base=$(git rev-list --first-parent -1 --before="2026-11-$giorno 00:00:00 +0100" "$head")
  git rev-list --count "$base..$head"
  git -C "$snap/repo" worktree add -b "retro-$giorno" "$snap/retro-$giorno" "$base"
  git -C "$snap/retro-$giorno" apply --3way --index "$snap/pilota.patch"
done
```

Per il 15 novembre ho ripetuto l’applicazione con `--exclude` sui sei percorsi assenti e riportato a mano gli agganci pertinenti. Dopo le risoluzioni ho usato `git add` e un commit per ramo. Ho confrontato ciascuna risoluzione con l’applicazione automatica tramite `git diff --no-index --numstat`. Infine ho eseguito `git merge-tree` con il ramo temporaneo come primo argomento, perché rappresenta il prodotto da aggiornare.

```sh
for giorno in 30 23 15; do
  git -C "$snap/retro-$giorno" merge-tree --write-tree --name-only --no-messages HEAD "$head"
done
```

Tutte e tre le unioni simulate sono uscite con codice 1. Ho scartato l’identificativo dell’albero e contato i percorsi distinti. La prova storica è stata condotta con Git, senza build o prove funzionali.

## Gruppo permessi sulle stesse basi

Ho ripreso i tre rami storici del pilota. Ho applicato il diff del gruppo permessi con `git apply --3way --index`, mantenendo le risoluzioni già fatte. Il nuovo giro non ha aggiunto dipendenze al lockfile. Il conteggio resta per percorsi unici segnalati da Git.

| Prima del  | Base storica | Commit fino a `1fda55a92` | Righe adattate per i permessi | Conflitti pilota | Conflitti con i permessi | Aumento | Lockfile | Codice |
| ---------- | ------------ | ------------------------: | ----------------------------: | ---------------: | -----------------------: | ------: | -------: | -----: |
| 30/11/2026 | `f3fa7c2e4`  |                       706 |                  11 (+8 / −3) |                2 |                        4 |      +2 |        1 |      3 |
| 23/11/2026 | `c37b382a4`  |                     1.118 |                  13 (+9 / −4) |                4 |                        6 |      +2 |        1 |      5 |
| 15/11/2026 | `b7226f70a`  |                     2.345 |                31 (+21 / −10) |                8 |                        9 |      +1 |        1 |      8 |

- **30 novembre.** Si aggiungono `app.ts` e la risoluzione della sessione `auth/request-session.ts`. Il collegamento già esistente al motore degli strumenti resta in conflitto.
- **23 novembre.** Si aggiungono gli stessi due file. In quella versione l’API pubblica e le sue chiavi ancora mancavano. L’aggancio corrispondente entra nell’originale durante l’aggiornamento.
- **15 novembre.** Si aggiunge `routes/models.ts`. Ho riportato i controlli nei percorsi dell’epoca e ho collegato la sessione direttamente da `app.ts`, dove allora era definita. Ho escluso dal trapianto le route dei modelli del server e delle chiavi, che ancora mancavano. Gli agganci a credenziali, esecuzione e contesto DB stanno nei percorsi storici.
- In tutti i casi il lockfile resta in conflitto. Zero conflitti nei cataloghi. La serie storica misura le unioni Git. Le prove funzionali sono sulla base corrente.

Per ripetere il giro, seguire i comandi della prova storica fino ai tre commit del pilota risolti. Su ciascuno applicare il nuovo diff, escludendo dal trapianto i percorsi che ancora mancano. Conservare il lato storico nei blocchi in conflitto per misurare le sole righe adattate nel secondo giro. Riportare gli agganci pertinenti nei percorsi di allora, fare un commit temporaneo e usare lo stesso `merge-tree`.

```sh
git diff --binary --full-index ad23f6ed1 koala-nuovo/pilota -- \
  apps/api packages/adapters packages/db packages/koala-pilot packages/testkit > "$snap/permessi.patch"
git -C "$snap/retro-$giorno" apply --3way --index "$snap/permessi.patch"
git -C "$snap/retro-$giorno" merge-tree --write-tree --name-only --no-messages HEAD 1fda55a92
```

## Chat, progetti e squadre sulle stesse basi

Ho ripreso i tre rami dopo la risoluzione dei permessi e applicato il diff dal commit `c463b0b3f`. I tre rami originali della prova restano disponibili come confronto.

| Prima del  | Base        | Commit fino a `1fda55a92` | Righe adattate nel giro | Conflitti con i permessi | Conflitti con le chat | Lockfile | Codice | Cataloghi |
| ---------- | ----------- | ------------------------: | ----------------------: | -----------------------: | --------------------: | -------: | -----: | --------: |
| 30/11/2026 | `f3fa7c2e4` |                       706 |                       0 |                        4 |                     4 |        1 |      3 |         0 |
| 23/11/2026 | `c37b382a4` |                     1.118 |             2 (+1 / −1) |                        6 |                     6 |        1 |      5 |         0 |
| 15/11/2026 | `b7226f70a` |                     2.345 |                  3 (+3) |                        9 |                     9 |        1 |      8 |         0 |

- **30 novembre.** Il diff entra senza risoluzioni.
- **23 novembre.** Il montaggio usa le dipendenze disponibili in quella versione di `app.ts`.
- **15 novembre.** La sessione vive ancora in `app.ts`. Il trapianto esclude i file della sessione e dell’importazione, allora assenti, e passa il motore e la sessione da lì. La route `models/setDefault` riceve il rifiuto prima del lavoro già presente.

I percorsi in conflitto con l’aggiornamento restano quelli del gruppo permessi. L’importazione degli agenti è l’unico aggancio in un file aggiuntivo dell’originale. Le prove storiche misurano il trapianto Git e lasciano il collaudo funzionale alla base corrente.

Per ripetere il giro, partire dai tre commit temporanei risolti del gruppo permessi, applicare `git diff --binary --full-index c463b0b3f koala-nuovo/pilota -- apps/api packages/koala-pilot packages/testkit` con `git apply --3way --index`, riportare gli adattamenti sopra e creare un commit locale per base. Per il 15 novembre escludere dal diff `apps/api/src/app.ts`, `apps/api/src/auth/request-session.ts` e `apps/api/src/bots/agent-import.ts` e applicare a mano il passaggio dei due argomenti nel montaggio già esistente. Per contare i conflitti usare `git merge-tree` come nei giri precedenti.

## Memoria sulle stesse basi

Ho applicato il diff del gruppo Memoria da `6734c58e4` ai tre rami con le risoluzioni della chat già applicate. Poi ho ripetuto l’unione verso `1fda55a92`. La misura conta percorsi distinti. I rami temporanei sono prove Git, senza build o prove funzionali sulle versioni storiche.

| Prima del  | Base        | Commit fino a `1fda55a92` | Righe adattate nel giro | Conflitti con le chat | Conflitti con Memoria | Lockfile | Codice | Cataloghi |
| ---------- | ----------- | ------------------------: | ----------------------: | --------------------: | --------------------: | -------: | -----: | --------: |
| 30/11/2026 | `f3fa7c2e4` |                       706 |                  2 (+2) |                     4 |                     5 |        1 |      4 |         0 |
| 23/11/2026 | `c37b382a4` |                     1.118 |           20 (+18 / −2) |                     6 |                     7 |        1 |      6 |         0 |
| 15/11/2026 | `b7226f70a` |                     2.345 |           46 (+42 / −4) |                     9 |                    11 |        1 |     10 |         0 |

- **Tutte e tre le basi.** Il rifiuto della memoria esterna va nel risolutore dell’epoca. Quando si avanza alla base attuale, Git segnala il file del fornitore in ognuna delle tre unioni.
- **23 novembre.** Ho mantenuto gli argomenti del montaggio della sessione di quell’epoca e passato il motore con permessi. Nel lockfile ho portato solo le voci per il pacchetto Memoria e le sue dipendenze.
- **15 novembre.** Ho applicato l’aggancio al risolutore e al menu nei percorsi di allora. Ho passato il motore al montaggio locale delle route e adattato gli import e la sottoscrizione della pagina. Git segnala anche `NavLinkPage.tsx` nell’unione verso la base attuale.

Per ripetere, generare il diff da `6734c58e4` alla testa del gruppo e applicarlo ai tre rami temporanei risolti della chat con `git apply --3way --index`. Per il 15 novembre escludere `apps/web/src/pages/shell/sidebar/shell-sidebar.tsx` e `packages/adapters/src/memory/memory-provider-factory.ts` e riportare i controlli in `apps/web/src/pages/shell/shell-sidebar.tsx` e `packages/adapters/src/memory-provider-factory.ts`. Dopo il commit temporaneo, usare `git merge-tree --write-tree --name-only --no-messages HEAD 1fda55a92`. Il codice è 1 per tutti e tre i giri. La testa locale di `rakazo-ufficiale/main` è ancora `1fda55a92`.

## Turni degli agenti

Ho applicato il diff dei turni da `af4b7ccb5` sui tre rami risolti di Memoria. L’unico file originale ritoccato era già nel registro. Il totale rimane **24 file**, con zero cataloghi.

| Prima del  | Base        | Righe adattate per i turni | Conflitti con Memoria | Conflitti con i turni |
| ---------- | ----------- | -------------------------: | --------------------: | --------------------: |
| 30/11/2026 | `f3fa7c2e4` |                          0 |                     5 |                     5 |
| 23/11/2026 | `c37b382a4` |                          0 |                     7 |                     7 |
| 15/11/2026 | `b7226f70a` |                8 (+6 / −2) |                    11 |                    11 |

Il 15 novembre la sessione è ancora in `apps/api/src/app.ts`. Ho passato lì il riferimento del messaggio iniziale per i lavori avviati con una chiave per programmi. Gli altri due rami hanno ricevuto il diff senza adattamenti. I percorsi di conflitto coincidono con quelli di Memoria. Ho contato un lockfile per base e zero cataloghi.

Per ripetere, applicare `git diff --binary --full-index af4b7ccb5 HEAD -- apps/api packages/koala-pilot packages/testkit` ai rami con Memoria già risolta. Sul 15 novembre escludere `apps/api/src/auth/request-session.ts` e adattare la chiamata a `threads.send` in `apps/api/src/app.ts`. Fare un commit temporaneo per ciascun ramo e ripetere `git merge-tree --write-tree --name-only --no-messages HEAD 1fda55a92`. I tre esiti sono Git con codice 1, con collaudo funzionale sulla base corrente.

## Johnny e Officina sulle stesse basi

Ho ripetuto entrambe le misure sui tre alberi già risolti di novembre. Il primo conteggio ripete `merge-tree` sui commit di Johnny precedenti alla correzione. Per il secondo ho applicato il diff da `cd67d7831` con `git apply --3way --index`, riportato gli agganci nei file che li ospitavano allora e salvato un commit temporaneo per base. I sei comandi `git merge-tree --write-tree --name-only --no-messages HEAD 1fda55a92` hanno restituito il codice 1.

| Prima del  | Base        | Commit fino a `1fda55a92` | Memoria | Johnny prima della correzione | Johnny corretto | Aumento con la correzione | Lockfile | Codice | Cataloghi |
| ---------- | ----------- | ------------------------: | ------: | ----------------------------: | --------------: | ------------------------: | -------: | -----: | --------: |
| 30/11/2026 | `f3fa7c2e4` |                       706 |       5 |                             7 |              10 |                        +3 |        1 |      9 |         0 |
| 23/11/2026 | `c37b382a4` |                     1.118 |       7 |                            10 |              12 |                        +2 |        1 |     11 |         0 |
| 15/11/2026 | `b7226f70a` |                     2.345 |      11 |                            18 |              23 |                        +5 |        1 |     22 |         0 |

- **30 novembre.** Quattro percorsi adattati a mano. Si aggiungono tre conflitti rispetto al giro precedente, nella route delle chat, nella schermata Expo e nel contratto dello stato della chat. Il file di sessione era già in conflitto.
- **23 novembre.** Quattro percorsi adattati a mano. Il controllo dell’invio con riferimenti resta nella route storica, già in conflitto. Si aggiungono la schermata Expo e il contratto dello stato della chat.
- **15 novembre.** Sette percorsi adattati a mano. Il controllo di sessione va in `app.ts` e la ricevuta resta nel percorso storico del motore delle chat. Si aggiungono cinque conflitti tra il motore, la schermata Expo, i due file del flusso mobile e il contratto storico in `domain.ts`.

Ogni percorso Git conta una sola volta. Le unioni storiche misurano il trapianto e i conflitti. Il collaudo funzionale usa il pilota sulla base attuale.

## Modelli aziendali sulle stesse basi

Ho ripreso i tre alberi della correzione di Johnny e ricontato anche il punto di partenza. Ho applicato il diff binario da `70b21b4b1` con `git apply --3way --cached` in indici temporanei, risolto i blocchi e salvato gli alberi con `git write-tree` e `git commit-tree`. Il trapianto misura il percorso Git. Il collaudo funzionale usa il pilota sulla base attuale.

| Prima del  | Base        | Johnny corretto | Modelli corretti | Differenza | Lockfile | Altri file | Cataloghi |
| ---------- | ----------- | --------------: | ---------------: | ---------: | -------: | ---------: | --------: |
| 30/11/2026 | `f3fa7c2e4` |              10 |               17 |         +7 |        1 |         16 |         0 |
| 23/11/2026 | `c37b382a4` |              12 |               26 |        +14 |        1 |         25 |         0 |
| 15/11/2026 | `b7226f70a` |              23 |               38 |        +15 |        1 |         37 |         0 |

Il 30 novembre escono la route delle chat e il contratto del riepilogo. Il 23 e il 15 la route storica conserva l’invio a Johnny, presente solo in quegli alberi precedenti. Sul 15 novembre il contratto aggregato `domain.ts` perde il campo di Johnny e riceve lo stato vocale. Sul ramo attuale `routes/threads.ts` e `contracts/src/threads/thread.ts` sono identici a `1fda55a92`. L’avvio di Johnny si collega nella sessione.

Sul 15 novembre ho riportato l’aggancio di sessione in `app.ts`, scelta e riserva in `executor.ts`, e spostato le protezioni di voce, dettatura, media, agenti remoti e risolutori nei percorsi dell’epoca. I servizi assenti su una base restano esclusi dal suo trapianto. Per gli altri blocchi del diff ho conservato i cambiamenti distinti dell’albero storico e preso il lato corretto nelle sovrapposizioni. I percorsi sotto sono quelli che Git segnala durante l’aggiornamento alla base attuale, compresi quelli rinominati.

Per ripetere, impostare `GIT_INDEX_FILE` su un file temporaneo per ogni base. Caricare il commit Johnny con `git read-tree`, poi applicare il diff di ogni percorso con `git apply --3way --cached`. Per i blocchi sovrapposti, usare le tre versioni dell’indice e risolvere come sopra. Il comando finale per ognuno dei sei commit è `git merge-tree --write-tree --name-only --no-messages <commit> 1fda55a92`. Tutti e sei escono con codice 1. Il controllo della testa corrente contro `rakazo-ufficiale/main` esce con codice 0.

I sei diff risolti e l’output Git completo sono conservati con gli artefatti della misura del 7 dicembre. Per ricostruire gli alberi senza i rami temporanei, partire da ciascuna base storica, applicare prima il diff `<giorno>-johnny.patch` e poi `<giorno>-modelli.patch`, con un commit locale dopo ciascuna applicazione.

### Percorsi segnalati

**30 novembre** · Johnny `9f6462644`, Modelli `33bdd8361`

- `apps/api/src/app.ts`
- `apps/api/src/auth/request-session.ts`
- `apps/api/src/calls/voice.ts`
- `apps/api/src/routes/bots.ts`
- `apps/api/src/routes/context.ts`
- `apps/api/src/routes/models.ts`
- `apps/mobile/components/thread/thread-screen.tsx`
- `apps/mobile/lib/calls/incoming-calls.ts`
- `apps/web/src/pages/shell/composer/chat-composer-area.tsx`
- `packages/adapters/src/memory/memory-provider-factory.ts`
- `packages/adapters/src/messaging/team-chat/team-chat-judge.ts`
- `packages/adapters/src/models/model-selection.ts`
- `packages/adapters/src/runs/assembly/run-assembly-capabilities.ts`
- `packages/adapters/src/runs/assembly/run-assembly-records.ts`
- `packages/adapters/src/runs/tools/run-tools.ts`
- `packages/contracts/src/spaces/space.ts`
- `pnpm-lock.yaml`

**23 novembre** · Johnny `bbc1d130a`, Modelli `354edf933`

- `apps/api/src/app.ts`
- `apps/api/src/auth/request-session.ts`
- `apps/api/src/calls/voice.ts`
- `apps/api/src/routes/bots.ts`
- `apps/api/src/routes/context.ts`
- `apps/api/src/routes/models.ts`
- `apps/api/src/routes/threads.ts`
- `apps/api/src/threads/thread-image-admission.ts`
- `apps/mobile/components/thread/thread-screen.tsx`
- `apps/mobile/lib/calls/incoming-calls.ts`
- `apps/mobile/lib/calls/voice-call-entry.ts`
- `apps/mobile/lib/thread/thread-voice.test.tsx`
- `apps/web/src/lib/calls/dictation.ts`
- `apps/web/src/pages/shell/composer/chat-composer-area.tsx`
- `apps/web/vite.config.ts`
- `packages/adapters/src/memory/memory-provider-factory.ts`
- `packages/adapters/src/messaging/team-chat/team-chat-judge.ts`
- `packages/adapters/src/models/model-selection.ts`
- `packages/adapters/src/runs/assembly/run-assembly-capabilities.ts`
- `packages/adapters/src/runs/assembly/run-assembly-records.ts`
- `packages/adapters/src/runs/assembly/run-routines.ts`
- `packages/adapters/src/runs/assembly/run-runtime.ts`
- `packages/adapters/src/runs/tools/run-tools.ts`
- `packages/adapters/src/runs/turn/run-model.ts`
- `packages/contracts/src/spaces/space.ts`
- `pnpm-lock.yaml`

**15 novembre** · Johnny `be9611d6e`, Modelli `35accc44e`

- `apps/api/src/app.ts`
- `apps/api/src/calls/voice.ts`
- `apps/api/src/models/model-credentials.ts`
- `apps/api/src/routes/account.ts`
- `apps/api/src/routes/bots.ts`
- `apps/api/src/routes/context.ts`
- `apps/api/src/routes/models.ts`
- `apps/api/src/routes/shared.ts`
- `apps/api/src/routes/threads.ts`
- `apps/api/src/threads/thread-target.ts`
- `apps/mobile/app/bot-settings.tsx`
- `apps/mobile/components/thread/thread-screen.tsx`
- `apps/mobile/lib/api/api-live.ts`
- `apps/mobile/lib/calls/incoming-calls.ts`
- `apps/mobile/lib/calls/voice-call-entry.ts`
- `apps/mobile/lib/roster-signals.ts`
- `apps/mobile/lib/voice/voice.ts`
- `apps/web/src/lib/calls/dictation.ts`
- `apps/web/src/pages/NavLinkPage.tsx`
- `apps/web/src/pages/Shell.tsx`
- `apps/web/src/pages/shell/composer/use-composer-actions.ts`
- `apps/web/src/pages/shell/sidebar/shell-sidebar.tsx`
- `apps/web/vite.config.ts`
- `packages/adapters/src/cloud-agents/cloud-agent-factory.ts`
- `packages/adapters/src/executor.ts`
- `packages/adapters/src/media-generation-factory.ts`
- `packages/adapters/src/memory-provider-factory.ts`
- `packages/adapters/src/messaging/team-chat/team-chat-judge.ts`
- `packages/adapters/src/models/model-selection.ts`
- `packages/adapters/src/run-model.ts`
- `packages/adapters/src/run-tools.ts`
- `packages/adapters/src/runs/assembly/run-routines.ts`
- `packages/adapters/src/runs/assembly/run-runtime.ts`
- `packages/adapters/src/runtime/pi/models/pi-local-provider.ts`
- `packages/contracts/src/domain.ts`
- `packages/contracts/src/rpc.ts`
- `packages/db/src/threads/events.ts`
- `pnpm-lock.yaml`

## Aspetto, Guida e app sulle stesse basi

Ho ricostruito ciascun albero dei modelli dalle patch Johnny e Modelli del 7 dicembre. Ho rimosso l’aggancio nel giudice, misurato all’arrivo su `1fda55a92`, poi applicato il gruppo Aspetto e ripetuto l’unione.

| Prima del  | Base        | Modelli | Senza aggancio al giudice | Aspetto | Differenza | Lockfile | Cataloghi |
| ---------- | ----------- | ------: | ------------------------: | ------: | ---------: | -------: | --------: |
| 30/11/2026 | `f3fa7c2e4` |      17 |                        16 |      18 |         +1 |        1 |         0 |
| 23/11/2026 | `c37b382a4` |      26 |                        25 |      27 |         +1 |        1 |         0 |
| 15/11/2026 | `b7226f70a` |      38 |                        37 |      42 |         +4 |        1 |         0 |

- Su tutte le basi esce `team-chat-judge.ts`. Entrano i due renderer web condivisi per agente e marchio.
- Sul 23 e sul 15 esce `apps/web/vite.config.ts` perché la Guida usa la normale route di produzione. Entra `apps/mobile/app.config.ts` per nome e icone della build.
- Sul 15 entrano anche l’avatar mobile, il marchio del piè di pagina mobile e la dichiarazione delle dipendenze Expo.

Lavoro di trapianto con indici Git temporanei. Dopo avere applicato le due patch precedenti a ogni base con `git apply --cached`, ho usato `git apply --3way --cached` per ciascun percorso nuovo. Nelle sovrapposizioni ho mantenuto i blocchi indipendenti della base e preso il lato del pilota. Sul 15 ho riportato giudice, runtime, tipi e avatar mobili e menu web ai percorsi dell’epoca. Il segnale dello spazio e il rilettore per quel segnale sono assenti sul 15. Il trapianto lascia fuori quei due agganci su quella base. La misura riguarda l’unione Git. Il collaudo usa la base corrente.

Ho salvato patch, liste dei conflitti e comando di ricostruzione negli artefatti del 7 dicembre, cartella `2026-12-07-misura-aspetto`. Il conteggio considera ogni percorso una volta per base.

## Prima unione reale

Il ramo locale `koala-nuovo/unione-1` parte da `d0afaf721`. L'unione `88327b926` ha per secondo genitore `0781f049b`, dieci modifiche dell'originale dopo la base comune `1fda55a92`. Ho contato i percorsi non risolti nell'indice subito dopo `git merge --no-ff --no-commit rakazo-ufficiale/main`. Sono **2 file**, senza lockfile o cataloghi. Sono trascorsi **19 secondi** dall'avvio di Git al commit locale di unione. La misura esclude la lettura anticipata delle modifiche, il riporto dei tre commit di collaudo e le prove.

| File in conflitto | Risoluzione |
| --- | --- |
| `apps/api/src/routes/bots.ts` | La route mantiene il nuovo validatore dell'originale e il confronto con le impostazioni salvate. `apps/api/src/bots/bot-model-update.ts` passa l'identificativo dell'agente al controllo Koala. |
| `apps/mobile/components/thread/thread-screen.tsx` | Gli import comprendono il nuovo effetto per misurare il compositore e il testo dell'avviso di Johnny. Entrambi i comportamenti restano nella schermata. |

`apps/api/src/routes/context.ts`, `packages/adapters/src/models/model-selection.ts`, `packages/adapters/package.json` e `pnpm-lock.yaml` avevano modifiche da entrambe le parti e sono entrati senza conflitti. L'originale aggiornato aggiunge quattro righe al lockfile, senza coinvolgere i cataloghi. Il confronto con i 18, 27 e 42 file delle prove storiche misura intervalli diversi. [Rapporto finale](./rapporto-finale.md)

## Seconda unione reale

La base Koala era `2308a7c85`. Il secondo genitore di `826a114fe9` è `325c723efb`, 27 commit dopo `0781f049b`. Il merge Git ha richiesto **zero risoluzioni manuali**. Il comando ha unito automaticamente `apps/api/src/app.ts`, `packages/adapters/package.json`, `packages/db/src/database/row-security.ts` e `pnpm-lock.yaml`. Nessun conflitto nel lockfile o nei cataloghi. Sono trascorsi **19 secondi** tra l’avvio del merge e il commit locale, compreso il controllo dell’indice.

Le 53 prove mirate e lo scenario unico sono passati su 399 migrazioni dopo il merge e il blocco della messaggistica. Il collaudo finale applica 400 migrazioni, compresa quella per Aspetto. Il confronto con `325c723efb` conta 67 file originali modificati, di cui 59 con agganci al comportamento e 8 di supporto. Dieci file relativi alla voce sono tornati all’originale. Le prove storiche a 18, 27 e 42 conflitti coprono intervalli diversi.

I log sono `giro1-unione.log` e `giro1-finale.log` negli artefatti `separazione-modifiche`. [Rilettura di permessi, database e uscite](./rilettura-giro1.md)

## Terza unione reale

Il giro 2 parte da `241c71cdd6`. L’unione locale `32b426fded` ha per secondo genitore `2c7c7d4628`, un commit dopo `325c723efb`. Il commit conserva il collegamento al fornitore quando si riseleziona il modello corrente di un agente.

Git ha unito **15 file** e ha lasciato **zero percorsi in conflitto** nell’indice. Lockfile e cataloghi sono rimasti identici. Il merge e il commit locale sono finiti nello stesso secondo.

## Quarta unione reale

`git fetch rakazo-ufficiale main` ha portato la base da `2c7c7d4628` a `04f35e7ed1`. Il nuovo commit cambia 137 file e introduce le politiche di spazio, con una migrazione additiva. La base Koala era `a031bfd273`. Il merge locale `d444d57fcb` ha **3 percorsi in conflitto**, contati nell’indice dopo `git merge --no-ff --no-commit`. Il lockfile e i cataloghi sono rimasti identici.

| File in conflitto | Risoluzione |
| --- | --- |
| `apps/api/src/bots/bot-model-update.ts` | Mantiene l’identificativo dell’agente nel validatore Koala e il modello imposto dallo spazio quando presente. |
| `packages/adapters/src/runs/assembly/run-assembly-capabilities.ts` | Conserva il controllo sulle concessioni a persona e agente e il blocco del modello previsto dalla politica di spazio. |
| `packages/adapters/src/runs/turn/run-model.ts` | Tiene il rifiuto Koala per il modello di sistema e l’uso della politica di spazio nelle installazioni che lo consentono. |

Il primo commit è arrivato 48 secondi dopo l’avvio del merge. Una sostituzione troppo estesa aveva troncato i tre sorgenti. La compilazione server lo ha rilevato e il commit locale è stato corretto prima dell’aggiornamento. Il confronto dopo le modifiche desktop conta **72 file originali**, **64 agganci al comportamento** e **8 file di supporto**. Sei file desktop sono tornati identici a `04f35e7ed1`. [Agganci](./agganci.md)


## Quinta unione reale

Base Koala `78c3365f72`, base comune `04f35e7ed1`. Il fetch del ramo `rakazo-ufficiale/main` ha portato la testa a `b0c8b84ae5`, **13 commit** oltre la base comune. Il tredicesimo è arrivato dopo la stima iniziale a 12. L’unione locale `f005de33bb` ha **4 file in conflitto**, contati con `git diff --name-only --diff-filter=U` subito dopo il merge. Nessun conflitto nel lockfile o nei cataloghi.

| File in conflitto | Risoluzione |
| --- | --- |
| `apps/api/src/threads/thread-send.ts` | Verifica la destinazione mostrata prima di qualsiasi invio, incluso Johnny. Il controllo insegnamento riceve l’attore completo per distinguere la chat privata. |
| `apps/web/src/pages/shell/composer/chat-composer-area.tsx` | Conserva la chiave della bozza per thread dell’originale e mostra lo stato Johnny sulla conversazione aperta. |
| `packages/adapters/src/runs/assembly/run-assembly-capabilities.ts` | Conserva il rifiuto originale sul computer privato e il selettore del modello concesso in Koala. |
| `packages/adapters/src/runs/assembly/run-routines.ts` | Usa la destinazione originale della routine, compreso il thread privato, e conserva il blocco Koala per le routine che sondano fonti. |

`insieme-collaudo.sh unione-2` ha applicato **422 migrazioni** a PostgreSQL vuoto. Passate **53 prove mirate su 8 file** con `--maxWorkers=1`. Passato lo scenario insieme, inclusi concessione e rifiuto prima della chiamata al modello, isolamento di pratica e commercialista, squadra, memoria, consegna Johnny e pagine Chromium. PostgreSQL di questo scenario è stato fermato.

Il collaudo in Compose ha rilevato che i pulsanti dei moduli Koala tipizzati `button` non inviavano la richiesta. Il commit `443e3280c` li rende pulsanti di invio nel componente condiviso. Dopo una nuova build, Chromium ha completato concessione, creazione di progetto e squadra, pratica, fonte e invito. I due container applicativi hanno superato la prova di rete isolata. [Guida di prova](./guida-prova.md) · [Inventario](./inventario-originale.md)

## Pulizia della voce

Il confronto con `b0c8b84ae5` conta **102 file originali modificati**, con **84 agganci** al comportamento o alla build e **18 file di supporto**. Sono tornati all’originale 15 file e due hanno ricevuto un aggancio per il requisito del filo su telefono e il controllo del verbale condiviso. [Agganci](./agganci.md)

Typecheck superato per API, web e mobile. Superate 439 prove mirate su 14 file con `--maxWorkers=1`. I test usano fornitori e dati finti.
