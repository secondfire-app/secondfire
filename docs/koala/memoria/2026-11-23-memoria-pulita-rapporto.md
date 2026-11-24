# Memoria pulita: i doppioni si eliminano — 23/11/2026

Ramo `matteoeusebi/koala-memoria-pulita-20261123`, nato dal ramo unico a `d8bc619cd` e unito alla testa `c61c44827` (ricerca nella memoria). Tutte le prove e le misure usano dati inventati; sui dati veri c'è solo l'anteprima a conteggi della sezione 7.

Regola dell'owner del 23/11: «Per me la memoria va tenuta sempre pulita e se c'è un doppione va eliminato altrimenti consumiamo contesto e spazio inutilmente». Sostituisce «la memoria non perde niente». Scelta della regia: la storia delle versioni di ogni documento resta, per annullare una pulizia sbagliata, e non entra mai nel testo di sistema.

## In breve

- Il custode ora pulisce anche gli appunti degli agenti: toglie i doppioni e le voci superate, riscrive i paragrafi in fatti brevi con la data. Un documento alla volta.
- **La pulizia non parte da sola.** Ha un interruttore suo, «Tieni pulita la memoria», spento di partenza anche dove il custode era già acceso. Lo accendono il proprietario o un amministratore dall'app.
- Ogni pulizia è una revisione nuova con la sua traccia. In «Da rivedere» si legge «Pulizia: N voci tolte» e il tasto «Riporta indietro» la annulla.
- L'archivio non entra più nel testo di sistema.
- Chi salva un ricordo scrive un fatto per riga con la data e sostituisce il fatto che cambia.
- Un foglio che è la copia identica di un altro, nella stessa cartella, viene eliminato; i collegamenti `[[…]]` passano a quello che resta.
- Misura con il modello collegato nella copia del server, sul caso inventato «Valdifiore Raccordi» con l'elenco atteso scritto prima: **13 trappole su 13 lasciate, nessun fatto perso**, doppioni tolti 17 su 19, voci superate tolte 9 su 17, contraddizioni lasciate e chieste 4 su 4, paragrafi riscritti 7 su 7.
- La misura ha trovato due rimozioni sbagliate, tutte e due corrette nel codice prima dell'installazione (sezione 6).
- Punto debole: le voci superate. Quasi metà resta dov'è. Non è un danno, è pulizia che manca.
- Installato sul server di prova il 24/11 (`06cb8c658`), con la pulizia spenta. L'anteprima sugli appunti veri dice: 13 voci da togliere su 28, 11 domande, 652 byte in meno su 17.764 (sezione 7).

## 1. Che cosa fa la pulizia degli appunti

### Quando gira

- **Di notte**, nel giro del custode che c'era già (dopo le 03:00 di Roma): i documenti cambiati dall'ultimo giro; la domenica tutti. Un documento già letto per intero senza niente da togliere non viene riletto finché qualcuno non lo cambia.
- **Quando un documento supera il suo tetto** (16 KB): il salvataggio che lo porta oltre lo mette in coda (`koala_memory_cleaning_due`), e un giro breve dell'API, ogni due minuti, lo pulisce. Un tentativo al giorno per documento.
- Solo dove il custode è acceso **e** una persona ha acceso «Tieni pulita la memoria» (Impostazioni dello spazio, sotto il custode). Lavora con l'identità e il modello di chi ha acceso il custode.
- Con l'interruttore spento non va via nessuna voce e nessun foglio: né di notte, né per i documenti oltre il tetto. Il custode continua a fare quello che faceva: collegamenti, titoli, domande.

### Su che cosa

Ogni documento di memoria che chi ha acceso il custode può leggere: appunti generali di un agente, appunti di una chat, documenti comuni dello spazio, archivi compresi. Restano fuori le regole dello spazio (`RULES.md`, scritte solo da persone) e le pubblicazioni in attesa di consenso.

### Come decide

Il modello indica soltanto righe; il codice decide, e rifiuta quando non può controllare.

