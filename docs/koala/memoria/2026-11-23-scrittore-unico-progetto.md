# Memoria: uno scrittore solo, invisibile — progetto (24/11/2026)

Ramo `matteoeusebi/koala-memoria-scrittore-20261123`, base `f3f7913e1`. Questo è solo il progetto: niente codice prima della risposta di chi guida.

Decisione dell'owner (23/11): la memoria la scrive uno solo, il custode, senza farsi vedere. Gli agenti non scrivono più. Le persone che hanno il permesso modificano il libro. Il modello è il più adatto, non il meno caro.

## 1. Chi scrive che cosa

| Deposito                                        | Oggi                                                | Dopo                                                        |
| ----------------------------------------------- | --------------------------------------------------- | ----------------------------------------------------------- |
| Appunti di una chat (`@chats/<chat>/MEMORY.md`) | l'agente, con `remember`                            | lo scrittore                                                |
| Appunti generali dell'agente (`MEMORY.md`)      | l'agente, con `remember`                            | lo scrittore: diventano l'**indice**, generato dalle pagine |
| Memoria comune dello spazio (`@common/…`)       | l'agente, con `save_shared_memory`                  | lo scrittore                                                |
| Fogli del libro (pagina «Memoria»)              | agenti (strumento `write` del connettore) e persone | lo scrittore e le persone                                   |
| Regole dello spazio (`RULES.md`)                | solo persone                                        | solo persone, come oggi                                     |
| Pratiche (fatti, episodi)                       | l'agente propone, una persona conferma              | **non cambia in questo passo** (scelta 4)                   |

**Gli agenti perdono**: `remember` in scrittura, `save_shared_memory`, `write` sui fogli, e il messaggio «la memoria è piena, riordina».

**Agli agenti resta**: leggere (`remember` con `read_only`, i fogli), cercare (`cerca_memoria`, `apri_fonte`), e uno strumento nuovo, `nota_per_la_memoria`: una riga per lo scrittore («la persona chiede di ricordare che…»). La nota non scrive niente: mette la chat in testa alla coda.

**Un contenuto, due forme.** Per quello che vale per l'azienda la verità è la **pagina** del libro: righe brevi, un fatto per riga con la data e la fonte. L'**indice** per gli agenti non lo scrive il modello: lo genera il codice dalle pagine, una riga per fatto con il rimando alla pagina. Così le due forme non possono dire cose diverse. Per una chat privata c'è una forma sola: gli appunti di quella chat.

## 2. Quando parte e in che ordine

- **Coda nel database**, una riga per chat (`koala_memory_writer_due`): chat, motivo, ultimo messaggio già letto.
- **Chi mette in coda**: la fine di un turno dell'agente, con partenza dopo 10 minuti di silenzio (un turno nuovo sposta l'ora in avanti; mai oltre 30 minuti dal primo); una `nota_per_la_memoria` o un «ricorda che…» di una persona, con partenza subito; la fine di una routine, subito; una pagina modificata a mano, subito, solo per rifare l'indice.
- **Uno scrittore alla volta per spazio.** Un giro breve dell'API, ogni minuto, prende la riga più vecchia pronta. Un blocco nel database impedisce due passaggi insieme nello stesso spazio (lo stesso schema dell'anteprima di oggi).
- **Due conversazioni finite nello stesso minuto**: la seconda aspetta. Ogni passaggio rilegge la memoria all'inizio, quindi la seconda vede quello che ha scritto la prima.
- **Il modello non risponde**: non si scrive niente, il segno dell'ultimo messaggio letto non si muove, la riga resta. Nuovi tentativi dopo 2, 10 e 60 minuti; poi «fallito» nel registro. Il passaggio successivo di quella chat riparte dallo stesso punto: niente va perso.
- **Il server riparte**: la coda è nel database. Una riga «in corso» da più di 15 minuti torna in attesa. Scrittura e segno avanzano nella stessa transazione: un passaggio rifatto non scrive due volte.

## 3. Che cosa legge e che cosa scrive a ogni passaggio

**Con quale identità.** Quella della chat: la persona a cui l'agente ha risposto, con gli stessi recinti del turno dell'agente. Lo scrittore legge quello che quell'agente poteva leggere lì, niente di più. Le barriere di `packages/db/src/koala-use-records.ts` non cambiano.

**Legge**: la conversazione dall'ultimo segno (intera se ci sta); i depositi che può toccare; con `cerca_memoria`, i posti che parlano degli stessi fatti, per aggiornare la pagina giusta invece di farne una nuova.

**Scrive**: il modello propone operazioni (aggiungi un fatto, sostituisci, segna superato, niente da ricordare). **Dove** scrivere lo decide il codice, non il modello:

- chat privata: solo negli appunti di quella chat;
- chat condivisa con tutta l'azienda: pagine del libro, memoria comune, indice.

Ogni scrittura passa i controlli della memoria pulita (numeri e nomi conservati, la riga che dice di più resta, un paragrafo non sparisce), è una revisione nuova con la fonte (chat e messaggio) e lascia una traccia che si riporta indietro.

**I casi difficili**

- **Una cosa detta in privato smentisce la memoria comune.** Resta negli appunti di quella chat, con la data. La memoria comune non si tocca e nessun altro lo viene a sapere. In quella chat l'agente legge tutte e due e sa che lì vale quella privata. Limite accettato: la memoria comune può restare vecchia finché qualcuno non lo dice in una chat condivisa.
- **Una persona corregge un agente.** Vale quello che dice la persona. Il fatto viene sostituito; la fonte è il messaggio della persona.
- **Una routine scopre un fatto da sola.** Il passaggio parte alla fine della routine, con l'identità di chi l'ha creata. Il fatto entra con il segno «trovato dall'agente» e la fonte. Non sostituisce mai un fatto detto da una persona: se lo smentisce, vale la regola del punto 4.
- **Una pagina modificata a mano mentre lo scrittore lavora.** Lo scrittore scrive solo se la pagina è ancora alla revisione che ha letto. Se è cambiata butta via la sua scrittura, rilegge e riprova una volta. Le righe scritte da una persona non le riscrive più: adegua l'indice.

## 4. Fatti superati e contraddizioni, senza chiedere a nessuno

- La data di un fatto è il giorno in cui è stato detto (il messaggio), non il giorno in cui lo scrittore scrive.
- **La data dice quale vale**: resta il più recente. Il vecchio esce dalla pagina e dall'indice; resta nella storia delle versioni e nella traccia.
- **La data non lo dice**: restano tutti e due nella pagina, ognuno con la sua data e la sua fonte. Nell'indice va il più recente con il segno «da confermare».
- Nessuna domanda alle persone. Il fatto visto sui dati veri lo conferma: la pulizia di oggi aprirebbe **11 domande su 28 voci**. Uno scrittore invisibile non può farlo.

## 5. Il passaggio da oggi

Una riscrittura unica, spazio per spazio: lo scrittore legge gli appunti e i fogli che ci sono e produce pagine e indice.

1. **Anteprima a conteggi sui dati veri**, come quella della pulizia: documenti letti, fatti trovati, doppioni uniti, superati, «da confermare», byte dell'indice prima e dopo. Niente toccato.
2. L'owner guarda i numeri e decide.
3. La riscrittura tiene una copia di tutto com'era, da riportare indietro con una mossa sola.

Sul server oggi: 13 spazi, 79 documenti di memoria; lo spazio dell'owner ne ha 14.

## 6. Che cosa resta e che cosa si toglie

**Resta**: la storia delle versioni; le tracce e «Riporta indietro»; i controlli del codice sulle rimozioni; il controllo «già salvato» a ogni scrittura; l'archivio fuori dal testo di sistema; la ricerca e il suo indice, che lo scrittore usa e aggiorna nella stessa transazione.

**Si toglie**, dopo che lo scrittore è acceso e misurato:

- il giro di notte come meccanismo. Resta un controllo settimanale che conta e non chiede (punto 9);
- l'interruttore «Tieni pulita la memoria»: nessuno l'ha acceso, e sui dati veri risparmia meno di 4 byte su 100;
- la sezione «Da rivedere» come elenco di domande. Diventa «Storia della memoria»: che cosa ha scritto lo scrittore, con il tasto «Riporta indietro»;
- la coda dei documenti oltre il tetto: con un indice generato dal codice il tetto si rispetta alla scrittura.

**Da misurare prima di decidere: la data nell'indice.** Sui dati veri un agente è cresciuto (3.943 → 4.193 byte) perché la data davanti a ogni riga costa 12 byte. Proposta: l'indice raggruppa le righe per mese; la data intera sta nel titolo, davanti alla riga resta il giorno (3 byte). La pagina tiene la data intera.

## 7. Con molti spazi clienti

Oggi il libro vale per **uno spazio solo**: i fogli stanno in una cartella (`KOALA_MEMORY_DIR`) legata a un solo spazio (`KOALA_MEMORY_SPACE_ID`, in `apps/api/src/env.ts`), e il connettore dei fogli è uno per installazione. Gli altri 12 spazi del server non hanno un libro. Appunti e memoria comune invece stanno già nel database, separati per spazio.

Uno scrittore che scrive pagine per ogni cliente non può appoggiarsi a una cartella. Proposta:

- **Le pagine dello scrittore stanno nel database**, come documenti di memoria dello spazio. Hanno già revisioni, sicurezza per riga, cifratura con la chiave dello spazio, ricerca. La pagina «Memoria» le legge da lì, per ogni spazio.
- La cartella di oggi si importa una volta sola nel passaggio (punto 5), poi resta in sola lettura.
- **Coda**: uno scrittore per spazio; più spazi insieme fino a un tetto per installazione (proposta: 3), a turno, così uno spazio rumoroso non ferma gli altri.
- **Tetto di chiamate al giorno per spazio**, con il conteggio nel registro.
- Modello e collegamento si scelgono per spazio (scelta 2).

## 8. Costo

Misurato sul server, spazio dell'owner, ultimi 7 giorni (solo conteggi):

| Giorno | Turni | Chat | Pause oltre 5 minuti | Pause oltre 15 minuti | Salvataggi fatti dagli agenti |
| ------ | ----- | ---- | -------------------- | --------------------- | ----------------------------- |
| 20/11  | 9     | 2    | 5                    | 4                     | 1                             |
| 21/11  | 108   | 13   | 35                   | 24                    | 36                            |
| 22/11  | 4     | 4    | 4                    | 4                     | 2                             |
| 23/11  | 2     | 2    | 2                    | 2                     | 0                             |

- Un passaggio per ogni pausa. Con 10 minuti di silenzio: fra 24 e 35 passaggi nel giorno più pieno, da 2 a 5 negli altri.
- **Chiamate per passaggio: non ancora misurate.** Stima: 1 quando non c'è niente da ricordare, 2 quando scrive, tetto 4. Quindi da 24 a 70 chiamate nel giorno più pieno, meno di 10 in un giorno calmo.
- Misurato sulla pulizia: una chiamata con 3,8 KB di testo dura 2,6 secondi (`gpt-6-luna`) o 3,8 secondi (`claude-haiku-5-5`). Una chiamata dello scrittore porta conversazione e memoria: stimo da 10 a 40 KB. I gettoni non sono mai stati misurati.
- I numeri veri, per modello, li dà il banco (incarico, punti 2 e 3).

## 9. Rischi

1. **Uno scrittore solo non sbaglia meno, e nessuno lo guarda.** Come ci si accorge di un errore: il banco prima di accendere; i controlli del codice a ogni scrittura, con il conto delle scritture rifiutate; ogni riga dell'indice porta la fonte, che si apre; un controllo settimanale che conta (indice e pagine che non coincidono, fatti senza fonte, un campione di scritture rigiudicato da una seconda chiamata) e scrive **numeri** in un registro per proprietario e amministratori; «Storia della memoria» con il ritorno indietro. Detto chiaro: un errore che nessun controllo vede resta finché qualcuno ci inciampa.
2. **Lo scrittore legge tutto: un errore nella regola del «dove» è una fuga.** Per questo il dove lo decide il codice, con prove su PostgreSQL, e sul banco le fughe devono essere zero.
3. **Il testo delle chat private va al modello** con il collegamento scelto per lo spazio (scelta 2).
4. **Ritardo.** Un fatto detto ora arriva alle altre chat dopo il silenzio più il passaggio: 10–12 minuti. Nella stessa chat è già nella conversazione.
5. **L'agente dice «lo ricordo» e il passaggio fallisce.** Nuovi tentativi; la conversazione resta trovabile con `cerca_memoria`.
6. **Il modello migliore non risponde.** La coda aspetta. Nessun cambio silenzioso a un modello peggiore.
7. **Il costo cresce con le conversazioni**, non con la memoria: un giorno come il 21/11 costa dieci volte un giorno calmo.
8. **Il codice sotto si muove**: l'aggiornamento dall'originale del 24/11 tocca i file della memoria.

## 10. Scelte da confermare

1. **Silenzio di 10 minuti** prima del passaggio (fra 5 e 15: 35 o 24 passaggi nel giorno più pieno).
2. **Un collegamento al modello per spazio, scelto dal proprietario.** Serve per usare il modello più adatto in ogni chat. Conseguenza: il testo delle chat private di tutti passa da quel collegamento. L'alternativa è il collegamento di chi parla: allora la qualità della memoria dipende da chi parla.
3. **Il privato resta privato** anche quando smentisce la memoria comune.
4. **Le pratiche non si toccano in questo passo.** Lì un fatto vale solo dopo la conferma di una persona, e lo impone il database: è un elenco da approvare, quello che l'owner non vuole per la memoria. Va deciso a parte.
5. **Le pagine nel database**, non nella cartella.
6. **«Da rivedere» diventa «Storia della memoria»**, senza domande.
7. **Data per mese nell'indice**, se il banco conferma il risparmio.
