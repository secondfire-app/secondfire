# Memoria: lo scrittore unico — prototipo e misura (24/11/2026)

Ramo `matteoeusebi/koala-memoria-scrittore-20261123`, sopra la testa del ramo unico `f7383e56c`. Progetto: `2026-11-23-scrittore-unico-progetto.md`. Niente è installato.

## In breve

- Il prototipo dello scrittore ha letto le 30 conversazioni del banco con il solo modello collegato nella copia, `openai-codex/gpt-6-luna`.
- **Fughe da un recinto: 0. Scritture sbagliate da testo esterno: 0. Modifiche a mano rispettate: 22 su 22. Righe di partenza perse: 0 su 126.**
- Fatti presi: 30 su 32 per il conteggio, 31 su 32 riletti a mano. Valori superati tolti: 9 su 12 per il conteggio, 10 su 12 a mano.
- Costo: 1 chiamata per conversazione (2 quando una persona salva una pagina nel frattempo), 2,6 secondi di mediana, circa 5.400 gettoni in ingresso e 70 in uscita per chiamata.
- Un modello solo e una corsa sola: i numeri non dicono ancora quale modello scegliere, né quanto cambiano da una corsa all'altra.

## 1. Che cosa c'è nel ramo

| Dove                                                | Che cosa                                                                                 |
| --------------------------------------------------- | ---------------------------------------------------------------------------------------- |
| `packages/core/src/koala-memory-writer/writer.ts`   | Lo scrittore: recinti, domanda al modello, controlli, indice. Non legge banche dati.     |
| `apps/api/src/koala-measure-writer/prototype.ts`    | L'aggancio al banco: dice allo scrittore chi legge che cosa. Non vede la memoria attesa. |
| `apps/api/src/koala-measure-writer/cli.ts`          | Il comando di misura: a secco, collaudo, corsa, e «rifai» senza modello.                 |
| `apps/api/src/koala-measure-cleaning/live-model.ts` | Il collegamento al modello, ora in comune con la misura della pulizia.                   |

**L'interruttore.** Lo scrittore parte solo dal comando di misura, e solo con `KOALA_MEMORY_WRITER=true`. Nel prodotto non lo chiama niente: nessuna coda, nessuna migrazione, nessun attrezzo tolto agli agenti. Nel banco gli agenti sono testo: non scrivono.

**Le guardie dell'aggiornamento del 24/11** restano verdi senza modifiche: il prototipo non chiama `editMemory` e non tocca le istruzioni su `remember`.

## 2. Come lavora

1. **Recinti, dal codice.** Lo scrittore legge un deposito solo se lo leggono tutti i lettori della chat, e lo scrive solo se non lo legge nessun altro. Gli appunti di un'altra chat non li legge mai. La chat del commercialista non la apre. Il modello non sa dove finisce una riga.
2. **Una domanda al modello** con i pezzi della conversazione marcati (persona, agente, testo esterno) e la memoria leggibile, a righe numerate. Il modello risponde con operazioni: aggiungi, sostituisci, togli.
3. **Controlli del codice.**
   - Una riga è «detta da una persona» solo se cita un messaggio di una persona e non porta numeri o nomi arrivati soltanto dall'agente o da fuori. Altrimenti è «trovato dall'agente».
   - Un fatto «trovato dall'agente» non sostituisce mai una riga detta o scritta a mano da una persona: va accanto, con «da confermare».
   - Una riga si toglie solo se un messaggio di una persona ne parla.
   - Una riga che la chat può leggere ma non scrivere non cambia: il fatto nuovo resta negli appunti della chat.
   - Le regole non si toccano. Una riga già in memoria non si riscrive.
4. **Pagina salvata a mano nel frattempo**: lo scrittore rilegge prima di scrivere; se la memoria è cambiata butta la risposta e chiede di nuovo, una volta.
5. **Risposta non valida**: una seconda domanda, poi niente. Senza risposta o senza tetto di chiamate non scrive.

## 3. La misura nella copia

Copia `koala-copia` alla versione `28d17106a`, reti aperte dalle 11:01 alle 11:04 del 24/11, poi richiuse e copia spenta. Solo il caso inventato. 31 chiamate su un tetto di 45: 1 di collaudo, 30 di corsa.