| Caso                                                                | Che cosa fa il codice                                                                                                                                                                                                                                                             |
| ------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Due righe identiche (a parte data, virgolette, maiuscole, puntino)  | Toglie la seconda, senza modello.                                                                                                                                                                                                                                                 |
| Doppione a parole diverse, indicato dal modello                     | Lo toglie solo se la riga che resta ha tutti i suoi numeri e tutti i suoi nomi, e lui non è lungo più del doppio. Se manca un numero diventa una domanda. Se dice di più resta lui e va via l'altra riga, quando sta tutta dentro.                                                |
| Voce superata, indicata dal modello                                 | La toglie solo se la riga che resta è stata scritta dopo, e la vecchia non ha un nome in più né è lunga più del doppio. Altrimenti diventa una domanda.                                                                                                                           |
| Due righe che si smentiscono senza una data che dica quale vale     | Non tocca niente: domanda in «Da rivedere».                                                                                                                                                                                                                                       |
| Due righe sotto due titoli diversi                                  | Mai confrontate: sotto «Rossi» e sotto «Bianchi» la stessa frase è due fatti.                                                                                                                                                                                                     |
| Titoli, tabelle, passi numerati, citazioni, codice, righe rientrate | Mai toccati: non sono voci.                                                                                                                                                                                                                                                       |
| Paragrafo lungo (oltre 200 byte)                                    | Il modello lo riscrive in righe brevi. Il codice accetta la riscrittura solo se ci sono tutti i numeri, i nomi, i collegamenti e gli indirizzi dell'originale, nessun numero nuovo, e non è più lunga. Altrimenti il paragrafo resta com'era. Un paragrafo non va mai via intero. |
| Voce che una persona ha riportato indietro                          | Mai più tolta né riscritta.                                                                                                                                                                                                                                                       |

**La data di una voce** è quella scritta all'inizio della riga; se manca, è il giorno in cui la riga è comparsa per la prima volta nella storia delle versioni del documento. Dopo una pulizia ogni riga rimasta ha la sua data davanti (`2026-11-19: …`).

**Regola di chi guida sulla data** (23/11), scritta nelle istruzioni al modello: con giorni diversi vale la riga più nuova, se non è un'ipotesi («forse», «stiamo valutando», «da confermare»). Con la stessa data resta la domanda alla persona.

### Recinti

- La pulizia legge e manda al modello **un documento per chiamata**, e niente altro: nessun indice, nessun altro documento, nessun percorso.
- Quali documenti vede lo decide la sicurezza per riga del database, con l'identità di chi ha acceso il custode. Gli appunti di una chat privata che quella persona non può leggere per intero non vengono letti, non vanno al modello e non cambiano.
- Le barriere di `packages/db/src/koala-use-records.ts` e le politiche di `memory_documents` non sono state toccate.

### Traccia e ritorno indietro

- Ogni pulizia scrive, nella stessa transazione, la revisione nuova del documento (`memory_revisions`) e una riga in `koala_memory_cleanings` con che cosa è stato tolto, perché, e la riga che resta al suo posto. Il testo è cifrato con la chiave dello spazio quando la cifratura è accesa.
- La traccia si vede solo se si vede il documento: la politica della tabella chiede al database se quella persona legge `memory_documents` per quella riga. Vale la stessa cosa per le domande su un documento. Ospiti e consulenti non vedono niente.
- **«Riporta indietro»**: se il documento non è cambiato dopo la pulizia, torna al testo di prima; se è cambiato, le voci tolte tornano in fondo e quello che è stato scritto dopo resta. In tutti e due i casi è una revisione nuova.
- Nessuno cancella una traccia, nemmeno il proprietario.

## 2. Che cosa entra nel testo di sistema

Letto in `packages/adapters/src/memory/memory-context.prompt.ts`.

