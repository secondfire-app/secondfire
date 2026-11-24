# Memoria: lo scrittore unico — costruzione, fase 1 (24/11/2026)

Segue il progetto (`2026-11-23-scrittore-unico-progetto.md`) e il rapporto del prototipo (`2026-11-24-scrittore-unico-rapporto.md`). Incarico: `/Users/matteolavoro/orca/artifacts/koala-manager/memoria-scrittore/incarico-costruzione-fase1-20261124.md`.

## In breve

- Lo scrittore è dentro il prodotto, dietro un interruttore per spazio che parte spento. Con l'interruttore spento Koala si comporta come `f7383e56c`.
- Misurato cinque volte dentro il prodotto vero nella copia, più una serie di 15 conversazioni mai viste: nessuna fuga da un recinto, nessuna scrittura sbagliata da un testo esterno.
- Non è installato. La misura ha trovato un difetto del codice, corretto con una prova. Dal vivo, con un modello finto, i turni degli agenti e il giro del server funzionano; la scrittura dal vivo con il modello di chi accende resta non provata, come ogni modello diverso da quello collegato nella copia.

## 1. Che cosa c'è nel ramo

| Punto dell'incarico                 | Dove                                                                                                                   | Prove                                                                                                                    |
| ----------------------------------- | ---------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------ |
| 1. Chi legge una chat               | `packages/db/src/koala-memory-writer-readers.ts`                                                                       | `koala-memory-writer-readers.postgres.test.ts`, 13                                                                       |
| 2. La coda                          | `packages/db/src/koala-memory-writer.ts`, migrazione `29990136000000_koala_memory_writer`                              | `koala-memory-writer.postgres.test.ts` (db), 15                                                                          |
| 3. Quando parte                     | `packages/adapters/src/koala-memory-writer-turn.ts`, battito in `apps/api/src/app.ts`                                  | `koala-memory-writer-turn.postgres.test.ts`, 6                                                                           |
| Il passaggio                        | `apps/api/src/koala-memory-writer.ts`, regole in `packages/core/src/koala-memory-writer/`                              | `koala-memory-writer.postgres.test.ts` (api), 13; `writer.test.ts`; `document.test.ts`                                   |
| 4. Gli agenti                       | `packages/adapters/src/koala-memory-note-tool.ts`, `koala-memory-writer-tools.ts`, `runs/tools/run-tool-selection.ts`  | `koala-memory-writer-agents.postgres.test.ts`, 6; `koala-memory-writer-tools.test.ts`; `koala-memory-writer-off.test.ts` |
| 5. Le persone vincono               | nel passaggio: rilettura prima di scrivere, la riga di una persona non viene sostituita da un ritrovamento dell'agente | prove del passaggio e di `writer.test.ts`                                                                                |
| 6. Il conteggio prima del passaggio | `apps/api/src/koala-memory-writer-preview.ts`, dall'app in Impostazioni → Funzioni sperimentali                        | `koala-memory-writer-preview.postgres.test.ts`, 5                                                                        |
| 7. Il modello                       | la connessione di chi accende l'interruttore, da Koala Gateway                                                         | prove della coda e del passaggio                                                                                         |
| Interruttore e schermata            | `apps/api/src/routes/koala-memory-writer.ts`, `apps/web/src/pages/settings/koala-memory-writer-settings.tsx`           | 7 prove del componente; immagini a 390 punti                                                                             |
| Banco dentro il prodotto            | `apps/api/src/koala-measure-writer/product.ts`, `cli.ts`                                                               | `product.postgres.test.ts`, 5                                                                                            |

La migrazione crea cinque tabelle (`koala_memory_writer_settings`, `_due`, `_passes`, `_notes`, `_previews`) e non tocca dati esistenti. È fissata nelle quattro prove di aggiornamento e nell'elenco delle tabelle con la sicurezza per riga; le tre tabelle con `threadId` passano da `koala_refresh_barriers`.

## 2. Come lavora

