# Memoria e modelli Koala — fase 5: collaborazione

Base del ramo `matteoeusebi/koala-memoria-fase-5-20261119`: `9679f8fe3`. È la testa della fase 3: fasi 1, 2 e 3 della memoria più Rakazo `e7096b13f`, con 415 migrazioni. Tutte le prove usano dati inventati. Nessuna spesa, nessun servizio esterno nuovo, nessuna dipendenza nuova, nessuna cancellazione automatica di dati.

Il piano approvato dall'owner il 19/11 chiede tre cose per questa fase: approvazioni con nome, lezioni comuni confermate, procedure con versioni. La condizione per chiuderla: prove di arresto e di doppioni verdi, esiti importanti approvati. La fase 4 (scelta dei modelli) aspetta le classi C0-C3 e non è toccata. (Nota del 20/11: le classi C0-C3 sono sostituite dai tre livelli Pubblico, Privato e Riservato, vedi [il rapporto dei livelli](2026-11-20-livelli-rapporto.md).)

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

**Ogni modifica è una versione.** `koala_procedure_versions` la scrive il database con un trigger. Registra versione, testo, impronta, tipo di modifica, chi l'ha fatta (persona, agente o sistema), su quale versione si basa e l'approvazione che l'ha resa attiva. Le procedure che esistono all'aggiornamento diventano la versione 1, attiva, «approvata all'installazione» (decisione di chi guida del 19/11, vedi sotto).

**La versione attiva è quella approvata dal responsabile.** Finché non esiste un ruolo apposito, il responsabile è il titolare o un amministratore dello spazio.

- La loro modifica fatta di persona è la loro approvazione con nome (canale `app`).
- Tutto il resto diventa una proposta (`koala_procedure_propose`): agenti, routine, contenuti esterni (email, web, documenti), persone senza il ruolo. Un agente propone anche quando il titolare ha approvato la sua azione: la proposta la approva poi il titolare. La procedura resta com'era finché il titolare o un amministratore non decide, da qualunque canale (`koala_procedure_decide`).
- Il database rifiuta ogni scrittura diretta che non passa da qui. Gli strumenti dell'agente e l'app trasformano quel rifiuto in proposta e lo dicono: «Modifica proposta: diventa attiva quando la approva il titolare o un amministratore dello spazio.»

**Tornare indietro e vedere chi.** `koala_procedure_restore` crea una versione nuova col testo di una precedente e la rende attiva, con l'approvazione con nome di chi la ripristina. `listKoalaProcedureVersions` dà la storia: versione, tipo, stato, chi l'ha scritta e chi l'ha approvata, con nome e canale. Una rimozione fatta da una persona resta nella storia. Un agente, invece, propone la rimozione.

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
- l'agente propone anche dopo che il titolare ha approvato con nome la sua azione; il titolare approva la proposta e la versione nuova porta il suo nome;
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

## Secondo giro: indicazioni di chi guida (19/11)

Prima dell'installazione chi guida ha chiesto sei cose, fatte nello stesso ramo, un commit per passo.

**0. Unione del fork.** `origin/matteoeusebi/koala-manager-fork` (`cb66d23cd`: mappa con i collegamenti `[[cartella/foglio]]`, koala colorato, testi italiani delle scelte fra agenti) è unito senza conflitti (`a960db70c`). Nessuna migrazione nuova: la storia di `cb66d23cd` è quella di `9679f8fe3`. La prova d'aggiornamento parte ora da `cb66d23cd`.

**1. Procedure, lezioni e controlli di oggi** (`29990122050000_koala_installed_rules`).

- Ogni procedura che esiste all'aggiornamento diventa la versione 1, attiva, «approvata all'installazione». Il registro degli eventi lo scrive (`approval.installation`). La procedura non cambia e l'agente la legge come prima: lo prova la prova d'aggiornamento.
- I controlli di «Correggi e ricorda» attivi restano come sono, con la stessa riga nel registro. Le lezioni prima non c'erano.
- La modifica del titolare o di un amministratore è approvata da sé. Chi non ha il ruolo, un agente o un contenuto esterno propone, anche quando il titolare ha approvato l'azione dell'agente.

**2. Schermate e RPC «Approvazioni».** Voce nella barra laterale, col numero delle richieste in attesa. Cinque schede:

- Richieste: col koala colorato dell'agente, il pulsante Approva o Nega e il codice per email e WhatsApp.
- Procedure: le proposte con le differenze riga per riga, le versioni e «Torna a questa versione».
- Lezioni: col motivo, quando una lezione è bloccata.
- Esiti: quelli da approvare.
- Registro: solo per il titolare e gli amministratori.

