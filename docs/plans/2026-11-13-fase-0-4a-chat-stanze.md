# Incarico — Passo 0.4a: chat personali e stanze condivise (senza risposte degli agenti)

Sei il costruttore. Lavori solo in questo spazio di lavoro, sul ramo `matteoeusebi/koala-manager-fase0-fondamenta`, sopra i passi 0.1, 0.2 e 0.3 già chiusi.

Il passo 0.4 è diviso in due. Questo incarico costruisce conversazioni, stanze, messaggi, allegati e tempo reale. Le risposte degli agenti arrivano nel passo 0.4b: qui **non si chiama alcun modello** e gli agenti non scrivono.

## Letture

- `docs/design/2026-11-13-prodotto-completo.md`: sezioni 2, 4, 6, 9, 11, 14 e 17. La regola del pubblico della sezione 9 è il cuore di questo passo.
- `docs/plans/2026-11-13-piano-a-fasi.md`.
- I rapporti dei passi precedenti in `docs/reports/`, comprese le sezioni «Correzioni dopo la rilettura di sicurezza».
- `designs/fase0-schermate/`: `tokens.json`, `note.txt`, `exports/f0-02-guscio.png`, `f0-05-stanza-condivisa.png`, `f0-05b-stanza-risposta-privata.png`, `f0-06-chat-personale.png` (guardali).
- `README.md` e il codice esistente.

La CLI di Supabase è quella del progetto (3.1.0). Per i comandi che scaricano immagini servono `DOCKER_CONFIG` e `DOCKER_HOST` come da README. Il disco del computer ha poco spazio (circa 16 GB): avvia solo i servizi che servono, non scaricare modelli, non installare software di sistema.

## Parte A — Residui del passo 0.3

Dalla seconda verifica di sicurezza del passo 0.3 (promosso). Prima la prova che fallisce, poi la correzione, in migrazioni nuove.

1. **Reparti riservati e uscita dall'azienda.** Oggi un amministratore può togliere dall'azienda una persona che sta in un reparto riservato e reinvitarla: così cambia chi sta nel reparto riservato. Decisione di chi guida, che sostituisce la precedente: togliere dall'azienda una persona che appartiene a un reparto riservato spetta **solo al titolare**. L'amministratore riceve il messaggio dei reparti riservati. Aggiorna la prova che oggi conferma il comportamento opposto.
2. **PDF prima dei controlli.** L'estrazione del PDF parte prima del controllo di appartenenza e del limite dei caricamenti, e non ha un tetto di processi contemporanei. Richiesto: prima si verificano appartenenza, diritto e limite (prenotazione), poi si estrae; al massimo due estrazioni contemporanee su tutto il server, le altre aspettano o ricevono un messaggio chiaro; scrivi nel rapporto che il tetto di memoria del sistema operativo va fissato alla messa in rete.
3. **Presa in carico.** `claim_document_processing` verifica anche il diritto di scrittura della persona per cui agisce, non solo l'appartenenza.
4. **Nomi nel registro.** La fotografia «prima» e «dopo» di un evento salva anche il nome del reparto e il nome della persona al momento dell'evento; la pagina mostra quelli. Rinominare un reparto non cambia la lettura degli eventi passati.
5. **Elaborazioni lunghe.** Un'elaborazione ancora viva non diventa riprovabile dopo 10 minuti: aggiorna l'orario della presa in carico a ogni lotto.
6. **Processo dei PDF nel pacchetto di produzione.** Il file del processo separato deve essere incluso nella build di produzione (tracciamento dei file di Next). Prova con `pnpm build` e avvio di produzione.
7. **Prove mancanti:** estrazione chiesta da chi non è membro dell'azienda (rifiutata prima di estrarre); accesso con un reparto o una persona di un'altra azienda (rifiutato); caricamenti PDF in parallelo oltre il tetto.

## Parte B — Conversazioni

### Dati

Nomi in inglese, `company_id` ovunque, regole di accesso per riga, cambi allo schema in migrazioni nuove.