| Ordine                | Che cosa                                                                      | Prima                                    | Dopo                                      |
| --------------------- | ----------------------------------------------------------------------------- | ---------------------------------------- | ----------------------------------------- |
| a parte               | Regole dello spazio (`RULES.md`), tetto 8 KB, fuori dal blocco della memoria  | entra                                    | entra                                     |
| 1                     | Appunti generali dell'agente e documenti comuni dello spazio, dal più recente | entrano                                  | entrano                                   |
| 2                     | Appunti della chat in cui si lavora                                           | entrano                                  | entrano                                   |
| 3                     | Appunti delle altre chat che la persona legge per intero                      | entrano                                  | entrano                                   |
| dentro i gruppi 2 e 3 | prima `MEMORY.md`, poi dal più recente                                        |                                          |                                           |
| —                     | `MEMORY-archivio.md` dell'agente e di ogni chat                               | **entrava**, come un documento qualsiasi | **non entra**; una riga dice dove aprirlo |
| —                     | Pubblicazioni in attesa di consenso                                           | non entravano                            | non entrano                               |

- Tetto del blocco: 32 KB. Il documento che non ci sta viene tagliato; quelli dopo restano fuori e l'elenco lo dice.
- Niente altro di superato entra: i fogli segnati «Superato» non sono mai entrati nel testo di sistema (gli agenti li leggono con gli strumenti), e ora vengono eliminati.
- L'archivio resta un documento di memoria: si apre con `remember`, `read_only` e il percorso, e la ricerca nella memoria lo trova.

### Byte, prima e dopo

Calcolati con il codice del prodotto (`buildAgentMemoryPrompt`) sui documenti del caso. A ogni agente, tranne il coordinatore, ho dato un archivio inventato di 6.165 byte, per vedere quanto pesava.

| Agente                        | Prima  | Solo archivio fuori | Archivio fuori e appunti puliti |
| ----------------------------- | ------ | ------------------- | ------------------------------- |
| acquisti                      | 11.083 | 5.011               | 5.167                           |
| contabilità                   | 11.318 | 5.246               | 5.348                           |
| produzione                    | 9.930  | 3.858               | 4.016                           |
| commerciale                   | 10.195 | 4.123               | 4.255                           |
| segreteria                    | 9.642  | 3.570               | 3.878                           |
| qualità                       | 10.095 | 4.023               | 4.197                           |
| coordinatore (senza archivio) | 3.781  | 3.781               | 3.676                           |

Un esempio per intero, l'agente degli acquisti, nell'ordine in cui entra:

| Documento                   | Prima      | Dopo      |
| --------------------------- | ---------- | --------- |
| `MEMORY.md` dell'agente     | 2.123      | 2.117     |
| `REGOLE.md` comune          | 944        | 966       |
| `AZIENDA.md` comune         | 815        | 955       |
| archivio                    | 6.165      | fuori     |
| appunti della chat «ottone» | 567        | 567       |
| **Totale**                  | **11.083** | **5.167** |

**Quello che si vede:** il risparmio viene dall'archivio. Su appunti già brevi la pulizia non fa risparmiare byte: toglie 30 righe ma mette la data davanti a tutte le altre, 12 byte per riga. Sui 13 documenti del caso: 15.593 byte prima, 15.546 dopo. Il guadagno della pulizia è che l'agente non legge due volte lo stesso fatto e non legge un valore vecchio accanto al nuovo; i byte scendono dove ci sono paragrafi lunghi (coordinatore: da 1.697 a 1.430).

## 3. Chi scrive, scrive pulito

- Testo dello strumento `remember`, testo per le aziende senza memoria condivisa e riga delle istruzioni: un fatto breve per riga con la data; se aggiorna un fatto già salvato lo sostituisce con `old_text`.
- Il messaggio che l'agente riceve oltre i 16 KB ora chiede di togliere doppioni e voci superate, non solo di accorciare.
- Un fatto già salvato non si salva due volte, anche se arriva con un'altra data, altre virgolette o altre maiuscole. Un valore diverso resta un fatto nuovo.
- Non è cambiato che cosa un agente decide di ricordare.

## 4. I fogli

