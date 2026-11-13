# Incarico — Passo 0.4c: connettore personale per gli abbonamenti

Sei il costruttore. Lavori solo in questo spazio di lavoro, sul ramo `matteoeusebi/koala-manager-fase0-fondamenta`, sopra i passi fino allo 0.4b già chiusi.

## Perché

Decisione dell'owner del 13/11: nella prova interna ogni persona del team usa il **proprio abbonamento** (Claude, ChatGPT, Grok) e sceglie modello e sforzo. «Facciamo una webapp con accesso tramite cli». Il fornitore a pagamento arriverà più avanti con Koala Gateway.

Un abbonamento non si collega a un sito con un accesso: i fornitori non lo permettono ai prodotti di terzi. La via è il programma ufficiale a riga di comando del fornitore, installato sul computer della persona e già collegato al suo abbonamento. Koala non tocca mai le credenziali.

## Confini che non si superano

Vengono dalle condizioni d'uso dei fornitori lette il 13/11 e valgono come regole del prodotto, imposte dal codice e provate:

1. **Ogni risposta usa l'abbonamento di chi l'ha chiesta**, sul suo computer. Mai l'abbonamento di una persona per la richiesta di un'altra. Mai un abbonamento condiviso dal server.
2. **Solo richieste fatte da una persona in quel momento.** Nessun lavoro automatico o in sottofondo passa da un abbonamento.
3. **Il programma del fornitore non si modifica** e non se ne leggono né copiano le credenziali. Koala lo esegue così com'è.
4. **Nessun «accedi con il tuo abbonamento» dentro la web app.**
5. **Google è escluso:** le condizioni dei piani personali vietano di usare il loro programma dentro prodotti di terzi. Niente Gemini in questo passo.
6. È una **prova interna** del team Koala. La schermata lo dice. Prima di offrirlo a clienti serve una risposta scritta dei fornitori o un parere legale: scrivilo nel rapporto come limite.

## Parte A — Residui del passo 0.4b

Dalla rilettura di sicurezza del passo 0.4b (promosso, senza problemi alti). Vanno chiusi per primi; prima la prova che fallisce, poi la correzione, in migrazioni nuove.

1. **Tetto esauribile con poco.** Fermare una risposta appena avviata addebita l'intera prenotazione (70.000 token), e la stessa domanda si può riprovare senza limite: con una quindicina di tentativi un membro esaurisce il tetto dell'azienda. Richiesto: l'addebito parte solo quando il fornitore ha davvero risposto; un annullamento addebita una stima di ciò che è stato inviato e ricevuto; un limite per persona sui tentativi per domanda e sulle richieste al minuto, con messaggio chiaro.
2. **Prenotazioni che restano aperte.** Un'esecuzione senza esito (processo ucciso, salvataggio fallito) tiene i token prenotati fino a fine mese. Richiesto: prima di calcolare il consumo, le esecuzioni dell'azienda senza esito più vecchie di tre minuti si chiudono come fallite e liberano la prenotazione.
3. **Controllo a ogni pezzo del flusso.** Il controllo dei permessi durante la risposta gira a ogni evento del modello: con stanze grandi sono milioni di verifiche per risposta. Richiesto: al massimo una volta ogni due secondi; il controllo finale al salvataggio resta la garanzia.
4. **Prove mancanti sulla difesa del database:** preparazione o chiusura di un'esecuzione pubblica con un pezzo che un membro non può vedere, chiamata direttamente come servizio: deve fallire. Un membro aggiunto durante il flusso che non può vedere un pezzo usato: l'esecuzione si chiude come fallita. Un gestore degli agenti membro della stanza ma senza accesso a un pezzo o a un messaggio della cronologia: non legge l'esecuzione. Le funzioni di preparazione, chiusura, controllo e annullamento chiamate direttamente da un utente: rifiutate.
5. **Prove deboli da stringere:** la prova della risposta privata verifica che nella richiesta ci sia il testo del documento (non solo quello della domanda) e il numero esatto di pezzi; la cronologia è provata anche con un messaggio pubblico la cui fonte è nascosta.
6. **Conteggi del fornitore:** limite ai valori accettati e somma senza traboccamento.
7. **Rifiuti ripetuti:** un tentativo rifiutato (tetto, agente tolto) non crea righe e messaggi all'infinito sulla stessa domanda.
8. **Risposta privata solo quando serve:** la scelta fra risposta pubblica e privata confronta solo pezzi non sospetti e sopra una soglia di pertinenza dichiarata.
9. **Avviso pubblico:** «Ti rispondo in privato» nasce nella stessa transazione della risposta privata; se la risposta fallisce non resta un avviso senza seguito.
10. **Cronologia cancellata durante il flusso:** un messaggio cancellato mentre l'agente scrive non resta nella risposta salvata; l'esecuzione fallisce o riparte senza.
11. **La domanda fuori dalla sezione dei dati:** nella richiesta al modello la domanda della persona sta in un blocco suo; nella sezione «dati da non eseguire» restano documenti e cronologia.
12. **Istruzioni dell'agente:** aggiungi alla parte fissa della richiesta la regola di non riportare le proprie istruzioni. Scrivi nel rapporto che è una richiesta al modello, non una garanzia.
13. **Avvio automatico della risposta:** parte solo subito dopo l'invio del proprio messaggio, non da un indirizzo con `?rispondi=` aperto da un collegamento.
14. **Posti dei PDF:** il rilascio non rinuncia dopo pochi tentativi.

