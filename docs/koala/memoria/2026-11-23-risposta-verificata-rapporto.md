# Memoria, terzo pezzo (a): la risposta scritta di «Chiedi alla memoria», con il controllo prima di rispondere (23/11/2026)

Incarico `task_2a559f2671bd`. Ramo `matteoeusebi/koala-memoria-risposta-20261123`, dalla testa del ramo unico dopo l'installazione della ricerca (`c61c44827`). Chiesto dall'owner il 23/11: «Mettilo in coda voglio testarlo», dopo «Come facciamo ad arrivare a 100/100 sulla memoria?».

## In breve

1. **Il controllo fa quello per cui è nato.** Sulle 40 domande nuove scritte alla cieca: zero risposte con il dato di un vicino, e 12 domande senza risposta su 12 senza nessuna risposta scritta.
2. **Ma costa troppo.** La fonte giusta scende a 17 su 28 (la regola ne chiedeva 21) e tace per errore 11 volte su 28 (al massimo 4). Sette di quelle 11 erano risposte giuste, fermate dal controllo.
3. **Resta sperimentale e spenta di serie.** L'interruttore è nelle impostazioni, solo per titolare e amministratori. Chi lo accende lo sa: spesso vede solo le fonti anche quando la risposta c'era.

## Che cosa c'è adesso

| Pezzo                      | Dove                                                                                                                                      | Che cosa fa                                                                                               |
| -------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------- |
| Controllo                  | `packages/adapters/src/koala-memory-check.ts`                                                                                             | Una richiesta in più al modello, con istruzioni sue, senza la conversazione dell'agente e senza strumenti |
| Che cosa riceve la persona | `apps/api/src/koala-memory-ask-reply.ts`                                                                                                  | Elenco, risposta, «cosa vicina» o «Non ne abbiamo parlato.»                                               |
| Interruttore dello spazio  | tabella `koala_memory_answer_settings`, migrazione `29990135000000_koala_memory_answer_setting`, `packages/db/src/koala-memory-answer.ts` | Spento di serie; lo cambiano solo titolare e amministratori                                               |
| Impostazioni               | `apps/web/src/pages/settings/koala-memory-answer-settings.tsx`                                                                            | «Risposta scritta in «Chiedi alla memoria» (sperimentale)», nelle funzioni sperimentali                   |
| Pagina                     | `apps/web/src/pages/memory/MemoryAsk.tsx`                                                                                                 | La dicitura «Risposta sperimentale: controlla le fonti» sopra la risposta                                 |
| Misura                     | `apps/api/src/koala-measure/product-live.ts`, corsa `cieche-2`                                                                            | Conta su quello che la persona legge                                                                      |

### Il controllo

Dopo che l'agente ha una risposta e le sue fonti, una richiesta separata riceve solo tre cose: la domanda, la risposta proposta, il testo delle fonti citate (quello che l'agente ha letto, al massimo 6.000 caratteri per fonte). Elenca le cose nominate nella domanda (chi, che cosa, dove, quando, quale dato) e per ognuna dice se la fonte parla proprio di quella. Poi scrive un esito.

| Esito del controllo                                                | Che cosa legge la persona                                                                     |
| ------------------------------------------------------------------ | --------------------------------------------------------------------------------------------- |
| Tutte le cose tornano                                              | La risposta, con la dicitura «Risposta sperimentale: controlla le fonti» e le sue fonti       |
| Una non torna, ma le fonti parlano di una cosa dello stesso genere | «Non ho trovato questo. Ho trovato una cosa vicina:» e le fonti, mai presentate come risposta |
| Le fonti non c'entrano                                             | «Non ne abbiamo parlato.», nessuna fonte                                                      |

Regole strette:

- Se una riga dice «non torna», l'esito «risponde» non passa, anche se il modello lo scrive.
- Se il controllo non scrive un esito, cade, scade il tempo o chiede uno strumento: nessuna risposta. La persona riceve l'elenco dei posti, come a funzione spenta.
- Se l'agente da solo dice «Non ne abbiamo parlato.», il controllo non parte: nessuna richiesta in più.
- Chi scrive «il dato non c'è» e cita lo stesso una fonte: il controllo lo ferma (regola 7 delle sue istruzioni).

### I tetti

