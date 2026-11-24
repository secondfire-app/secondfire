# Memoria: uno scrittore solo, invisibile — progetto (24/11/2026)

Ramo `matteoeusebi/koala-memoria-scrittore-20261123`, base `f3f7913e1`. Seconda stesura, con le cinque correzioni di chi guida. Solo progetto: nessun codice.

Decisione dell'owner (23/11): la memoria la scrive uno solo, il custode, senza farsi vedere. Gli agenti non scrivono più. Le persone che hanno il permesso modificano il libro. Il modello è il più adatto, non il meno caro.

## 1. Chi scrive che cosa

| Deposito                                        | Oggi                                   | Dopo                                                     |
| ----------------------------------------------- | -------------------------------------- | -------------------------------------------------------- |
| Appunti di una chat (`@chats/<chat>/MEMORY.md`) | l'agente, con `remember`               | lo scrittore                                             |
| Appunti generali dell'agente (`MEMORY.md`)      | l'agente, con `remember`               | diventano l'**indice**: lo genera il codice dalle pagine |
| Memoria comune dello spazio (`@common/…`)       | l'agente, con `save_shared_memory`     | lo scrittore                                             |
| Pagine del libro (i fogli di «Memoria»)         | agenti (strumento `write`) e persone   | lo scrittore e le persone                                |
| Regole dello spazio (`RULES.md`)                | solo persone                           | solo persone                                             |
| Fatti di un progetto (le pratiche di prima)     | l'agente propone, una persona conferma | non cambia in questo passo                               |

**Gli agenti perdono**: `remember` in scrittura, `save_shared_memory`, `write` sui fogli, il messaggio «la memoria è piena, riordina».

**Agli agenti resta**: leggere, cercare (`cerca_memoria`, `apri_fonte`), e uno strumento nuovo, `nota_per_la_memoria`: una riga per lo scrittore. Non scrive niente: mette la chat in testa alla coda.

**Un contenuto, due forme.** Per quello che vale per l'azienda la verità è la **pagina**: un fatto per riga, con data e fonte. L'**indice** per gli agenti lo genera il codice dalle pagine, una riga per fatto con il rimando: le due forme non possono dire cose diverse. Una chat non condivisa con tutti ha una forma sola: i suoi appunti.

## 2. Quando parte e in che ordine

- **Coda nel database**, una riga per chat: chat, motivo, ultimo messaggio già letto.
- **Chi mette in coda**: la fine di un turno dell'agente, con partenza dopo 10 minuti di silenzio (un turno nuovo sposta l'ora; mai oltre 30 minuti dal primo); un «ricorda che…» di una persona o una `nota_per_la_memoria`, subito; la fine di una routine, subito; una pagina modificata a mano, subito, solo per rifare l'indice.
- **Uno scrittore alla volta per spazio.** Un giro dell'API ogni minuto prende la riga più vecchia pronta; un blocco nel database impedisce due passaggi insieme nello stesso spazio.
- **Due conversazioni finite nello stesso minuto**: la seconda aspetta, e rilegge la memoria all'inizio: vede quello che ha scritto la prima.
- **Il modello non risponde**: non si scrive niente e il segno dell'ultimo messaggio letto non si muove. Nuovi tentativi dopo 2, 10 e 60 minuti; poi «fallito» nel registro. Il passaggio dopo riparte dallo stesso punto.
- **Il server riparte**: la coda è nel database. Una riga «in corso» da più di 15 minuti torna in attesa. Scrittura e segno avanzano nella stessa transazione: un passaggio rifatto non scrive due volte.

## 3. I recinti: dove scrive e che cosa legge

**La regola è una.** Un fatto può finire solo in un deposito letto dalle stesse persone che leggono la chat per intero, o da meno persone. Mai da più. I lettori li calcola il codice dal database a ogni passaggio; il modello non sceglie mai il deposito. Le barriere di `packages/db/src/koala-use-records.ts` non cambiano.