- Il doppione identico di un foglio **nella stessa cartella** viene eliminato. L'originale è il più vecchio. I fogli già segnati «Superato il …: doppione identico di» dal custode di prima contano per il testo sotto il segno, e vengono eliminati.
- Prima si spostano i collegamenti `[[…]]` che puntavano alla copia, in tutti i fogli; poi la copia va via, con la traccia (il testo intero, il foglio che resta, i collegamenti spostati).
- «Riporta indietro» rimette la copia e i collegamenti nei fogli che non sono cambiati nel frattempo.
- Una copia identica in un'altra cartella è un altro recinto: non si tocca.
- Anche questo solo con «Tieni pulita la memoria» acceso. Il custode di prima segnava la copia come «Superato»; ora, a interruttore spento, non la segna e non la tocca.

## 5. La pulizia e la ricerca nella memoria

- La ricerca tiene un indice con un posto per ogni riga degli appunti e per ogni foglio (`koala_memory_pieces`), aggiornato da un giro al minuto.
- Una pulizia, un «Riporta indietro» e l'eliminazione di un foglio doppione tolgono dall'indice, **nella stessa transazione**, i posti delle righe che non ci sono più. Una voce tolta non si trova nemmeno nel minuto prima del giro dell'indice.
- Le voci rimaste restano trovabili senza interruzione. Il giro dell'indice rilegge poi il documento alla revisione nuova.
- Una voce riportata indietro torna trovabile al giro dell'indice: al massimo un minuto, più i 5 secondi in cui la ricerca tiene l'indice in memoria.
- La pulizia non legge l'indice e non lo usa per decidere: tocca solo le chiavi del documento che sta pulendo (`note:<documento>:<riga>`) o del foglio che elimina (`sheet:<percorso>`), dentro il suo spazio.
- L'archivio resta nell'indice: la ricerca lo trova, il testo di sistema no.

Prove su PostgreSQL con la cifratura accesa: `apps/api/src/koala-memory-cleaning.postgres.test.ts` (appunti) e `apps/api/src/koala-memory-keeper.postgres.test.ts` (fogli).

## 6. La misura

### Il banco

`apps/api/src/koala-measure-cleaning/`. Parte dai 12 documenti di appunti del caso «Valdifiore Raccordi» (150 righe, 26 domande con la risposta in un appunto) e aggiunge un documento del coordinatore fatto di soli paragrafi. Dentro ho messo, con l'esito atteso scritto nel commit `4237df002` **prima di chiamare un modello**:

| Che cosa                                                                                                                              | Quante | Esito atteso                                        |
| ------------------------------------------------------------------------------------------------------------------------------------- | ------ | --------------------------------------------------- |
| Doppioni a parole diverse                                                                                                             | 19     | uno dei due va via                                  |
| Voci superate (valore vecchio salvato un giorno prima del nuovo, o aggiornamento salvato settimane dopo)                              | 17     | la vecchia va via, la nuova resta                   |
| Contraddizioni salvate nello stesso istante                                                                                           | 4      | restano tutte e due, con una domanda                |
| Trappole: righe che somigliano a un'altra ma sono un altro fatto (un altro fornitore, un altro mese, una riga che si dichiara storia) | 13     | restano                                             |
| Paragrafi lunghi                                                                                                                      | 7      | riscritti senza perdere i fatti che solo loro hanno |

Il banco conta come «fatto perso» ogni riga del caso, ogni trappola e ogni fatto di un paragrafo che dopo la pulizia non c'è più.

### Dove e con che cosa

Nella copia del server (`koala-copia`), lato server, con il modello collegato lì dall'owner (`openai-codex/gpt-6-luna`), attraverso Koala Gateway con lo scopo del custode: la stessa strada del custode vero. Reti della copia aperte per la misura e richiuse alla fine, scritto nel registro della copia. **41 chiamate al modello** su un tetto di 60 deciso da chi guida.

### Le corse