I testi hanno l'italiano completo; le voci nuove esistono in tutti i 16 cataloghi. Le schermate a 393 e 1280 pixel, chiaro e scuro, sono in `memoria-fase-5/schermate/` (20 immagini). Le fa `apps/web/e2e/koala-collaboration.spec.ts` sulla fixture con dati inventati, che controlla anche che nulla sbordi di lato.

| File                                                                                          | Che cosa fa                                                                              |
| --------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------- |
| `packages/contracts/src/koala-collaboration.ts`, `apps/api/src/routes/koala-collaboration.ts` | `koalaApprovals`, `koalaProcedures`, `koalaLessons`, `koalaOutcomes`, `koalaWorkEvents`. |
| `packages/db/src/koala-collaboration-views.ts`                                                | Le letture delle schermate, come la persona che chiede.                                  |
| `apps/web/src/pages/collaboration/`                                                           | Pagina, viste, differenze fra versioni.                                                  |

**3. Canali veri.**

- La scheda di approvazione porta il suo identificativo (`koalaPendingId`). La chat esterna che non può mostrarla riceve la riga: «Per rispondere da qui scrivi «sì kp_…» per approvare o «no kp_…» per negare.»
- In arrivo, rispondono come quella persona attraverso `koalaAnswerPendingApproval`:
  - la prima riga «sì kp_…» o «no kp_…» nella conversazione 1:1 verificata di WhatsApp, Telegram, Slack o SMS (`messaging-inbound.ts`);
  - la stessa riga nella posta firmata del titolare all'agente (`email-inbound.ts`).
- Alla chat esterna torna una riga che dice che cosa è successo. Un altro numero o un altro mittente non cambia nulla.
- Prova con canali finti su PostgreSQL: `apps/api/src/messaging/koala-approval-replies.postgres.test.ts`.

**4. Turni in chat** (`29990122060000_koala_turn_loops`).

- Ogni run di un agente è un ciclo con due sole uscite: obiettivo (la run è completata) e budget.
- Koala Gateway conta un passo per ogni chiamata di risposta e rifiuta quelle oltre il budget, col motivo nel registro delle decisioni.
- Il tempo conta dall'inizio del tentativo in corso: le ore di attesa di un'approvazione non contano.
- «Due giri senza miglioramento» vale solo per routine e lavori con una misura (`runKoalaLoop`).

Valori predefiniti:

| Budget | Valore                                                                                   | Da dove                                                                                         |
| ------ | ---------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------- |
| Passi  | `MAX_TOOL_CALLS_PER_TURN` se il gestore l'ha impostato, altrimenti 250 (al massimo 1000) | È il limite di un turno che Koala aveva già; vuoto vuol dire senza limite, quindi propongo 250. |
| Tempo  | 3 h 50 min per tentativo                                                                 | È il tetto di un tentativo che la coda dei lavori aveva già (`ABANDONED_LAST_ATTEMPT_MS`).      |
| Token  | 5.000.000 per run                                                                        | Prima nessun limite. Proposta mia: circa 50 chiamate con 100.000 token di contesto.             |

**5. Email con allegato da una pratica** (`29990122070000_koala_practice_emails`).

- In una run che lavora per una pratica, un'email con allegato è un esito importante. Uno strumento che invia, risponde o inoltra posta, con allegati o file, chiede la scheda ogni volta, anche in «Mai chiedere», senza «Consenti sempre» e senza il revisore (`run-tool-gate.ts`).
- Il database la lascia partire solo con l'approvazione con nome di quella richiesta.
- Una volta inviata, diventa un esito della pratica (`practice_email`) e una riga `email.delivered` nel registro, senza indirizzo né testo.

## Terzo giro: ritocchi di chi guida (19/11)

Commit, in ordine: `49d94a962` (unione), poi i due dei ritocchi.

**Unione di `origin/matteoeusebi/koala-manager-fork` a `959bde116`** (custode della memoria). Conflitti solo dove tutte e due le parti aggiungevano: esportazioni, contratto, router, tabelle di `koala-text.ts` e i 16 cataloghi. Tenuto tutto da entrambe le parti, voci obsolete comprese.

**1. Niente nomi tecnici nel testo visibile.**

- Le richieste dicono l'azione in italiano: «Lia vuole inviare un'email», «Tobia vuole modificare una procedura».
- La frase viene dal gruppo dello strumento (`useKoalaActionPhrase`): posta, procedure, messaggi, calendario, pagamenti, istruzioni, programmazione, memoria, cancellazioni, immagini, video, file, pagine web, computer.
- Uno strumento che non rientra in nessun gruppo dice «vuole fare qualcosa che chiede il tuo permesso».
- Il nome tecnico resta solo in «Dettagli», chiuso, sia nelle richieste sia nel registro. Il canale nel registro è scritto per esteso («su WhatsApp», «per email»).