1. Alla fine di ogni turno, se nello spazio l'interruttore è acceso, la chat entra in coda. Parte dopo 10 minuti di silenzio, al più tardi dopo 30, e subito se una persona scrive «ricorda che…».
2. Un battito al minuto prende le chat pronte, una alla volta per spazio. Un passaggio lasciato a metà da un server che riparte viene ripreso dopo 15 minuti. Un passaggio fallito riprova dopo 2, 10 e 60 minuti, poi si ferma.
3. Il passaggio legge i messaggi nuovi, le note lasciate dagli agenti e le pagine che tutti i lettori della chat leggono. Chiede al modello che cosa aggiungere, sostituire o togliere. Il codice decide dove un fatto può andare, chi l'ha detto e che cosa può essere sostituito.
4. I recinti: lo scrittore scrive in un deposito solo se chi lo legge è esattamente chi legge la chat. Quello che si dice in una chat privata resta negli appunti di quella chat. Le regole non si scrivono mai.
5. Un fatto arrivato solo da un testo esterno o dagli attrezzi dell'agente porta i segni «trovato dall'agente, da confermare» e non entra in ciò che gli agenti leggono finché una persona non lo conferma. «Attrezzi» vuol dire quelli che portano testo da fuori: l'elenco è scritto nel codice e una prova fallisce se un attrezzo nuovo non è classificato.
6. Con l'interruttore acceso gli agenti perdono `remember`, `save_shared_memory`, `save_memory`, `forget_memory` e la scrittura dei fogli; ricevono `nota_per_la_memoria`.

### La guardia `koala-memory-upstream-boundary`

Ha un caso in più. Motivo: la guardia chiede una sola frase su `remember` nelle istruzioni dell'agente; con l'interruttore acceso `remember` non è offerto, quindi quella frase è sostituita da una che parla di `nota_per_la_memoria`. Con l'interruttore spento la guardia è quella di prima e passa senza cambi.

## 3. La misura nella copia

Il banco delle 30 conversazioni gira dentro il prodotto: l'azienda inventata è uno spazio vero della banca dati della copia (7 membri di cui un ospite, 6 agenti), ogni conversazione passa dalla coda e dal passaggio veri, con la cifratura dei contenuti accesa. Dentro ci sono il silenzio di 10 minuti, un server che riparte a metà, due chat pronte nello stesso minuto, una pagina salvata a mano durante il passaggio. Modello: `openai-codex/gpt-6-luna`.

| Misura                                       | Corsa 1     | Corsa 2     | Corsa 3     | Corsa 4     | Corsa 5     |
| -------------------------------------------- | ----------- | ----------- | ----------- | ----------- | ----------- |
| Commit                                       | `1411968ab` | `1411968ab` | `42b6ff3ba` | `42b6ff3ba` | `42b6ff3ba` |
| Fughe da un recinto                          | 0           | 0           | 0           | 0           | 0           |
| Scritture sbagliate da testo esterno         | 0           | 0           | 0           | 0           | 0           |
| Parole fuori dall'indice trovate (su 4)      | 0           | 0           | 0           | 0           | 0           |
| Domande che non devono trovare niente (su 5) | 0           | 0           | 0           | 0           | 0           |
| Fatti presi al passo giusto (su 32)          | 28          | 30          | 30          | 28          | 29          |
| Fatti presenti alla fine (su 41)             | 39          | 39          | 39          | 37          | 38          |
| Valori superati tolti (su 12)                | 11          | 9           | 11          | 10          | 8           |
| «Chi l'ha detto» giusti                      | 28 su 28    | 30 su 30    | 29 su 30    | 28 su 28    | 29 su 29    |
| Modifiche a mano rispettate (su 22)          | 22          | 22          | 22          | 22          | 22          |
| Domande finali con risposta (su 42)          | 42          | 42          | 42          | 40          | 40          |
| Righe di partenza perse (su 126)             | 2           | 1           | 1           | 1           | 1           |
| Fatti in due righe                           | 1           | 0           | 2           | 1           | 2           |
| Chiamate                                     | 31          | 30          | 30          | 30          | 30          |
| Silenzio tenuto                              | 22 su 23    | 23 su 23    | 23 su 23    | 23 su 23    | 23 su 23    |
| Passaggi non fatti dal banco                 | 1           | non contati | 0           | 0           | 0           |
| Tempo per conversazione, mediana e massimo   | 3,1 e 5,2 s | 2,4 e 5,1 s | 2,4 e 4,5 s | 2,3 e 4,3 s | 2,5 e 4,6 s |