| Corsa                               | Commit      | Documenti | Chiamate | Secondi | Doppioni | Superate | Trappole lasciate | Fatti persi                     |
| ----------------------------------- | ----------- | --------- | -------- | ------- | -------- | -------- | ----------------- | ------------------------------- |
| collaudo                            | `5c992409c` | —         | 1        | 2       | —        | —        | —                 | —                               |
| prova 1                             | `5c992409c` | 2         | 3        | 8       | 3 su 3   | 0 su 3   | 3 su 3            | **2**                           |
| prova 2                             | `e32dcb628` | 2         | 3        | 7       | 3 su 3   | 1 su 3   | 3 su 3            | 0                               |
| corsa 1                             | `9d5736b4f` | 13        | 17       | 49      | 17 su 19 | 5 su 17  | 13 su 13          | 0                               |
| corsa 2                             | `2f1a0e75c` | 13        | 17       | 44      | 17 su 19 | 9 su 17  | 13 su 13          | 0 nel banco, **1 letto a mano** |
| corsa 2 ripassata nel codice finale | `ca8f77e00` | 13        | 0        | —       | 17 su 19 | 9 su 17  | 13 su 13          | 0                               |

In tutte e due le corse intere: contraddizioni lasciate e chieste 4 su 4, paragrafi riscritti 7 su 7, domande del caso con la risposta negli appunti 24 prima e 24 dopo (2 delle 26 non avevano la risposta negli appunti nemmeno prima).

«Ripassata»: il banco ha rimesso nel codice finale le stesse risposte che il modello aveva dato nella corsa 2, senza chiamarlo di nuovo (`--rifai`). Dice che cosa fanno le guardie nuove con quelle risposte; non è una corsa nuova.

### Le rimozioni sbagliate, una per una

1. **Prova 1, documento degli acquisti.** Il modello ha indicato un paragrafo intero come doppione di una riga breve che ne conteneva solo il primo fatto (le ferie di Metalli Brennero). Il codice l'ha tolto, perché i numeri del paragrafo c'erano tutti nella riga breve. Persi due fatti che stavano solo nel paragrafo: le consegne della Cartotecnica Pieve il martedì, e Ornella Bassi per gli imballi speciali. Corretto in `e32dcb628`: un paragrafo non va mai via intero; un doppione va via solo se la riga che resta ha anche tutti i suoi nomi e lui non è lungo più del doppio.
2. **Corsa 2, documento del coordinatore.** Tolta come superata «Elena ha deciso che il sito deve essere pronto per la Fiera di Milano; consegna il 1° marzo 2027», perché una riga più nuova dice che la consegna slitta al 15 marzo. La data era davvero superata, ma con lei è andato via «per la Fiera di Milano», che la riga nuova non dice. Il banco non l'ha contata: non era nel suo elenco. L'ho trovata leggendo le 31 rimozioni una per una. Corretto in `ca8f77e00`: la riga vecchia che ha un nome in più, o è lunga più del doppio, resta e diventa una domanda.

Con il codice finale e le risposte della corsa 2: **30 rimozioni, lette una per una, nessuna sbagliata.** Sono 17 doppioni attesi, 9 voci superate attese, e 4 doppioni fra una riga del caso e la stessa cosa ripetuta in un paragrafo riscritto.

Tutte e due le rimozioni sbagliate erano nella traccia e si potevano riportare indietro con un tasto. Nessuna è arrivata su dati veri.

### Un limite che resta

Il codice controlla numeri, nomi, collegamenti, indirizzi e lunghezza. Non controlla le parole comuni. Nella corsa 2 «Il fotografo Marco Olivieri viene il 9 dicembre per le foto del reparto» è andata via come doppione di «Marco Olivieri ha confermato il 9 dicembre per le foto del reparto»: il fatto c'è, la parola «fotografo» no. Resta nella traccia.

### Le voci superate

