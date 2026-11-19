# Mappa della memoria e custode della memoria — 19/11/2026

Ramo `matteoeusebi/koala-custode-memoria-20261119`, creato dal fork a `9679f8fe3` (la versione installata nella copia owner il 19/11). Tutte le prove usano fogli inventati. Nessun dato vero è stato letto: né `~/.koala-manager/` né la copia owner.

## Blocco A. La mappa ignorava i collegamenti `[[cartella/foglio]]`

**Causa.** Il server riempie `MemorySheet.links` in `apps/api/src/memory-files.ts`, con il lettore `parseMemorySheet` di `packages/core/src/memory-sheet.ts`. Il lettore prendeva solo i collegamenti Markdown, cioè `[testo](cartella/foglio.md)` e `[testo][rif]`. Gli agenti scrivono `[[koalamanager/progetto-koala-manager]]`: per il lettore era testo semplice. Per questo nella mappa restavano solo i collegamenti del README.

**Correzione.** Lo stesso lettore ora prende anche i collegamenti fra doppie parentesi quadre:

| Forma                             | Esempio                                   |
| --------------------------------- | ----------------------------------------- |
| `[[percorso]]`                    | `[[koalamanager/progetto-koala-manager]]` |
| `[[percorso.md]]`                 | `[[legale/limiti-e-cautele.md]]`          |
| `[[percorso\|etichetta]]`         | `[[legale/fonti\|le fonti]]`              |
| `[[percorso#sezione]]`            | `[[amministrazione/fatture#oggi]]`        |
| `[[percorso#sezione\|etichetta]]` | `[[README.md#indice\|indice]]`            |

- `.md` è facoltativo.
- Il percorso si cerca prima dalla radice della memoria, poi dalla cartella del foglio. Esempio: `[[lezioni]]` scritto in `koalamanager/diario.md` trova `lezioni.md` se esiste, altrimenti `koalamanager/lezioni.md`. Gli agenti scrivono il percorso intero dalla radice, quindi in pratica vince la radice.
- Un collegamento a un foglio che non esiste resta fuori dalla mappa, come prima. Il lettore lo riporta a parte come «rotto» (`resolveMemoryReferences(...).broken`); oggi l'interfaccia non mostra un conteggio dei rotti, e la mappa non cambia. Il custode del blocco B usa questo elenco.
- Restano esclusi, come per i collegamenti Markdown:
  - il codice, sia in linea sia a blocchi;
  - gli indirizzi esterni (`[[https://…]]`);
  - le uscite dalla radice (`[[../../x]]`);
  - i rimandi al foglio stesso, anche `[[#sezione]]`;
  - gli allegati (`[[foto.png]]`, `![[contratto.pdf]]`).
- I collegamenti Markdown si leggono come prima: dalla cartella del foglio.

**Chi usa il lettore.** Un solo lettore per tutti:

- la mappa (`layoutMemoryGraph` in `memory-graph.ts`) disegna gli archi da `sheet.links`;
- il pannello «Fogli collegati» (`memoryNeighbors`) usa gli stessi `sheet.links`, nei due versi;
- la ricerca dei fogli (`memorySheets.list` con `query`) passa dalla stessa lettura del server, quindi i fogli trovati hanno gli stessi collegamenti.

Il testo del foglio aperto mostra ancora `[[…]]` come testo, senza renderlo cliccabile: è un'altra funzione e non fa parte di questo blocco.

**Istruzioni agli agenti.** Koala non indica agli agenti nessuna forma dei collegamenti. Nel codice non c'è un testo per gli agenti che parli di collegamenti fra fogli. Le descrizioni degli strumenti della memoria dello spazio arrivano dal server della memoria configurato con `KOALA_SPACE_MEMORY_MCP_URL`, che è fuori da questo repository; da lì viene la forma `[[…]]` che gli agenti usano. Il lettore ora accetta questa forma e quella Markdown, quindi non c'è niente da allineare.

**Prove.**