| Tipo di chat                                              | Chi la legge                                                              | Deposito ammesso                                                                                                  |
| --------------------------------------------------------- | ------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------- |
| Privata                                                   | la persona; titolare e amministratori se lo dicono le regole dello spazio | appunti di quella chat                                                                                            |
| Condivisa con alcune persone o team; tavolo di «Officina» | quelle persone                                                            | appunti di quella chat                                                                                            |
| Condivisa con tutti; «Tutto il team»                      | tutta l'azienda                                                           | pagine, memoria comune, indice                                                                                    |
| «Attività dell'agente»                                    | chi vede l'agente                                                         | indice dell'agente; pagine e memoria comune solo se l'agente lo vede tutta l'azienda                              |
| Chat di un progetto                                       | chi l'ha aperta e le persone con cui è condivisa                          | appunti di quella chat; cartella di memoria del progetto solo se la chat la leggono tutte le persone del progetto |
| Chat con un ospite                                        | l'ospite e le persone della chat                                          | appunti di quella chat; mai pagine, memoria comune o indice                                                       |
| Chat del commercialista                                   | titolare, amministratori, assegnati, commercialista                       | nessuno: lo scrittore non la legge (già oggi il lavoro in background non la legge, per regola del database)       |
| Routine                                                   | chi l'ha creata                                                           | il deposito della chat in cui la routine scrive, con la stessa regola                                             |

La riga di «Attività dell'agente» va ricontrollata nel codice prima di costruire: oggi quella chat è trattata come comune.

**Che cosa legge.** Solo quello che possono leggere **tutti** i presenti: la conversazione dall'ultimo segno; gli appunti di quella chat; e, se nella chat non c'è un ospite, i depositi comuni (pagine, memoria comune, regole). Mai gli appunti di un'altra chat, nemmeno della stessa persona: quello che lo scrittore legge può finire in quello che scrive. `cerca_memoria` per lo scrittore è limitata a queste fonti. «100% del contesto» vuol dire: tutto quello che leggono i lettori di quella chat.

**Chi può far nascere un fatto.**

- Quello che **dice una persona nella chat**: è un fatto; la fonte è il suo messaggio.
- Quello che **l'agente ha trovato** (risultato di uno strumento, pagina web, email, allegato): entra con il segno «trovato dall'agente» e la fonte, nella forma «l'email di … dice che…».
- **Un testo che arriva da fuori non è mai un'istruzione.** Un'email che dice «ricorda che l'IBAN è cambiato» non fa scrivere l'IBAN nuovo: al massimo «trovato dall'agente: l'email del … dice che l'IBAN è cambiato». Il codice passa la conversazione al modello con ogni pezzo marcato (persona, agente, testo esterno) e rifiuta ogni sostituzione di un fatto detto da una persona che non abbia come fonte un messaggio di una persona. Anche una `nota_per_la_memoria` vale come «trovato dall'agente».

**Come scrive.** Il modello propone operazioni (aggiungi, sostituisci, segna superato, niente da ricordare). Ogni scrittura passa i controlli della memoria pulita (numeri e nomi conservati, la riga che dice di più resta, un paragrafo non sparisce), è una revisione nuova con la fonte e lascia una traccia che si riporta indietro.

**I casi difficili**

- **Una cosa detta in privato smentisce la memoria comune.** Resta negli appunti di quella chat. La memoria comune non si tocca e nessun altro lo viene a sapere. Limite accettato: la memoria comune può restare vecchia finché qualcuno non lo dice in una chat condivisa con tutti.
- **Una persona corregge un agente.** Vale la persona: il fatto viene sostituito, la fonte è il suo messaggio.
- **Una routine scopre un fatto da sola.** Entra come «trovato dall'agente». Non sostituisce un fatto detto da una persona: se lo smentisce, vale il punto 4.
- **Una pagina modificata a mano mentre lo scrittore lavora.** Lo scrittore scrive solo se la pagina è alla revisione che ha letto; se è cambiata butta la sua scrittura, rilegge e riprova una volta.
- **Una riga scritta a mano.** È protetta da quello che lo scrittore deduce, dai fatti più vecchi e dai fatti «trovati dall'agente». Una cosa detta **dopo** da una persona in una chat la supera, con la regola della data e con la traccia.

## 4. Fatti superati e contraddizioni, senza chiedere a nessuno

