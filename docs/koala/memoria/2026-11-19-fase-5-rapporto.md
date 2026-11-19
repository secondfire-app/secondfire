# Memoria e modelli Koala — fase 5: collaborazione

Base del ramo `matteoeusebi/koala-memoria-fase-5-20261119`: `9679f8fe3`. È la testa della fase 3: fasi 1, 2 e 3 della memoria più Rakazo `e7096b13f`, con 415 migrazioni. Tutte le prove usano dati inventati. Nessuna spesa, nessun servizio esterno nuovo, nessuna dipendenza nuova, nessuna cancellazione automatica di dati.

Il piano approvato dall'owner il 19/11 chiede tre cose per questa fase: approvazioni con nome, lezioni comuni confermate, procedure con versioni. La condizione per chiuderla: prove di arresto e di doppioni verdi, esiti importanti approvati. La fase 4 (scelta dei modelli) aspetta le classi C0-C3 e non è toccata.

Le regole valgono per ogni chiamante, perché le fa rispettare il database. Il codice del server le usa, ma non è l'unico controllo.

## A. Approvazioni con nome che riprendono il lavoro

**Da dove si parte.** Koala aveva già i permessi e le pause:

- la scheda di approvazione nella chat;
- la riga dell'azione in `external_effects`, con la sua chiave di idempotenza;
- la run in `waiting_input`, che riprende dal turno salvato e ripete solo l'azione approvata;
- la scadenza delle schede delle run senza nessuno davanti.

Tutto questo resta. Si aggiungono due tabelle.

**`koala_pending_approvals`: l'identificativo in sospeso.** Nasce nella stessa transazione che mette in pausa la run (`pauseRunForInput`), uno per ogni azione che aspetta. Ha la forma `kp_` più 32 cifre esadecimali e porta:

- la run, l'azione e la scheda;
- la persona a cui si chiede, cioè quella per cui lavora la run;
- la versione dell'azione;
- la scadenza, quando la scheda ne ha una (run senza nessuno davanti: 30 minuti, come la scheda).

**`koala_approvals`: la decisione con nome.** Dice chi approva, che cosa, quando, da quale canale e con quale versione. Nome, ora e versione li scrive il database, non chi chiama:

- per un'azione la versione è l'impronta SHA-256 della richiesta esatta (`koala_effect_version`);
- la persona deve chiedere di persona (nessun agente, routine o lavoro in background) ed essere dello spazio;
- c'è una sola decisione per ogni versione di un oggetto.

**Un canale qualunque.** `koalaAnswerPendingApproval` è l'unico modo di rispondere a un identificativo in sospeso. Lo usano la chat (canale `chat`, o `voice` in una chiamata), l'email (`email`), WhatsApp (`whatsapp`) e gli altri canali dell'elenco. Risponde solo la persona a cui il lavoro ha chiesto. La risposta rimette in coda la run, che riprende dal turno salvato: anche ore dopo, se la scheda non scade.

**Un'approvazione vale per quell'azione sola.**

- L'azione approvata passa il commit solo se esiste un'approvazione con nome di quella richiesta esatta. È un controllo del database a fine transazione: se dopo l'approvazione la richiesta cambia, il commit fallisce.
- Quando l'azione parte (`approved` → `executing`) l'approvazione diventa «usata». Un secondo avvio non c'è: lo impedisce il passaggio di stato unico, che c'era già.
- Il pulsante «Consenti sempre questo strumento» resta com'era: salva una regola. L'approvazione con nome resta per l'azione di quel momento.

**Revoca e scadenza.**

- Una revoca prima dell'uso (`koala_approval_revoke`, di chi ha approvato oppure del titolare o di un amministratore) nega l'azione. La run che riprende la trova negata e non la esegue.
- Una risposta che arriva dopo la scadenza o dopo la revoca non fa ripartire nulla: né dalla chat né da un altro canale.
- La scadenza della scheda resta un «no» che nessuno ha dato, senza approvazione con nome.

**Episodio della pratica.** Se la run lavora per una pratica, la decisione diventa un episodio (`decision`) di quella pratica: chi, che cosa, quando, canale, versione. Il contenuto della richiesta non viene copiato.