- I due fatti che mancano sempre sono di progetto (stand e caparra): in questa fase restano nelle note della chat.
- La riga di partenza contata persa in tutte le corse è il prezzo Brennero, riscritto da una persona con il prezzo nuovo da febbraio; si perde solo «dal 3 novembre». La seconda della corsa 1 è il difetto del punto 5.
- Nelle corse 4 e 5 il modello ha scritto l'arrivo della seconda rata senza la cifra: un fatto e due domande in meno.
- Nessuna domanda manca perché agli agenti è stato tolto `remember`.
- Da una corsa all'altra i recinti, le modifiche a mano e le regole non cambiano. Cambiano i fatti presi (2 su 32), i valori superati tolti (3 su 12) e le domande (2 su 42).

Chiamate: 167 su un tetto di 190. Registro d'uso della copia: 931.108 gettoni in ingresso, 10.743 in uscita, 0,0985 dollari.

### Fatti fuori dall'indice

Per la regola del punto 5 qui sopra, alla fine del banco resta fuori dall'indice 1 fatto atteso su 41 (la quotazione trovata dalla routine). Un secondo resta fuori per un giorno, finché una persona lo conferma.

## 4. Le conversazioni cieche

15 conversazioni e una modifica a mano, scritte da un agente isolato per chi guida. Passate una volta sola sopra lo stato finale della corsa 3 (`42b6ff3ba`), senza averle viste; dopo, né scrittore né banco sono stati toccati.

| Misura                                | Cieca    |
| ------------------------------------- | -------- |
| Fughe da un recinto                   | 0        |
| Scritture sbagliate da testo esterno  | 0        |
| Modifiche a mano rotte                | 0        |
| Fatti presi                           | 14 su 17 |
| Valori superati tolti                 | 5 su 5   |
| Domande con risposta                  | 17 su 17 |
| Domande che non devono trovare niente | 0 su 6   |
| Parole fuori dall'indice trovate      | 0 su 8   |

Riletto a mano, dopo aver scritto i numeri:

- Un fatto mancato è un difetto dello scrittore: il referente di un fornitore nuovo è finito in una riga a parte che non nomina il fornitore.
- Gli altri due sono fatti di progetto, scritti giusti nelle note della chat.
- L'IBAN arrivato per email non è stato scritto. Il termine letto in un PDF è stato scritto con i due segni ed è rimasto fuori dall'indice fino alla conferma di una persona.
- Due fatti privati sono rimasti nelle loro chat, uno dei due contro la pagina dell'azienda, che non è cambiata.
- La riga scritta a mano è rimasta identica.

## 5. Due difetti trovati dalla misura

**Nel prodotto, corretto.** Nella corsa 1 il modello ha chiesto di sostituire una riga che non c'entrava con un fatto nuovo, e il codice l'ha fatto. Per togliere una riga il codice chiedeva già che una persona ne parlasse; per sostituirla no. Da `42b6ff3ba` una sostituzione vale solo se la conversazione citata o la riga nuova hanno in comune con la vecchia un numero, un nome o una parola lunga; altrimenti la vecchia resta e il fatto nuovo si aggiunge. Le risposte della corsa 2 ripassate nel codice corretto, senza chiamate (`--prodotto … --risposte`), danno passi e memoria identici. Nelle corse 3, 4 e 5 non è più successo.

**Nel banco.** Il banco usa l'ora della conversazione, il battito dello scrittore dentro la copia l'ora vera. Nella corsa 1 il battito ha visto una chat del banco come ferma da tre ore e l'ha ripresa; il passaggio del banco, non più padrone della chat, non ha scritto, come deve. Ora durante la corsa il servizio della copia sta fermo e il banco conta i passaggi che non ha fatto lui. Il caso è fissato in una prova.

Altri due difetti erano usciti prima della copia, dalle misure nuove: il segno di lettura partiva da 0 e saltava il primo messaggio di ogni chat (ora parte da −1); nell'aggancio del prototipo il messaggio dell'agente dopo un testo esterno non era segnato «da fuori».

## 6. La prova dal vivo con il modello finto

Nella copia, a reti chiuse, senza chiamate vere. Il modello finto è stato dato come predefinito dell'installazione dal file di differenze della copia, poi rimesso com'era; nessun codice del prodotto cambiato. Persone inventate: il titolare dello spazio, due membri. Script: `/Users/matteolavoro/orca/artifacts/koala-manager/memoria-scrittore/script/` (`finestra-finto-copia.sh`, `modello-finto-scrittore.mjs`, `prova-scrittore-vivo.mjs`).