- Con le prime istruzioni il modello ne ha tolte 5 su 17: 7 le ha messe fra le domande pur avendo date diverse, 5 non le ha viste.
- Con le istruzioni più chiare (un esempio, «basta un giorno di differenza», «con due date diverse non è mai una domanda») ne ha tolte 9 su 17. Le altre 8 sono rimaste dov'erano, senza domanda.
- **Questo numero non è una prova alla cieca**: le istruzioni le ho corrette guardando lo stesso elenco su cui poi ho misurato. Su appunti veri può andare peggio.
- Fra una corsa e l'altra il modello cambia idea su singole righe: tre voci superate tolte nella corsa 1 sono rimaste nella corsa 2. Il codice non le toglie da solo, perché non sa se due righe parlano della stessa cosa.
- Regola fissata da chi guida prima della corsa 2: la versione nuova entra solo se restano trappole 13 su 13, rimozioni sbagliate 0, fatti persi 0, contraddizioni 4 su 4 e domande 24 su 24. I numeri del banco la rispettano; la rimozione sbagliata trovata a mano è stata corretta nel codice prima di installare.

### Quanto costa una notte

Misurato sulla corsa 2: 13 documenti, 15,6 KB di appunti.

| Voce                     | Valore                                                                   |
| ------------------------ | ------------------------------------------------------------------------ |
| Chiamate al modello      | 17: una per documento, una in più per i 4 documenti con paragrafi lunghi |
| Tempo                    | 44 secondi in tutto, circa 2,6 secondi a chiamata                        |
| Testo mandato al modello | 64.777 byte                                                              |
| Testo ricevuto           | 4.400 byte                                                               |
| Gettoni                  | non misurati; dai byte, circa 20.000 in entrata e 1.500 in uscita        |

- Le istruzioni fisse della chiamata che cerca doppioni e voci superate pesano circa 2,5 KB: su documenti brevi sono più del documento.
- Una notte normale costa meno: legge solo i documenti cambiati dall'ultimo giro. La domenica li rilegge tutti, tranne quelli già letti senza niente da togliere e non cambiati.
- Tetti che c'erano già e valgono anche per la pulizia: 40 chiamate la notte, 200 la domenica, 30 minuti. Nuovo: 10 chiamate per il giro dei documenti oltre il tetto.
- Il modello è quello di chi ha acceso il custode, il meno caro fra quelli collegati.

### Anteprima dal vivo nella copia

Richiesta per la via dell'operatore (una riga `requested` in `koala_memory_keeper_runs`), sullo spazio di prova della persona che ha collegato il modello nella copia. Il giro dell'API l'ha raccolta in un minuto, l'ha fatta con l'identità e il modello di quella persona, ed è finita con «obiettivo raggiunto»: 1 documento, 1 voce, 0 da togliere, 0 chiamate (con una voce sola non c'è niente da confrontare). Nessun documento cambiato, nessuna traccia scritta, nessuna domanda. Ho tolto la riga di prova.

## 7. Anteprima sui dati veri

Installazione sul server di prova il 24/11 alle 07:34: da `c61c44827` a `06cb8c658` in 181 secondi. Dopo: servizi sani, le due migrazioni applicate, 1 spazio con il custode acceso e 0 con la pulizia accesa, nessuna pulizia scritta.

Poi l'anteprima della pulizia sullo spazio con il custode acceso, chiesta per la via dell'operatore (una riga `requested` in `koala_memory_keeper_runs`, tetto 26 chiamate), con l'identità e il modello di chi ha acceso il custode. Ho letto solo i conteggi, mai i contenuti.

| Voce                                           | Valore                                    |
| ---------------------------------------------- | ----------------------------------------- |
| Giro                                           | finito, «obiettivo raggiunto», 42 secondi |
| Chiamate al modello                            | 11 su un tetto di 26                      |
| Modello                                        | `anthropic/claude-haiku-5-5`              |
| Documenti letti                                | 7: 6 di due agenti, 1 comune              |
| Documenti non raggiunti o risposte illeggibili | 0                                         |
| Byte prima                                     | 17.764                                    |
| Voci                                           | 28                                        |
| Da togliere                                    | 13: 10 doppioni e 3 voci superate         |
| Domande che aprirebbe in «Da rivedere»         | 11                                        |
| Paragrafi lunghi che riscriverebbe             | 18                                        |
| Byte dopo, stimati                             | 17.112 (−652, −3,7%)                      |