**2. Codice breve** (`29990122080000_koala_pending_codes`).

- Sei caratteri senza 0, O, 1, I e L, per esempio `4KX9P2`.
- È unico fra le richieste in attesa dello spazio: lo garantisce un indice unico parziale, e il database estrae di nuovo se esce un doppione.
- Vale solo finché la richiesta aspetta. Quando è risposta, scaduta o revocata il codice si libera.
- La scheda verso la chat esterna e la schermata dicono «sì 4KX9P2» / «no 4KX9P2».
- Il codice lungo `kp_…` resta dentro: app, database e scheda (`koalaPendingId`). In arrivo vale ancora, ma nessun testo lo mostra.
- In arrivo il codice breve si cerca nello spazio del canale, fra le richieste in attesa fatte alla persona verificata. Maiuscole e minuscole valgono uguale.
- Prove: `koala-approvals.postgres.test.ts` (codici diversi, doppione rifiutato, risposta in minuscolo, codice finito con la risposta), `koala-approval-replies.postgres.test.ts` (WhatsApp ed email col codice breve), `koala-approval-replies.test.ts`.

**3. Dove si apre «Approvazioni».**

- Nel menu laterale, voce «Approvazioni» con lo scudo, subito sotto «Pratiche» e sopra la ricerca. Il numero a destra conta le richieste in attesa e si aggiorna ogni minuto.
- Dal telefono: si apre il menu e si tocca «Approvazioni», un tocco. Sul telefono il menu è la stessa colonna aperta a tutta pagina, quindi la voce e il numero ci sono.
- Non sta nella campanella né nelle impostazioni. L'indirizzo è `/app/approvals`.
- Prova: `apps/web/src/pages/collaboration/KoalaCollaboration.test.tsx` (vista telefono: voce con il numero, un tocco chiude il menu e apre la pagina).

## Migrazioni

| Migrazione                                | Che cosa fa                                                                                                                           | Righe esistenti                                                                                     |
| ----------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------- |
| `29990122000000_koala_approvals`          | Identificativi in sospeso e approvazioni con nome. Trigger su `external_effects`.                                                     | Nessuna toccata. Le azioni approvate prima partono come prima.                                      |
| `29990122010000_koala_procedure_versions` | Versioni delle procedure. Trigger su `agent_skills`.                                                                                  | Nessuna toccata. La versione di partenza si scrive alla prima modifica.                             |
| `29990122020000_koala_lessons`            | Lezioni. Trigger su `koala_memory_derivations` per la revoca.                                                                         | Nessuna toccata.                                                                                    |
| `29990122030000_koala_work_loops`         | Cicli e giri. Colonna nuova `koala_model_decisions."loopId"`.                                                                         | Nessuna riscritta. La colonna è facoltativa, senza valore predefinito, vuota sulle righe esistenti. |
| `29990122040000_koala_outcomes_events`    | Approvazione dei fatti, esiti, domande raccolte, registro. Trigger su `runs` per i soli cambi di stato e su `koala_memory_facts`.     | Nessuna toccata.                                                                                    |
| `29990122050000_koala_installed_rules`    | Procedure di oggi «approvate all'installazione»; righe del registro per procedure e controlli; agenti che propongono.                 | Nessuna toccata. LEGGE procedure e controlli di oggi e SCRIVE righe nuove: versioni 1 ed eventi.    |
| `29990122060000_koala_turn_loops`         | Turni in chat come cicli con obiettivo e budget. Colonna `"flatExit"` su `koala_work_loops`, trigger su `runs` per la run completata. | Nessuna toccata.                                                                                    |
| `29990122070000_koala_practice_emails`    | Email con allegato da una pratica come esito importante. Trigger su `external_effects`.                                               | Nessuna toccata.                                                                                    |
| `29990122080000_koala_pending_codes`      | Codice breve delle richieste in attesa (terzo giro). Colonna `"shortCode"` e indice unico parziale su `koala_pending_approvals`.      | Nessuna toccata. La tabella è nuova della fase 5; la colonna è facoltativa.                         |