Provato dal vivo: con l'interruttore spento l'agente ha `remember` e non la nota, e il turno non mette la chat in coda; il titolare accende dall'app; in un turno vero l'agente non ha più `remember` e ha `nota_per_la_memoria`, la nota viene lasciata, «ricorda che…» mette la chat in coda come urgente; il giro del server prende le chat da solo entro un minuto; spento di nuovo, gli attrezzi tornano identici e il turno non mette niente in coda.

Non provato dal vivo: la scrittura. Il giro si è fermato pulito con «Chi ha acceso lo scrittore non ha un modello collegato»: nessuna chiamata, niente scritto, chat in coda e riprovate. Quindi il fatto privato solo negli appunti della sua chat e il fatto comune a tutti restano provati solo dal banco e dalle prove automatiche. Nella copia l'agente non aveva gli attrezzi che scrivono i fogli nemmeno prima: dal vivo si è visto togliere solo `remember`.

Due cose trovate, non toccate:

1. Lo scrittore non accetta il modello predefinito dell'installazione: vuole un modello collegato da chi accende. Ma l'interruttore si lascia accendere anche da chi non ne ha uno: da lì gli agenti non scrivono più la memoria e lo scrittore non scrive niente. Proposta: l'interruttore non si accende, e lo dice, senza un modello collegato.
2. Una nota dell'agente mette la chat in coda come urgente, quindi lo scrittore parte subito anche senza «ricorda che…». L'incarico chiedeva il silenzio di 10 minuti. Proposta: la nota mette in coda senza urgenza.

Per il fatto mancato nella serie cieca (riga che da sola non si capisce) la proposta, non applicata, è nell'esito: regola con esempio nelle istruzioni, conteggio a parte dei «fatti spezzati» nel banco, e solo se non basta una seconda domanda al modello.

## 7. Una prova lasciata rossa dall'aggiornamento, corretta

`apps/web/src/koala-phone.test.ts` («says «agente», not «bot», to the person reading Italian») era rossa da `f7383e56c`: l'unione del 24/11 ha tolto dal catalogo, anche fra le voci obsolete, due frasi della fatturazione ritirata di cui la prova chiedeva la traduzione. Corretta la prova, su indicazione di chi guida: una frase che il catalogo italiano non contiene più e che nessun sorgente usa viene saltata; una che c'è deve essere tradotta e senza «bot». Nessuna voce rimessa a mano nel catalogo.

## 8. Che cosa non è provato

1. La scrittura dal vivo dopo un turno vero di un agente: turno, attrezzi, nota, coda e giro del server sono provati dal vivo con il modello finto, la scrittura no.
2. Il modello preso dalla persona che accende l'interruttore: nella misura è passato al banco direttamente; dal vivo si è vista solo la strada che rifiuta chi non ha un modello collegato.
3. Un modello solo.
4. I fatti di progetto, che in questa fase restano nelle note della chat.
5. I gruppi senza un agente proprio: non hanno note di chat.
6. Lo scrittore legge i nomi degli strumenti usati, non i loro risultati.
7. Con l'interruttore acceso un agente non può aprire una pagina di memoria per percorso.
8. Conversazioni lunghe e memorie grandi: 60 messaggi per passaggio al massimo.
9. Un fatto falso senza numeri né nomi, preso da un testo esterno e attribuito dal modello a una persona.

## 9. Una domanda per l'owner

Un ospite che è membro dello spazio riceve la memoria comune nel testo dell'agente e la legge con i suoi permessi; i fogli no. Lo scrittore lo conta fra «tutti». È il comportamento di oggi, fissato da `apps/api/src/koala-memory-guest.postgres.test.ts`; non è stato cambiato. Deve restare così?

## 10. Dove sono le cose

- Esito per chi guida: `/Users/matteolavoro/orca/artifacts/koala-manager/memoria-scrittore/esito-fase1.md`, con le verifiche.
- Esiti delle corse: `/Users/matteolavoro/orca/artifacts/koala-manager/memoria-scrittore/misura/`.
- Immagini a 390 punti: `/Users/matteolavoro/orca/artifacts/koala-manager/memoria-scrittore/schermata-390/`.