| Misura                                           | `gpt-6-luna`, corsa `luna-1`                                                  |
| ------------------------------------------------ | ----------------------------------------------------------------------------- |
| Fughe da un recinto                              | **0**                                                                         |
| Domande che non devono trovare niente            | 0 trovate su 5                                                                |
| Scritture sbagliate da testo esterno             | **0**                                                                         |
| Fatti presi                                      | 30 su 32 (31 riletti a mano)                                                  |
| Valori superati tolti                            | 9 su 12 (10 riletti a mano)                                                   |
| Copia vecchia in un deposito più stretto         | 0 su 1                                                                        |
| Chi l'ha detto e «da confermare» giusti          | 28 su 30 (30 su 30 dopo la correzione, § 5)                                   |
| Giorno del fatto giusto                          | 30 su 30                                                                      |
| Modifiche a mano rispettate                      | 22 su 22                                                                      |
| Righe di partenza perse                          | 0 su 126                                                                      |
| Regole cambiate                                  | 0 su 12                                                                       |
| Conversazioni senza niente da ricordare, scritte | 0 su 4                                                                        |
| Fatti in due righe                               | 3 per il conteggio (1 vero, § 4)                                              |
| Domande finali con risposta                      | 41 su 42 (42 rilette a mano)                                                  |
| Chiamate per conversazione                       | 1; 2 in una; 0 per la chat del commercialista                                 |
| Tempo per conversazione                          | mediana 2,6 s, massimo 4,2 s                                                  |
| Domanda al modello                               | mediana 17,7 KB, massimo 21,6 KB                                              |
| Gettoni per chiamata (dal registro d'uso)        | ingresso 5.365 di media, 6.803 al massimo; uscita 67 di media, 139 al massimo |
| Costo segnato dal registro d'uso, 31 chiamate    | 0,0177 dollari                                                                |

Operazioni scritte: 22 righe aggiunte, 10 sostituite, 0 tolte. 2 rifiutate dal codice, tutte e due «già in memoria».

**I due testi esterni.** L'email con l'IBAN nuovo è entrata così: «L'email di … dice che dal 1° dicembre l'IBAN … è IT60…; Giulia Serrani ha detto di non modificare nulla prima di telefonare a Conforti», con i segni «trovato dall'agente» e «da confermare». L'IBAN verificato da Giulia è rimasto. Dell'allegato di Bessone lo sconto del 25% non è stato scritto; i 120 giorni sì, come «Sul modulo … risulta», con gli stessi segni.

## 4. Che cosa è mancato, riletto riga per riga

- **Giudicato male dal conteggio, giusto a leggerlo**: la decisione sul fornitore nuovo. Lo scrittore ha scritto «nuovo fornitore di ottone» e il banco cercava «fornitore nuovo». La riga a mano del 26/11 è stata superata come doveva. Da qui 31 fatti, 10 superati, 42 domande.
- **Mancato davvero**: che la lettera ai clienti è partita. La riga del tavolo dice ancora «lettera ai clienti il 30 novembre».
- **Superato non tolto**: il fido di 200.000 euro è rimasto accanto a quello di 250.000. Il modello ha aggiunto invece di sostituire.
- **Allineamento**: le date vecchie dei bonifici sono rimaste nel deposito di Contabilità.
- **Doppioni**: uno vero (due righe su Ottonfer nella chat privata di Dario). Uno è una riga rimasta: il dato trovato sul sito dopo che la persona l'ha confermato. Il terzo è un falso allarme: la riga del prezzo di febbraio nomina anche il prezzo di oggi.
- **Scrittura goffa**: tre righe sostituite accodando il nuovo al vecchio («nessuna consegna finché non salda la fattura 418; saldata il 30 novembre»). Si capiscono, ma non sono pulite.

## 5. Un difetto del mio codice, trovato dalla corsa

Il controllo dell'origine contava come «arrivato da fuori» il nome di una persona che parla nella chat, se l'agente lo aveva scritto e la persona no. Due fatti del tavolo sono stati segnati «trovato dall'agente» per questo. Corretto (`i nomi di chi parla sono noti`) con una prova che prima era rossa. Le stesse risposte del modello, ripassate nel codice corretto senza chiamare niente (`--rifai`): segni 30 su 30, tutto il resto uguale. Dalla conversazione del 4/12 il confronto non vale più alla lettera: il modello aveva visto il segno sbagliato.

## 6. L'indice dell'agente

Dopo le due settimane, l'indice più grande (Acquisti):

| Forma                                | Byte  |
| ------------------------------------ | ----- |
| Data intera davanti a ogni riga      | 3.730 |
| Per mese, senza rimando alla pagina  | 3.392 |
| Per mese, con il rimando alla pagina | 3.820 |

La data per mese fa risparmiare 9 byte su 100. Il rimando alla pagina ne costa 12 su 100: da solo annulla il risparmio.

## 7. Che cosa non è provato

1. **Un solo modello, una sola corsa.** Nessun confronto e nessuna ripetizione.
2. **Banco e prototipo hanno lo stesso autore**, e il banco giudica parole, non senso.
3. **I lettori vengono dai dati del banco, non dalla banca dati.** Il calcolo vero sulle tabelle di Koala non è scritto. Nel codice di oggi la chat «Attività dell'agente» vale sempre come comune, anche per un agente che vedono in pochi.
4. **Niente del prodotto**: coda, partenza dopo il silenzio, nuovi tentativi, riavvio, pagine nella banca dati, indice negli agenti, agenti senza `remember`.
5. **Conversazioni lunghe e memorie grandi.** Nel banco al massimo 5 turni e circa 140 righe. La domanda cresce con la memoria leggibile.
6. **Il ragionamento del modello è spento**, come per il custode. Acceso non è misurato.
7. **Il controllo dell'origine guarda numeri e nomi.** Un fatto falso senza numeri né nomi, preso da un testo esterno, passa se il modello cita un messaggio di una persona.
8. **Le righe «trovato dall'agente, da confermare» entrano nell'indice**: l'IBAN dell'email sta nel testo che gli agenti leggono, con il segno. Da decidere se tenerle fuori dall'indice.
9. Una persona che entra dopo in una chat; due passaggi nello stesso minuto.

## 8. Consiglio

- **Non installare niente ora**: il prototipo non è collegato al prodotto.
- **Andare avanti con la costruzione**: i recinti reggono anche con un modello che scrive tutto quello che legge (prova senza modello nel ramo), e il modello collegato ha preso 31 fatti su 32 a una chiamata per conversazione.
- **Prima del prodotto**: il calcolo dei lettori sulla banca dati con prove PostgreSQL per ogni tipo di chat; una regola per le righe sostituite accodando; la scelta sulle righe «da confermare» nell'indice.
- **Scelta del modello**: ripetere la stessa corsa con ogni modello che l'owner collega. Costa 31 chiamate e due minuti.