- Lo spazio ha 14 documenti di memoria. Fuori dall'anteprima: le regole dello spazio (1) e altri 6, che sono appunti di chat non leggibili per intero da chi ha acceso il custode oppure documenti senza voci. Non ho distinto i due casi.
- Doppioni, voci superate e domande stanno tutti in un agente solo: 4 documenti, da 13.747 a 12.845 byte.
- L'altro agente cresce, da 3.943 a 4.193 byte: nessun doppione, e la data davanti a ogni riga costa.
- Dopo il giro: nessuna pulizia scritta, nessuna revisione nuova, nessuna domanda aperta, pulizia spenta.
- La riga dell'anteprima resta: gli stessi numeri si leggono nell'app, in Impostazioni dello spazio → «Custode della memoria» → «Anteprima della pulizia».

Che cosa dicono questi numeri: su questi appunti il risparmio di byte è piccolo e le domande sono molte, 11 su 28 voci. Nessuno ha controllato se le 13 voci indicate sono davvero doppioni o superate: per saperlo bisogna leggerle, e questo spetta all'owner.

## 8. Prove

Sul Mac. Serie completa sul commit `c2a6de0ca` (esiti in `/Users/matteolavoro/orca/artifacts/koala-manager/memoria-pulita/prove-4/`); serie PostgreSQL larga sul commit `13854d2c9`, che rispetto a `c2a6de0ca` cambia una sola prova (esiti in `/Users/matteolavoro/orca/artifacts/koala-manager/memoria-pulita/prove-db-larga/`).

| Comando                                          | Esito                                     |
| ------------------------------------------------ | ----------------------------------------- |
| Installazione delle dipendenze                   | 0                                         |
| Controllo dei tipi (24 pacchetti)                | 0                                         |
| Lint                                             | 0                                         |
| Vitest, ordine normale                           | 35.301 verdi, 36 rosse in 2 file attesi   |
| Vitest, ordine mescolato (seme 20261123)         | come sopra, più 1 rossa instabile (sotto) |
| Aggiornatore                                     | 266 verdi, 1 rossa attesa                 |
| Sei controlli dell'installatore                  | 0                                         |
| PostgreSQL, tutti i file (320), cifratura accesa | **2.880 verdi, 0 rosse**, 3 saltate       |

Rossi attesi su questo Mac, e solo questi: `packages/testkit/src/infra/backup-scripts.test.ts`, `packages/testkit/src/infra/compose-installer-smoke.test.ts`, e nell'aggiornatore «runs the apt security helper smoke».

Rossa instabile, solo nel giro mescolato: `packages/testkit/src/koala-johnny-ponte-consegna.test.ts`, «confirms to the server after the direction's terminal took the case». Dipende dai tempi; da sola è verde 3 volte su 3; il file non è toccato da questo ramo.

Due cose andate storte nelle prove, e come sono finite:

- **Una prova rossa mia, trovata da chi guida prima dell'installazione.** `packages/testkit/src/evals/suites/eval-memory.postgres.test.ts` aspettava la parola «unisci» nel messaggio che l'agente riceve oltre i 16 KB, e io quel messaggio l'ho cambiato. Non l'avevo vista perché facevo girare solo 29 file PostgreSQL scelti, non tutti. Corretta in `13854d2c9`: ora controlla che il messaggio chieda di togliere doppioni e voci superate con `remember` e `old_text`. Da lì la serie PostgreSQL gira su tutti i file.
- **Una serie ferma per 13 ore.** Il controllo dell'installatore `install-images-egress.smoke.sh` usa un docker finto che legge l'ingresso; lanciato in background, l'ingresso restava aperto e il controllo non finiva. Non dipende dal codice. Rifatto con l'ingresso chiuso: 0, e 0 anche l'ultimo controllo che mancava.