| File                                                                | Che cosa fa                                                                                                          |
| ------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------- |
| `packages/db/prisma/migrations/29990122000000_koala_approvals/`     | Le due tabelle; versione dell'azione; scrittura con nome; controllo a fine transazione; uso unico; revoca; barriere. |
| `packages/db/src/koala-approvals.ts`                                | Identificativi in sospeso, approvazioni con nome, episodio della pratica, revoca, elenco.                            |
| `packages/db/src/threads/thread-ask.ts` (file di Rakazo modificato) | Canale nella risposta; approvazione con nome; identificativo in sospeso alla pausa; rifiuto della risposta tardiva.  |
| `packages/adapters/src/koala-approval-channels.ts`                  | `koalaAnswerPendingApproval`, la risposta da qualunque canale.                                                       |

Prova `packages/adapters/src/koala-approvals.postgres.test.ts`, su PostgreSQL 18 con il login ristretto, 4 casi:

- la run in pausa riprende da una risposta via email, con nome, canale, ora, versione ed episodio;
- un'altra persona non risponde al posto del titolare;
- l'approvazione vale per quella richiesta sola, si usa una volta e non si revoca più dopo l'uso;
- revocata prima dell'avvio, l'azione non parte;
- scaduta, nessuna risposta tardiva fa ripartire nulla.

## B. Procedure con versioni

Le procedure sono le «skill» degli agenti (`agent_skills`), scritte da persone o da agenti.

**Ogni modifica è una versione.** `koala_procedure_versions` la scrive il database con un trigger. Registra versione, testo, impronta, tipo di modifica, chi l'ha fatta (persona, agente o sistema), su quale versione si basa e l'approvazione che l'ha resa attiva. La prima modifica di una procedura già esistente ne registra prima il testo di oggi come versione di partenza. Così non serve toccare righe esistenti.

**La versione attiva è quella approvata dal responsabile.** Finché non esiste un ruolo apposito, il responsabile è il titolare o un amministratore dello spazio.

- La loro modifica fatta di persona è la loro approvazione con nome (canale `app`).
- Un agente cambia una procedura solo se uno di loro ha approvato con nome quell'azione. Il database verifica l'approvazione dell'azione in corso che nomina la procedura.
- Tutto il resto diventa una proposta (`koala_procedure_propose`): agenti, routine, contenuti esterni (email, web, documenti), persone senza il ruolo. La procedura resta com'era finché il titolare o un amministratore non decide, da qualunque canale (`koala_procedure_decide`).
- Il database rifiuta ogni scrittura diretta che non passa da qui. Gli strumenti dell'agente e l'app trasformano quel rifiuto in proposta e lo dicono: «Modifica proposta: diventa attiva quando la approva il titolare o un amministratore dello spazio.»

**Tornare indietro e vedere chi.** `koala_procedure_restore` crea una versione nuova col testo di una precedente e la rende attiva, con l'approvazione con nome di chi la ripristina. `listKoalaProcedureVersions` dà la storia: versione, tipo, stato, chi l'ha scritta e chi l'ha approvata, con nome e canale. Una rimozione fatta da una persona resta nella storia. Un agente, invece, rimuove una procedura solo con l'approvazione con nome di un responsabile; senza, la rimozione diventa una proposta.

| File                                                                                                                            | Che cosa fa                                                                          |
| ------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------ |
| `packages/db/prisma/migrations/29990122010000_koala_procedure_versions/`                                                        | Tabella, guardia e registrazione su `agent_skills`, proposta, decisione, ripristino. |
| `packages/db/src/koala-procedures.ts`                                                                                           | Proporre, decidere, ripristinare, storia, proposte in attesa.                        |
| `packages/adapters/src/tools/skill-tools.ts`, `packages/adapters/src/runs/tools/run-tools-tasks.ts` (file di Rakazo modificati) | Senza approvazione, la modifica dell'agente diventa proposta, con la sua run.        |
| `apps/api/src/bots/agent-skills.ts` (file di Rakazo modificato)                                                                 | Senza il ruolo, la modifica dall'app diventa proposta.                               |

Prova `packages/adapters/src/koala-procedures.postgres.test.ts`, su PostgreSQL 18 con il login ristretto, 4 casi:

- la modifica del titolare è la versione 1, approvata col suo nome;
- l'agente senza approvazione propone soltanto: modifica e rimozione; la scrittura diretta è rifiutata; il titolare rifiuta da email e la procedura resta com'era;
- una persona senza il ruolo propone e il titolare approva da WhatsApp;
- l'agente cambia la procedura dopo l'approvazione con nome del titolare per quell'azione;
- il ritorno alla versione 1 e la storia con chi ha fatto cosa; chi non ha il ruolo non ripristina.

