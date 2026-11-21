# Revisione della chat del Coordinatore sito web (21/11/2026)

Incarico `task_b7af02a3494e`. Base: ramo unico `matteoeusebi/koala-server-prova-20261120` a `376e67fc2`, poi unita la sua testa `6938705e3` (team di agenti). Ramo: `matteoeusebi/koala-revisione-coordinatore-20261121`.

La chat esaminata è quella dell'owner con Coordinatore sito web (thread `d1c492ed-961f-43c9-adf0-9cac0e8bbdea`), con Designer sito web aggiunto alle 08:04 UTC. L'owner ha dato il permesso di leggerne messaggi ed eventi. Li ho decifrati nel contenitore api con il codice del progetto, solo per la diagnosi: qui ci sono solo ore, nomi di strumenti ed errori, nessun testo intero. Gli estratti sul Mac sono stati cancellati.

Durante il lavoro la regia ha aggiunto due punti dal caso dell'owner `d991b41d`: A (richieste che restano in Approvazioni) e B (tre scelte su ogni scheda di conferma).

## In breve

- Tutti i 9 punti e i due aggiunti hanno una correzione, tranne il 9, che è una diagnosi con una proposta.
- Ogni correzione ha una prova scritta prima, rossa sul codice di prima e verde dopo.
- Prove dal vivo sul server di prova, con il modello finto, nello spazio «Prove tecniche» (solo persone e agenti inventati), tutte verdi:
  - due agenti nella stessa chat leggono lo stesso file;
  - `remember` con la memoria piena;
  - «@Johnny» scritto da un agente;
  - la scheda con tre scelte e «Sempre per questo tipo di azione»;
  - un ciclo con variabile nella shell.
- Installazioni sul server dal ramo unico, tutte con uscita 0, annunciate prima e dopo:
  - `6938705e3 → 0eca22703`, 154 s;
  - `0eca22703 → 72ec1be9a`, 148 s;
  - `08ee915c2 → aabdd15c2`, 143 s: le ultime correzioni (`c0553b904`, `09a68cdf5`) unite sopra la testa del ramo unico, che intanto era andato avanti con il lavoro di chat-team.
- Dopo l'installazione Johnny ha scritto il riassunto nella chat del Coordinatore (messaggio `cmwqhjrm587kyab3yxte6d78u`, agente svegliato).

## I 9 punti e i due aggiunti

