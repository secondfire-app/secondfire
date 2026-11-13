# Koala Manager

Versione locale con accesso su invito, aziende, persone, ruoli, reparti, officina degli agenti, documenti e ricerca con permessi, chat personali e stanze condivise in tempo reale. Prove e Tracce mostrano «In arrivo»; gli agenti non generano ancora risposte.

## Requisiti

Servono Node 22, pnpm 11.24, Docker e Colima. La CLI di Supabase è fissata nel progetto (pacchetto npm `supabase` 3.1.0, installato da `pnpm install`): gli script usano sempre `node_modules/.bin/supabase`, quindi un aggiornamento della CLI globale non li cambia. Per le prove browser serve Google Chrome già installato. Il progetto non richiede account o servizi esterni. Il primo download delle dipendenze e delle immagini dei contenitori richiede Internet; l’app usa soltanto indirizzi locali.

Controlla gli strumenti:

```sh
node --version
pnpm --version
pnpm exec supabase --version
colima status
```

Se Colima è fermo, avvialo con `colima start`. Non installare altri programmi di sistema senza accordarti con chi gestisce il computer.

## Primo avvio

Dalla radice del repository, nell’ordine:

```sh
pnpm install --frozen-lockfile
pnpm db:start
pnpm db:reset
pnpm env:local
pnpm seed
pnpm dev
```

`db:start` avvia solo database, Auth, API, proxy, archivio privato Storage, Realtime e raccoglitore di posta. Non avvia Studio, immagini, funzioni, analisi o pool di connessioni.

**`db:reset` cancella i dati della sola pila locale di questo progetto.** Usalo al primo avvio e quando vuoi ricominciare con dati di fantasia. Non serve a ogni avvio.

`env:local` ricava le chiavi dalla pila locale e aggiorna in `apps/web/.env.local`, ignorato da git, soltanto le variabili che gestisce; quelle aggiunte a mano (per esempio `EMBEDDING_BASE_URL`) restano. Non stampa le chiavi. `.env.example` elenca soltanto i nomi delle variabili. La chiave di servizio resta nei moduli server; il browser non la riceve.

`seed` crea l’azienda zero «Koala Fantasia» e il primo titolare. Genera email e password e le mostra una volta sola. Conservale prima di chiudere il terminale. Nessuna password è scritta nel repository. Lo script non sostituisce utenti o aziende esistenti e annulla l’utente appena creato se non riesce a creare l’azienda.