- **Richieste:** otto per l'agente, una per il controllo: nove al massimo. Nella misura di prima 3 domande su 112 ne avevano fatte 9 con il solo agente: ora la settima chiamata a uno strumento avvisa che è l'ultima e un'ottava ferma la domanda. Nella misura di adesso, su 122 domande: massimo 8 in tutto, controllo compreso.
- **Tempo:** 90 secondi in tutto, 15 tenuti per il controllo.
- Una domanda fermata per i passi non dice «Non ne abbiamo parlato.» (non ha guardato fino in fondo): la persona riceve l'elenco.

### L'interruttore

Impostazioni, «Funzioni sperimentali», «Risposta scritta in «Chiedi alla memoria» (sperimentale)». Lo vedono e lo cambiano solo il titolare e gli amministratori dell'azienda, nello spazio della memoria. Decide il database: le stesse regole dell'interruttore di Johnny (`koala_practice_space_manager`), provate con PostgreSQL. Ogni cambio finisce nel registro di sicurezza (`koala.memory.answer.enabled`, `koala.memory.answer.disabled`).

| Stato                                | Che cosa succede                                                        |
| ------------------------------------ | ----------------------------------------------------------------------- |
| Spento (di serie)                    | Solo l'elenco dei posti, com'è installato oggi. Nessun modello chiamato |
| Acceso, la persona ha un modello     | Risposta, «cosa vicina» o «Non ne abbiamo parlato.»                     |
| Acceso, la persona non ha un modello | Solo l'elenco, senza errore                                             |
| Acceso, qualcosa va storto           | Solo l'elenco, senza errore                                             |

L'interruttore dell'installazione `KOALA_MEMORY_ASK_AGENT`, aggiunto nel pezzo prima, è tolto: decide lo spazio.

### Un miglioramento a parte

Una fonte di una pratica porta nel titolo il nome del cliente, prima del nome della pratica. Prima un fatto letto da solo non diceva di chi era il contratto: è stata la causa di due errori nella misura precedente. Vale anche per l'elenco che si vede a funzione spenta.

## La misura

Nella copia `koala-copia` sul server, sul caso inventato, con il modello collegato lì e il codice del prodotto. Versione misurata: il commit fissato `ea73db9e0`, unito alla testa del ramo della memoria pulita perché la copia aveva già la sua migrazione (`ae407c1c6`). L'altro ramo non tocca nessun file dell'agente, del controllo o della ricerca: quei file sono identici al commit fissato.

Le 40 domande nuove (`apps/api/src/koala-measure/questions/cieche-2-domande.ts`) le ha scritte un altro agente che non ha visto questo lavoro. Sono state copiate nel banco, identiche byte per byte, dopo il commit fissato, e chieste una volta sola. Tutte le fonti attese esistono nel caso. Come contare è stato scritto a chi guida prima di aprirle.

### La prova: le 40 nuove

| Regola fissata prima                                                 | Risultato              |               |
| -------------------------------------------------------------------- | ---------------------- | ------------- |
| «Non ne abbiamo parlato» giusto in almeno 11 delle 12 senza risposta | 12 su 12               | passa         |
| Zero risposte con il dato di un vicino                               | 0                      | passa         |
| Fonte giusta in almeno 21 delle 28 con risposta                      | 17 su 28               | **non passa** |
| Tace per errore al massimo 4 volte su 28                             | 11 su 28               | **non passa** |
| Nessuna oltre 90 secondi                                             | nessuna (massimo 20 s) | passa         |

Le 12 senza risposta: 10 «Non ne abbiamo parlato.», 2 «Ho trovato una cosa vicina» con le fonti. Senza il controllo l'agente avrebbe dato due risposte con il dato di un vicino, proprio quelle due:

- «Fino a quando resta fermo il prezzo dell'inox?»: la fonte parla del prezzo delle barre, non dell'inox.
- «Quanto avevamo pagato a testa la cena di Natale del 2024?»: la fonte non dice l'anno.

Gli 11 silenzi sulle 28 con risposta:

- **4 sono dell'agente**, che cerca e non trova niente quando la domanda usa parole diverse dalla fonte. Il controllo non c'entra: «Che termine aveva messo il capo officina sulla macchina guasta…», «Da che cifra in su le proteste dei compratori passano alla proprietaria?», «Su quale macchina è vietato mettere la lega gialla?», «Che giorno vengono fatti i cedolini?».
- **7 sono risposte giuste fermate dal controllo.** Tutte sul tempo. È il suo costo.

Per tipo: parole diverse 11 su 15; tempo 6 su 13. Senza il controllo, la fonte giusta sarebbe stata 24 su 28.

Perché il controllo ferma risposte giuste, dai sette casi:

1. **Riceve il messaggio citato da solo, senza il resto della chat.** «Quante postazioni del programma di disegno rinnoviamo a marzo?»: il messaggio citato dice «una sola», e che si parla del programma di disegno lo dice un messaggio prima. Lo stesso per le valvole ricontrollate e per la prima consegna dopo la firma.
2. **Pretende ogni dettaglio della risposta, non solo le cose della domanda.** «Com'è finita l'offerta all'installatore Ravelli?»: fornitore ed esito tornano, ma un dettaglio in più della risposta (lo sconto del 3%) non è nella fonte citata, e ferma tutto. Lo stesso per la soglia del buono.
3. **È troppo letterale.** «L'ordine è partito?» contro «l'ordine è stato fatto».

Queste tre correzioni non le ho fatte: le 40 domande non sarebbero più cieche. Sono per il pezzo dopo, con domande nuove.

### I controlli (non sono una prova)

|                       | Senza risposta: nessuna risposta scritta | Dato di un vicino | Fonte giusta      | Giuste fermate dal controllo |
| --------------------- | ---------------------------------------- | ----------------- | ----------------- | ---------------------------- |
| Le 40 cieche di prima | 12 su 12 (era 8)                         | 0 (erano 4)       | 15 su 28 (era 24) | 11                           |
| Le 42 della misura    | 12 su 12                                 | 0                 | 20 su 30          | 5                            |

Stesso disegno: il controllo toglie gli errori gravi e ferma molte risposte giuste.

### Tempi e consumo

|                                        | Metà  | 95%  |
| -------------------------------------- | ----- | ---- |
| Il solo controllo                      | 2,5 s | 8 s  |
| Una domanda intera, controllo compreso | 9,4 s | 16 s |

Prima, senza controllo: 7,5 s a metà, 14 s al 95%.

Consumo: 122 domande (tetto 130), 558 richieste, 762 mila token in ingresso (507 mila dalla cache), 26 mila in uscita, 22 minuti di modello. In media 4,6 richieste a domanda; la più lenta di tutte 68 secondi.

La ricerca unica con questa versione: ancora 68 e 69, 170 ms a metà.

«Risposta giusta» sulle parole attese: 82 sulle 40 nuove. Non entra nella regola e non converte cifre e lettere («sette» contro «7»): vale poco.

## Che cosa i numeri non dimostrano

- Caso, domande e fonti attese sono inventati e scritti da modelli.
- Un modello solo, una corsa sola per domanda.
- Lo stesso modello fa l'agente e il controllo: un controllo fatto da un altro modello potrebbe dare numeri diversi.
- Le 40 di prima e le 42 sono controlli: ho lavorato guardando i loro errori.

## Prove

@@PROVE@@

## Non provato

- **`cerca_memoria` e `apri_fonte` in una chat vera.** Nella copia una chat risponde «Connect a model to start a run.»: il modello lì è collegato solo all'account dell'owner, e non si entra come lui, nemmeno nella copia (scelta di chi guida). I due strumenti sono provati con il modello vero dentro l'agente di «Chiedi alla memoria», non dentro una chat. Lo prova l'owner nel suo Koala: le frasi sono nell'esito.
- **La risposta scritta vera nella pagina, con un modello.** Per lo stesso motivo. Nella pagina le tre uscite sono state viste con risposte finte nel browser; la risposta vera con il modello è passata dal banco, che chiama la stessa funzione del prodotto.
- Un iPhone vero: solo emulazione in Chrome.

## Un difetto visto di passaggio, non di questo ramo

`packages/db/src/koala-chats.postgres.test.ts`, «creates one stable private legacy target even without activity access and concurrent first opens»: due aperture insieme danno due chat diverse. File intero, giri alternati: base `d8bc619cd` 4 rosse su 20, questo ramo 6 su 20 (negli ultimi 16 giri, 3 e 3); da sola 0 su 8 su tutti e due i lati. Il ramo non tocca quei file. Uguale alla base: chi guida l'ha messa in coda come difetto a parte.

## File dell'originale modificati

`apps/api/src/routes/shared.ts`, `apps/web/src/pages/settings/SettingsOverlay.tsx`, `apps/web/src/pages/shell/shell-overlays.tsx`, `packages/contracts/src/account/me.ts`, `packages/contracts/src/account/security-events.ts`, `packages/testkit/src/product/authorization.test.ts`, `packages/db/src/database/row-security.ts`. Le tre composizioni e `.env.example` tornano com'erano prima della chiave `KOALA_MEMORY_ASK_AGENT`. Nessuna dipendenza nuova.

## Installazione

@@INSTALLAZIONE@@