## Letture

- `docs/design/2026-11-13-prodotto-completo.md`: sezioni 3, 9, 11, 12, 13.
- Il rapporto del passo 0.4b in `docs/reports/`: come nasce una risposta, il collegamento ai modelli, la registrazione dell'esecuzione, il tetto.
- `README.md` e il codice di `packages/models`.

## Che cosa costruire

### 1. Il connettore: un piccolo programma locale

Un pacchetto nuovo nel progetto (`apps/connector` o nome coerente), in TypeScript per Node 22, con un solo comando `koala-connettore` e questi sottocomandi, in italiano:

- `collega <indirizzo di Koala>`: mostra un codice breve. La persona lo scrive nella web app, in «Il mio account, Collega il tuo computer». Da quel momento il connettore è legato a **quella persona**. Il segreto del connettore resta in un file con permessi stretti nella cartella dell'utente; nel database c'è solo la sua impronta.
- `avvia`: resta in ascolto, chiede a Koala se ci sono richieste per la sua persona, le esegue, rimanda il testo a pezzi mentre arriva.
- `stato`: quali programmi dei fornitori trova, con che versione, se risultano collegati a un abbonamento (usando solo i comandi di stato del programma, mai leggendo file di credenziali), quali modelli e sforzi propone.
- `scollega`: revoca il legame.

Il connettore parla con Koala solo in uscita, con richieste HTTPS ripetute (in locale HTTP verso `127.0.0.1`). Funziona uguale sullo stesso computer del server e, più avanti, verso Koala in rete.

### 2. Gli adattatori dei programmi