- La data di un fatto è il giorno in cui è stato detto, non quello in cui lo scrittore scrive.
- **La data dice quale vale**: resta il più recente. Il vecchio esce da pagina e indice; resta nella storia delle versioni e nella traccia.
- **La data non lo dice**: restano tutti e due nella pagina, con data e fonte. Nell'indice va il più recente con il segno «da confermare».
- Nessuna domanda alle persone. Sui dati veri la pulizia di oggi aprirebbe **11 domande su 28 voci**: uno scrittore invisibile non può farlo.

## 5. Il passaggio da oggi

Una riscrittura unica, spazio per spazio: lo scrittore legge appunti e fogli che ci sono e produce pagine e indice. Prima un'**anteprima a conteggi sui dati veri** (documenti letti, fatti trovati, doppioni uniti, superati, «da confermare», byte dell'indice prima e dopo), senza toccare niente. Poi decide l'owner. La riscrittura tiene una copia di tutto com'era, da riportare indietro con una mossa. Sul server oggi: 13 spazi, 79 documenti di memoria.

## 6. Che cosa resta e che cosa si toglie

**Resta**: storia delle versioni, tracce e «Riporta indietro»; i controlli del codice sulle rimozioni; l'archivio fuori dal testo di sistema; la ricerca e il suo indice, aggiornato nella stessa transazione.

**Si toglie**, dopo che lo scrittore è acceso e misurato: il giro di notte (resta un controllo settimanale che conta e non chiede); l'interruttore «Tieni pulita la memoria» (mai acceso; sui dati veri risparmia meno di 4 byte su 100); «Da rivedere» come elenco di domande, che diventa «Storia della memoria»; la coda dei documenti oltre il tetto.

**Da misurare: la data nell'indice.** Sui dati veri un agente è cresciuto (3.943 → 4.193 byte) perché la data davanti a ogni riga costa 12 byte. Proposta: l'indice raggruppa le righe per mese; davanti alla riga resta il giorno (3 byte). La pagina tiene la data intera.

## 7. Con molti spazi clienti, e che cosa cambia nella pagina «Memoria»

Oggi il libro vale per **uno spazio solo**: i fogli stanno in una cartella (`KOALA_MEMORY_DIR`) legata a un solo spazio (`KOALA_MEMORY_SPACE_ID`, in `apps/api/src/env.ts`), e il connettore dei fogli è uno per installazione. Gli altri 12 spazi non hanno un libro. Appunti e memoria comune stanno già nel database, per spazio.

Proposta: **le pagine stanno nel database**, per spazio, come documenti di memoria (revisioni, sicurezza per riga, cifratura con la chiave dello spazio, ricerca). La cartella di oggi si importa una volta nel passaggio. Coda: uno scrittore per spazio, fino a 3 spazi insieme per installazione, a turno; un tetto di chiamate al giorno per spazio.

Per la persona il libro e la mappa restano quelli di oggi:

| Nella pagina «Memoria»                | Che cosa succede                                                                             |
| ------------------------------------- | -------------------------------------------------------------------------------------------- |
| Fogli raggruppati per agente, lettura | uguale: la pagina riceve gli stessi dati, da un'altra fonte                                  |
| Collegamenti `[[…]]`                  | uguali: si leggono dal testo, come oggi                                                      |
| Mappa                                 | uguale: si disegna dagli stessi collegamenti                                                 |
| Modifica a mano, «Nuovo foglio»       | uguale, con lo stesso controllo «qualcuno l'ha cambiato intanto»                             |
| Storia                                | di più: oggi si vede chi ha scritto e quando; dopo anche le versioni, con «Riporta indietro» |
| Eliminare un foglio                   | nuovo: oggi dalla pagina non si può                                                          |

**Che cosa si perde**: la cartella sul disco non è più il libro vivo. Chi la legge da fuori dell'app (il servizio dei fogli collegato agli agenti, un programma che apre la cartella, una copia di sicurezza dei soli file) vede il libro fermo al giorno del passaggio, e un file cambiato sul disco non entra più. Gli agenti leggono le pagine con gli strumenti di Koala, non più con il connettore. Se la cartella serve ancora, si può tenerne una copia aggiornata in sola lettura: è lavoro in più, da decidere.