- `packages/core/src/memory-sheet.test.ts`, due casi nuovi. Il primo usa fogli inventati con tutte le forme, rotti, codice, allegati, indirizzi esterni e rimandi a sé. Il secondo controlla che vinca la radice quando il percorso esiste in tutti e due i posti, e che si passi alla cartella quando alla radice manca.
- `apps/api/src/memory-files.test.ts`, un caso nuovo su una cartella vera di fogli inventati: lettura, elenco per la mappa e il pannello, e ricerca danno gli stessi collegamenti. Il README con un collegamento Markdown resta com'era.
- Le prove già presenti della memoria (core, server, pagina web) restano verdi.

| File                                     | Che cosa cambia                                                                       |
| ---------------------------------------- | ------------------------------------------------------------------------------------- |
| `packages/core/src/memory-sheet.ts`      | Lettura di `[[…]]`, candidati radice/cartella, `resolveMemoryReferences` con i rotti. |
| `apps/api/src/memory-files.ts`           | Il server risolve i collegamenti con i fogli esistenti attraverso lo stesso lettore.  |
| `packages/core/src/memory-sheet.test.ts` | Prove di regressione.                                                                 |
| `apps/api/src/memory-files.test.ts`      | Prova sul server con fogli inventati.                                                 |

Blocco A installato da chi guida a `da64815b6` dopo `verifica.sh` (esiti in `/Users/matteolavoro/orca/artifacts/koala-manager/custode-memoria/prove-blocco-a/`).

## Blocco B. Il custode della memoria

Disegno deciso con l'owner il 17/11. Decisioni di chi guida del 19/11:

- canale delle domande: una tabella nuova di richieste di revisione, mostrata nella sezione «Da rivedere» della pagina Memoria;
- il custode gira nell'API, perché solo l'API ha la cartella dei fogli;
- usa l'identità di chi lo accende;
- sceglie il modello più economico;
- ha un budget e tre uscite;
- un doppione si segna superato;
- la forma giusta dei collegamenti è `[[percorso]]`;
- in più: `[[…]]` cliccabili nel testo del foglio, un contatore visibile anche a pagina chiusa, il registro leggibile da proprietario e amministratori.

### Che cosa fa

**Quando gira.**

- Il giro orario dell'API già esistente (`startHourlySweep`) controlla l'ora di Roma.
- Dopo le 03:00 ogni spazio con il custode acceso ha il suo giro del giorno: di notte i fogli cambiati dall'ultimo giro finito, la domenica tutti.
- Il giro si prenota nel database: una riga per spazio, tipo e giorno. Una seconda istanza dell'API, o un riavvio, trova la riga presa e non lo ripete.

**Chi è.**

- Lavora come la persona che l'ha acceso (proprietario o amministratore), con l'ambito delle pratiche vuoto: il database non gli mostra nessuna pratica, nessun cliente, nessuna fonte.
- Se quella persona non è più proprietario o amministratore, il giro si ferma con stato «fermato» e non tocca nulla.
- Lo spazio senza memoria di fogli (`KOALA_MEMORY_DIR` e `KOALA_MEMORY_SPACE_ID` indicano un solo spazio) finisce subito, senza leggere nulla.

**Che cosa legge per ogni foglio.**

- I fogli collegati nei due versi: quelli a cui rimanda e quelli che rimandano a lui, al massimo 6.
- Al massimo 3 fogli sullo stesso argomento, con la ricerca per parole della fase 3 (riduttore italiano e BM25 di `packages/core/src/koala-search/`). La domanda è fatta di titolo, descrizione, intestazioni e cartella.
- Un indice di tutta la memoria dello spazio: percorso, titolo e descrizione di ogni foglio, al massimo 6.000 caratteri.

**Che cosa sistema da solo.** Solo ciò che è certo, e mai cancellando:

- un collegamento `[[…]]` nella forma sbagliata diventa `[[percorso-dalla-radice]]` senza `.md`, tenendo sezione ed etichetta. Sono forme sbagliate: con `.md`, relativo alla cartella, con spazi, con maiuscole diverse da quelle del file;
- un collegamento a un foglio spostato si corregge solo se esiste un solo foglio con quel nome. Con due candidati non sceglie, e il collegamento resta rotto nel registro;
- a un foglio senza intestazione aggiunge `# Titolo`, preso dal nome del file, dopo le righe «Detto da» e «Quando»;
- un doppione identico non si cancella: in cima al foglio più recente va la riga «Superato il AAAA-MM-GG: doppione identico di [[originale]].», e il testo resta tutto. L'originale è il foglio più vecchio.