| Punto                                | Causa                                                                                                                                                                                                                                                                                                                                                       | Correzione                                                                                                                                                                                                                                              | Commit                                | Prova (rossa, poi verde)                                     | Dal vivo                      |
| ------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------- | ------------------------------------------------------------ | ----------------------------- |
| 1. File fra agenti della stessa chat | Ogni agente ha il suo computer. Il Designer lavorava su un computer nuovo, senza i file del Coordinatore. Nella chat privata `shared/` degli strumenti è dentro la cartella della chat, la shell del Coordinatore scriveva invece nella `shared/` del computer di squadra. `list_files` su una cartella che non c'è dava «sandbox file listing failed: 404» | Cartella `shared/` comune agli agenti della chat, copiata a ognuno quando inizia a usare il computer nel turno e ripresa alla fine del turno; allegati recenti della chat a tutti gli agenti; elenco vuoto invece del 404; il contesto dei file lo dice | `63982c2f8`, `0eca22703`              | `koala-chat-files.test.ts`, `koala-use-shell-folder.test.ts` | verde                         |
| 2. Allegato che l'owner non vede     | L'app chiede un file della chat a nome dell'agente della chat. Il server cercava solo i file del Coordinatore, quindi l'anteprima e lo ZIP del Designer (08:08) non si aprivano. Lo ZIP del Coordinatore delle 08:11 era suo e si apriva                                                                                                                    | Un file allegato nella chat da un altro agente della chat si apre, letto a nome di chi l'ha allegato; un file che non viene dalla chat resta rifiutato                                                                                                  | `0bd63338d`                           | `koala-chat-artifact.test.ts`                                | con il punto 1                |
| 3. Memoria piena                     | 4 KB pieni in una mattina. Un `old_text` con spazi o virgolette diversi falliva                                                                                                                                                                                                                                                                             | Memoria da 16 KB. Oltre il limite il fatto si salva e l'agente unisce le voci da solo; oltre 20 KB le voci più vecchie vanno in `MEMORY-archivio.md`. `old_text` più tollerante                                                                         | `9b8c21978`                           | `koala-memory-room.test.ts`                                  | verde                         |
| 4. Conferme inutili                  | File e pagine web dei turni di prima rendevano «contaminato» ogni turno nuovo, quindi `remember` e `call_johnny` chiedevano un sì                                                                                                                                                                                                                           | Contano solo i contenuti esterni di questo turno; le altre regole restano                                                                                                                                                                               | `9ce832488`                           | `koala-revisione-conferme-gate.test.ts`                      | verde (nessuna scheda)        |
| 5. Schede in inglese                 | Il server scrive i titoli in inglese; il web li mostrava così                                                                                                                                                                                                                                                                                               | Web e app traducono i titoli, anche quelli già in chat: «Controlla prima: Leggere una pagina dal web · sintra.ai», computer, spazio, gruppo, modello, istruzioni, pagine, pagamenti, accessi. I pulsanti erano già tradotti                             | `1b41c3bdf`                           | `koala-approval-card-title.test.ts`                          | titoli verificati nelle prove |
| 6. @Johnny dagli agenti              | Non c'era                                                                                                                                                                                                                                                                                                                                                   | Una riga della risposta che comincia con «@Johnny» vale come `call_johnny`, con gli stessi limiti; il contesto di sistema lo dice                                                                                                                       | `4c7945546`                           | `koala-johnny-agent-mention.test.ts`                         | verde                         |
| 7. Onestà sullo stato                | La regola mancava                                                                                                                                                                                                                                                                                                                                           | Nel contesto di sistema, nel punto che Koala ha già: prima di dire «in corso» o «fatto» si controlla, e se non è partito lo si dice                                                                                                                     | `575939017`                           | `koala-requests-status.test.ts`                              | —                             |
| 8. Guardia della shell               | Variabili dei cicli «non risolte»; `--user-data-dir` vietato anche per un profilo nuovo in `/tmp`                                                                                                                                                                                                                                                           | I cicli su parole o glob semplici passano, con i valori controllati; un profilo nuovo in `/tmp` passa; il profilo del desktop resta protetto                                                                                                            | `35b478464`                           | `koala-guard-loops.test.ts`                                  | verde                         |
| 9. Browser del computer              | Memoria del computer finita: vedi sotto                                                                                                                                                                                                                                                                                                                     | Proposta, nessun codice                                                                                                                                                                                                                                 | —                                     | —                                                            | diagnosi sul server           |
| A. Approvazioni che restano          | La richiesta di un aiutante del Coordinatore ha la scheda nella chat principale; la risposta dal menu la cercava nella chat dell'aiutante, falliva in silenzio                                                                                                                                                                                              | La risposta cerca la scheda dove è stata pubblicata; una richiesta il cui turno non aspetta più si chiude; l'elenco mostra solo turni che aspettano                                                                                                     | `ec9c4dd7c`                           | `koala-approval-helper-card.test.ts`                         | richiesta appesa pulita       |
| B. Tre scelte sulle schede           | C'erano solo «Consenti una volta» e «Consenti sempre»                                                                                                                                                                                                                                                                                                       | «Solo questa volta», «Sempre per <bersaglio>», «Sempre per questo tipo di azione»; solo la prima per le azioni pericolose, con il motivo                                                                                                                | `e04c921b4`, `72ec1be9a`, `c0553b904` | `koala-approval-card.test.ts`, `koala-approval-kind.test.ts` | verde                         |

## Dettagli

### 1. File fra agenti della stessa chat

Che cosa è successo nella chat:

- **07:31.** Il Coordinatore salva i loghi con la shell in `../../shared/sito-koala/...`, cioè nella cartella `shared/` del suo computer di squadra.
- **07:36.** `list_files` su `shared/sito-koala/ricerca` dà 404. Nella chat privata quel percorso è dentro la cartella della chat, dove la cartella non c'è.
- **08:04.** Il Designer parte su un computer suo, appena creato. Non trova `shared/sito-koala/consegne/01-designer.md` («File not found»). `list_files` sulla radice dà 404 alle 08:05, perché la cartella della chat non esiste ancora. Non c'è neppure la cartella `attachments/`: gli allegati della chat erano più vecchi dei turni recenti che Koala copia.

Correzione (`koala-chat-files.ts`), solo nelle chat private con più agenti (agenti aggiunti, un team aggiunto o la chat di un team):

1. **Inizio del turno.** La prima volta che un agente usa il computer nel turno, Koala gli copia:
   - gli ultimi 30 allegati della chat, di persone e agenti, in `attachments/`;
   - l'ultima versione dei file di `shared/` della chat.