- `conversations`: tipo (`personal` oppure `room`), titolo, chi l'ha creata, per le chat personali l'agente scelto (può essere vuoto in questo passo), stato (`active`, `archived`), date.
- `conversation_members`: le persone di una conversazione. Una chat personale ha un solo membro, chi l'ha creata, per sempre.
- `conversation_agents`: gli agenti presenti in una stanza. Si possono aggiungere solo agenti con una versione pubblicata.
- `messages`: conversazione, autore (persona; il tipo `agent` e il tipo `system` esistono ma in questo passo solo `system` viene usato, per gli eventi della stanza), testo, data, visibilità (`all` oppure `private` verso una persona precisa), messaggio a cui risponde, agenti chiamati per nome.
- `message_sources`: i documenti (versione e pezzo) su cui si basa un messaggio. In questo passo si riempie per i messaggi che allegano o citano un documento; nel passo 0.4b lo userà l'agente.
- Allegati: un file o un testo allegato in una conversazione è un **documento** del passo 0.3, con una forma di accesso nuova: i membri di quella conversazione. Usa la stessa elaborazione, gli stessi limiti e le stesse difese. Un testo allegato è un documento di testo creato nella conversazione.

### Regole imposte dal database

1. **Chat personale:** la legge e ci scrive solo la persona che l'ha creata. Nessun altro, nemmeno titolare e amministratore, la vede né sa che esiste. Non si possono aggiungere membri.
2. **Stanza:** la leggono e ci scrivono solo i membri. Chi non è membro non sa che esiste.
3. **Chi aggiunge:** chi ha creato la stanza e gli altri membri aggiungono persone dell'azienda; chi ha creato la stanza e il titolare (se è membro) tolgono persone; ognuno può uscire. Gli agenti si aggiungono e si tolgono allo stesso modo, e bastano i dati pubblici dell'agente: nessun permesso di gestire gli agenti.
4. **Regola del pubblico sui messaggi.** Una persona vede un messaggio solo se: è membro della conversazione; il messaggio è per tutti oppure privato verso di lei o scritto da lei; **e può vedere tutte le fonti del messaggio** (`message_sources`), secondo la funzione unica dei documenti. Un messaggio con una fonte che la persona non può vedere per lei non esiste: né testo, né autore, né conteggio.
5. **Allegati della stanza:** un documento allegato nella stanza è visibile a tutti i membri attuali, anche a chi entra dopo. Chi esce o viene tolto lo perde subito. La funzione unica dei documenti impara questa forma di accesso e continua a rispondere alla domanda «lo possono vedere tutte queste persone?».
6. **Chi entra dopo:** vede la storia secondo la regola 4. Prima di aggiungere una persona, chi aggiunge vede quanti messaggi resteranno nascosti per lei (solo il numero).
7. **Citare un documento esistente** in un messaggio di stanza: lo può fare solo chi lo può vedere, e il messaggio ne porta la fonte. Se non tutti i membri possono vedere quel documento, il sistema lo dice a chi scrive prima dell'invio: «Non tutti i membri possono vedere questo documento: il messaggio sarà visibile solo a chi può vederlo».
8. I messaggi non si modificano. Chi l'ha scritto può cancellare un proprio messaggio: resta un segnaposto «messaggio cancellato» senza testo. Le fonti restano legate per le regole di visibilità.
9. Gli eventi della stanza (creata, persona aggiunta, persona uscita, agente aggiunto) sono messaggi di sistema visibili ai membri. L'ingresso e l'uscita da una stanza si registrano anche nel registro degli accessi del titolare **senza** titolo della stanza né contenuti: solo che una persona è entrata o uscita da una stanza, perché entrare dà accesso ai suoi allegati.
10. Separazione fra aziende su tutte le tabelle nuove, compreso l'utente presente in due aziende.

### Tempo reale

I membri vedono i messaggi nuovi senza ricaricare. Usa il servizio di tempo reale di Supabase con canali privati e autorizzazione legata alla persona; leggi la documentazione ufficiale attuale e scegli il meccanismo che applica i permessi **sul server**. Requisito di sicurezza: chi non è membro non riceve nulla, nemmeno iscrivendosi a mano al canale; chi non può vedere un messaggio per la regola del pubblico non lo riceve in tempo reale. Se il meccanismo scelto non può garantire la regola 4 per singolo messaggio, il canale trasporta solo l'avviso «c'è un messaggio nuovo» e il contenuto si legge dalle API con i permessi della persona.

Aggiungi il servizio di tempo reale ai servizi locali avviati da `pnpm db:start` e aggiorna il README.

### Chiamare un agente

In una stanza si chiama un agente scrivendo `@` e il suo nome, con completamento fra gli agenti presenti. Il messaggio registra gli agenti chiamati. In questo passo non succede altro: la stanza mostra sotto il messaggio «Paolo risponderà quando le risposte degli agenti saranno attive» come stato, non come messaggio. In una chat personale con un agente scelto vale lo stesso stato.

## Schermate

Secondo i PNG. I dati dei disegni sono inventati: conta la struttura.

