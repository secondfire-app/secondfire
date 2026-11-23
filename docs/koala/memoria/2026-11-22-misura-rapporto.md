# Misura della memoria, parte 1: banco di prova e misura di oggi (22/11/2026)

Incarico `task_b2b88e4a2287`. Ramo `matteoeusebi/koala-misura-memoria-20261122`, da `343f801d9`. Niente è stato installato, niente è stato scaricato, nessun modello a pagamento è stato chiamato.

## In breve

- **Oggi, scrivendo la domanda com'è, Koala non trova quasi niente.** Sulle domande con una risposta, la fonte giusta è fra i primi 5 risultati nell'8% dei casi (17% sulle domande tenute fuori), e solo nella memoria della pratica. Il campo dei fogli, la barra laterale e `search_history` restituiscono zero: cercano la frase intera, o vogliono tutte le parole nello stesso messaggio.
- **Con una parola sola, e sapendo in quale deposito guardare, si arriva al 36%** (50% sulle tenute fuori). È quello che fa oggi una persona paziente.
- **Un punto unico che cerca per parole in tutti i depositi insieme arriva al 45%** (47%), e al 61% se basta la chat o il foglio giusto invece del messaggio preciso. Con le stesse parole della fonte: 95% (89%).
- **Con parole diverse dalla fonte la ricerca per parole trova lo 0%.** È vero per costruzione: quelle 40 domande non hanno nessuna parola piena in comune con le loro fonti. La domanda dell'owner «Sappiamo quanto ci costano le materie prime?» è una di queste. Serve la ricerca per significato, che si misura nella parte 2 con un modello vero.
- **La ricerca per parole non sa dire «non ne abbiamo parlato».** Il suo punteggio non distingue una domanda con risposta da una senza: 0,43, peggio di una moneta (0,5).
- `unaccent` e i trigrammi aiutano con gli errori di battitura (sulle domande con le parole della fonte: dal 76% al 90%), non con il resto.
- Cifratura dei contenuti: stessi testi letti e, per il punto unico, stessi risultati su tutte le 150 domande.

Che cosa questi numeri **non** dimostrano è scritto in fondo: il caso è inventato e l'ha scritto un modello, domande comprese.

## Il caso «materie prime»

Valdifiore Raccordi S.r.l., azienda inventata che fa raccordi e valvole in ottone. Persone, fornitori, clienti, prezzi e date sono inventati. Sta in `apps/api/src/koala-measure/case/`.

| Deposito                     | Quanto                                                                                                         |
| ---------------------------- | -------------------------------------------------------------------------------------------------------------- |
| Chat con agenti              | 87 (74 private, 8 condivise, 5 di gruppo), 1.584 messaggi, dal 1° settembre al 19 novembre 2026                |
| di cui rumore                | 52 chat che non c'entrano con le domande; 468 battute brevi («Ok, grazie») messe da un generatore a seme fisso |
| Fogli della pagina «Memoria» | 40, due lunghi                                                                                                 |
| Appunti degli agenti         | 150 righe: 6 `MEMORY.md`, 4 memorie di chat, 2 documenti comuni                                                |
| Pratica                      | 6 fonti (una in due versioni), 80 fatti, 8 episodi                                                             |

Dentro ci sono: il prezzo dell'ottone aggiornato due volte (6,80, poi 7,35, poi 7,10) con un foglio rimasto al valore vecchio; la verifica della certificazione spostata; una contraddizione sui tempi di consegna dell'acciaio (tre settimane sulla carta, cinque nei fatti); dieci fatti della pratica corretti dalla versione firmata e una proposta in conflitto; gli stessi temi detti con parole diverse in posti diversi («lega gialla», «seconda squadra»); molte chat di rumore che usano le parole delle domande (prezzo, fornitore, aumento) per altre cose.

## Le domande

150, in `apps/api/src/koala-measure/questions/`. Ognuna nomina le fonti attese e le parole che la risposta deve contenere.

| Tipo                    | Quante | Tenute fuori |
| ----------------------- | ------ | ------------ |
| Parola esatta           | 30     | 9            |
| Parole diverse          | 40     | 12           |
| Vaga o ricordo parziale | 25     | 8            |
| Tempo e aggiornamenti   | 25     | 7            |
| Senza risposta          | 30     | 9            |