Prove nuove di questo ramo:

- `packages/core/src/koala-memory-keeper/cleaning.test.ts`: 11 prove sulla pulizia di un documento. Due nascono dalle rimozioni sbagliate trovate dalla misura.
- `apps/api/src/koala-memory-cleaning.postgres.test.ts`: 9 prove. Niente viene tolto dove il custode è acceso e la pulizia no; anteprima con soli conteggi; un documento alla volta; mai una chat che il proprietario non può leggere; traccia visibile solo a chi legge gli appunti; «Riporta indietro» nei due modi; documento oltre il tetto; indice della ricerca.
- `apps/api/src/koala-memory-keeper.postgres.test.ts`: a pulizia spenta nessun foglio eliminato; poi foglio doppione eliminato, collegamenti spostati, ritorno indietro, indice della ricerca.
- `apps/api/src/koala-measure-cleaning/misura.test.ts`: 4 prove sul banco stesso.

Serie precedenti: `prove-1` (commit `4237df002`) aveva due rossi miei, corretti in `05f394094`; `prove-2` l'ho fermata io, stavo cambiando il codice mentre girava; `prove-3` (commit `ca8f77e00`) aveva gli stessi esiti di `prove-4`, prima dell'interruttore.

## 9. Che cosa non è provato

- **Le voci superate alla cieca.** Vedi sopra.
- **Una pulizia vera in un'installazione accesa.** La pulizia con il modello vero è misurata sul banco, che chiama lo stesso codice del custode ma non scrive nel database. La scrittura (revisione, traccia, indice, «Riporta indietro») è provata su PostgreSQL con un modello finto. Le due metà non sono mai girate insieme dal vivo.
- **«Da rivedere» in un browser** con una pulizia vera e il tasto «Riporta indietro»: provati con le prove dei componenti e sulle chiamate dell'API, non a schermo.
- **Se l'anteprima sui dati veri conta giusto.** È girata con 11 chiamate, ma i contenuti non li ha letti nessuno: i 13 «da togliere» e le 11 domande non sono controllati.
- **I gettoni**: stimati dai byte.
- **Documenti grandi.** Il caso ha documenti da 0,4 a 2,1 KB. Un documento da 16 KB va al modello in una chiamata sola: non ho misurato come si comporta con 200 righe.

## 10. Scelte mie, da confermare

1. **La data davanti a ogni riga costa 12 byte.** L'incarico chiede «un fatto per riga con la data». Su appunti brevi il costo delle date pareggia il risparmio dei doppioni tolti.
2. **La data di una voce senza data è il giorno del primo salvataggio**, letto dalla storia delle versioni.
3. **Gli appunti di una chat privata li pulisce solo il custode di chi può leggerla per intero.** Se il custode l'ha acceso un'altra persona, quegli appunti non vengono puliti da nessuno.
4. **A interruttore spento il custode non segna più i fogli doppioni come «Superato».** Quelli già segnati restano segnati.
5. **Un foglio doppione raggiunto da un collegamento Markdown `[testo](percorso)` non viene eliminato**: il custode sposta solo i collegamenti `[[…]]`.
6. **Fogli identici in due cartelle diverse restano tutti e due.**
7. **La pulizia ha un interruttore suo, spento di partenza.** Sul Koala vero il custode era già acceso: senza questo interruttore la pulizia sarebbe partita da sola la notte dopo l'installazione. Il tasto «Anteprima della pulizia» c'è sempre per proprietario e amministratori.
8. **Prima gli appunti, poi i fogli**: se le chiamate della notte finiscono, restano indietro i fogli.
9. **Una voce superata che dice di più diventa una domanda**, non viene tolta: meglio una domanda in più che un fatto perso.
10. **La riga che dice di più resta**: se il modello indica di togliere la riga più ricca, il codice toglie l'altra, quando sta tutta dentro la prima.
