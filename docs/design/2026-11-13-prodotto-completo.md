# Koala Manager — progetto del prodotto completo

Stato: **proposta del director, corretta dopo la rilettura indipendente del 13/11** (5 problemi alti, 18 medi, 3 bassi: [rapporto](./2026-11-13-prodotto-completo-rilettura.md)). La fase 0 è avviata su richiesta dell'owner. Nulla è comprato.
Data: 13/11/2026.

Richiesta dell'owner (13/11): «devo realizzare una versione di koala funzionante di base bisogna che incominciamo ad addestrare gli agenti e fare qualche test»; poi: «voglio che aggiungi tutto quello necessario per avere un prodotto completo specialmente la memoria e l'apprendimento».

Fonti: requisiti approvati delle 12 tavole del 09/11 (`/Users/matteolavoro/orca/director/state/prompts/koala-manager-flussi-20261109.txt`), rapporto di verifica di Rakazo del 12/11, piano dello stack del 12/11 (direzione A), decisioni dell'owner del 12 e 13/11.

---

## 1. Prima pagina per l'owner

### Che cos'è

Koala Manager è il posto dove le persone di un'azienda lavorano insieme a dei dipendenti virtuali (legale, segretaria, commerciale, magazzino, e quelli fatti su misura). A prodotto completo, ogni dipendente virtuale sa per chi lavora, conosce i documenti dell'azienda, ricorda quello che ha imparato, usa solo gli strumenti che gli sono stati dati e chiede il permesso quando serve.

Koala stessa è la prima azienda dentro il prodotto: il team Koala lo usa per costruire, provare e pubblicare i dipendenti virtuali che poi arrivano ai clienti.

### I pezzi

| # | Pezzo | A cosa serve | Fase |
|---|---|---|---|
| 1 | Accesso, azienda e reparti | Ognuno entra con il suo nome e il suo reparto; ogni azienda vede solo il suo | 0 |
| 2 | Officina degli agenti | Creare un dipendente virtuale: istruzioni, documenti, versioni | 0 |
| 3 | Documenti | L'agente risponde con le regole vere dell'azienda e dice da dove le ha prese | 0 |
| 4 | Chat personali e stanze condivise | Più persone e più agenti nella stessa stanza, con file e testo comuni | 0 |
| 5 | Traccia di ogni risposta | Sapere sempre quali istruzioni, documenti, ricordi e modello ha usato | 0 |
| 6 | Banco di prova | Domande con la risposta giusta, provate prima di ogni modifica | 0 |
| 7 | **Memoria** | Quello che l'agente ricorda, diviso per persona, lavoro, reparto, azienda | 1 |
| 8 | **Apprendimento** | Le correzioni diventano ricordi, regole e nuove prove, che fermano lo stesso errore prima che esca | 2 |
| 9 | Deleghe e approvazioni | Chi può chiedere cosa, chi approva, fino a che importo | 3 |
| 10 | Attività fra reparti e attività a orario | Un lavoro che passa di mano, con approvazione sulla versione esatta | 3 |
| 11 | Strumenti e computer | L'agente fa le cose, non solo risponde: programmi, siti, posta | 4 |
| 12 | Difese | Segnala le istruzioni nascoste nei documenti; conferma prima di un'azione verso l'esterno | Dalla 0, complete nella 4 |
| 13 | Koala Gateway e costi | Dati personali coperti, modello giusto per ogni domanda, tetto di spesa per azienda | 5 |
| 14 | Supervisione | Il titolare sceglie quanto può vedere, con registro degli accessi | 6 |
| 15 | Miglioramenti Koala | Gli agenti standard migliorano per tutti, con soli numeri e categorie scelti dal cliente | 6 |
| 16 | Più aziende clienti | Ingresso di un cliente, database dedicato a pagamento | 6 |
| 17 | Pilota, copie, sorveglianza, app per computer e telefono | Il prodotto pronto per il primo cliente | 7 |

### La memoria, in parole semplici