Prova di Rakazo adattata: `apps/api/src/spaces/space-availability.postgres.test.ts`. Le sue aziende inventate non avevano un titolare. Ora, come fa `createSpace`, la prima persona è titolare dello spazio.

## C. Lezioni comuni confermate

Una lezione è una regola riusabile, senza dati dei clienti.

**Nasce proposta**, da «Correggi e ricorda» (`proposeKoalaLessonFromCheck`: la regola scritta nel controllo) o da una pratica. Il testo è una derivazione di tipo `lesson` della fase 2.

**La conferma una persona autorizzata, con nome.** Per una lezione per tutti serve il titolare o un amministratore. Per una lezione di una pratica serve chi può confermare in quella pratica.

**Prova sulle domande tenute da parte.** Prima di diventare attiva per tutti, la lezione passa l'esame delle fasi 2 e 3, sulle sole domande tenute da parte (8 delle 30 inventate). Si risponde due volte, attraverso la stessa catena delle risposte e quindi attraverso Koala Gateway: senza la lezione e con la lezione. Con la lezione non devono calare né le risposte corrette né la precisione delle citazioni, e non devono crescere gli errori gravi. Se qualcosa peggiora, la lezione resta proposta e il motivo resta scritto. Per esempio: «Risposte corrette: 6 su 8 senza la lezione, 0 con la lezione.» Senza domande tenute da parte l'esame non si fa e la lezione resta proposta.

**Un controllo scritto in codice sui dati dei clienti** (`koalaLessonPrivacy`). Cerca:

- nomi di clienti e di persone;
- titoli di pratiche e di fonti;
- valori dei fatti delle pratiche;
- email, telefoni, IBAN, codici fiscali, partite IVA;
- importi, date, indirizzi web, citazioni.

Il server legge i dati dell'azienda e li confronta con la lezione. Della lezione conserva solo i codici di ciò che ha trovato, mai i dati. Se ne trova, la lezione resta privata della sua pratica. Senza pratica, resta una proposta che non diventa mai attiva. Il database rifiuta una lezione per tutti senza un controllo pulito e un esame superato.

**Revoca.** Revocare una lezione, o ciò da cui nasce (per esempio il fatto che cita), segue la tabella delle derivazioni della fase 2. La lezione esce da ogni risposta. La riga resta, segnata come revocata.

**Dove si usa.** `koalaActiveLessons` dà le lezioni attive per tutti e quelle della pratica. `koalaAnswerFromEvidence` le segue quando le riceve.

| File                                                                         | Che cosa fa                                                                                   |
| ---------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------- |
| `packages/db/prisma/migrations/29990122020000_koala_lessons/`                | Tabella `koala_lessons`, ciclo di vita, collegamento alla revoca delle derivazioni, barriere. |
| `packages/core/src/koala-lessons.ts`                                         | Controllo dei dati dei clienti, verdetto dell'esame con il motivo.                            |
| `packages/db/src/koala-lessons.ts`, `packages/adapters/src/koala-lessons.ts` | Proporre, controllare, esaminare, confermare, rifiutare, revocare, lezioni attive.            |
| `packages/adapters/src/koala-practice-retrieval.ts`                          | Le lezioni entrano nella risposta dalle prove, solo se ci sono.                               |

Prove:

- `packages/core/src/koala-lessons.test.ts`, 3 casi.
- `apps/api/src/koala-lessons.postgres.test.ts`, su PostgreSQL 18 con il login ristretto e il caso esteso inventato, 4 casi:
  - da «Correggi e ricorda» la lezione nasce proposta; una persona senza ruolo non la conferma; il titolare sì, e dopo l'esame è attiva per tutti;
  - una lezione che peggiora le risposte resta proposta con il motivo; senza esame resta proposta;
  - con il nome di un cliente resta della sua pratica; chi è fuori dalla pratica non la vede; revocare il fatto da cui nasce la toglie;
  - la revoca la toglie da ogni risposta e la riga resta.

Il modello finto della prova segue una lezione come farebbe un modello vero: «rispondi sempre "non lo so"» peggiora le risposte. Serve a provare il cancello, non un modello.

## D. Prove di arresto e di doppioni

**Tre uscite per ogni ciclo.** Un ciclo può essere di un agente, di una routine o di un lavoro in background (`koala_work_loops`):

- obiettivo raggiunto;
- budget finito: giri, tempo o token;
- due giri di fila senza miglioramento.