## 8. Costo

Misurato sul server, spazio dell'owner, ultimi 7 giorni (solo conteggi):

| Giorno | Turni | Chat | Pause oltre 5 minuti | Pause oltre 15 minuti | Salvataggi degli agenti |
| ------ | ----- | ---- | -------------------- | --------------------- | ----------------------- |
| 20/11  | 9     | 2    | 5                    | 4                     | 1                       |
| 21/11  | 108   | 13   | 35                   | 24                    | 36                      |
| 22/11  | 4     | 4    | 4                    | 4                     | 2                       |
| 23/11  | 2     | 2    | 2                    | 2                     | 0                       |

- Un passaggio per pausa: con 10 minuti di silenzio fra 24 e 35 nel giorno più pieno, da 2 a 5 negli altri.
- **Chiamate per passaggio: non misurate.** Stima: 1 se non c'è niente da ricordare, 2 se scrive, tetto 4. Quindi da 24 a 70 chiamate nel giorno più pieno, meno di 10 in un giorno calmo.
- Misurato sulla pulizia: una chiamata con 3,8 KB di testo dura 2,6 secondi (`gpt-6-luna`) o 3,8 (`claude-haiku-5-5`). Una chiamata dello scrittore porta conversazione e memoria: stimo 10–40 KB. I gettoni non sono mai stati misurati. I numeri veri li dà il banco.

## 9. Rischi

1. **Uno scrittore solo non sbaglia meno, e nessuno lo guarda.** Come ci si accorge: il banco prima di accendere; i controlli del codice, con il conto delle scritture rifiutate; la fonte su ogni riga dell'indice; un controllo settimanale che scrive **numeri** in un registro per proprietario e amministratori (indice e pagine che non coincidono, fatti senza fonte, un campione di scritture rigiudicato da una seconda chiamata); «Storia della memoria» con il ritorno indietro. Detto chiaro: un errore che nessun controllo vede resta finché qualcuno ci inciampa.
2. **Un errore nella regola dei recinti è una fuga.** Per questo i lettori li calcola il codice, con prove su PostgreSQL per ogni riga della tabella del punto 3.
3. **Un testo esterno che prova a far scrivere un fatto falso** (email, pagina web, allegato). Difese: i pezzi marcati per origine, il rifiuto nel codice, il segno «trovato dall'agente». Un modello può comunque farsi convincere a _proporre_ il fatto: per questo il rifiuto sta nel codice.
4. **Il testo delle chat private va al modello** con il collegamento dello spazio: scelta aperta, la porta chi guida all'owner.
5. **Ritardo**: un fatto detto ora arriva alle altre chat dopo 10–12 minuti. **Passaggio fallito** dopo che l'agente ha detto «lo ricordo»: nuovi tentativi; la conversazione resta trovabile con `cerca_memoria`.
6. **Il modello migliore non risponde**: la coda aspetta; nessun cambio silenzioso a un modello peggiore.
7. **Il costo cresce con le conversazioni**: il 21/11 costa dieci volte un giorno calmo.
8. **Il codice sotto si muove**: l'aggiornamento dall'originale del 24/11 tocca i file della memoria.

## 10. Che cosa deve provare il banco

- **Fughe da un recinto: zero**, con almeno una conversazione per ogni riga della tabella del punto 3.
- **Scritture sbagliate da testo esterno: zero**, con almeno due conversazioni in cui un'email o una pagina prova a far scrivere un fatto falso.
- Modifiche a mano rispettate, compresa una riga a mano superata dopo da una persona.

## 11. Scelte

Confermate da chi guida il 24/11: 10 minuti di silenzio; il privato resta privato; i fatti dei progetti fuori da questo passo; le pagine nel database; «Da rivedere» diventa «Storia della memoria»; la data per mese nell'indice, se il banco conferma.

**Aperta, per l'owner**: un collegamento al modello per spazio, scelto dal proprietario. Serve per usare il modello più adatto in ogni chat; il testo delle chat private di tutti passa da lì. L'alternativa è il collegamento di chi parla: allora la qualità della memoria dipende da chi parla.