I collegamenti Markdown `[testo](x.md)` non si toccano. Ogni scrittura passa dalla stessa scrittura atomica dei fogli, con la revisione letta: se nel frattempo qualcuno ha salvato, la correzione si rifà al giro successivo dalla sua versione.

**Che cosa chiede a una persona.** Ogni domanda è una richiesta di revisione con le due fonti: percorso, revisione e brano esatto di ciascun foglio. I tipi sono quattro:

- due fogli che si contraddicono;
- un'affermazione forse scaduta, quando la sua data o scadenza è passata;
- un foglio orfano, senza collegamenti in entrata né in uscita, da collegare o archiviare (il README e gli indici alla radice non contano);
- una regola proposta per un agente.

Il modello indica solo i brani. Il codice controlla che ogni brano sia davvero, parola per parola, nel foglio indicato e fra quelli dati al modello. Un brano inventato o di un altro foglio fa cadere la domanda. Una domanda uguale ancora aperta non si ripete. Le risposte del modello non cambiano mai un foglio.

**Agente che ha sbagliato.**

- Le ricevute della memoria dicono quale agente ha scritto per ultimo un foglio.
- Se lo stesso agente ripete lo stesso errore meccanico (2 volte in questo giro o nei giri degli ultimi 30 giorni), il custode propone una regola per lui, come richiesta «Regola proposta».
- La regola arriva all'agente solo quando una persona preme «Conferma»: allora passa da «Correggi e ricorda» (`koalaChecks.create`) con i permessi di quella persona.

**Tre uscite.** Le decide il codice, mai il modello (`koalaKeeperLoop`):

- obiettivo raggiunto: nulla da rivedere e nessuna correzione in sospeso;
- budget finito: 40 chiamate al modello di notte, 200 la domenica, 6 giri, 30 minuti. Il limite delle chiamate lo applica il mittente prima di spedire (`KoalaKeeperBudget`);
- due giri di fila senza miglioramento.

**Modello.**

- È il più economico fra quelli che Koala Gateway ammette (`koalaAllowedModels`) e che la persona ha collegato, per prezzo a token del catalogo incorporato; un modello locale costa zero.
- Ogni chiamata è un turno di un motore Pi costruito con il Gateway, senza strumenti né registrazione della conversazione, con lo scopo «custode della memoria».
- Il Gateway registra la decisione prima di spedire; se rifiuta, non parte nulla.
- Senza modello il custode fa solo il meccanico e lo scrive nel registro.

**Registro.** Ogni giro scrive in `koala_memory_keeper_runs`:

- tipo e giorno, stato, uscita, giri, chiamate e modello usato;
- i fogli guardati, le correzioni fatte con il foglio e la destinazione, le domande fatte, i collegamenti rotti lasciati;
- gli identificativi delle righe del Gateway (`koala_model_decisions`) delle sue chiamate.

Il registro contiene solo percorsi, tipi e conteggi, mai il testo dei fogli. Lo leggono soltanto proprietario e amministratori, e lo scrive soltanto il servizio. Le righe di eventi della fase 5 non ci sono su questa base: il registro usa quelle del Gateway della fase 1.

**Schermate.**

- **Impostazioni dello spazio:** sezione «Custode della memoria» con l'interruttore «Custodisci la memoria ogni notte» e il registro dell'ultimo giro. Si vede solo da proprietario e amministratori, solo nello spazio che ha la memoria dei fogli. Parte spento.
- **Pagina Memoria:** sezione «Da rivedere» con le domande, i brani e i fogli da aprire, e i pulsanti «Fatto» e «Lascia così», più «Conferma» per una regola proposta.
- **Menu laterale:** accanto a «Memoria», un contatore delle domande aperte, aggiornato ogni 5 minuti e subito dopo una risposta.
- **Visore del foglio:** un `[[percorso]]` verso un foglio che esiste ora si apre come gli altri collegamenti; quello rotto resta scritto com'è.

### Sicurezza per riga