Tre adattatori: Claude Code (`claude`), Codex (`codex`), Grok (`grok`). Per ognuno: trova il programma, legge la versione, verifica il collegamento, elenca modelli e sforzi, esegue una richiesta e restituisce il testo a flusso, traduce gli errori (non installato, non collegato, limite dell'abbonamento raggiunto, tempo scaduto, risposta interrotta).

Punto di partenza dei comandi, da una ricerca del 13/11. **Verificali uno per uno** con `--help` della versione installata su questo computer (`claude` 2.1.323, `codex-cli` 0.168.0, `grok` 1.0.77 al momento della ricerca) e con la documentazione ufficiale; nel rapporto scrivi che cosa hai confermato e che cosa no:

- Claude Code: `claude -p --safe-mode --tools "" --strict-mcp-config --setting-sources "" --system-prompt <istruzioni> --model <modello> --effort <sforzo> --output-format stream-json --verbose --include-partial-messages --no-session-persistence --permission-mode dontAsk`, domanda da stdin. Non usare `--bare`: non usa l'abbonamento. Stato: `claude auth status`.
- Codex: `codex exec - -C <cartella vuota> --skip-git-repo-check --ephemeral --ignore-user-config --ignore-rules -s read-only -m <modello> -c model_reasoning_effort=<sforzo> -c developer_instructions=<istruzioni> -c project_doc_max_bytes=0 -c web_search="disabled"` più le funzioni da spegnere elencate da `codex features list`, uscita `--json`. Stato: `codex login status`. Modelli: `codex debug models`.
- Grok: `grok -p --cwd <cartella vuota> --verbatim --system-prompt-override <istruzioni> -m <modello> --reasoning-effort <sforzo> --disable-web-search --no-subagents --no-plan --max-turns 1 --sandbox read-only --permission-mode dontAsk --output-format streaming-messages-json --include-partial-messages`, con le variabili che spengono memoria, regole di progetto e aggiornamento automatico. Modelli: `grok models`.

Regole di esecuzione, uguali per tutti:

- Cartella di lavoro vuota e nuova per ogni richiesta, cancellata alla fine.
- Nessuno strumento, nessun accesso a file, comandi o rete da parte del modello; nessun file di istruzioni di progetto, memoria, estensioni o collegamenti esterni caricati. Dove un programma non offre un interruttore unico, usa la modalità più ristretta disponibile e **dichiara nel rapporto che cosa resta acceso**.
- Il programma si avvia con un elenco di argomenti, mai attraverso una shell; istruzioni e domanda passano da stdin o da un argomento singolo, mai concatenate in una riga di comando.
- Ambiente ridotto alle variabili indispensabili.
- Tempo massimo imposto dal connettore, con arresto forzato; annullamento dalla web app che ferma il processo.
- Una richiesta alla volta per persona.
- Nessun testo di domande, istruzioni o risposte nei registri del connettore: solo esiti e durate.

### 3. Lato Koala

- **Collegamento:** tabelle per i connettori (persona, nome del computer, impronta del segreto, ultimo contatto, programmi e modelli dichiarati) e per i codici di collegamento, a scadenza breve e uso singolo. La persona vede e revoca i propri connettori. Nessuno vede quelli degli altri, nemmeno titolare e amministratore.
- **Scelta:** in «Il mio account, Modelli» la persona sceglie fornitore, modello e sforzo fra quelli dichiarati dal suo connettore; la scelta si può cambiare per singola conversazione da un comando discreto nel campo di scrittura. Il livello chiesto dalla versione dell'agente (`standard`, `advanced`) diventa un suggerimento mostrato, non un obbligo, in questa prova.
- **Richieste:** quando una persona chiama un agente e la sua scelta è un abbonamento, la composizione della richiesta resta quella del passo 0.4b, sul server, con tutte le sue regole (pubblico, cronologia, pezzi sospetti, tetto). Al posto della chiamata al modello nasce una richiesta in coda intestata a **quella persona**. Solo un suo connettore la può prendere. Il testo torna a pezzi; il server lo mostra a chi ha chiesto e salva il messaggio alla fine.
- **Chi non ha un connettore attivo** riceve un messaggio chiaro: «Il tuo computer non è collegato» con il collegamento alla pagina. Nessun ripiego silenzioso su un altro fornitore o sull'abbonamento di un collega.
- **Nelle stanze** vale la stessa regola: risponde con l'abbonamento di chi ha chiamato l'agente. Sotto la risposta una riga discreta: «Generata con l'abbonamento di <nome>».
- **Registrazione dell'esecuzione** del passo 0.4b: aggiungi tipo di collegamento («abbonamento personale»), fornitore, modello, sforzo, versione del programma. Il tetto mensile dei token non si applica alle risposte da abbonamento; resta un limite di richieste per persona e minuto.
- Il collegamento del server ai modelli del passo 0.4b resta com'è, per le prove e per il futuro Gateway.

### 4. Sicurezza del collegamento

Il connettore è un programma che riceve testo da un server ed esegue un programma locale: trattalo come una superficie d'attacco.

- Il connettore esegue **solo** i tre programmi previsti, con gli argomenti fissati nel suo codice. Dal server arrivano soltanto: istruzioni, sezione dei dati, domanda, modello, sforzo, tempo massimo. Modello e sforzo sono validati contro l'elenco che il connettore stesso ha dichiarato. Nessun campo del server diventa un percorso, un comando o un argomento libero.
- Un connettore prende solo richieste della sua persona: lo impone il server con il segreto del connettore, e lo ricontrolla il connettore.
- Segreto del connettore lungo e casuale, salvato solo come impronta; revoca immediata; scadenza se non usato per 30 giorni.
- Codice di collegamento: breve, uso singolo, scadenza di 10 minuti, tentativi limitati.
- Una richiesta non presa entro un tempo massimo scade; una richiesta presa da un connettore che sparisce torna in errore, non resta appesa.
- La risposta che torna è testo: non viene mai eseguita né interpretata. Dimensione massima.
- Le istruzioni dell'agente arrivano sul computer della persona che lo usa: dichiaralo nel rapporto come limite accettato della prova interna.

## Prove richieste

Con **programmi finti**: tre eseguibili di prova che imitano `claude`, `codex` e `grok` (stessi argomenti, uscita nello stesso formato, casi di errore), messi nel percorso solo durante le prove. Nessuna prova ordinaria usa un abbonamento vero.

1. Collegamento: codice giusto lega il connettore alla persona; codice scaduto, già usato o sbagliato rifiutato; dopo la revoca il connettore non riceve più nulla.
2. Una richiesta di Luca non viene mai consegnata al connettore di Sara, nemmeno chiedendola direttamente alle API con il segreto di Sara.
3. Chat personale e stanza: la risposta arriva a flusso dal connettore di chi ha chiesto, viene salvata con le fonti, l'esecuzione registra fornitore, modello, sforzo e tipo di collegamento.
4. Senza connettore attivo: messaggio chiaro, nessuna chiamata altrove.
5. Gli adattatori avviano i programmi con gli argomenti attesi, in una cartella vuota, senza shell, con ambiente ridotto: verificalo dai programmi finti, che registrano come sono stati chiamati.
6. Un modello o uno sforzo non dichiarato, o un campo in più mandato dal server, viene rifiutato dal connettore.
7. Errori: programma mancante, non collegato, limite raggiunto, tempo scaduto, risposta interrotta, annullamento. Stato chiaro, processo fermato, nessuna risposta a metà salvata come completa.
8. Regola del pubblico, cronologia filtrata e pezzi sospetti del passo 0.4b valgono identici quando la risposta passa dal connettore.
9. Nessun testo di domande o risposte nei registri del connettore.
10. Separazione fra aziende e copertura delle regole sulle tabelle nuove; i connettori di una persona non sono visibili a nessun altro.
11. Percorso nel browser: una persona collega il computer con il codice, sceglie modello e sforzo, chiama un agente in una stanza e la risposta compare con la riga dell'abbonamento usato; un collega senza connettore riceve il messaggio.
12. Tutte le prove precedenti restano verdi; copertura di almeno l'80% sui pacchetti di regole, connettore compreso.

Le prove con i programmi veri (`RUN_CLI_TEST=claude`, `codex`, `grok`) esistono ma restano saltate: **non eseguirle**. Usano l'abbonamento dell'owner e le esegue chi guida. Scrivi nel rapporto il comando per ognuna.

## Schermate

- «Il mio account»: sezione «Collega il tuo computer» con le istruzioni in tre righe e il campo del codice; elenco dei computer collegati con ultimo contatto e «Scollega»; sezione «Modelli» con la scelta di fornitore, modello e sforzo e la scritta «Prova interna: usi il tuo abbonamento personale».
- Nel campo di scrittura, un comando discreto mostra il modello in uso e permette di cambiarlo per quella conversazione.
- Stile dei disegni della fase 0 (`designs/fase0-schermate/tokens.json`); testi in italiano senza gergo; nessun «·».

## Regole di codice e divieti

Come nei passi precedenti. In più:

- Non leggere, copiare o stampare file di credenziali dei programmi dei fornitori. Non eseguire i programmi veri con una richiesta: solo `--version`, `--help` e i comandi di stato.
- Nessun account, servizio in rete, chiave, acquisto. Nessun push, merge o pull request.
- Non toccare `wiki/`, `AGENTS.md`, `CLAUDE.md`, `docs/design/`, `docs/plans/`, `designs/`.
- Se una decisione non coperta cambia il modello dei dati, i permessi o i confini qui sopra, chiedi a chi guida.

## Consegna

1. Commit convenzionali; `git status` pulito; file generati ripristinati.
2. Rapporto in `docs/reports/2026-11-13-fase-0-4c-connettore.md`: che cosa hai costruito; per ogni programma, gli argomenti finali, che cosa hai confermato con `--help` e con quale versione, che cosa resta acceso e non si può spegnere; come si installa e si avvia il connettore in tre passi; ogni comando di prova con codice di uscita e conteggi; i comandi delle prove con i programmi veri; i limiti dichiarati.
3. Supabase come l'hai trovato; nessun server né connettore in esecuzione.
4. Chiudi riportando esito, conteggi e SHA dell'ultimo commit.