2. **Fine del turno.** Se il turno ha usato il computer, ciò che l'agente ha cambiato in `shared/` diventa la versione della chat.
3. **Modifiche non riconsegnate.** Un file cambiato dall'agente e non ancora riconsegnato non viene mai sovrascritto.
4. **Dove stanno i file.** Sono file della chat: artifact di un turno della chat, segnati `koala:file-della-chat`, in nessun messaggio. Hanno la stessa visibilità e la stessa cancellazione degli allegati e si vedono negli Artifacts della chat. Nessuna tabella nuova, nessuna migrazione.
5. **File non cambiati.** Una piccola nota nella cartella della chat (`.koala-file-della-chat.json`) evita di rileggerli. Per questo il supervisore ora dà anche l'ora di modifica nell'elenco dei file. Il modello non la vede.
6. **Contesto dell'agente.** Il contesto dei file della chat dice che gli altri agenti hanno computer separati, che i file comuni vanno in `shared/` (per la shell `<cartella della chat>/shared/`) e che la `shared/` del computer fuori dalla chat non la vede nessun altro.
7. **404.** `list_files` su una cartella che non c'è dà un elenco vuoto.

Limiti:

- valgono solo le chat private: una chat condivisa con tutti usa la casa comune dell'agente;
- al massimo 100 file e 50 MB per copia;
- un file di un tipo che non si può allegare non viene riconsegnato;
- un file cancellato da un agente non sparisce dagli altri.

Dal vivo (`prova-file.txt`):

1. «Agente Revisione Uno» scrive `shared/consegne/brief-123832.md`.
2. «Agente Revisione Due», aggiunto alla chat dalla «Condivisa», lo legge: «Brief di prova del Coordinatore 123832 (scritto da Agente Revisione Uno)».
3. Due vede la cartella; una cartella che non c'è risponde con un elenco vuoto, senza 404.
4. Due cambia il file.
5. Uno legge «Versione del Designer 123832 (scritto da Agente Revisione Due)».

Esito: VERDE.

### 2. Allegato che l'owner non vede

Le due schede del Designer delle 08:08 (anteprima HTML e ZIP) appartengono all'agente Designer. L'app le chiede indicando l'agente della chat (il Coordinatore) e la chat. `artifacts.get` cercava solo file del Coordinatore e rispondeva «non trovato». Lo ZIP del Coordinatore delle 08:11 si apriva. L'owner alle 08:15 ha scritto «Non vedo l'allegato» dopo che il Coordinatore lo mandava all'«allegato del Designer». Alle 08:16 il Coordinatore ha riallegato l'anteprima come file suo, e l'owner l'ha aperta.

Ora `getChatArtifact` apre un file di un altro agente solo se:

- la chat è già autorizzata;
- il file viene da un turno di questa stessa chat.

Il file si legge a nome dell'agente che l'ha allegato.

### 3. Memoria piena

Che cosa è successo:

- alle 06:26 e alle 07:31 `remember` falliva con «No entry contains old_text»;
- alle 08:12 e alle 09:58 falliva con «Memory is full (4096 bytes)».

Il nuovo limite è **16 KB** (`BOT_MEMORY_MAX_BYTES`):

- sono circa 4.000 token nel contesto di ogni turno;
- bastano per le decisioni di un progetto (circa quattro volte la mattina del Coordinatore);
- stanno nei 32 KB del contesto della memoria anche con le regole dello spazio, che arrivano a 8 KB.

Oltre i 16 KB il fatto si salva comunque. Il risultato chiede all'agente di unire e accorciare le voci da solo, nello stesso turno, senza chiedere alla persona, e gli dà l'elenco delle voci.

Se la memoria arriva oltre 20 KB, Koala sposta le voci più vecchie in `MEMORY-archivio.md` dello stesso agente e della stessa chat. Niente si perde; l'agente le rilegge con `remember read_only`.

`old_text` ora trova la voce anche con spazi, virgolette, maiuscole o la nota «(insegnato da Johnny il …)» diversi, quando la voce è una sola.

Dal vivo: con la memoria oltre i 16 KB, «Matteo ha scelto la palette Salvia…» si salva con `ok` e con la richiesta di unire, senza nessuna scheda di conferma. Le voci più vecchie sono passate nell'archivio. Esito: VERDE.

### 4. Conferme inutili

La chat aveva file e pagine web nei turni di prima. Ogni turno nuovo partiva «contaminato»:

- `remember` andava alla revisione automatica, che nello spazio non c'è, e quindi chiedeva all'owner;
- `call_johnny` chiedeva ogni volta.

Ora, per `remember` (fuori dai turni di Johnny, che hanno già le loro regole) e per `call_johnny`, contano solo i contenuti esterni **di questo turno**:

- un turno non avviato dalla persona;
- una pagina, un'email o un file letti nel turno;
- un messaggio da fuori;
- un tentativo ripreso.

Le altre regole sui contenuti esterni non cambiano.

Il turno in `waiting_input` dalle 08:11 (`cmwq4pva1001207vr604q8k3g`, un `remember` nel turno di Johnny) era già chiuso quando ho iniziato. L'owner ha risposto dall'app alle 09:58:17 e il turno è finito alle 09:58:34.

### 5. Schede di conferma in italiano

Titoli tradotti in italiano, uguali a prima in inglese, e validi anche per le schede già nelle chat:

- «Review before …» diventa «Controlla prima: <azione> · <bersaglio>», con il nome dello strumento in italiano;
- «Run on your computer?» e «Use … on your computer?»;
- creazione di uno spazio o di un gruppo, cambio di gruppo, modello, programmazione, istruzioni, pagina condivisa;
- pagamento, «Pay on/with …», «Sign in to …».

Erano già tradotti: email, cancellazioni, Johnny, istruzioni, file e memoria condivisi e i pulsanti.

In italiano i pulsanti ora dicono «Solo questa volta», «Sempre per <sito>» e «Sempre per questo strumento».

Non toccati:

- il dettaglio grezzo sotto il titolo (`url: …`, `content: …`), lasciato così dai giri precedenti per trasparenza;
- la notifica sul telefono «… needs approval / Review before …», che non è una scheda.

### 6. «@Johnny» dagli agenti

Funziona così:

- a turno finito, una riga della risposta che comincia con «@Johnny» (anche in grassetto, in un elenco o in una citazione) apre un caso come `call_johnny`;
- in chat compare la nota «Johnny ha ricevuto il messaggio: risponde qui.»;
- un «@Johnny» dentro una frase che spiega come si chiama Johnny non chiama nessuno.

I limiti sono quelli di `call_johnny`:

- una chiamata ogni 10 minuti per chat, dal database;
- mai in risposta a Johnny;
- mai dopo un contenuto esterno di questo turno; non c'è una scheda su cui chiedere, quindi in quel caso non si chiama.

Il contesto di sistema lo dice.

Dal vivo:

- il caso `cb05f62b` (di prova, nello spazio «Prove tecniche») si è aperto e in chat è comparsa la nota;
- la seconda risposta con «@Johnny» entro 10 minuti non ha aperto un caso né la nota.

Il caso di prova è stato chiuso alla fine.

### 7. Onestà sullo stato

Alle 07:36 e prima l'agente diceva che la ricerca era «in corso», ma non era mai partita; lo ha ammesso alle 07:42.

La regola è entrata in `KOALA_REQUEST_INSTRUCTION`, il punto del contesto di sistema dove Koala ha già la regola «di' di aver fatto una cosa solo se uno strumento lo conferma». Dice: «Prima di dire che un lavoro è in corso o fatto, controlla: guarda il risultato dello strumento, il file o lo stato del lavoro; se non è partito, dillo con chiarezza e fallo partire o chiedi come procedere.»

### 8. Guardia della shell

- **07:31, «unresolved variable $f».** Era un `for f in <4 file>.png; do identify $f …; done` sui loghi della chat. Ora un ciclo `for NOME in PAROLE` con parole letterali o glob semplici dà alla variabile quelle parole, e la guardia le controlla come ogni altra parola. Restano rifiutati, per esempio:
  - un ciclo su `pkill`;
  - un ciclo su `~/.browser-profiles/*`;
  - le variabili che la guardia non può conoscere (`$(…)`, `read`, `$HOME`).
- **08:08, «browser profile path».** Era uno screenshot con `chromium --headless --user-data-dir=/tmp/koala-design-review-large`. Un profilo nuovo sotto `/tmp` (non `/tmp/rakazo`, senza `..`) ora passa. Il profilo del desktop sta in `~/.browser-profiles` e resta protetto.
- **08:04, «This operation was aborted».** Non viene dalla guardia. Il primo tentativo del turno del Designer è stato interrotto e ripreso 4 secondi dopo, e lo stesso comando è riuscito alle 08:05.