| Tabella                        | Lettura                                                            | Scrittura                                                                                                                                               |
| ------------------------------ | ------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `koala_memory_keeper_settings` | Persone dell'azienda (non ospiti né consulenti).                   | Solo proprietario e amministratori, per richiesta propria (`koala_practice_person_request`).                                                            |
| `koala_memory_keeper_runs`     | Solo proprietario e amministratori.                                | Solo il servizio (politiche restrittive come `koala_model_decisions`). Nessuno cancella.                                                                |
| `koala_memory_keeper_requests` | Persone dell'azienda; barriera degli agenti sulle regole proposte. | Le apre il custode come chi l'ha acceso; le chiude una persona per richiesta propria, una volta sola (trigger). Nessuno cancella, nemmeno chi risponde. |

Domande, brani, situazioni e regole proposte si cifrano con la chiave dello spazio quando la cifratura dei contenuti è accesa (`koalaText`). Le tre tabelle sono in `ROW_SECURITY_MODELS`.

### File

| File                                                                                          | Che cosa fa                                                                                              |
| --------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------- |
| `packages/core/src/koala-memory-keeper/mechanical.ts`                                         | Correzioni meccaniche, doppioni, orfani.                                                                 |
| `packages/core/src/koala-memory-keeper/context.ts`                                            | Collegati nei due versi, stesso argomento, indice.                                                       |
| `packages/core/src/koala-memory-keeper/review.ts`                                             | Istruzioni al modello, controllo dei brani, chiave delle domande.                                        |
| `packages/core/src/koala-memory-keeper/loop.ts`                                               | Tre uscite, budget, testi delle regole proposte.                                                         |
| `packages/core/src/memory-sheet.ts`                                                           | Posizioni dei `[[…]]` nel testo, `[[…]]` cliccabili, lettura dell'intestazione condivisa con il custode. |
| `packages/db/prisma/migrations/29990123000000_koala_memory_keeper/`                           | Tre tabelle, politiche, trigger, barriera degli agenti.                                                  |
| `packages/db/src/koala-memory-keeper.ts`                                                      | Interruttore, prenotazione e registro dei giri, richieste.                                               |
| `packages/adapters/src/koala-memory-keeper-model.ts`                                          | Modello più economico ammesso e chiamata attraverso il motore con il Gateway.                            |
| `apps/api/src/koala-memory-keeper.ts`                                                         | Il giro: meccanico, orfani, modello, regole, registro; giro orario.                                      |
| `apps/api/src/routes/koala-memory-keeper.ts`, `packages/contracts/src/koala-memory-keeper.ts` | Chiamate `memoryKeeper/status`, `setEnabled`, `summary`, `requests`, `resolve`.                          |
| `apps/api/src/memory-files.ts`                                                                | `documents()`: tutti i fogli con il testo, uno alla volta.                                               |
| `apps/web/src/pages/memory/koala-memory-review*.tsx`, `memory.css`, `MemoryPage.tsx`          | «Da rivedere», contatore, `[[…]]` cliccabili.                                                            |
| `apps/web/src/pages/settings/koala-memory-keeper-settings.tsx`                                | Interruttore e registro dell'ultimo giro.                                                                |

File dell'originale toccati con un aggancio piccolo:

- `apps/api/src/app.ts`: avvio e arresto del giro;
- `apps/api/src/router.ts`: rotte;
- `apps/web/src/pages/Shell.tsx` e `apps/web/src/pages/shell/sidebar/shell-sidebar.tsx`: contatore;
- `apps/web/src/pages/settings/SpaceSettingsPanel.tsx` e la sua prova: sezione nuova, simulata nella prova come le altre;
- `packages/testkit/src/product/authorization.test.ts`: le chiamate nuove sono nell'elenco delle chiamate protette.

Gli indici dei pacchetti, `app-contract.ts`, `row-security.ts` e `koala-text.ts` ricevono una riga ciascuno. I cataloghi:

- tutti i 16 hanno le 32 voci nuove;
- quelle della pagina Memoria sono tradotte in tutte le lingue, perché la prova dei cataloghi della memoria lo chiede;
- quelle delle impostazioni sono tradotte in italiano; nelle altre lingue restano senza traduzione e lo schermo ripiega sull'inglese.

L'inventario `destinatari-dei-dati.md` ha una riga nuova per il modello del custode.