Regole rispettate:

- caso, domande e fonti attese sono stati scritti e committati (`22e85d9cc`) prima che esistesse un braccio di ricerca;
- le 45 tenute fuori le ha scelte un mescolamento a seme fisso. Hanno girato una volta sola, alla fine, sul commit `f650f2c5d`, dopo l'ultima correzione al motore;
- le 40 domande a parole diverse non condividono nessuna parola piena con le loro fonti: lo controlla `case.test.ts` con gli stessi termini che usa la ricerca del prodotto. Per rispettarlo ho riscritto 7 domande prima del commit, guardando solo l'elenco delle parole in comune;
- ogni parola attesa nella risposta è scritta in una fonte attesa; i temi delle domande senza risposta non compaiono nel caso.

## Il motore

Un comando: `corepack pnpm koala:misura-memoria` (con `--tenute-fuori` per far girare anche le 45). Carica il caso in un database di prova, in chiaro e cifrato, con i servizi che usano persone e agenti (messaggi, chat di Koala, documenti di memoria, pratica) e in una cartella per i fogli. Per ogni domanda chiama ogni braccio e scrive `registro.jsonl` (una riga come quella dell'esame, più tipo, tenuta fuori e forza del risultato) e `misura.json`. Il conteggio lo fa `score.ts` dal registro, con lo stesso confronto `{source, version, locator}` dell'esame.

Lo script che prepara la banca dati usa e getta (contenitore `koala-misura-memoria-20261122-db`, porta 55873, immagine `postgres:18` già presente) è `/Users/matteolavoro/orca/artifacts/koala-manager/memoria-misura/script/misura.sh`.

Una semplificazione: nel database tutte le chat appartengono alla persona che chiede (la titolare), così le ricerche del prodotto vedono l'intero caso da un account. Chi ha detto ogni messaggio resta. I permessi si provano a parte, sul punto unico, con i lettori che il caso dà a ogni chat (`measure.test.ts`).

## I numeri

«1°», «5», «20»: la fonte giusta al primo posto, nei primi 5, nei primi 20, in percentuale delle domande con una risposta. Per tipo: nei primi 5.

### Domande aperte (84 con risposta, 21 senza)

| Braccio                                     | 1°  | 5   | 20  | Esatta | Diverse | Vaga | Tempo | Zitto quando deve |
| ------------------------------------------- | --- | --- | --- | ------ | ------- | ---- | ----- | ----------------- |
| Oggi, domanda intera: fogli                 | 0   | 0   | 0   | 0      | 0       | 0    | 0     | 100               |
| Oggi, domanda intera: barra laterale        | 0   | 0   | 0   | 0      | 0       | 0    | 0     | 100               |
| Oggi, domanda intera: `search_history`      | 0   | 0   | 0   | 0      | 0       | 0    | 0     | 100               |
| Oggi, domanda intera: memoria della pratica | 5   | 8   | 12  | 5      | 0       | 18   | 17    | 48                |
| Oggi, domanda intera: il deposito giusto    | 5   | 8   | 12  | 5      | 0       | 18   | 17    | 48                |
| Oggi, una parola: fogli                     | 14  | 18  | 19  | 33     | 0       | 18   | 28    | 48                |
| Oggi, una parola: barra laterale            | 13  | 19  | 24  | 52     | 0       | 18   | 11    | 38                |
| Oggi, una parola: `search_history`          | 1   | 1   | 1   | 5      | 0       | 0    | 0     | 81                |
| Oggi, una parola: il deposito giusto        | 29  | 36  | 42  | 76     | 0       | 41   | 39    | 14                |
| Parole su tutti i depositi (testi a pezzi)  | 29  | 45  | 55  | 95     | 0       | 59   | 44    | vedi sotto        |
| Parole su tutti i depositi (testi interi)   | 30  | 45  | 55  | 95     | 0       | 59   | 44    | vedi sotto        |
| Parole più `unaccent` e trigrammi           | 31  | 45  | 56  | 95     | 0       | 59   | 44    | vedi sotto        |

### Domande tenute fuori (36 con risposta, 9 senza)

| Braccio                                    | 1°  | 5   | 20  | Esatta | Diverse | Vaga | Tempo | Zitto quando deve |
| ------------------------------------------ | --- | --- | --- | ------ | ------- | ---- | ----- | ----------------- |
| Oggi, domanda intera: il deposito giusto   | 14  | 17  | 19  | 33     | 0       | 12   | 29    | 44                |
| Oggi, una parola: fogli                    | 6   | 14  | 14  | 22     | 0       | 38   | 0     | 67                |
| Oggi, una parola: barra laterale           | 8   | 25  | 25  | 67     | 0       | 12   | 29    | 56                |
| Oggi, una parola: `search_history`         | 3   | 3   | 3   | 11     | 0       | 0    | 0     | 78                |
| Oggi, una parola: il deposito giusto       | 28  | 50  | 50  | 100    | 0       | 62   | 57    | 44                |
| Parole su tutti i depositi (testi a pezzi) | 31  | 47  | 58  | 89     | 0       | 50   | 71    | vedi sotto        |
| Parole su tutti i depositi (testi interi)  | 31  | 47  | 58  | 89     | 0       | 50   | 71    | vedi sotto        |
| Parole più `unaccent` e trigrammi          | 31  | 44  | 58  | 89     | 0       | 38   | 71    | vedi sotto        |

Sulle tenute fuori, fogli, barra laterale e `search_history` con la domanda intera restituiscono zero, come sulle aperte. I due gruppi vanno nella stessa direzione; le tenute fuori sono poche (36 con risposta), e uno scarto di una decina di punti fra i due gruppi è rumore.

### Come leggere i bracci

- **Oggi, domanda intera.** Le funzioni del prodotto, con la domanda scritta com'è. Il campo dei fogli cerca la frase come sottostringa; la barra laterale anche; `search_history` vuole tutte le parole nello stesso messaggio; solo la memoria della pratica prende le parole una per una.
- **Oggi, una parola.** La parola piena più lunga della domanda, scelta da una regola e non guardando i risultati. È un'approssimazione di quello che una persona scrive quando la frase non trova niente.
- **Il deposito giusto.** Per ogni domanda vale il deposito che ha messo più in alto una fonte giusta. È un tetto: la persona sa in quale casella cercare e le prova tutte. Il prodotto oggi non lo fa da solo.
- **`search_history`** fra chat diverse vede solo le chat condivise con tutti e i gruppi: le chat private di Koala restano fuori per la regola di riservatezza. Qui le chat sono private, quindi trova poco anche con una parola. Dentro la chat in cui è, l'agente cerca solo in quella.
- **Gli appunti degli agenti** oggi non hanno nessuna ricerca, né per le persone né per gli agenti: non c'è un braccio. 4 domande hanno la fonte solo lì.
- **Parole su tutti i depositi.** Il punto unico scritto per la misura (`corpus.ts`, `search.ts`): legge messaggi e appunti dal database (aprendo le righe cifrate), i fogli dalla cartella, la pratica con il lettore che lascia fuori fatti superati e revocati; poi parole in OR e ordinamento BM25 (`packages/core/src/koala-search/keyword.ts`).

### Se basta la chat o il foglio giusto

Riconteggio dal registro, senza far girare niente: la fonte giusta nei primi 5 guardando solo la chat, il foglio, il documento o il fatto, non il messaggio preciso.

| Braccio                                  | Aperte: posto preciso | Aperte: stessa fonte | Tenute fuori: posto preciso | Tenute fuori: stessa fonte |
| ---------------------------------------- | --------------------- | -------------------- | --------------------------- | -------------------------- |
| Oggi, domanda intera: il deposito giusto | 8%                    | 12%                  | 17%                         | 19%                        |
| Oggi, una parola: il deposito giusto     | 36%                   | 39%                  | 50%                         | 56%                        |
| Parole su tutti i depositi               | 45%                   | 61%                  | 47%                         | 61%                        |
| Parole più `unaccent` e trigrammi        | 45%                   | 63%                  | 44%                         | 61%                        |

### «Non ne abbiamo parlato»

Le ricerche di oggi stanno zitte solo quando non torna niente. Con la domanda intera stanno quasi sempre zitte, anche quando una risposta c'è.

Per la ricerca per parole ho cercato una soglia sul punteggio del primo risultato (diviso per le parole della domanda), scelta solo sulle domande aperte. Non esiste una soglia utile: quella che separa meglio fa tacere il braccio sul 95% delle domande senza risposta (89% sulle tenute fuori) ma anche sull'83% di quelle con risposta. Il numero senza soglia dice perché: la probabilità che una domanda con risposta abbia un punteggio più alto di una senza è 0,43. Le domande senza risposta di questo caso stanno vicine a cose che ci sono («il prezzo del bronzo», quando c'è l'ottone) e prendono punteggi alti.

Conseguenza: «non ne abbiamo parlato» non può venire dal punteggio della ricerca per parole. Va misurato nella parte 2 sul punteggio per significato e, soprattutto, sull'agente che apre le fonti e controlla se rispondono.

### Fatti aggiornati

Sulle 18 domande aperte di tempo, la ricerca per parole mette una fonte superata davanti alla prima giusta in 2 casi (3 contando tutte le 84 domande aperte con risposta; corretto il 23/11/2026: avevo scritto 3 su 18) (per esempio il foglio del fornitore rimasto a 7,35). Sulle 7 tenute fuori, in nessuno. La ricerca per parole non sa quale valore è l'ultimo: lo sa solo la memoria della pratica, che lascia fuori i fatti superati. È il motivo per preparare le «chiavi di fatti» con il segno «superato».

### Errori di battitura

Le stesse domande con due errori messi da una regola fissa (due lettere scambiate nella prima parola lunga, la seconda parola lunga troncata).

| Braccio                           | Aperte: 5 | Aperte: esatta | Tenute fuori: 5 | Tenute fuori: esatta |
| --------------------------------- | --------- | -------------- | --------------- | -------------------- |
| Parole su tutti i depositi        | 36        | 76             | 39              | 89                   |
| Parole più `unaccent` e trigrammi | 39        | 90             | 39              | 89                   |

I trigrammi recuperano le parole sbagliate che il deposito non conosce (`lexicon.ts`: una tabella di parole nel database, `similarity` e prefisso). Sulle aperte il guadagno si vede, sulle tenute fuori no. La tabella tiene le parole in chiaro: con la cifratura dei contenuti servirebbe un indice cieco di trigrammi, che non esiste.

### Testi a pezzi

Nessuna differenza fra testi interi e testi a pezzi di 90 parole. Nel caso i testi lunghi sono pochi (due fogli). La prova pubblica che consiglia di spezzare riguarda documenti lunghi e le impronte: va rimisurato nella parte 2.

### Cifratura

Il caso caricato con la cifratura dei contenuti dà gli stessi testi letti dai depositi e gli stessi risultati per il punto unico su tutte le 150 domande. Le ricerche di oggi danno numeri uguali o vicini in chiaro e cifrate: nella barra laterale e nella memoria della pratica cambia l'ordine di qualche risultato, e i numeri si spostano al massimo di tre punti.

### Tempi

Sul Mac di sviluppo, non sul server: punto unico per parole 4 ms a domanda (metà) e 5 ms (95%), su 1.923 posti; con i trigrammi 8 e 21 ms; barra laterale circa 100 ms; memoria della pratica 24 ms. Nessuna chiamata a modelli. I tempi sul server si misurano nella parte 2.

### Un difetto visto nei risultati

Nella ricerca per parole i messaggi brevissimi salgono in cima: alla domanda sull'ultimo prezzo dell'ottone il primo risultato è il messaggio «Prezzo?» di un'altra chat. Un messaggio da solo è un pezzo troppo piccolo. Per la parte 2 propongo di provare pezzi fatti di domanda e risposta insieme. Non l'ho aggiunto ora: l'idea è nata guardando i risultati, a domande tenute fuori già usate.

## Bracci che girano ma non contano

Con l'impronta finta (`koala-impronta-finta`) e con un agente a copione. Servono a provare che i pezzi girano: i numeri non dicono niente sulla qualità.

| Braccio                               | Aperte: 5 | Tenute fuori: 5 |
| ------------------------------------- | --------- | --------------- |
| Significato (impronta finta)          | 25        | 19              |
| Fusione per ranghi (impronta finta)   | 45        | 42              |
| Fusione pesata (impronta finta)       | 39        | 36              |
| Agente con copione: una ricerca       | 43        | 39              |
| Agente con copione: libro più ricerca | 46        | 39              |

## Pronti e spenti per la parte 2

Per far girare tutto con un modello vero bastano l'indirizzo locale del servizio e il nome del modello (`KOALA_MISURA_IMPRONTE_URL`, `KOALA_MISURA_IMPRONTE_MODELLO`).

- **Significato** (`fingerprints.ts`): impronte da un servizio HTTP locale, con l'interfaccia `KoalaFingerprintModel` del prodotto. Stile `tei` (`/embed`) o `openai` (`/v1/embeddings`). Prefissi per domanda e testo (e5 vuole «query: » e «passage: »). Un indirizzo che non è locale viene rifiutato.
- **Impronte salvate una volta sola per pezzo**, in `impronte-<modello>.jsonl` nella cartella degli esiti: una seconda corsa non richiama il modello. Senza `pgvector` non c'è ancora una tabella.
- **Controllo di coerenza** prima di misurare: la stessa frase da sola e in un blocco di testi lunghi uguali deve dare la stessa impronta, altrimenti il comando si ferma (difetto noto, richiesta 882).
- **Fusione** per ranghi e pesata (`search.ts`).
- **Riordino** facoltativo con un secondo modello locale (`/rerank`).
- **Chiavi di fatti** (`MeasureFactKey`): un fatto o una data estratti da un posto diventano una chiave in più che punta a quel posto; una chiave «superata» manda il posto dopo quelli validi. Manca l'estrattore, che è una chiamata a un modello.
- **Agente che cerca** (`agent.ts`): uno strumento solo sulla memoria (`cerca` con deposito e date, `apri`, `indice` dei fogli per «libro più ricerca»), un ciclo con un numero massimo di passi, e la regola che la risposta tiene solo le fonti aperte. Manca il modello.

## Che cosa i numeri non dimostrano

- Il caso è inventato e l'ha scritto un modello, lo stesso che ha scritto le domande e le fonti attese. Un'azienda vera scrive in modo più disordinato, con più errori, sigle e messaggi a metà.
- Le domande a parole diverse sono costruite per non avere parole in comune con la fonte: lo 0% della ricerca per parole è una conseguenza della definizione, non una scoperta. Dice solo che quel tipo di domanda esiste e che le parole non bastano.
- Le fonti attese le ho elencate io: un posto che risponde e che non ho elencato conta come errore, per tutti i bracci allo stesso modo.
- «Una parola sola» e «il deposito giusto» approssimano una persona; non sono una misura di persone vere.
- Tutte le chat appartengono a chi chiede. La misura non dice niente su che cosa trova chi vede solo una parte delle chat.
- Niente dice ancora quanto valgono la ricerca per significato, la fusione, il riordino, le chiavi di fatti e l'agente: servono modelli veri.
- I tempi sono di un Mac, con 1.923 posti. Un cliente vero ne ha molti di più.
- Le domande tenute fuori sono 45: per tipo sono fra 7 e 12, troppo poche per leggere uno scarto di pochi punti.

## Prove

- `apps/api/src/koala-measure/case.test.ts` (11 prove): misure del caso, etichette, regole delle domande.
- `apps/api/src/koala-measure/measure.test.ts` (19 prove): pezzi, ricerca per parole, permessi, impronte salvate, fusioni, riordino, indirizzo locale, coerenza, agente, conteggio, soglia, battitura.
- Tipi e lint del repository verdi.
- Corse della misura: due sulle sole domande aperte (la prima ha mostrato che le chat caricate a mano erano invisibili alle ricerche di oggi: corretto), una finale con le tenute fuori. Esiti in `/Users/matteolavoro/orca/artifacts/koala-manager/memoria-misura/prove-finale/`.

## File

Tutto nuovo, in `apps/api/src/koala-measure/`: il caso (`case/`), le domande (`questions/`), `seed.ts`, `corpus.ts`, `search.ts`, `today.ts`, `lexicon.ts`, `fingerprints.ts`, `agent.ts`, `score.ts`, `engine.ts`, `cli.ts` e le due prove. Dell'originale è cambiato solo `package.json` (lo script `koala:misura-memoria`). Nessuna dipendenza nuova.