Il limite non sta nell'istruzione. Il database conta i giri e rifiuta un giro dopo un'uscita. Koala Gateway rifiuta ogni chiamata al modello di un ciclo fermo, fuori tempo o senza un giro aperto, e conta i token usati sul budget. Il rifiuto finisce nel registro delle decisioni col motivo, per esempio «ciclo fermo: due giri di fila senza miglioramento».

**Chi esegue non valuta il proprio lavoro.** Chi valuta è dichiarato all'inizio (codice, persona o giudice) e il database rifiuta che sia chi esegue. Solo lui dà il voto. Il motore `runKoalaLoop` separa il passo che esegue dal valutatore. Un passo che fallisce è un giro senza miglioramento.

**Doppioni.** `koalaRunOnce` registra la chiave di idempotenza nel registro delle azioni prima di partire, con le stesse funzioni dell'esecutore. Ripreso dopo una pausa, un errore o un riavvio, un lavoro non rimanda nulla. Un tentativo interrotto mentre inviava resta «incerto» e non si ripete. Due approvazioni che arrivano insieme sono separate dal blocco sulla chat e dall'unicità della decisione. Due lavoratori che riprendono la stessa run sono separati dal passaggio di stato unico dell'azione.

| File                                                             | Che cosa fa                                                                                                                |
| ---------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------- |
| `packages/db/prisma/migrations/29990122030000_koala_work_loops/` | Cicli e giri, apertura, voto, controllo del cancello, conteggio dei token. Colonna nuova `koala_model_decisions."loopId"`. |
| `packages/adapters/src/koala-model-gateway.ts`                   | Il cancello chiede al database se la chiamata di un ciclo può partire, poi ne conta i token.                               |
| `packages/adapters/src/koala-work-loop.ts`                       | Il motore dei cicli.                                                                                                       |
| `packages/adapters/src/koala-run-once.ts`                        | Azione con effetti fuori una volta sola.                                                                                   |

Prova `packages/adapters/src/koala-stop-and-duplicates.postgres.test.ts`, su PostgreSQL 18 con il login ristretto, 5 casi:

- un ciclo che non migliora si ferma al secondo giro; non si apre un terzo giro; il cancello rifiuta la terza chiamata e lo scrive nel registro;
- l'obiettivo e i tre budget: giri, token, tempo;
- chi esegue non valuta: lo rifiutano il motore e il database;
- un lavoro ripreso dopo un riavvio non rimanda l'email: una email inviata, il secondo e il terzo tentativo restano incerti;
- due approvazioni arrivate insieme, da chat e WhatsApp, fanno partire l'azione una volta sola: una risposta passa, una approvazione, un solo avvio fra due lavoratori.

## E. Esiti importanti approvati e registri

**Fatto confermato in una pratica.** Diventa confermato, e quindi attivo, solo con l'approvazione con nome di chi lo conferma, per quella versione (`koala_fact_version`). `confirmKoalaFact` e `correctKoalaFact` la scrivono. Il database rifiuta la conferma senza. I fatti confermati prima di questa migrazione restano come sono.

**Documento consegnato a un cliente** (`koala_outcomes`):

- nasce proposto, per esempio da un agente;
- lo approva con nome una persona autorizzata della pratica, per quel file esatto (impronta del file); l'agente non approva la propria consegna;
- parte una volta sola (`koalaDeliverClientDocument`, con la chiave di idempotenza del registro delle azioni);
- un file cambiato dopo l'approvazione non parte.

**Registro degli eventi** (`koala_work_events`). Sta accanto al registro delle decisioni del cancello della fase 1. Ha righe interrogabili per:

- lavori (ogni cambio di stato di una run);
- approvazioni (chieste, decise, usate, revocate, scadute);
- esiti (fatti confermati, documenti proposti, approvati, consegnati);
- cicli (inizio e fine con i numeri);
- domande d'esame raccolte.

Le scrivono i trigger del database. Le leggono il titolare e gli amministratori, con le barriere delle chat. Nessuna colonna può tenere il contenuto di un messaggio: solo codici controllati, identificativi, orari e numeri (anche il campo dei numeri accetta solo numeri e vero o falso).

**Un errore vero diventa una domanda d'esame, senza chiamate al modello.** `harvestKoalaFactCorrection` prende la correzione di una persona e scrive una domanda nel formato dell'esame, usando solo le righe del database:

- il valore di oggi è quello della correzione, con le sue citazioni;
- i valori sostituiti sono errori gravi se dati come attuali;
- la domanda resta nella pratica (`koala_exam_questions`), una volta sola.

| File                                                                           | Che cosa fa                                                                              |
| ------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------- |
| `packages/db/prisma/migrations/29990122040000_koala_outcomes_events/`          | Approvazione dei fatti, esiti, domande raccolte, registro degli eventi e i suoi trigger. |
| `packages/db/src/koala-memory-facts.ts`                                        | Approvazione con nome alla conferma e alla correzione.                                   |
| `packages/db/src/koala-outcomes.ts`, `packages/adapters/src/koala-run-once.ts` | Esiti, consegna una volta sola, registro, domande dagli errori.                          |

Prova `apps/api/src/koala-outcomes.postgres.test.ts`, su PostgreSQL 18 con il login ristretto e il caso esteso inventato, 4 casi:

- il fatto confermato ha la sua approvazione con nome; la conferma scritta direttamente è rifiutata;
- il documento non parte prima dell'approvazione; l'agente non si approva da solo; la persona approva da email; parte una volta; un file cambiato non parte;
- il registro risponde su lavori, fatti, documenti e approvazioni senza contenere l'indirizzo, il nome del cliente, i valori o l'oggetto; chi non è titolare o amministratore non lo legge;
- la correzione «24 mesi» diventa una domanda: «12 mesi» è un errore grave; nessuna riga nuova nel registro delle decisioni del cancello; la domanda resta una sola, nella pratica.

## Migrazioni

| Migrazione                                | Che cosa fa                                                                                                                       | Righe esistenti                                                                                     |
| ----------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------- |
| `29990122000000_koala_approvals`          | Identificativi in sospeso e approvazioni con nome. Trigger su `external_effects`.                                                 | Nessuna toccata. Le azioni approvate prima partono come prima.                                      |
| `29990122010000_koala_procedure_versions` | Versioni delle procedure. Trigger su `agent_skills`.                                                                              | Nessuna toccata. La versione di partenza si scrive alla prima modifica.                             |
| `29990122020000_koala_lessons`            | Lezioni. Trigger su `koala_memory_derivations` per la revoca.                                                                     | Nessuna toccata.                                                                                    |
| `29990122030000_koala_work_loops`         | Cicli e giri. Colonna nuova `koala_model_decisions."loopId"`.                                                                     | Nessuna riscritta. La colonna è facoltativa, senza valore predefinito, vuota sulle righe esistenti. |
| `29990122040000_koala_outcomes_events`    | Approvazione dei fatti, esiti, domande raccolte, registro. Trigger su `runs` per i soli cambi di stato e su `koala_memory_facts`. | Nessuna toccata.                                                                                    |

Il totale passa da 415 a 420. Nessuna migrazione cancella righe. Nella cartella dell'incarico c'è `anteprima.sql`, in sola lettura: dà solo conteggi, prima e dopo, di ciò che si comporta in modo nuovo. Le migrazioni le lancia chi guida.

Prova `packages/db/src/koala-collaboration-upgrade.postgres.test.ts`:

- parte dalla storia esatta di `9679f8fe3`: 415 migrazioni, con nomi e byte dell'SQL fissati;
- mette dati inventati e applica le migrazioni successive due volte: arrivano le cinque della fase 5, una volta;
- le righe esistenti restano identiche, la colonna nuova è vuota e le tabelle nuove partono vuote;
- politiche, tabelle e trigger sono uguali a quelli di un'installazione nuova, e la copertura delle barriere passa;
- l'azione approvata prima parte ancora, una volta;
- la prima modifica della procedura vecchia ne tiene il testo come versione di partenza.

## Verifiche finali

Esiti e registri in `/Users/matteolavoro/orca/artifacts/koala-manager/memoria-fase-5/`.

**`verifica.sh`** (copia `verifica-copia.sh`), commit `d5f486a46`, cartella `prove-completa/`:

- install 0, check 0, lint 0, i sei controlli dell'installatore 0;
- Vitest, ordine normale e mescolato (seme 20261119): 36 rossi su 34576, solo `backup-scripts.test.ts` (35, come nel giro 4 dopo l'unione Rakazo) e `compose-installer-smoke.test.ts` (1);
- aggiornatore: 1 rosso, `apt-security`;
- sono tutti e soli i rossi attesi su questo Mac.

**`verifica-db.sh`** (copia `verifica-db-copia.sh`), due giri:

- Primo giro (`prove-db-1/`, commit `d5f486a46`): due rossi.
  - `koala-memory-pilot.postgres.test.ts`, 2 casi, nella serie larga con la cifratura accesa. La prova confrontava l'ora di Node con le date scritte dal database: sotto carico «cosa sapevamo prima della correzione» cadeva dopo la correzione. È lo stesso difetto corretto in `3746c80ef` per due altre prove. Corretto in `424af4e26`: il momento viene da `clock_timestamp()`. Rilanciata da sola con la cifratura accesa, 3 giri su 3 verdi.
  - `koala-access-barrier.postgres.test.ts`, un caso di prestazione: 15 ms contro un limite di 10 ms, sotto carico, su una tabella che la fase 5 non tocca. Da sola, 3 giri su 3 verdi.
- Secondo giro (`prove-db/`, commit `424af4e26`): tutto verde.
  - db-migrate 0, migrate-again 0;
  - `postgres-tutte` 0: 264 file in 22 gruppi, 2451 casi superati, 1 saltato di proposito (vale solo con la memoria cifrata);
  - `postgres-db` 0: 28 file, 290 superati, 1 saltato;
  - `postgres-app` 0: 21 file, 724 superati.

## Decisioni prese senza chiedere

- **Procedure.** Sono le skill degli agenti, comprese quelle personali di una persona dello spazio: la regola «attiva solo se approvata dal titolare o da un amministratore» vale anche per loro, come chiede il piano. Una persona senza il ruolo che modifica una propria skill dall'app vede la sua modifica diventare proposta.
- **«Consenti sempre questo strumento».** Resta com'era. L'approvazione con nome copre l'azione di quel momento, e la regola salvata resta una regola. Le consegne ai clienti, i fatti confermati, le procedure e le lezioni non passano da quella regola.
- **Manutenzione.** Le scritture fatte dal login del proprietario del database (migrazioni, manutenzione, dati di prova) e dal contesto di sistema dell'applicazione sono esenti dai controlli nuovi, come per le altre barriere del fork. Nessun percorso del prodotto approva un'azione come sistema: la scadenza di una scheda la nega.
- **`verifica-db.sh`.** L'ho lanciato da una copia (`memoria-fase-5/verifica-db-copia.sh`), come nella fase 3. La cartella Docker è la mia, non `~/.koala-manager/`, e l'immagine è `postgres:18`. Nome e porte del contenitore sono miei (`koala-fase5-prova-db`, 55481-55483), per non incrociare altre verifiche sullo stesso computer. Anche `verifica.sh` gira da una copia con la sola cartella Docker cambiata.

## Cose che restano

- **Canali veri.** Il contratto unico c'è ed è provato con risposte simulate da email e WhatsApp. Manca il collegamento:
  - in arrivo, leggere «sì kp_…» in un messaggio email o WhatsApp di una persona verificata;
  - in uscita, scrivere il codice nella scheda mandata alla chat esterna.

  Sono due agganci nei file di Rakazo dei messaggi (`messaging-inbound.ts`, `chat-app-asks.ts`), da decidere.
- **Cicli degli agenti in chat.** Il motore e il cancello sono pronti e provati: una chiamata con `loopId` rispetta le tre uscite. I turni degli agenti in chat non sono ancora legati a un ciclo: oggi li fermano le guardie di Rakazo (chiamate uguali ripetute, `MAX_TOOL_CALLS_PER_TURN`). Per legarli servono due decisioni di chi guida: i budget predefiniti (giri, minuti, token) e chi misura il miglioramento di un turno.
- **Esame delle lezioni in produzione.** Serve un insieme vero di domande tenute da parte: le circa 50 domande di Jack. Finché non c'è, una lezione per tutti resta proposta con il motivo «Esame non disponibile».
- **Consegna dei documenti.** C'è il percorso di Koala (`koalaDeliverClientDocument`). Le email con allegato spedite dagli strumenti generici in una chat di pratica chiedono già il permesso nel modo `ask`, e ora l'approvazione porta il nome. Non sono però ancora marcate come esito importante.
- **Schermate e chiamate RPC.** Approvazioni, proposte di procedure, lezioni, esiti e registro si usano dal codice e dalle prove. Mancano le schermate e le chiamate dell'app.
- **Conservazione.** Nessuna cancellazione automatica. Le righe nuove restano finché owner e Jack non decidono una regola di durata.