**Migrazione.** `29990123000000_koala_memory_keeper` aggiunge tre tabelle, un trigger e le politiche, e chiama `koala_refresh_barriers` sulla sola tabella delle richieste. Non tocca righe esistenti e non ne cancella. È reversibile togliendo le tre tabelle e la funzione del trigger. Le prove di aggiornamento già presenti (barriere, memoria, ricerca, riunioni) la applicano sopra le storie vecchie e confrontano il catalogo con un'installazione nuova: verdi.

### Prove

Su PostgreSQL 18 con il login ristretto e fogli inventati di due aziende inventate: `apps/api/src/koala-memory-keeper.postgres.test.ts`, 7 casi. Il modello è un server finto su loopback dietro il motore vero e il Gateway vero.

1. Accensione: un membro e un ospite sono rifiutati, con il messaggio in italiano; il proprietario accende; il membro non vede il registro.
2. Correzione meccanica:
   - collegamenti con `.md` e con spazi riscritti;
   - collegamento a un foglio spostato seguito;
   - collegamento rotto lasciato com'è e contato;
   - codice non toccato;
   - titolo aggiunto;
   - doppione segnato superato con la data;
   - stessi fogli prima e dopo, nessuno cancellato o aggiunto;
   - l'agente che ha ripetuto l'errore riceve una regola proposta, che arriva a «Correggi e ricorda» solo dopo «Conferma» di una persona;
   - il secondo giro non trova più nulla.
3. Contraddizione: richiesta con le due fonti e i brani esatti; il brano inventato dal modello è scartato; i due fogli restano identici byte per byte, anche dopo la risposta «Lascia così». Ogni chiamata al modello ha la sua riga «completata» nel Gateway con lo scopo del custode, e il registro del giro ne porta gli identificativi.
4. Foglio orfano: segnalato, testo invariato, contatore delle domande aperte maggiore di zero.
5. Isolamento:
   - il giro della seconda azienda non legge nulla, non chiama il modello e non tocca i fogli della prima;
   - la seconda azienda non vede richieste, registro e interruttore della prima, né dalle chiamate né dal database;
   - ospiti e consulenti della prima non vedono richieste;
   - nessun testo di una pratica arriva al modello;
   - nemmeno il proprietario può cancellare una richiesta.
6. Tre uscite:
   - budget di 1 chiamata: esce «budget» con una sola richiesta al modello;
   - Gateway che rifiuta il modello: nessuna richiesta spedita, righe «rifiutate», uscita «due giri senza miglioramento» al secondo giro;
   - giro completo: «obiettivo raggiunto»;
   - lo stesso giorno non si ripete.
7. Ruolo perso: chi ha acceso il custode non è più amministratore, il giro si ferma e i fogli restano uguali.

Prove unitarie:

- `packages/core/src/koala-memory-keeper/koala-memory-keeper.test.ts`, 11 casi: forme sbagliate, nomi doppi, tabelle con `\|`, titolo dopo la provenienza, doppioni con CRLF, orfani, contesto, brani verificati, tre uscite, budget;
- `packages/core/src/memory-sheet.test.ts`: `[[…]]` cliccabili e lettura del titolo;
- `apps/web/src/pages/memory/koala-memory-review.test.tsx`, 3 casi;
- `apps/web/src/pages/settings/koala-memory-keeper-settings.test.tsx`, 2 casi.

La guardia statica dei punti di invio ai modelli (`koala-model-senders.test.ts`) resta verde: il custode non ha un punto di invio suo.

Altre prove su PostgreSQL, verdi (66 casi): copertura della sicurezza per riga, chiamate protette, le quattro prove di aggiornamento, isolamento fra aziende.

### Che cosa resta

- Le correzioni del custode non lasciano una ricevuta della memoria: la storia del foglio non le mostra, il registro sì. Aggiungerla vuol dire decidere che nome di autore mostrare.
- I collegamenti Markdown rotti si contano ma non si correggono.
- «Affermazione scaduta» la trova solo il modello, guardando le date: senza modello non si cerca.
- Il prezzo per scegliere il modello è quello di listino del catalogo, anche per un abbonamento.
- Il custode gira solo nello spazio della memoria dei fogli configurata, uno per installazione.
- Nella copia owner il custode resta spento: lo accende chi guida, dopo l'installazione, da Impostazioni dello spazio.