- La chat non è la memoria. Una chat è una conversazione; un ricordo è una frase scelta, con una fonte e una data.
- Ogni ricordo ha un posto: **della persona** (le sue preferenze), **del lavoro** (cosa si è deciso in quell'attività), **del reparto** (le procedure), **dell'azienda** (quello che vale per tutti), **di Koala** (gli aggiornamenti professionali che arrivano dal catalogo).
- Un ricordo può riguardare un soggetto preciso, per esempio un cliente dell'azienda.
- Un'ipotesi non diventa mai una regola da sola. Resta separata, segnata come «da confermare», finché una persona autorizzata non la approva.
- Si può far dimenticare. Cancellare una chat e far dimenticare un'informazione sono due gesti diversi, e il prodotto lo dice.
- Nessun ricordo nascosto: ogni ricordo si può leggere, ha un proprietario umano e dice da dove viene.

### L'apprendimento, in parole semplici

Il modello non si riaddestra. L'agente migliora perché cambiano quattro cose intorno al modello: i ricordi, le procedure, le sue istruzioni e le sue prove.

1. Una persona corregge l'agente.
2. Il prodotto chiede dove vale la correzione: «Solo questo lavoro», «Questo cliente», «Proponi regola di reparto».
3. Se è una regola, va a chi può approvarla.
4. Una volta approvata, l'agente la segue e la regola vecchia resta nello storico come superata.
5. L'errore confermato diventa una prova in più: nessuna nuova versione dell'agente esce se non la supera.

Gli agenti standard migliorano anche fra aziende, ma solo con numeri e categorie che il cliente ha scelto di condividere: mai chat, mai documenti.

### Ordine di costruzione

Otto fasi, da 0 a 7. Ogni fase si chiude con una prova vera che puoi vedere. Non do date: le fasi si misurano sulle prove superate.

Il prodotto è in rete fin dal primo passo, appena apri gli account. Il team a distanza può lavorarci davvero dalla fine della fase 0.

### Cosa devi decidere tu

| Decisione | Quando serve |
|---|---|
| Spesa per i modelli (senza, gli agenti non rispondono) | Fase 0 |
| Account per metterlo in rete: prima Vercel e Supabase, più avanti Render | Subito |
| Se la supervisione completa comprende anche i ricordi personali | Prima di venderla |
| Uso di documenti veri di Koala o dei clienti | Prima di caricarne uno |
| Unire il lavoro nel ramo principale di Koala Manager | A ogni fase chiusa |
| Parere di un legale: supervisione, dati fuori dall'Unione Europea, conservazione | Prima del primo cliente |
| Persona tecnica per guasti e recuperi | Prima del primo cliente |

### Cosa non c'è

- Nessun riaddestramento del modello.
- Nessun voto alle persone: il prodotto misura il lavoro degli agenti, non i dipendenti umani.
- Nessuna promessa di conformità legale: dove serve un legale è scritto.
- Nessuna data di consegna.

### Parole usate

- **Owner:** il titolare di Koala, cioè tu.
- **Agente:** un dipendente virtuale.
- **Modello:** il programma di intelligenza artificiale che scrive le risposte dell'agente.
- **Traccia:** la scheda che dice come è nata una risposta.
- **Catalogo:** l'elenco degli agenti standard fatti da Koala.
- **Database dedicato:** un archivio riservato a una sola azienda cliente.
- **Gateway:** il servizio di Koala che copre i dati personali e sceglie il modello.
- **Ramo principale:** la versione ufficiale del prodotto.

---

## 2. Decisioni dell'owner già prese

| Data | Decisione | Parole dell'owner |
|---|---|---|
| 05/11 | Marca Koala Manager; due prodotti, Manager e Gateway | — |
| 09/11 | 12 tavole dei flussi sulla direzione B+C, con regole su dati e memoria | — |
| 12/11 | Riuso selettivo di Rakazo: cuore proprio, da Rakazo solo le parti riusabili | «1» |
| 12/11 | 50 aziende clienti nei primi 12 mesi | «50» |
| 12/11 | Prima la scalabilità; Vercel e Supabase valutati come proposta | «voglio che trovi una soluzione scalabile perchè no vercel e no supabase?» |
| 12/11 | Database condiviso di base, dedicato a pagamento | «condiviso di base e dedicato a pagamento» |
| 12/11 | Supervisione delle chat scelta da ogni azienda | «voglio che sia modulabile e selezionabile se l'amministratore/titolare voglia accesso completo o parziale» |
| 13/11 | Versione di base funzionante, per addestrare e provare gli agenti | vedi sopra |
| 13/11 | Prodotto completo, con memoria e apprendimento | vedi sopra |

Regole ereditate dalle tavole approvate, vincolanti per tutto il documento:

- I permessi filtrano i documenti e i ricordi **prima** che arrivino al modello.
- Ciò che deriva da un documento riservato eredita la stessa riservatezza.
- Se un permesso non si può verificare, l'uso si mette in pausa.
- Un'approvazione vale per la versione esatta di un documento; un documento modificato va riapprovato.
- Un nuovo aggiornamento di Koala non sovrascrive una procedura locale e non allarga i permessi.
- Le chat personali di chi lascia l'azienda non passano al sostituto.
- Una risposta visibile a più persone usa solo fonti che tutte quelle persone possono vedere.
- L'amministratore tecnico gestisce persone e impostazioni; non ha accesso automatico ai contenuti.

---

## 3. Architettura

```mermaid
flowchart TB
  subgraph Persone
    W[App web]
    D[App computer e telefono - fase 7]
  end
  subgraph Koala Manager
    S[Schermate]
    C[Servizio centrale: identità, permessi, chat, attività]
    M[Motore: lavori degli agenti e lavori in sottofondo]
    ME[Memoria e apprendimento]
    K[Documenti e indice]
    T[Tracce e banco di prova]
  end
  subgraph Dati
    DB[(Database con separazione per azienda)]
    F[(File)]
  end
  G[Koala Gateway: copertura dati, scelta del modello, acquisto]
  X[Strumenti e computer degli agenti]
  W --> S --> C
  D --> S
  C --> DB
  C --> F
  C --> M
  M --> ME
  M --> K
  M --> T
  M --> G
  M --> X
  ME --> DB
  K --> DB
  T --> DB
```

Regola di confine: il Manager non tiene le chiavi dei venditori di modelli e non vede la mappa di copertura dei dati. Tutte le chiamate ai modelli, comprese quelle della memoria e dell'indice, passano da un solo collegamento compatibile OpenAI. Finché il Gateway non ha il suo servizio, quel collegamento punta a un fornitore scelto dall'owner; è un'eccezione provvisoria e dichiarata a questo confine: la chiave di quel fornitore sta solo fra i segreti del server del Manager e viene tolta al passaggio al Gateway. Il passaggio al Gateway non è un semplice cambio di indirizzo: serve un contratto minimo concordato e provato (accesso, risposta a flusso, strumenti, errori, annullamento, consumi, modello usato davvero, indice per significato). Fino ad allora si prova contro un sostituto che rispetta lo stesso contratto.

---

## 4. Dati di base

Ogni riga del database porta l'azienda a cui appartiene. La separazione fra aziende è imposta dal database stesso (regole di accesso per riga), non dal codice delle schermate. Una prova automatica verifica a ogni modifica che un utente dell'azienda A non legga e non scriva nulla dell'azienda B, su ogni superficie: righe, file e collegamenti per scaricarli, eventi in tempo reale, coda dei lavori, computer degli agenti, passaggio fra database condiviso e dedicato. I lavori in sottofondo agiscono con l'identità per cui lavorano e con ruoli di servizio limitati.

Oggetti principali:

- **Azienda**, **persona**, **reparto**, **ruolo**, **delega** (chi può approvare cosa, fino a quale limite).
- **Agente** e **versione dell'agente** (istruzioni, documenti, strumenti, modello richiesto, prove superate).
- **Chat personale**, **stanza condivisa**, **messaggio**, **allegato**.
- **Attività** (lavoro con responsabile umano, esecutore, passaggi fra reparti, approvazioni).
- **Documento** e **versione del documento**, con origine (collegato, caricato, bozza generata) e gruppi di accesso.
- **Ricordo**, **proposta**, **contraddizione**, **correzione** (sezioni 7 e 8).
- **Traccia**, **caso di prova**, **esecuzione di prova**, **competenza** (sezione 13).

---

## 5. Agenti e officina

Un agente è una scheda con versioni. Ogni versione contiene:

1. Istruzioni del ruolo: cosa fa, cosa non fa, come risponde, quando si ferma e chiede.
2. Documenti di conoscenza assegnati.
3. Strumenti e fonti permessi.
4. Livello di modello richiesto (il modello preciso lo sceglie il Gateway).
5. Casi di prova e risultato dell'ultima esecuzione.

Tre origini:

- **Standard**: costruito da Koala nell'azienda zero, pubblicato nel catalogo.
- **Adattato**: copia di uno standard dentro un'azienda cliente, con i suoi documenti e le sue procedure. Riceve gli aggiornamenti dello standard come proposta, mai in automatico.
- **Su misura**: costruito per una sola azienda, dentro il suo spazio. Il team Koala ci entra solo con un permesso del cliente, a tempo, registrato.

Pubblicare una versione richiede che tutte le prove bloccanti siano superate. Ogni versione pubblicata si può ritirare tornando alla precedente.

---

## 6. Documenti

Percorso di un documento:

1. Arriva (caricato, collegato da una cartella esterna, o bozza generata) con origine, versione e gruppi di accesso.
2. Viene diviso in pezzi e indicizzato, per significato e per parole.
3. A ogni domanda il sistema cerca i pezzi giusti **solo fra quelli che la persona che chiede può vedere**. Se la risposta sarà letta da più persone (stanza condivisa, attività), valgono solo i pezzi che **tutti i destinatari** possono vedere.
4. La risposta cita documento, versione e punto.
5. Se il documento cambia, i pezzi vecchi escono dall'indice; i ricordi e le prove nati dalla versione vecchia sono sospesi finché qualcuno li riconferma; i lavori in corso che la usavano si fermano e avvisano. Se il permesso non è verificabile, l'uso si ferma.

Il contenuto di un documento è sempre trattato come dato, mai come istruzione (sezione 11).

**Scheda del file.** Ogni file mostra: se è un originale esterno collegato, un file caricato o una bozza generata; i permessi ereditati dalla fonte; l'ultima sincronizzazione; la versione; il collegamento all'originale. Le fonti collegate si leggono e non si modificano: l'originale resta dov'è. Una bozza ha una destinazione e un pubblico dichiarati. Una copia di lavoro è distinta dall'originale e lo dice.

**Modifiche contemporanee.** Chi salva parte da una versione precisa. Se nel frattempo è cambiata, il conflitto si vede e si sceglie o si unisce in modo esplicito; nasce una versione nuova, da riapprovare se era approvata. Nessuna sovrascrittura silenziosa.

**Acquisizione.** Formati e dimensioni ammessi sono dichiarati; file illeggibili, doppioni ed errori di importazione sono visibili con il loro stato. Scansioni e immagini sono escluse finché non si decide di leggerne il testo.

---

## 7. Memoria

### 7.1 Principi

1. La chat non è memoria. Le chat si conservano come chat; i ricordi stanno in un archivio a parte.
2. Ogni ricordo ha: contenuto, tipo, ambito, soggetto, pubblico, fonti, data, stato, validità, e quattro identità distinte: chi l'ha scritto, di chi parla, chi ne è proprietario, chi l'ha verificato.
3. Nessun ricordo nascosto: non esiste una memoria privata dell'agente che le persone non possano leggere.
4. Un'ipotesi non diventa regola in silenzio.
5. Niente giudizi dedotti sulle persone.
6. L'ambito organizza la memoria; non concede da solo diritti (7.2 e 7.5).
7. Sulle persone si ricorda il meno possibile. Un'informazione su una persona scritta da un'altra non è una sua preferenza: resta un'ipotesi finché l'interessato o chi ne ha titolo non la conferma, e l'interessato può chiederne la correzione o la rimozione.

### 7.2 Ambiti

| Ambito | Contiene | Chi lo vede | Chi lo conferma |
|---|---|---|---|
| Persona | Preferenze di lavoro di una persona | Solo quella persona | La persona stessa |
| Lavoro | Decisioni e fatti di una attività o di una stanza | I partecipanti | Il responsabile del lavoro |
| Reparto | Procedure del reparto | Il reparto | Il capo reparto, entro la sua delega |
| Azienda | Conoscenza valida per tutti | Tutta l'azienda | Il titolare o un delegato |
| Koala | Aggiornamenti professionali del catalogo | Chi usa quell'agente | Chi nell'azienda accetta l'aggiornamento |

In più ogni ricordo può riferirsi a un **soggetto**: un cliente dell'azienda, un fornitore, un prodotto. È ciò che rende possibile la correzione «Questo cliente». Il soggetto è un'etichetta, non un ambito e non un permesso: un ricordo su un cliente appartiene comunque a un ambito, di solito Lavoro o Reparto, e ne segue le regole.

La colonna «Chi lo vede» indica il pubblico massimo. Il **pubblico effettivo** di ogni ricordo è l'intersezione di quattro cose: l'ambito, le autorizzazioni del singolo ricordo, i permessi attuali di tutte le sue fonti, i destinatari della risposta. Un ricordo nato da un documento riservato resta riservato come quel documento, in qualunque ambito sia. Se una fonte non è verificabile, il ricordo è sospeso.

Alla chiusura di un'attività la memoria d'ambito Lavoro si archivia: resta leggibile a chi partecipava e non entra nei lavori nuovi. Per portarla altrove serve una proposta verso il reparto o l'azienda.

### 7.3 Stati di un ricordo

```mermaid
stateDiagram-v2
  [*] --> Ipotesi: dedotto dal sistema
  [*] --> Proposta: chiesto da chi non può confermare
  [*] --> Verificato: detto da chi ha titolo per quell'ambito
  Ipotesi --> Verificato: confermato
  Ipotesi --> Scartato: rifiutato
  Proposta --> Verificato: approvato
  Proposta --> Scartato: rifiutato
  Verificato --> Sospeso: fonte cambiata o non verificabile
  Sospeso --> Verificato: riconfermato
  Verificato --> Superato: sostituito da uno nuovo
  Verificato --> Scaduto: validità finita
  Scaduto --> Verificato: rinnovato da chi può confermare
  Verificato --> Revocato: fatto dimenticare
  Ipotesi --> Revocato
  Proposta --> Revocato
  Sospeso --> Revocato
  Scaduto --> Revocato
  Superato --> Revocato
```

Solo i ricordi verificati e validi entrano nelle risposte come fatti. Le ipotesi compaiono in una sezione separata e possono essere proposte alla persona («Vuoi che lo ricordi?»), mai usate come regola. Un ricordo può avere una data di inizio: prima di quella data non vale. Quando due ricordi doppi si uniscono, il risultato conserva tutte le fonti e tutte le restrizioni di entrambi.

### 7.4 Come nasce un ricordo

- **Richiesta esplicita:** «ricordati che…». Entra verificato se chi lo dice può confermare quell'ambito; altrimenti diventa una proposta.
- **Osservazione autorizzata:** alla chiusura di una conversazione o di un'attività, un lavoro in sottofondo estrae i candidati con uno schema fisso (contenuto, tipo, ambito proposto, soggetto, fonte precisa). Una regola scritta, non il modello, decide lo stato iniziale.
- **Correzione:** vedi sezione 8.
- **Documento:** una procedura approvata genera ricordi di reparto o di azienda legati alla versione del documento.
- **Aggiornamento di Koala:** arriva come proposta nell'ambito Koala.

### 7.5 Come si usa un ricordo

A ogni risposta, in quest'ordine:

1. Identità e ruolo di chi chiede stabiliscono quali ambiti sono leggibili.
2. Il database restituisce solo i ricordi verificati e validi il cui pubblico effettivo (7.2) comprende chi chiede e tutti i destinatari della risposta. Il filtro avviene nel database, prima del modello, e controlla anche lo stato di revoca e i permessi attuali delle fonti.
3. Fra quelli si scelgono i più pertinenti, per significato e per parole.
4. Se due ricordi si contraddicono: un vincolo approvato (procedura, soglia, limite) prevale su preferenze ed eccezioni, anche se sono più specifiche; un'eccezione a un vincolo vale solo se approvata da chi ha la delega per concederla, sulla versione esatta; fra indicazioni dello stesso rango lo specifico prevale sul generale; a parità, l'agente non sceglie: dichiara il contrasto, chiede, e apre una contraddizione.
5. I ricordi scelti entrano nella risposta con la loro fonte.
6. La traccia della risposta registra quali ricordi sono stati usati.

### 7.6 Contraddizioni e cambi di procedura

Quando un documento o un ricordo nuovo contrasta con uno verificato, dello stesso ambito o di un altro, il sistema apre una contraddizione con: vecchio, nuovo, provenienza, data di efficacia, lavori toccati. Chi è autorizzato confronta e sceglie: approva, corregge, rifiuta. Il vecchio diventa «superato» alla data di efficacia del nuovo, non prima, e resta nello storico: non c'è mai un periodo senza regola. Nessuna promozione automatica.

### 7.7 Dimenticare

- **Cancellare una chat** toglie la conversazione. I ricordi verificati che ne erano nati restano, con la fonte segnata come rimossa. Della fonte restano data, autore e permessi che aveva: servono a verificare il pubblico del ricordo. Se non bastano, il ricordo è sospeso finché una persona non lo riconferma; nessun diritto si allarga da solo.
- **Far dimenticare un'informazione** revoca il ricordo. La revoca vale subito: ogni lettura, ogni risposta in uscita e ogni scrittura di un lavoro in sottofondo controlla lo stato di revoca prima di usare o salvare qualcosa. Poi parte la pulizia di ciò che ne deriva: riassunti, ricordi derivati, indici, risposte già pronte, casi di prova, contesto delle chat ancora aperte. Resta un segno che vieta di ricreare lo stesso ricordo dalla stessa fonte. Le copie già uscite (file scaricati, messaggi inviati) non si possono richiamare, e il prodotto lo dice; un ripristino da una copia di sicurezza riapplica le revoche.
- Il prodotto spiega con onestà quando un'informazione deve restare per un obbligo di conservazione. Non indica durate di legge valide per tutti: quelle le fissa l'azienda con il suo legale. Ciò che resta per obbligo sta in un archivio separato: non alimenta più il modello, si legge solo con un'autorizzazione specifica, e la schermata mostra esito, motivo, chi può ancora accedere e quando scade. Il registro conserva chi ha fatto cosa e quando, non il testo personale che non serve.
- All'uscita di una persona: le sue chat personali non passano al sostituto; i risultati di lavoro restano all'azienda; i ricordi d'ambito Persona seguono la regola scelta dall'azienda.

### 7.8 Lavori in sottofondo della memoria

Estrazione dei candidati; unione dei doppioni; ricerca delle contraddizioni; scadenze e proposte di rinnovo; propagazione delle revoche; rifacimento degli indici. Ognuno lascia un evento nel registro della memoria.

---

## 8. Apprendimento

### 8.1 Il ciclo

Osserva → Classifica → Proponi → Prova → Approva → Applica → Misura.

| Passo | Che cosa succede |
|---|---|
| Osserva | Correzioni delle persone, esiti dei lavori, risultati delle prove, tracce |
| Classifica | Dove vale («Solo questo lavoro», «Questo cliente», «Proponi regola di reparto») e da dove viene l'errore (istruzioni, documento, ricordo, strumento, modello) |
| Proponi | Un ricordo, un cambio di procedura, un cambio alle istruzioni dell'agente, un nuovo caso di prova. Restano candidati, con autore e fonte, finché non sono approvati |
| Prova | Il pacchetto candidato (istruzioni, ricordi, procedure) gira sul banco di prova prima di diventare attivo |
| Approva | La persona per le sue preferenze; il responsabile per il lavoro; il capo reparto entro delega; il titolare per l'azienda; il team Koala per il catalogo |
| Applica | Nuovo ricordo verificato o nuova versione dell'agente |
| Misura | L'effetto si misura sui lavori successivi; la modifica si può ritirare |

### 8.2 I quattro canali

**A. Apprendimento dell'azienda (memoria).** Una correzione ha tre attributi separati: dove vale (ambito), di chi o di che cosa parla (soggetto), che cos'è (preferenza, fatto, eccezione, regola). «Solo questo lavoro» e «Questo cliente» diventano ricordi subito, cioè senza un secondo approvatore ma dopo i controlli automatici su permessi e contrasti, solo se chi corregge ha l'autorità su quel lavoro e la correzione non tocca una regola, una soglia o un limite approvato. Se li tocca, diventa una proposta di eccezione per chi ha la delega: uno sconto del 15% a un cliente contro un limite approvato del 10% non si applica, si propone. «Proponi regola di reparto» diventa sempre una proposta da approvare.

**B. Miglioramento dell'agente (officina).** Ogni errore confermato diventa un caso di prova. Una nuova versione delle istruzioni gira su tutti i casi prima di uscire. Se ne fallisce uno bloccante, non si pubblica. Un errore è «confermato» quando lo valida chi è responsabile di quell'agente; fino ad allora il caso è un candidato e non blocca nulla. I casi già approvati non si modificano senza la stessa approvazione. Un testo ricevuto da fuori non può cambiare da solo istruzioni né criteri di giudizio.

**C. Competenze dell'agente.** Per ogni tipo di lavoro il prodotto conta: risultati verificati, errori per gravità, errori ripetuti, quota di lavori fatti sotto controllo umano. Sono misure del lavoro dell'agente. Possono suggerire a una persona di dare più o meno autonomia, ma non cambiano mai i permessi da sole.

**D. Apprendimento fra aziende (Miglioramenti Koala).** Su scelta del cliente, da un errore confermato parte un contributo fatto solo di campi fissi: categoria, conteggio, denominatore, versione dell'agente. Mai chat né documenti. Le categorie sono un elenco chiuso, senza testo libero. I gruppi piccoli e le combinazioni rare non partono: un conteggio di uno su uno farebbe riconoscere l'azienda. Koala sa quale azienda ha contribuito solo in un registro amministrativo separato, e il cliente può ritirare il contributo. I casi dettagliati restano esclusi finché non esiste una revisione dei diritti. Il cliente vede in anteprima che cosa uscirebbe e può non contribuire. Il team Koala usa i contributi per migliorare gli agenti standard. L'aggiornamento torna ai clienti come nuova versione con le prove a supporto; si prova sulle bozze; non sovrascrive le procedure locali; non allarga i permessi.

### 8.3 Limiti fissi

- L'apprendimento non allarga mai i permessi.
- Niente cambia una regola in silenzio.
- Tutto ha una versione. Ritirare una modifica riporta il pacchetto precedente, che viene riprovato con i permessi di oggi e non riporta in vita dati revocati. Ciò che è già uscito (un invio fatto, un contributo già usato) non si annulla: si fa un'azione di rimedio e lo si dice.
- Nessun riaddestramento del modello in questo progetto. Potrà essere valutato più avanti, con dati di proprietà di Koala e una base legale verificata.

---

## 9. Collaborazione

- **Chat personale:** una persona e un agente. Più chat per persona.
- **Stanza condivisa** (requisito nuovo del 13/11): più persone e uno o più agenti; messaggi, file e testo visibili a tutti i membri; un agente risponde quando viene chiamato. La stanza ha la sua memoria d'ambito Lavoro. **Regola del pubblico:** prima di rispondere nella stanza, l'agente usa solo fonti, ricordi e cronologia che tutti i membri possono vedere. Se la risposta giusta richiede una fonte che un membro non può vedere, l'agente lo dice senza rivelarla e risponde in privato a chi ha chiesto. Entrare in una stanza non dà accesso alle sue fonti: prima di aggiungere una persona si controllano cronologia e allegati, e ciò che non può vedere resta nascosto per lei. Due persone che modificano lo stesso testo comune vedono il conflitto e scelgono.
- **Condividi un'attività:** da una chat personale si passa un lavoro a un collega o a un gruppo, dichiarando che cosa si condivide. La cronologia della chat non passa in automatico.
- **Attività fra reparti:** responsabile umano, agente esecutore, passaggi con dati ristretti per ogni passaggio, approvazione o richiesta di modifica sulla versione esatta.
- **Attività a orario:** responsabile, cadenza, fonti e strumenti permessi, destinatari, limiti. Se l'autorizzazione scade: in pausa, da riautorizzare o riassegnare.

---

## 10. Strumenti e computer

- Gli strumenti si collegano con un protocollo standard per i connettori. Ogni chiamata porta l'identità della persona per cui l'agente lavora: l'agente vede solo ciò che può vedere quella persona.
- La disponibilità di uno strumento dipende da ruolo e incarico. Non esiste un interruttore «accesso completo al computer».
- Browser e computer degli agenti riusano gli adattatori di Rakazo (licenza Apache-2.0, versione fissata `5c57f459`), dietro un confine: sessione dedicata a una persona e a un incarico, mai condivisa fra aziende né fra persone; sito, account e azione permessi; passo corrente visibile; pausa e arresto. Le condivisioni di Rakazo (computer di squadra, chat e memoria di spazio) non si importano. Il fornitore dei computer si sceglie all'inizio della fase 4; il piano dello stack propone Daytona a consumo.
- Credenziali dei connettori: collegamento, rinnovo, scadenza, revoca e rotazione, intestate alla persona giusta. Se un account esterno perde l'accesso, lo strumento si ferma e avvisa.
- Esecuzione affidabile: ripresa dopo un guasto, tentativi con limite, nessun invio doppio, esiti incerti segnalati a una persona, fusi orari e cambio dell'ora per le attività a orario.
- Un'azione finale verso l'esterno (inviare, pagare, pubblicare) chiede conferma quando la regola dell'azienda lo prevede.

---

## 11. Difese

1. **Dati personali:** coperti dal Gateway prima di uscire e ripristinati al ritorno.
2. **Istruzioni nascoste:** tutto ciò che arriva da documenti, posta, siti e risultati degli strumenti è segnato come dato. Un controllo in ingresso cerca le istruzioni nascoste e le segnala. Il rischio non si azzera: per questo le azioni rischiose passano da una conferma umana e dai permessi dell'identità.
3. **Uscita:** controllo dei dati personali in ciò che l'agente scrive verso l'esterno.
4. **Permessi prima del modello:** ciò che la persona non può vedere non entra mai nella richiesta.
5. **Ricordi come dati:** anche il testo di un ricordo è trattato come dato. Un'istruzione nascosta non può diventare un ricordo verificato senza passare da una persona.

Le difese non aspettano la fase 4. Ogni fase prova quelle che la riguardano: ricerca e documenti nella fase 0, ricordi nella fase 1, correzioni e prove nella fase 2. Finché le richieste non passano dal Gateway, nel prodotto entrano solo dati inventati o materiale di Koala senza dati personali: vale per documenti, chat e ricordi.

---

## 12. Costi

- Scelta del modello per livello: nel Gateway.
- Risposte già pronte per le domande ripetute: si riusano solo le risposte che non hanno usato ricordi personali né la cronologia di una chat. Ogni risposta pronta è legata all'azienda, alle fonti precise che ha usato e alla versione di istruzioni, documenti e ricordi. Alla consegna si ricontrolla che chi riceve possa vedere ognuna di quelle fonti e che nessuna sia scaduta o revocata.
- Tetto di consumo per azienda in tre gradini: preavviso, blocco dei lavori nuovi, sblocco con l'autorizzazione di chi può spendere. I lavori contemporanei prenotano il consumo prima di partire. Un tetto semplice esiste dal primo uso vero dei modelli, nella fase 0; il rendiconto completo arriva nella fase 5.
- Conteggio del consumo per azienda, agente e tipo di lavoro, compresi i lavori in sottofondo di memoria e indice.

---

## 13. Tracce, prove, qualità

**Traccia di ogni risposta:** chi ha chiesto, versione dell'agente, documenti e ricordi usati, strumenti chiamati, livello di modello, costo, tempo, esito. Si legge da una schermata, con gli stessi permessi dei dati che contiene.

**Banco di prova:** casi con domanda, contesto e risposta attesa o criterio di giudizio. Tre tipi: bloccanti (devono passare), di qualità (punteggio), di difesa (istruzioni nascoste, richieste fuori permesso). Si confrontano due versioni dello stesso agente sugli stessi casi.

**Regola:** nessuna versione di un agente e nessuna modifica alle istruzioni esce senza l'esecuzione del banco di prova.

---

## 14. Supervisione e uscita di un collaboratore

- La supervisione è un'impostazione di ogni azienda, spenta finché l'azienda non ha fissato la sua regola. Livelli selezionabili: solo numeri del lavoro; accesso a una conversazione su richiesta motivata, con registro; accesso completo. Ogni accesso lascia traccia. Il lavoratore conosce la regola applicata. I livelli vanno verificati da un legale del lavoro prima di venderli. Ogni accesso dichiara scopo, perimetro e durata. Resta da decidere, dall'owner con il legale, se il livello «accesso completo» comprende i ricordi d'ambito Persona; proposta del director: no, restano della persona. Il registro degli accessi ha una sua durata di conservazione, fissata dall'azienda con il legale, diversa dalla durata dell'accesso.
- Ruoli tecnici e ruoli sui contenuti sono separati: l'amministratore gestisce persone, reparti e impostazioni e non legge chat, documenti o ricordi per il solo fatto di essere amministratore.
- Uscita: anteprima degli effetti, poi conferma. Revoca di sessioni e account, pausa delle attività a orario, riassegnazione dei lavori aperti, ricalcolo degli accessi compresi i derivati.

---

## 15. Koala interna

- L'azienda zero è Koala. Ha un permesso che le altre non hanno: pubblicare nel catalogo.
- Il team Koala lavora nelle stanze condivise e nell'officina come qualunque cliente: ogni mancanza la sente per primo.
- Amministrazione: ingresso di un'azienda cliente, scelta fra database condiviso e dedicato, consumi, aggiornamenti del catalogo.
- Ogni accesso del team Koala allo spazio di un cliente (agenti su misura, assistenza, recuperi) richiede un permesso del cliente con scopo e durata, si può revocare e resta nel registro.

---

## 16. Stack

Direzione A del piano dello stack. Decisione dell'owner del 13/11: «per lo stack tecnologico useremo i servizi proposti non locale come vercel , render etc etc partiamo con uno stack minimio e che può essere piano piano ingrandito in maniera scalabile».

| Pezzo | Scelta | Nota |
|---|---|---|
| Schermate e servizio centrale | Next.js su Vercel | TypeScript. Scostamento dal piano dello stack, che proponeva React con Vite e il servizio centrale su Render: con Next.js schermate e servizio stanno insieme su Vercel e si parte con due soli fornitori |
| Dati, accessi, file, tempo reale | Supabase a Francoforte | Regole di accesso per riga; indice per significato nello stesso database |
| Motore sempre acceso | Servizio Node su Render a Francoforte | Si aggiunge quando servono lavori lunghi o in sottofondo (fase 1). Prima di adottarlo: prove di accesso, coda, ripresa dopo un guasto, più copie senza disco comune |
| Modelli | Collegamento compatibile OpenAI | Indirizzo sostituibile con Koala Gateway |
| Strumenti e computer | Connettori standard; adattatori di Rakazo | Fase 4. Prove di isolamento, rete, accesso e salvataggio; verifica delle licenze delle parti distribuite |
| Copie e posta | Scaleway a Parigi | Fase 7 |
| Prove | Unitarie, di integrazione sul database vero, di percorso nel browser | La prova di separazione fra aziende è bloccante |

Crescita a gradini: all'inizio solo Vercel e Supabase, con i piani più piccoli; poi Render; poi i piani superiori; poi Scaleway per copie e posta. Ogni gradino si sale quando una misura lo chiede, non prima. Il prodotto è in rete dal primo passo; sul computer restano solo le prove di chi costruisce, con un database locale usa e getta. Le versioni delle librerie si leggono dalle pagine ufficiali al momento di installarle, non a memoria.

Restano valide le correzioni note del piano dello stack (uscita dei file da Render, copie ogni 24 ore, app per computer non prezzata). In più questo progetto aggiunge un costo non ancora stimato: le chiamate ai modelli dei lavori di memoria e di indice.

---

## 17. Fasi e prova di uscita

Ogni fase si chiude solo con la sua prova, eseguita davvero.

| Fase | Contenuto | Prova di uscita |
|---|---|---|
| 0 — Fondamenta e officina | Pezzi 1-6, in rete, con aziende, persone, reparti e ruoli semplici. Limiti dichiarati: testo e PDF con testo, niente scansioni | Da due postazioni diverse, due persone entrano con il proprio accesso, allegano un file in una stanza e chiamano un agente; la risposta cita il file; un membro che non può vedere quel file non ne riceve il contenuto; la traccia mostra versione, documenti e modello; dieci casi di prova girano e il risultato resta salvato; una seconda azienda non legge né scrive nulla della prima, su righe, file e tempo reale |
| 1 — Memoria | Autorità minima (responsabile, delega, limiti, controllo di approvazione), poi sezione 7 | Una preferenza detta oggi vale in una chat nuova; un'ipotesi non viene usata come regola; far dimenticare la toglie subito dalle risposte e poi dall'indice; un'estrazione partita prima della revoca non ricrea il ricordo; chi è di un altro reparto non riceve la procedura; un ricordo nato da un documento riservato non arriva a chi non può vedere il documento; la traccia elenca i ricordi usati; la qualità dell'estrazione è misurata su casi campione approvati |
| 2 — Apprendimento | Sezione 8, canali A, B, C | Una correzione «regola di reparto» crea una proposta; dopo l'approvazione la risposta successiva la segue e la vecchia regola è «superata»; l'errore confermato è un caso di prova; una versione che lo fallisce non si pubblica; una correzione che supera un limite approvato non si applica e diventa una proposta di eccezione; una correzione malevola resta candidata e non cambia nulla; i contatori di competenza si aggiornano |
| 3 — Deleghe e attività | Sezione 9, gestione completa di deleghe e limiti, uscita di un collaboratore | Il preventivo dell'esempio approvato passa fra tre reparti; l'approvazione vale per la versione esatta; un documento modificato chiede una nuova approvazione; un'attività a orario va in pausa quando scade l'autorizzazione |
| 4 — Strumenti, computer, difese | Sezioni 10 e 11 | Un nuovo assunto non ottiene un dato riservato attraverso uno strumento; una posta con una riga nascosta non fa partire l'azione; un'azione verso l'esterno chiede conferma |
| 5 — Gateway e costi | Sezione 12 | Una richiesta passa dal Gateway con i dati personali coperti; prima del tetto di un'azienda arriva il preavviso, al tetto i lavori nuovi si fermano e ripartono solo con l'autorizzazione; il consumo si legge per azienda e per agente |
| 6 — Supervisione, Miglioramenti Koala, più aziende | Sezioni 14 e 15, canale D | Un accesso di supervisione lascia traccia e rispetta il livello scelto; un contributo mostra in anteprima solo campi fissi; un aggiornamento del catalogo si prova in bozza e non sovrascrive una procedura locale; un'azienda con database dedicato funziona come le altre |
| 7 — Pilota | Copie ogni 24 ore, sorveglianza, app per computer e telefono, eventuali account in più per copie e posta | Recupero di una copia provato davvero; primo cliente pilota |

Il prodotto va in rete subito dopo il primo passo della fase 0, appena l'owner apre gli account di Vercel e Supabase.

Ogni incarico di passo fissa in anticipo i dati inventati, le azioni, il risultato atteso, le prove negative e le condizioni di fallimento, e conserva le evidenze. Le righe sopra sono il riassunto, non il criterio completo.

---

## 18. Dipendenze e fermate

- **Koala Gateway:** il servizio a cui collegarsi non esiste ancora; ci lavora un'altra chat. Fino alla fase 5 si usa un fornitore provvisorio, senza copertura dei dati: quindi niente documenti veri di clienti.
- **Spesa:** modelli (da subito), account (dalla messa in rete).
- **Dati veri:** decisione esplicita dell'owner prima di ogni caricamento.
- **Integrazione:** ogni unione nel ramo principale passa da una richiesta autorizzata dall'owner.

---

## 19. Rischi e cose non verificate

| Rischio | Che cosa si fa |
|---|---|
| L'estrazione dei ricordi sbaglia o inventa | Schema fisso, stato deciso da regole, ipotesi separate, casi di prova dedicati; la qualità va misurata, non è ancora nota |
| Le parti di Rakazo sono state lette, non eseguite | Prova di esecuzione isolata all'inizio della fase 4 |
| Le istruzioni nascoste non si eliminano del tutto | Permessi dell'identità e conferma umana sulle azioni rischiose |
| Costo dei lavori di memoria e indice non stimato | Tetto semplice dalla fase 0, misura dalla fase 1, rendiconto completo dalla fase 5 |
| Stanze condivise con molti utenti insieme | Prova di carico prima del pilota |
| Regole di conservazione e supervisione | Parere legale prima del primo cliente |
| Il progetto è grande | Fasi chiuse da prove; ogni fase lascia un prodotto usabile |

Non verificato in questo documento: i prezzi aggiornati dei fornitori, i limiti dei piani gratuiti, la disponibilità sul computer dell'owner degli strumenti per far girare il database in locale.

---

## 20. Pezzi di servizio

Emersi dalla rilettura: servono a un prodotto vendibile e vanno costruiti o dichiarati come procedura manuale.

| Pezzo | Che cosa comprende | Fase |
|---|---|---|
| Ciclo dell'account | Invito, verifica dell'indirizzo, recupero dell'accesso, sessioni. La posta di inviti e recupero parte dal servizio di accesso di Supabase, con i suoi limiti da verificare; un fornitore di posta dedicato entra quando i volumi lo chiedono | 0 |
| Accesso forte per i ruoli sensibili; cambio di ruolo con attività aperte | Seconda verifica all'entrata per titolare e amministratori | 3 |
| Menzioni e avvisi nella stanza | Chi viene chiamato lo sa | 0 |
| Notifiche di lavoro | Approvazioni, scadenze, errori, lavori conclusi, con preferenze | 3 |
| Qualità dell'acquisizione | Formati, errori, stato di elaborazione | 0 |
| Uso accessibile e comprensibile | Tastiera, stati vuoto, errore e caricamento, guida iniziale | Da 0, su ogni schermata |
| Manutenzione del servizio | Cambi al database, rilascio e ritorno alla versione precedente, aggiornamenti | Da 0 |
| Esecuzione affidabile | Ripresa, tentativi, nessun invio doppio | 1 e 3 |
| Misura della qualità della memoria | Estrazioni giuste, falsi ricordi, contraddizioni mancate, doppioni | 1 |
| Credenziali dei connettori | Sezione 10 | 4 |
| Ciclo dell'azienda cliente | Prova, attivazione, sospensione, cessazione, esportazione dei dati, chiusura | 6 |
| Canale di assistenza | Segnalazione di un problema senza esporre la chat in automatico | 6 |
| Conto commerciale | Fino al pilota: fattura e pagamento fuori dal prodotto, con procedura scritta. Abbonamento e pagamenti nel prodotto: decisione dell'owner dopo il pilota | 7 e oltre |