Apri [Koala Manager locale](http://127.0.0.1:3000/accesso) e usa le credenziali appena stampate. Per uscire premi **Esci**.

Puoi anche scegliere email e nome azienda dalla riga di comando:

```sh
pnpm seed --email titolare@example.test --company 'Koala Fantasia'
```

La password viene generata e mostrata una sola volta. Per sceglierla tu, mettila nella variabile d’ambiente `KOALA_SEED_PASSWORD` (da 12 a 128 caratteri), per esempio leggendola senza mostrarla con `read -s KOALA_SEED_PASSWORD && export KOALA_SEED_PASSWORD`; in quel caso lo script non la stampa. La riga di comando non accetta password, perché resterebbe visibile in `ps` e nella cronologia della shell. Per creare un’altra azienda di prova, usa un’altra email e aggiungi `--not-koala`.

### Se Docker cerca `docker-credential-desktop`

Può essere rimasta una configurazione di Docker Desktop. Crea una configurazione isolata per le immagini pubbliche, senza modificare quella globale:

```sh
mkdir -p .local/docker
printf '{}\n' > .local/docker/config.json
export DOCKER_CONFIG="$PWD/.local/docker"
export DOCKER_HOST="unix://$HOME/.colima/default/docker.sock"
pnpm db:start
```

La cartella `.local` è ignorata da git. Mantieni queste due variabili nella shell usata per i comandi Supabase che scaricano immagini.

## Inviti e reparti

Il titolare o un amministratore apre **Azienda**, crea un reparto e invita un collega con email e ruolo. Tutti i nomi e gli indirizzi delle prove devono essere inventati: usa il dominio `example.test`.

La posta locale si legge nel [raccoglitore Mailpit](http://127.0.0.1:54324). Apri il messaggio e premi **Accetta invito**. Una persona nuova sceglie la sua prima password e vede l’azienda; la password viene salvata solo dopo che l’invito è stato accettato. Non esiste iscrizione pubblica, neppure chiamando direttamente l’API Auth.

Una persona può appartenere a più aziende. Un utente già registrato riceve un collegamento alla nuova azienda e accetta senza cambiare password. Il cambio di password richiede un accesso recente (`secure_password_change`). La selezione **Azienda attiva** compare quando le aziende sono più di una. Revocare l’ultimo invito elimina anche l’utente invitato senza una password scelta, anche se ha già confermato l’indirizzo, purché non abbia altre appartenenze o inviti validi. La prima password richiede almeno un’appartenenza; il database elimina il segnaposto nella stessa transazione del salvataggio. Un invito scade dopo sette giorni (il database non accetta inviti che durano più di quattordici), si usa una volta e si può revocare. Per ripeterlo, revoca quello in attesa e invialo di nuovo.

In **Gestisci reparto** puoi rinominare, assegnare persone, indicare il capo e rimuovere un’assegnazione. Puoi eliminare solo reparti vuoti. Ogni reparto ha al massimo un capo, e può esserlo solo chi in azienda è capo reparto, amministratore o titolare; finché guida un reparto, non può tornare membro semplice. L’incarico di capo nel reparto è registrato nell’assegnazione; non concede automaticamente permessi amministrativi sull’azienda.

Solo titolare e amministratore gestiscono persone e reparti. Solo un titolare può nominare o invitare un altro titolare. Un amministratore non modifica o rimuove un titolare. L’ultimo titolare rimane sempre, anche quando due richieste arrivano insieme.

I reparti possono essere riservati: solo il titolare cambia questa scelta e assegna, nomina o rimuove persone al loro interno. Un amministratore non modifica mai la propria assegnazione; un altro amministratore può assegnarlo a un reparto non riservato. Il registro in Azienda, visibile solo ai titolari e immutabile, conserva creazione, riservatezza ed eliminazione dei reparti, le assegnazioni, le modifiche agli accessi dei documenti e il permesso di gestire gli agenti. Il prima e il dopo di un accesso sono letti dalle righe salvate, mai dai dati inviati. Ogni accesso tolto per altre cause (reparto eliminato, persona uscita dall’azienda, account eliminato) lascia un evento. Un evento che la pagina non riesce a leggere compare come riga semplice, senza bloccare le altre.

Solo il titolare può togliere dall’azienda una persona che appartiene a un reparto riservato. Un amministratore riceve il messaggio dei reparti riservati. La rimozione autorizzata elimina e registra assegnazioni e accessi personali. Le nuove fotografie degli accessi conservano anche i nomi delle persone e dei reparti al momento dell’evento: una rinomina successiva non riscrive il passato; gli eventi precedenti senza fotografia del nome mantengono la resa compatibile.

Rischio residuo accettato: un amministratore può invitare un secondo account e inserirlo in un reparto non riservato, ottenendo accesso ai suoi documenti. Il registro e i reparti riservati sono le contromisure previste.

## Officina degli agenti

Il titolare può sempre gestire gli agenti. Un amministratore tecnico non riceve questo permesso automaticamente: solo il titolare lo concede e lo toglie nella riga della persona, in **Azienda**, con **Gestire gli agenti** e **Salva permesso**. Un amministratore non può concederlo neppure ad altri. La concessione registra titolare e data.

Chi ha il permesso apre **Agenti**, crea una scheda con nome e ruolo, scrive le istruzioni della prima bozza e sceglie il livello Standard o Avanzato. **Salva bozza** conserva il testo; **Pubblica la versione** pubblica il contenuto letto e salvato, dopo conferma; se un altro gestore lo ha cambiato, la pubblicazione viene rifiutata. Le versioni pubblicate diventano immutabili. **Crea nuova bozza** copia istruzioni e documenti della pubblicata, svuota la nota di cambiamento e assegna il numero successivo. **Ritira e torna alla versione** ripristina una precedente, dopo conferma, conservando tutte le altre nello storico e registrando chi ha ritirato la versione, quando e verso quale versione.

Un collega senza permesso vede nella squadra virtuale soltanto nome e ruolo degli agenti pubblicati; può leggere la descrizione attraverso l’API. Non vede le voci Agenti, Prove e Tracce, né istruzioni, bozze o metadati delle versioni, nemmeno interrogando direttamente il database. I permessi valgono separatamente per ogni azienda.

Chi gestisce gli agenti può modificare nome, ruolo e descrizione della scheda. L’origine viene dal database. Le Prove restano un segnaposto; nessun modello scrive testo. I documenti assegnati alla bozza si scelgono fra quelli leggibili. La pubblicazione fissa l’elenco e lo comprende nell’impronta confermata. Ogni ricerca verifica comunque i permessi correnti della persona. Il controllo di pubblicabilità è concentrato in `private.agent_version_can_publish`: nel passo 0.2 consente sempre; il passo 0.6 aggiungerà le prove bloccanti lì. Pubblicazione, ritiro e nuova bozza bloccano la stessa riga agente per serializzare le richieste concorrenti.

Il tema chiaro usa i valori dei disegni della fase 0. Geist arriva dal pacchetto ufficiale `geist`, servito dall’app senza richieste a servizi di caratteri esterni. Gli stili e le dimensioni comuni sono in `tokens.css`, `globals.css` e `workspace.css`.

## Documenti e ricerca

Per aggiornare una pila già avviata dai passi precedenti, esegui prima `pnpm exec supabase stop`, poi `pnpm db:start`: servono Storage e Realtime. Dopo le nuove migrazioni, esegui `pnpm db:reset` sulla sola pila di prova e `pnpm env:local`.

Ogni membro può caricare un file dalla pagina **Documenti**. Sono ammessi `.txt` in UTF-8, Markdown (`.md`, `.markdown`) e PDF con testo; scansioni, immagini e formati diversi vengono rifiutati. Limite predefinito: **10 MB**, configurabile verso il basso con `DOCUMENT_MAX_BYTES`; database e archivio impongono comunque 10 MB. Per l’estrazione sono ammessi al massimo 500 pagine PDF e 2 milioni di caratteri. Il PDF si legge una sola volta per caricamento, in un processo Node separato con memoria limitata (256 MB di heap), 20 secondi al massimo e nessuna variabile d’ambiente del server; oltre un limite il caricamento o la versione falliscono con un messaggio in italiano. Prima dell’estrazione, il database verifica appartenenza, diritto di scrittura e limite dei caricamenti, quindi prenota la versione. Al massimo due processi PDF possono lavorare insieme su questo server: un terzo riceve un messaggio per riprovare. Il limite usa due directory atomiche nella cartella temporanea del sistema, condivise dai processi Node dello stesso utente. Ogni slot registra processo e ora di avvio: uno slot lasciato da un processo terminato, o più vecchio del tempo massimo di lettura più 30 secondi, viene recuperato dal caricamento successivo. Il limite dell’heap non limita tutta la memoria del processo: **il tetto di memoria del sistema operativo va fissato alla messa in rete**. Next include il processo PDF e le sue dipendenze nel tracciamento della build. Usa soltanto documenti inventati.

Prima del caricamento scegli **Solo io**, **Tutta l’azienda** oppure persone e reparti. Ogni voce concede lettura; **Può anche aggiornare il documento** concede nuove versioni e nuovi tentativi di elaborazione. Questa scelta non concede la modifica degli accessi né l’archiviazione: queste spettano a chi ha caricato il documento e al titolare. I diritti di chi ha caricato valgono solo se la sua appartenenza attuale all’azienda è iniziata prima del caricamento: chi esce e rientra non li ritrova. Il titolare può aggiornare il contenuto solo se può leggerlo; ogni modifica dell’accesso, anche quando aggiunge se stesso, registra autore, data e valori precedenti/successivi. L’amministratore senza accesso vede solo la scheda generale, non le versioni, i pezzi o i file.

Il nome del file diventa il titolo. L’elaborazione parte subito sul server; la pagina mostra attesa, elaborazione, documento pronto oppure errore. La scheda conserva tutte le versioni, il download e il pulsante per riprovare una versione fallita o ferma da oltre 10 minuti. Solo il server prende in carico un’elaborazione; anche la funzione di presa in carico ricontrolla il diritto di scrittura della persona per cui agisce. Ogni lotto di vettori rinnova la presa in carico prima e dopo la richiesta: un’elaborazione ancora viva non diventa riprovabile per il solo tempo totale trascorso. Un contenuto identico viene segnalato solo se è già in un documento che chi carica può vedere; le versioni fallite o senza file non contano. Ogni persona può avere al massimo 20 versioni in attesa o non riuscite nelle ultime 24 ore; il limite si cambia con `ALTER DATABASE postgres SET koala.document_pending_limit = '30'`. Se il file salvato non corrisponde all’impronta prenotata, la versione fallisce e il file viene rimosso. Una versione nuova usa il numero letto nella schermata: se nel frattempo un collega ne ha creata un’altra, occorre ricaricare. La ricerca usa la versione pronta con il numero più alto; un errore nella nuova versione lascia disponibile la precedente.

**Prova la ricerca** restituisce passaggi, documento, versione e pagina o sezione. Non genera risposte. Combina significato e parole italiane, verificando nel database i permessi correnti prima dei punteggi. Puoi limitarla ai documenti della versione pubblicata di un agente. Le parole sospette e alcuni indizi di testo invisibile nei PDF restano visibili con un avviso: il controllo è una sentinella, non una garanzia contro le istruzioni nascoste.

I file sono nel bucket privato `documents`, con percorso `azienda/documento/versione`. L’app genera il download con l’identità della persona e un collegamento valido **60 secondi**. La revoca vale dalla prossima ricerca e dalla prossima richiesta di un nuovo collegamento; un collegamento già emesso dura fino alla sua scadenza.

### Indicizzazione locale

Ollama deve essere già installato e avviato, con `bge-m3` presente in `ollama list`. Non scaricare altri modelli. Configurazione server in `apps/web/.env.local`:

```dotenv
EMBEDDING_BASE_URL=http://127.0.0.1:11434/v1
EMBEDDING_API_KEY=
DOCUMENT_MAX_BYTES=10485760
```

Il connettore `packages/models` chiama soltanto `/v1/embeddings`, verifica 1024 dimensioni e registra il modello con ogni pezzo. L’indirizzo e la chiave sono sostituibili; Ollama locale non richiede una chiave. Le integrazioni e i percorsi browser usano un sostituto deterministico senza rete. Il suo nome distinto impedisce di mescolare i suoi vettori con quelli di `bge-m3`; i documenti creati dalle prove vengono rimossi dalle prove stesse.

La singola verifica reale, separata dalle prove ordinarie:

```sh
RUN_OLLAMA_TEST=1 pnpm test:ollama
```

Senza `RUN_OLLAMA_TEST=1` la verifica reale viene saltata. `KOALA_TEST_EMBEDDINGS=1` è riservata al server di sviluppo delle prove; è ignorata in produzione.

## Chat personali e stanze

L’accesso apre **Nuova chat**: scrivi subito e invia per creare una chat personale. Puoi scegliere un agente pubblicato subito o dopo. La barra mostra la squadra virtuale e le stanze e chat recenti, con icone distinte. Invio spedisce, Maiusc+Invio va a capo. La chat personale ha un solo membro, chi l’ha creata: colleghi, amministratori e titolare non possono elencarla, leggerla o riceverne eventi.

Da **Stanze** crea una stanza con titolo e prime persone. Ogni membro può aggiungere persone dell’azienda e agenti pubblicati senza avere il permesso di gestire gli agenti. Chi ha creato la stanza e il titolare, soltanto se membro, possono togliere persone e agenti; ciascuno può uscire. Prima dell’ingresso viene mostrato solo il numero dei messaggi che resteranno nascosti, contando soltanto quelli che chi aggiunge sa già leggere; l’anteprima vale solo per chi non è ancora membro. Ogni persona crea al massimo **10 stanze all’ora** e invia al massimo **30 messaggi al minuto**; i limiti si cambiano con le impostazioni del database `koala.room_rate_limit` e `koala.message_rate_limit`. Ingressi e uscite producono eventi nella stanza e nel registro del titolare; il registro non contiene titolo, identificativo o contenuti della stanza.

Un messaggio è leggibile solo da un membro, nel pubblico indicato (tutti oppure autore e destinatario), che possa leggere **tutte** le sue fonti. Il database applica questa regola anche a fonti, letture unite e conteggi. La citazione di un documento non accessibile a tutti richiede un avviso prima dell’invio. Una risposta a un messaggio privato resta privata fra le stesse due persone; il riferimento al messaggio originale (`reply_to_id`, campo calcolato) è nullo per chi non può leggere l’originale. I messaggi si leggono a pagine di 100 con un cursore. Gli eventi della stanza sono indicati come «Evento della stanza» e nessuna persona può chiamarsi «Sistema». I messaggi non si modificano; l’autore può cancellare il testo lasciando un segnaposto. Le fonti restano per conservare i permessi.

**Allega file o testo** crea documenti con la stessa elaborazione e gli stessi limiti della pagina Documenti. Sono leggibili e ricercabili da tutti i membri attuali della conversazione, anche entrati dopo. Chi esce perde l’accesso; il titolare esterno alla stanza non vede neppure la scheda. Nessuno può trasformare questi accessi in concessioni esterne. Il controllo dei contenuti identici non riguarda gli allegati; solo chi ha caricato un allegato ne carica nuove versioni; gli allegati non si assegnano agli agenti. Restano i 60 secondi massimi dei collegamenti di download già emessi, descritti sopra.

In stanza scrivi `@` e scegli fra gli agenti presenti. Le chiamate sono registrate e mostrate come stato sotto il messaggio; **nessun modello genera testo e nessun agente scrive**. Una chat personale con agente scelto mostra lo stesso stato. La visibilità privata è già disponibile per i messaggi delle persone e predisposta per il passo 0.4b.

### Tempo reale e permessi

Supabase Broadcast usa un canale privato per persona e azienda. RLS autorizza l’iscrizione con la sessione della persona; la transazione ricontrolla destinatari, appartenenza e tutte le fonti prima di ogni notifica. Le fonti sono già salvate quando parte il controllo. La notifica contiene soltanto `changed: true` e l’identificativo casuale di trasporto aggiunto da Supabase: nessun testo, autore, documento, stanza o conteggio. Il browser rilegge i dati con la propria sessione e RLS. I clienti non possono pubblicare notifiche.

La revoca vale anche per una connessione già aperta: i destinatari si ricalcolano a ogni invio. Non si usa un canale condiviso di stanza, perché l’autorizzazione Broadcast viene mantenuta nella connessione. Un errore della connessione compare nella barra con **Ricarica i messaggi**. Le prove usano veri WebSocket locali, incluse iscrizioni manuali non autorizzate. Riferimenti: [autorizzazione Realtime](https://supabase.com/docs/guides/realtime/authorization) e [Broadcast dal database](https://supabase.com/docs/guides/realtime/broadcast).

## Comandi

| Comando | Effetto |
| --- | --- |
| `pnpm dev` | Avvia Next.js su `127.0.0.1:3000` |
| `pnpm lint` | Controlla le regole del codice |
| `pnpm typecheck` | Controlla tutti i pacchetti, gli script e le prove con TypeScript stretto |
| `pnpm test` | Prove del dominio con soglia di copertura 80% |
| `pnpm test:db` | Integrazione contro Supabase locale vero |
| `pnpm test:ollama` | Verifica facoltativa del collegamento reale a Ollama |
| `pnpm test:e2e` | Percorsi Playwright su Google Chrome locale |
| `pnpm build` | Compila l’app per produzione locale |
| `pnpm exec tsx scripts/with-local-env.ts tsx tests/production/pdf.ts` | Dopo la build, verifica PDF con `next start` sulla porta 3001 e vettori locali di prova |
| `pnpm db:start` | Avvia i soli servizi locali necessari |
| `pnpm db:reset` | Cancella i dati locali e riapplica le migrazioni |
| `pnpm db:types` | Rigenera i tipi TypeScript dal database locale |
| `pnpm env:local` | Prepara l’ambiente dell’app senza stampare chiavi |
| `pnpm seed` | Crea azienda e primo titolare |
| `supabase stop` | Arresta la pila locale, conservandone i dati |

Per le prove database e browser lascia Supabase attivo. Ferma `pnpm dev` prima di `pnpm test:e2e`: Playwright avvia e arresta il proprio server sulla porta 3000. Le prove creano utenti e aziende temporanei di fantasia, poi eliminano soltanto quelli creati dalla suite. Non usare una pila contenente dati reali.

Gli script ricavano sempre le connessioni da `supabase status` e rifiutano indirizzi non locali. Le versioni delle dipendenze sono fissate da `pnpm-lock.yaml`. TypeScript 6 ed ESLint 9 rispettano le dipendenze compatibili di `eslint-config-next`; non aggiornare il solo compilatore senza ricontrollarle.

## Struttura e confini

- `apps/web`: Next.js App Router, moduli server per Auth, componenti shadcn/ui e Tailwind.
- `packages/core`: ruoli, permessi e schemi Zod senza dipendenze dalle schermate.
- `packages/db`: tipi generati e operazioni tipizzate, con validazione degli ingressi.
- `supabase/migrations`: schema, vincoli, funzioni e regole RLS.
- `packages/models`: connettore per vettori e sostituto deterministico.
- `packages/documents`: estrazione dei file e ingresso unico `processDocumentVersion` per l’elaborazione.
- `tests/db`: prove delle venti tabelle, archivio privato, ricerca, privilegi SQL, ruoli e inviti.
- `tests/e2e`: percorsi completi con email raccolte da Mailpit.

`companies` usa `company_id` come chiave primaria. Le altre tabelle aziendali hanno `company_id NOT NULL`. `profiles` è l’unica eccezione: rappresenta l’identità globale, mentre `memberships` collega persone e aziende. Anche `profiles` ha RLS: si vedono il proprio profilo e quelli dei colleghi nelle aziende condivise.

Le funzioni di appartenenza sono `security definer`, con `search_path` fissato, nello schema privato non esposto dalle API. L’accettazione dell’invito controlla l’email confermata in Auth, non i metadati modificabili dall’utente. I collegamenti fra reparti e persone usano chiavi esterne composte per impedire legami fra aziende diverse.

Questo passo non include risposte degli agenti, prove degli agenti, memoria, invio di posta esterna o pubblicazione in rete.