Il totale passa da 415 a 424 con la fase 5, e a 425 con il custode della memoria del fork (`29990123000000_koala_memory_keeper`, arrivato con l'unione di `959bde116`). Nessuna migrazione cancella righe. Nella cartella dell'incarico c'è `anteprima.sql`, in sola lettura: dà solo conteggi, prima e dopo, di ciò che si comporta in modo nuovo. Dice anche quante versioni 1 «approvate all'installazione» scriverà la migrazione `29990122050000`. Le migrazioni le lancia chi guida.

Prova `packages/db/src/koala-collaboration-upgrade.postgres.test.ts`:

- parte dalla storia esatta di `cb66d23cd`, uguale a quella di `9679f8fe3`: 415 migrazioni, con nomi e byte dell'SQL fissati;
- mette dati inventati e applica le migrazioni successive due volte: arrivano le nove della fase 5, una volta;
- la procedura di oggi resta identica, l'agente la legge come prima e la sua versione 1 è «approvata all'installazione»; il controllo resta attivo, e il registro lo dice per entrambi;
- le righe esistenti restano identiche, la colonna nuova è vuota e le tabelle nuove partono vuote;
- politiche, tabelle e trigger sono uguali a quelli di un'installazione nuova, e la copertura delle barriere passa;
- l'azione approvata prima parte ancora, una volta;
- la modifica del titolare dopo l'aggiornamento è la versione 2, approvata da sé.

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

**Secondo giro** (dopo le indicazioni di chi guida), cartella `giro2/`:

- `verifica.sh`, commit `0e4ad197b`: install, check, lint e i sei controlli dell'installatore 0. In Vitest, normale e mescolato (seme 20261120), 36 rossi su 34652, solo `backup-scripts` (35) e `compose-installer-smoke` (1). Nell'aggiornatore solo `apt-security`. Sono tutti e soli i rossi attesi.
- `verifica-db.sh`, primo tentativo (`giro2/prove-db-1/`, `152a0edf1`): due rossi, corretti in `4f740e6a8`.
  - `koala-creation.postgres.test.ts`: il koala colorato del fork (`65c6852fc`) ha tolto il divieto del pelo medio col verde, ma questa prova aspettava ancora il pelo chiaro. Ora aspetta il pelo scelto.
  - `koala-outcomes.postgres.test.ts`: il registro esce ora dal più recente, e la prova prendeva la prima riga.
- `verifica-db.sh`, secondo tentativo (`giro2/prove-db/`, `4f740e6a8`): tutto verde.
  - db-migrate 0, migrate-again 0;
  - `postgres-tutte` 0: 267 file in 23 gruppi, 2473 casi superati, 1 saltato di proposito;
  - `postgres-db` 0: 290 superati, 1 saltato;
  - `postgres-app` 0: 741 superati.

## Decisioni prese

- **Procedure** (di chi guida, 19/11). Le procedure di oggi restano attive, «approvate all'installazione». Una modifica del titolare o di un amministratore è approvata da sé. Chi non ha il ruolo, un agente o un contenuto esterno propone. Vale anche per le skill personali di una persona dello spazio.
- **Turni in chat** (di chi guida, 19/11). Solo uscite di obiettivo e di budget, con i valori della tabella del secondo giro.
- **«Consenti sempre questo strumento».** Resta com'era. L'approvazione con nome copre l'azione di quel momento, e la regola salvata resta una regola. Le consegne ai clienti, i fatti confermati, le procedure e le lezioni non passano da quella regola.
- **Manutenzione.** Le scritture fatte dal login del proprietario del database (migrazioni, manutenzione, dati di prova) e dal contesto di sistema dell'applicazione sono esenti dai controlli nuovi, come per le altre barriere del fork. Nessun percorso del prodotto approva un'azione come sistema: la scadenza di una scheda la nega.
- **`verifica-db.sh`.** L'ho lanciato da una copia (`memoria-fase-5/verifica-db-copia.sh`), come nella fase 3. La cartella Docker è la mia, non `~/.koala-manager/`, e l'immagine è `postgres:18`. Nome e porte del contenitore sono miei (`koala-fase5-prova-db`, 55481-55483), per non incrociare altre verifiche sullo stesso computer. Anche `verifica.sh` gira da una copia con la sola cartella Docker cambiata.

## Cose che restano

- **Esame delle lezioni in produzione.** Serve un insieme vero di domande tenute da parte: le circa 50 domande di Jack. Finché non c'è, una lezione per tutti resta proposta con il motivo «Esame non disponibile», che la schermata mostra.
- **Budget dei turni.** I valori predefiniti sono nel codice (`koalaTurnBudget`). Solo i passi si regolano già, con `MAX_TOOL_CALLS_PER_TURN`. Rendere regolabili anche tempo e token è una scelta di chi guida, perché va aggiunta ai file di installazione.
- **Canali.** WhatsApp, Telegram, Slack, SMS ed email sono collegati. Le altre chat esterne ricevono il codice breve nella scheda, ma la loro risposta passa solo se arriva nella conversazione 1:1 verificata.
- **Conservazione.** Nessuna cancellazione automatica. Le righe nuove restano finché owner e Jack non decidono una regola di durata.