Dal vivo: `for f in uno due; do echo == $f; done` dà «== uno», «== due». Esito: VERDE.

### 9. Browser del computer (diagnosi)

Alle 07:20:17 UTC `browser_navigate` ha dato «CDP call timed out: Page.getFrameTree». Il registro del kernel del server mostra la causa: alle 07:19:22 UTC (08:19 ora del server) il cgroup del computer del Coordinatore era al limite.

- Il limite è `RAKAZO_COMPUTER_MEMORY=1536m` e comprende lo swap.
- Il contatore `failcnt` era a 415.301: il computer è rimasto a lungo al limite.
- Il kernel ha ucciso due processi di Chromium (circa 400 MB ciascuno).
- Nel computer c'erano due Chromium (quello del desktop e quello di `agent-browser`) e circa 12 schede aperte dalle ricerche sui siti.

Lo stesso spiega il comando delle 07:15: un `curl -m 20` è durato 285 secondi. Era il computer di squadra del Coordinatore, con una sola persona.

Proposta, non fatta perché è una scelta di risorse:

- chiudere le schede in sottofondo oltre un numero (per esempio 6) quando lo strumento del browser apre una pagina nuova;
- oppure dare a Chromium `--renderer-process-limit`;
- oppure alzare la memoria del computer di squadra a 2 GB.

Il rischio di memoria del server, con più computer accesi insieme, è già nel rapporto del server.

### 9. Decisione dell'owner e correzione (incarico `task_b200f02099dd`)

L'owner ha scelto la prima e la seconda proposta e ha lasciato la memoria dei computer a 1536m, perché il server ha 8 GB e fino a 8 computer. Commit `89613276a`, installata con avviso, nota e spiegazione (`aabdd15c2 → 89613276a`, 164 s).

1. **Schede in sottofondo.** Quando lo strumento del browser apre una pagina (`browser_navigate`), oltre 6 schede dietro quella davanti si chiudono le più vecchie, cioè quelle fuori vista da più tempo, chiunque le abbia aperte. Restano sempre la scheda davanti e quella del turno. L'agente lo legge nella nota del risultato. Gli altri strumenti delle pagine (lettura, azioni) non chiudono niente. Prova: `test_page_browser.py` (`BackgroundTabsTest`), rossa prima e verde dopo.
2. **Processi di rendering.** Chromium parte con `--renderer-process-limit=4`. Il computer ha 1536 MB, swap compreso. Il browser, i suoi processi di sistema e il desktop prendono circa 450 MB; un renderer di un sito moderno 150-250 MB, quindi ne stanno quattro. L'isolamento dei siti resta acceso: Chromium dà comunque a ogni sito il suo processo, quindi il limite è un tetto alla condivisione, non al numero. Dal vivo i renderer sono stati 7-11; il numero lo tiene basso il limite delle schede. Prova: `computer-spec.test.ts`, rossa prima e verde dopo.
3. **Due Chromium?** No. Nel computer gira un solo Chromium, quello del desktop. agent-browser non avvia un browser suo: è un demone (circa 113 MB) che si collega via CDP al Chromium del desktop. Tutti e due partono già solo quando serve:
   - con un turno di sola shell il computer usa 142 MB, senza Chromium;
   - agent-browser parte alla prima chiamata degli strumenti delle pagine e si ferma dopo 15 minuti senza uso (`AGENT_BROWSER_IDLE_TIMEOUT_MS`), mentre il computer si sospende già dopo 5.

   Non c'è niente da far partire più tardi.

Prova dal vivo: un agente di prova apre 15 pagine, ognuna in una scheda nuova, e il server legge il cgroup del computer ogni 15 secondi. Esiti in `revisione-coordinatore/prova-schede-*.txt`.

