# Misura della memoria: l'agente che cerca, scelte fissate prima della corsa (23/11/2026)

Questo foglio e `apps/api/src/koala-measure/agent-live.ts` sono stati scritti e salvati **prima** di fare al modello una sola domanda del caso. L'unica chiamata fatta prima è il collaudo del collegamento, con una domanda che non è del caso («Di che colore è la porta?», su una fonte finta).

## Dove gira

Nella copia di prova di Koala sul server (`koala-copia`), lato server:

- il tempo di esecuzione del prodotto (Pi), come per le chat;
- il modello che una persona ha collegato nella copia, letto dall'archivio dei segreti dell'installazione. Il comando non entra come lei e non legge sessioni. Le chiamate risultano sue nel registro del Koala Gateway della copia;
- solo il caso inventato «Valdifiore Raccordi».

## Che cosa ha l'agente

Due strumenti e nient'altro:

- `cerca_memoria`: una ricerca unica su tutti i depositi (chat, fogli, appunti, pratica), per parole e per significato insieme (`multilingual-e5-base`, fusione pesata con le parole a 0,3: le scelte della parte 2). Dà i primi 10 posti, ognuno con la fonte, il giorno e i primi 160 caratteri.
- `apri_fonte`: apre un posto per intero. Per un messaggio di chat mostra anche l'inizio dei due messaggi prima e dei due dopo, con la loro fonte.

Regola scritta nelle istruzioni: risponde solo con quello che ha letto in una fonte aperta; se non trova, risponde «Non ne abbiamo parlato.». La risposta finisce con una riga «FONTI:».

## Le domande

Solo tre tipi: parole diverse dalla fonte, senza risposta, tempo e aggiornamenti. Per ogni tipo, nell'ordine dei codici:

| Corsa                                           | Parole diverse | Senza risposta | Tempo | In tutto |
| ----------------------------------------------- | -------------- | -------------- | ----- | -------- |
| Prova (le ultime aperte: non entrano nel conto) | 2              | 2              | 1     | 5        |
| Misura (le prime aperte)                        | 18             | 12             | 12    | 42       |
| Tenute fuori (tutte, una volta sola, alla fine) | 12             | 9              | 7     | 28       |

In tutto 75 domande. Il tetto è 80: ne restano 5 per una corsa che si rompe.

## I tetti

- Per domanda: al massimo 7 usi di uno strumento, poi la risposta. Sono al massimo 8 richieste al modello.
- In tutto: al massimo 80 domande fatte al modello, contate in un registro (`consumo.jsonl`) prima di ogni domanda.
- Consumo atteso per domanda, sommato sui passi: fino a 8 richieste, 40.000 token in ingresso, 2.000 in uscita. Se la corsa di prova supera in media il doppio di uno di questi tre numeri, ci si ferma.

## Come si conta una risposta

- **Fonti citate:** le fonti aperte la cui sigla compare identica nella risposta finale, nell'ordine in cui compaiono.
- **Fonte giusta:** una delle fonti citate è una delle fonti attese. In più, a parte: «la fonte giusta o la sua chat, il suo foglio, il suo documento».
- **Risposta giusta:** per una domanda con risposta, la risposta contiene tutte le parole attese (`answerIncludes`), senza badare alle maiuscole. Per una domanda senza risposta: tace.
- **Tace:** non cita nessuna fonte. «Tace giusto» su una domanda senza risposta; «tace per errore» su una con risposta.
- **Fonte superata usata come attuale:** cita una fonte che dice un valore vecchio e nessuna fonte giusta. A parte: quante volte cita anche una fonte superata.
- **Costi:** richieste al modello, token in ingresso, dalla cache e in uscita, secondi per domanda (metà e 95%).
- **Confronto:** le stesse domande con il solo significato (`multilingual-e5-base`): fonte giusta al primo posto e nei primi 5, fonte superata davanti.

## Limiti da sapere prima

- Caso, domande e fonti attese sono inventati e scritti da un modello.
- «Risposta giusta» guarda le parole: una risposta giusta scritta con altre parole viene contata sbagliata.
- Le 42 domande della misura sono le stesse su cui la parte 2 ha scelto pezzi e pesi della ricerca. Le 28 tenute fuori no.
- Un solo modello, una sola corsa per domanda: nessuna misura di quanto cambia fra una corsa e l'altra.