- **Guscio (pagina iniziale, `f0-02`):** un campo per scrivere subito, che apre una chat personale nuova; sotto, stanze e chat recenti. Nessuna configurazione prima di lavorare. Nella barra: «Nuova chat», «La tua squadra virtuale» con gli agenti pubblicati, «Stanze e chat recenti» con un'icona che distingue stanza e chat.
- **Chat personale (`f0-06`):** cronologia, campo di scrittura, allegato di file o testo, scelta dell'agente fra quelli pubblicati. La riga «Questa chat è tua: non è condivisa con i colleghi».
- **Stanza (`f0-05`):** messaggi con autore e ora; pannello «Nella stanza» con persone, agenti, file e testi della stanza; «Aggiungi una persona», «Aggiungi un agente», «Allega file o testo»; l'avviso «Chi entra vede la storia della stanza. I file che non può vedere restano nascosti per lui.»
- **Stanze:** elenco delle proprie stanze e creazione di una stanza con titolo e prime persone.
- Stati vuoto, caricamento ed errore; uso da tastiera; invio con Invio e a capo con Maiusc+Invio; nessun «·»; testi in italiano senza gergo.

Il riquadro `f0-05b` (risposta privata dell'agente) serve al passo 0.4b: in questo passo costruisci solo ciò che lo rende possibile, cioè la visibilità `private` nei dati e nella resa dei messaggi.

## Prove richieste

1. Separazione fra aziende e copertura delle regole su tutte le tabelle nuove e sul tempo reale.
2. Chat personale: un collega, un amministratore e il titolare non la leggono, non la elencano, non ne ricevono eventi, chiamando direttamente le API con il proprio accesso.
3. Stanza: chi non è membro non legge, non scrive, non elenca, non riceve in tempo reale. Chi viene tolto perde subito lettura, tempo reale e allegati.
4. Regola del pubblico: in una stanza con tre persone, un messaggio la cui fonte è un documento visibile a due sole: la terza non lo ottiene da nessuna via (lettura diretta, lettura insieme alla conversazione, conteggi, tempo reale). Dopo che le viene dato accesso al documento, lo vede.
5. Allegato di stanza: tutti i membri lo vedono e lo trovano con la ricerca del passo 0.3; chi entra dopo lo vede; chi esce non lo trova più. Un allegato non è visibile a chi è fuori dalla stanza, nemmeno al titolare.
6. Messaggio privato: lo vedono solo autore e destinatario.
7. Chi entra dopo: il numero di messaggi nascosti mostrato a chi aggiunge è corretto, e non rivela altro.
8. Cancellazione: resta il segnaposto; il testo non è più ottenibile.
9. Registro degli accessi: ingresso e uscita da una stanza registrati senza titolo né contenuti.
10. Percorso nel browser, prova di uscita del passo: due persone in due sessioni; la prima crea una stanza, aggiunge la seconda e un agente, allega un file; la seconda vede comparire messaggio e file senza ricaricare, scrive, allega un testo; una terza persona non membro non vede la stanza. Poi la prima apre una chat personale dalla pagina iniziale e la seconda non la vede.
11. Tutte le prove dei passi precedenti restano verdi; copertura di almeno l'80% sui pacchetti di regole.

## Regole di codice e divieti

Come nei passi precedenti: file piccoli, dati immutabili, errori espliciti con registrazione sul server, validazione con schema a ogni confine, nessun segreto nel repository, solo dati inventati.

- Nessuna chiamata a modelli che scrivono testo. Nessuna traccia, banco di prova, memoria.
- Nessun account, servizio in rete, chiave, acquisto. Nessun push, merge o pull request.
- Non toccare `wiki/`, `AGENTS.md`, `CLAUDE.md`, `docs/design/`, `docs/plans/`, `designs/`.
- Se una decisione non coperta cambia il modello dei dati o i permessi, chiedi a chi guida.

## Consegna

1. Commit convenzionali; `git status` pulito; file generati ripristinati.
2. Rapporto in `docs/reports/2026-11-13-fase-0-4a-chat-stanze.md`: che cosa hai costruito per parte A e B; quale meccanismo di tempo reale hai scelto e perché, con la fonte; ogni comando (`pnpm lint`, `typecheck`, `test`, `test:db`, `test:e2e`, `build`, `db:reset`) con codice di uscita e conteggi letti dall'uscita vera; differenze rispetto ai PNG; che cosa non hai fatto o non hai potuto provare. Un'uscita diversa da zero significa passo non chiuso.
3. Supabase come l'hai trovato più il servizio di tempo reale; nessun server di sviluppo in ascolto.
4. Chiudi riportando esito, conteggi e SHA dell'ultimo commit.