| Prova                   | Schede                                                             | Renderer  | Picco della memoria                                    | Eventi «max» (failcnt) | OOM |
| ----------------------- | ------------------------------------------------------------------ | --------- | ------------------------------------------------------ | ---------------------- | --- |
| Prima, immagine vecchia | fino a 21 (11 ripristinate all'avvio con `--restore-last-session`) | fino a 26 | 1518 MB su 1536                                        | 0                      | 0   |
| Dopo, computer nuovo    | 7-9                                                                | 7-11      | 1536 MB                                                | 4                      | 0   |
| Dopo, stesso computer   | 7-9                                                                | 7-11      | 1102 MB                                                | 0                      | 0   |
| Dopo, computer nuovo    | 7-8                                                                | 9-10      | 1379 MB (processi circa 1 GB, il resto cache dei file) | 0                      | 0   |

Nella prima prova dopo la correzione il cgroup ha toccato il limite 4 volte, senza OOM. Il cgroup conta anche la cache dei file, che il kernel libera prima di fermare un processo; nelle due prove dopo, il limite non è stato toccato.

Visto in questa prova: il computer di prova si sospendeva come «idle» dopo 5 minuti esatti dall'accensione anche mentre il turno lo usava (`computer.suspended`, `reason: idle`, alle 14:31:46, 14:38:04, 15:00:23 e 15:16:39). Corretto subito dopo: vedi la sezione seguente.

### Sospensione del computer a metà turno (incarico `task_8965053bf4b8`)

Il computer di un agente veniva sospeso per inattività 5 minuti esatti dopo l'accensione anche a metà turno, e l'agente leggeva «container … is not running».

**Causa.** Il controllo d'inattività (`computer.sleep`) gira come il proprietario del computer, cioè chi ha creato l'agente. La barriera delle chat gli nasconde il turno e il permesso d'uso (`computer_execution_leases`) della chat privata di un'altra persona su quel computer. Non vedendo nessun turno, il controllo spegneva il computer. Prima della correzione il computer restava acceso solo se in quel momento girava un comando (`reason: background_work`).

**Correzione** (commit `e9fa6079c`, installata `263d6a186`), nel file nuovo `packages/adapters/src/koala-computer-idle.ts`:

- **Turno in corso:** il controllo vede i turni, i permessi d'uso e le richieste di controllo di tutte le chat sul computer, come sistema, e solo per id, stati e orari, mai per il contenuto delle chat. Anche la prenotazione della sospensione controlla i permessi d'uso di tutte le chat.
- **Ogni uso:** ogni uso del computer da parte di un turno (shell, browser, file, schermo) fa ripartire il tempo d'inattività, al massimo una volta ogni 15 s per turno, perché ogni strumento chiede il computer più volte. Schermo, file e terminale usati da una persona lo facevano già ripartire.
- **Fine del turno:** il tempo riparte da capo, quindi la sospensione arriva 5 minuti dopo l'ultimo uso.

Un turno in attesa (di un'approvazione o della persona) non tiene acceso il computer, come nell'originale: lo riaccende quando riprende.

**Prove.**

- `koala-computer-idle.postgres.test.ts`, su PostgreSQL vero con il ruolo ristretto: il computer di un collega, usato dalla chat privata di un'altra persona. Rossa prima della correzione («expected 'suspended' to be 'running'»), verde dopo, insieme alle prove del computer su PostgreSQL (4 file, 44 prove).
- `executor-lazy-computer.test.ts`: il tempo riparte all'uso e alla fine del turno. Rossa prima (1 riprogrammazione invece di 3), verde dopo. Due conteggi dell'originale sono cambiati, perché ora i lavori di sospensione sono di più.
- `koala-computer-idle.test.ts`: un solo riavvio per raffica di usi, nessuno se il computer non parte, uno alla fine del turno.
- Prove unitarie di computer e turni: 2359 verdi; `tsc` del pacchetto `adapters` senza errori.

**Prova dal vivo.** Agente di prova nella chat privata di «Prova Collaudo», computer di un altro account. Nel turno il modello finto «pensa» 320 s senza usare il computer e senza comandi accesi. Misure ogni 20 s nel database e nei registri del worker; esiti in `revisione-coordinatore/prova-pausa-*.txt`.

|                         | Prima (`89613276a`)                                                                                   | Dopo (`263d6a186`)                                          |
| ----------------------- | ----------------------------------------------------------------------------------------------------- | ----------------------------------------------------------- |
| Computer acceso         | 16:03:15                                                                                              | 16:45:54                                                    |
| Controllo dopo 5 minuti | nessun turno visto: sospeso fra le 16:08:15 e le 16:08:35 con il turno «running» e il permesso valido fino alle 16:13 | `computer.sleep_held`, `reason: computer_run` alle 16:50:54 |
| Fine del turno          | dopo 367 s                                                                                            | dopo 367 s, alle 16:51:57                                   |
| Sospensione             | a metà turno                                                                                          | alle 16:56:58, 5 min 1 s dopo la fine del turno             |

In una prova di prima senza pausa (`prova-lungo-prima.txt`) il computer è restato acceso solo per il comando `sleep 285`. Poi è stato sospeso 3 min 21 s dopo la fine del turno, quindi prima dei 5 minuti.

In tutte e due le prove con la pausa il turno è finito «failed» per `Model stream idle timeout`: il flusso del modello finto è rimasto 320 s senza dati, oltre il tempo massimo. È un limite della prova, non del computer: un modello vero non tace per 5 minuti.

L'installazione è uscita con 2 solo per la voce della bacheca «Novità» (`Cannot find module '/app/apps/api/dist/cli/koala-news.js'`): il programma della bacheca non c'è ancora in questa versione. L'installazione e l'annuncio con la spiegazione sono a posto.

### A. Richieste che restano in Approvazioni

La voce rimasta era `kp_f2156ceb…`, «web_fetch → x.ai» delle 07:17. Veniva da un aiutante del Coordinatore (turno `helper` in una chat sua), con la scheda pubblicata nella chat principale. `koalaAnswerPendingApproval` passava la chat dell'aiutante. `answerRunInput` non trovava la scheda lì e restituiva falso. Il menu riceveva «answered» e la voce restava.

Correzioni:

- la risposta, da qualunque canale, usa la chat dove è stata pubblicata la scheda;
- se il turno non aspetta più o l'azione è già decisa, la richiesta si chiude (scaduta);
- l'elenco mostra solo le richieste il cui turno aspetta ancora quella risposta.

Pulizia nello Spazio di prova: il turno dell'aiutante, fermo da quattro ore, è stato annullato come fa «Ferma» nella app, e la sua richiesta è chiusa. Ora non resta nessuna richiesta in attesa (24 con risposta e 1 scaduta).

### B. Tre scelte su ogni scheda

- **«Solo questa volta».**
- **«Sempre per <il bersaglio>».** Il sito per una lettura web; lo strumento o l'azione del connettore per gli altri. Sono le regole `site` e `tool` di prima.
- **«Sempre per questo tipo di azione», quando c'è.**
  - Per tutte le letture dei siti web: regola `category` `web_read`. Passa anche il controllo dei siti nuovi, come «Consenti sempre la lettura dei siti web», con lo stesso controllo degli indirizzi che portano dati dopo un contenuto esterno.
  - Per tutte le azioni di un connettore: regola `connector`.
  - Per uno strumento di Koala il tipo coincide con lo strumento, quindi la scheda ha due scelte più «Rifiuta».
- **Solo «Solo questa volta», con il motivo scritto sotto il titolo:**
  - pagamenti;
  - cancellazioni;
  - invii di email: Koala non sa quali destinatari sono nuovi, quindi tutti contano come nuovi;
  - azioni che si ripeterebbero senza la persona;
  - ogni azione dopo un contenuto esterno di questo turno, tranne una semplice lettura web.

Come funziona:

- la regola del tipo la scrive il server nella scheda (`koalaKindRule`); il client manda solo la scelta;
- si usano le regole che Koala ha già (`action_approval_rules` o la copia dell'account, effetto `always_allow`): nessuna tabella nuova;
- in Impostazioni → Conferme le regole nuove si leggono «Tutte le letture dei siti web» e «Tutte le azioni di <app>» e si tolgono con il cestino.

Dal vivo (`prova-web.txt`): la scheda «web_fetch → example.com» ha le scelte `allow, always, always_kind, deny`. Dopo «Sempre per questo tipo di azione» è nata la regola `category web_read` e la lettura di un altro sito è passata senza chiedere. Esito: VERDE.

La prima prova dal vivo ha trovato un difetto, corretto in `72ec1be9a` e reinstallato: con il terzo pulsante la scheda non contava più come conferma (`isApprovalAskBlock`), quindi il turno chiedeva di nuovo.

## Prove

- **Prove mirate.** Vitest su api, adapters, core, i18n, web e app, con i file `.test` nuovi e quelli adattati: tutte verdi dopo le correzioni.
- **`verifica.sh` sulla testa `0eca22703`** (prima di `72ec1be9a` e `c0553b904`), esiti in `revisione-coordinatore/prove/esiti.txt`:
  - install 0, check 0, lint 0;
  - aggiornatore: solo `apt-security`, attesa;
  - sei controlli dell'installatore: 0.
  - Vitest con 88 rosse:
    - attese: `backup-scripts` (35) e `compose-installer-smoke` (1);
    - `KoalaCollaboration.test.tsx`, instabile noto;
    - executor e `parallel-web`, mie, corrette in `c0553b904`. La regola sul contenuto esterno contava i tentativi del turno a ogni passaggio del cancello. Ora le scelte della scheda si calcolano solo quando serve una scheda, senza query.
- **`verifica.sh` su `c0553b904`** (`prove-2/esiti.txt`): install, check e lint 0; Vitest 36 rosse e Vitest mescolata 37, solo le attese (`backup-scripts` 35, `compose-installer-smoke` 1) più `KoalaCollaboration.test.tsx` nella mescolata, instabile noto; aggiornatore solo `apt-security`; sei controlli dell'installatore 0.
- **`verifica-db.sh` su `c0553b904`** (`prove-db/esiti.txt`): db-migrate 0, migrate-again 0, postgres-db 0. Due rosse:
  - `eval-memory.postgres.test.ts` «memory-full», mia: con 16 KB l'elenco di tutte le voci nel risultato di `remember` superava il limite di un risultato ed era tagliato, anche a metà della frase che chiede di unire. Corretta in `09a68cdf5` (voci più vecchie fino a 3 KB e quante ne mancano) e prova adattata: su PostgreSQL vero, contenitore mio, verde;
  - `authorization.test.ts` «batches routine mentions…», l'instabile nota (`listForMentions` senza ordine): da sola 3 volte su 3 verde.
- **`verifica.sh` sulla testa finale `624e7e0b3`:** vedi `revisione-coordinatore/esito.md`.
- **Dal vivo:** `revisione-coordinatore/prova-*.txt`, script in `revisione-coordinatore/script/`:
  - `prova-revisione.mjs`, sul server come root;
  - `modello-finto-revisione.mjs`;
  - `finestra.sh`;
  - `pulisci-richiesta.ts`.

Prove dell'originale adattate al fork, come scritto nei commit:

- `packages/testkit/src/evals/suites/memory.ts` e `eval-memory.postgres.test.ts`: memoria da 16 KB; il salvataggio riesce e chiede di unire;
- `builtin-tool-bridge.test.ts`: un byte in più per «16 KB»;
- `desktop-command-guard.test.ts`: il ciclo su un glob passa; quello su `pkill` è rifiutato come comando protetto;
- `executor-readonly-approval.test.ts`: la terza scelta, e «Solo questa volta» dopo un contenuto esterno.

Prove Koala adattate:

- `koala-johnny-call-gate.test.ts`;
- `koala-johnny-teaching-gate.test.ts`;
- `koala-use-shell-folder.test.ts`.

## File dell'originale modificati

- `infra/sandboxes/supervisor/src/routes.ts`
- `packages/adapter-kit/src/types.ts`
- `packages/contracts/src/bots/bot-memory.ts`, `packages/contracts/src/threads/message-blocks.ts`
- `packages/core/src/runs/action-approval.ts`, `packages/core/src/index.ts`
- `packages/db/src/threads/thread-ask.ts`
- `packages/adapters/src/approvals/approval-ask.ts`
- `packages/adapters/src/runs/tools/run-tool-gate.ts`, `run-tools-memory.ts`
- `packages/adapters/src/runs/lifecycle/run-complete.ts`
- `packages/adapters/src/runs/assembly/run-assembly-capabilities.ts`
- `packages/adapters/src/tools/workspace-file-tools.ts`
- `apps/api/src/content/artifacts.ts`, `apps/api/src/routes/content.ts`
- `apps/web/src/components/messages/AskCard.tsx`, `apps/web/src/components/settings/ApprovalRulesSettings.tsx`
- `apps/mobile/components/thread/ask-block.tsx`, `message-bubble.tsx`, `apps/mobile/lib/cards/ask-action-label.ts`
- i 16 cataloghi `.po`

Nessuna migrazione nuova, nessuna dipendenza nuova.

## Visto, non toccato

- In una chat con più agenti, l'agente principale risponde anche ai messaggi che nominano solo l'agente aggiunto. Un agente si sveglia anche per la risposta di un altro agente, a volte prima di vedere il messaggio della persona. È il funzionamento delle chat con più agenti (incarico chat-team), non di questa revisione. Il modello finto delle prove ne tiene conto.
- Su questo Mac WebKit di Playwright non è installato e non l'ho scaricato, per la regola sui programmi dalla rete. Le prove dal vivo sono passate dall'API, come la app; nessuna schermata.
- Con una memoria di 16 KB nel contesto, un modello locale con una finestra piccola può non bastare: il modello finto delle prove, alla fine, ha risposto «This model's context window is too small» in una chat con la memoria piena. I modelli della copia owner hanno finestre da 128k e più; il contesto della memoria resta comunque al massimo 32 KB.
