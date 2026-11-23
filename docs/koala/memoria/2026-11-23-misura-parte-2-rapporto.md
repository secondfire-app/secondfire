# Misura della memoria, parte 2: ricerca per significato con modelli veri in locale (23/11/2026)

Incarico `task_0cd38e4a4686`. Ramo `matteoeusebi/koala-misura-memoria-20261122`. Continua la parte 1 (`2026-11-22-misura-rapporto.md`): stesso caso inventato, stesse 150 domande, stesso comando. Koala non è stato aggiornato. Sul Mac non è stato scaricato niente e il prodotto non ha dipendenze nuove.

## In breve

- **La ricerca per significato trova la fonte giusta fra i primi 5 risultati nel 68-71% dei casi** (69% sulle domande tenute fuori), contro il 45% della ricerca per parole e l'8% di oggi. Se basta la chat o il foglio giusto: 82-88%.
- **Sulle domande con parole diverse dalla fonte passa da 0% a 25-36%** (33% sulle tenute fuori). È il caso dell'owner: migliora molto, ma due volte su tre la fonte precisa non è ancora fra i primi 5.
- **Mettere insieme parole e significato non aggiunge quasi niente** al solo significato (uno o due punti, dentro il rumore). La fusione pesata con le parole a 0,3 è la migliore; quella per ranghi peggiora.
- **«Non ne abbiamo parlato» non si ottiene da una soglia sul punteggio**, nemmeno con il significato: la soglia che tace sulle domande senza risposta tace anche su metà o due terzi di quelle con risposta.
- **Una fonte superata resta davanti** in 1-4 domande di tempo su 18, secondo il modello. Dare peso al più recente non cambia il numero.
- I tre modelli girano sul programma scelto, sul server di prova, dentro i limiti. Granite r2 gira solo con un argomento in più.
- **Modello consigliato: `intfloat/multilingual-e5-base`.** Stessa qualità di granite 311m dentro il rumore, costa meno, e il programma lo fa girare senza accorgimenti. Costi misurati sul server: 25 ms per l'impronta di una domanda, 34 pezzi al secondo per indicizzare, 1,5 GB di memoria.

## Sul server di prova

Scaricato solo l'elenco dell'incarico, sul server: l'immagine `ghcr.io/huggingface/text-embeddings-inference:cpu-1.9.4` e i tre modelli. In più, dagli stessi due modelli, il file dei pesi a 8 bit che chi li pubblica mette nella scheda (`onnx/model_qint8_avx512_vnni.onnx` di e5-base, `onnx/model_quint8_avx2.onnx` di granite 311m).

|                             | Prima             | Dopo              |
| --------------------------- | ----------------- | ----------------- |
| `/internal/health` di Koala | 200               | 200               |
| Memoria disponibile         | 4.493 MB          | 4.824 MB          |
| Disco libero                | 25 GB (84% pieno) | 21 GB (86% pieno) |

- Durante le prove la memoria disponibile non è scesa sotto 2.732 MB (limite dell'incarico: 1.500).
- Un solo contenitore alla volta, `koala-misura-impronte-<modello>`, con `--memory 2500m --cpus 2`, porta solo su `127.0.0.1:18080`, rete predefinita di Docker, modelli in `/srv/koala-misura/modelli` montata nel contenitore, nessun volume con nome. I contenitori `rakazo-prod-*` non sono stati toccati.
- Dal Mac il servizio si raggiungeva con un tunnel SSH legato a `127.0.0.1`. Sono passati solo testi del caso inventato.
- Alla fine: contenitori di misura tolti, tunnel chiuso. Restano sul disco `/srv/koala-misura/modelli` (3,3 GB: e5-base 1,1 GB, granite 311m 1,2 GB, granite 97m 397 MB, le due cartelle a 8 bit 283 e 332 MB) e l'immagine (938 MB).

Script: `/Users/matteolavoro/orca/artifacts/koala-manager/memoria-misura/script/` (`impronte-server.sh`, `tunnel.sh`, `tempi-server.py`).

## 1. Controllo di coerenza e prefissi

La stessa frase da sola e dentro un blocco di frasi lunghe uguali deve dare la stessa impronta. Il comando lo controlla prima di misurare e si ferma se il coseno è sotto 0,98.

| Modello                                | Coseno |                           |
| -------------------------------------- | ------ | ------------------------- |
| multilingual-e5-base                   | 1,0000 | passa                     |
| granite-embedding-97m-multilingual-r2  | 1,0000 | passa                     |
| granite-embedding-311m-multilingual-r2 | 1,0000 | passa                     |
| e5-base, pesi a 8 bit                  | 0,9927 | passa, con una differenza |
| granite 311m, pesi a 8 bit             | 0,9986 | passa, con una differenza |

Il difetto noto del programma (richiesta 882) darebbe circa 0,14: non c'è. I pesi a 8 bit danno impronte leggermente diverse secondo gli altri testi del blocco. La prima soglia che avevo scritto (0,999) li rifiutava; l'ho portata a 0,98 e lo dichiaro: non è il difetto, è l'arrotondamento.

**Prefissi di e5.** «query: » davanti alla domanda e «passage: » davanti ai testi, scritti nella lista dei modelli (`part2.ts`). Una prova (`measure.test.ts`) intercetta i testi che arrivano al modello e controlla che ogni domanda e ogni pezzo li portino. I due granite ricevono il testo com'è.

**Granite r2 sul programma.** Gira, ma non con gli argomenti di partenza. Il primo avvio di granite 97m è caduto al riscaldamento:

```
The maximum input length is `32768` which exceeds `--max-batch-tokens=16384`.
[E:onnxruntime] Non-zero status code returned while running MatMul node. Name:'/layers.0/attn/MatMul'
… bfc_arena.cc:376 … Failed to allocate memory for requested buffer of size 12884901888
Error: Model backend is not healthy
```

Il programma si riscalda con un blocco grande quanto il massimo che il modello accetta: 12 GB. Con `--max-batch-tokens 1024` parte e funziona, per tutti e due i granite. I pezzi della misura sono molto più corti di 1.024 token; un testo più lungo verrebbe troncato. Non è servita un'altra via.

## 2-3. Significato, e parole più significato

La fonte giusta al primo posto e nei primi 5, in percentuale delle domande con una risposta. Aperte: 84 domande. Tenute fuori: 36.

| Braccio                                         | Aperte: 1° | Aperte: 5 | Tenute fuori: 1° | Tenute fuori: 5 |
| ----------------------------------------------- | ---------- | --------- | ---------------- | --------------- |
| Oggi, domanda intera, deposito giusto           | 5          | 8         | 14               | 17              |
| Oggi, una parola, deposito giusto               | 29         | 36        | 28               | 50              |
| Parole su tutti i depositi, pezzi della parte 1 | 29         | 45        | 31               | 47              |
| Parole su tutti i depositi, pezzi scelti        | 26         | 52        | 25               | 50              |
| Significato, e5-base                            | 39         | 68        | 39               | 69              |
| Parole più significato, e5-base                 | 40         | 68        | 42               | 69              |
| Significato, granite 97m                        | 30         | 65        | 22               | 50              |
| Parole più significato, granite 97m             | 33         | 65        | 22               | 56              |
| Significato, granite 311m                       | 44         | 71        | 39               | 69              |
| Parole più significato, granite 311m            | 50         | 70        | 39               | 72              |
| Significato, e5-base a 8 bit                    | 40         | 65        | 33               | 64              |
| Significato, granite 311m a 8 bit               | 42         | 65        | 39               | 69              |

Per tipo di domanda, nei primi 5 (aperte, e tenute fuori fra parentesi):

| Braccio                              | Esatta    | Parole diverse | Vaga    | Tempo    |
| ------------------------------------ | --------- | -------------- | ------- | -------- |
| Parole, pezzi scelti                 | 100 (100) | 0 (8)          | 65 (25) | 67 (86)  |
| Significato, e5-base                 | 100 (100) | 25 (33)        | 82 (62) | 83 (100) |
| Significato, granite 97m             | 95 (100)  | 32 (17)        | 65 (38) | 83 (57)  |
| Significato, granite 311m            | 100 (100) | 36 (33)        | 71 (75) | 94 (86)  |
| Parole più significato, granite 311m | 100 (100) | 36 (33)        | 65 (75) | 94 (100) |

Se basta la chat, il foglio o il documento giusto (riconteggio dal registro):

| Braccio                           | Aperte | Tenute fuori |
| --------------------------------- | ------ | ------------ |
| Parole, pezzi scelti              | 62%    | 64%          |
| Significato, e5-base              | 88%    | 86%          |
| Significato, granite 97m          | 76%    | 72%          |
| Significato, granite 311m         | 82%    | 81%          |
| Significato, e5-base a 8 bit      | 83%    | 81%          |
| Significato, granite 311m a 8 bit | 80%    | 81%          |

Come leggerli:

- e5-base e granite 311m sono pari. Sul posto preciso granite 311m è avanti di tre punti sulle aperte e pari sulle tenute fuori; sulla chat giusta e5-base è avanti di cinque o sei punti. Una domanda vale 1,2 punti sulle aperte e 2,8 sulle tenute fuori: sono scarti di due o tre domande.
- granite 97m è il più leggero ma regge male le tenute fuori (65% sulle aperte, 50% sulle tenute fuori).
- I pesi a 8 bit costano da zero a sei punti sul posto preciso.
- **La fusione.** Per ranghi peggiora (e5-base: dal 68% al 61% sulle aperte), perché la lista delle parole porta in alto risultati sbagliati e nelle domande a parole diverse non ha niente di giusto. Pesata, con le parole a 0,3, resta pari al solo significato. Con più peso alle parole scende. In questo caso le parole non aggiungono informazione al significato; aggiungono solo la certezza sulle parole esatte (sigle, numeri, nomi), che qui il significato trova già.

## 4. Pezzi di testo

Il posto restituito resta il messaggio o il foglio; cambia il testo che lo rappresenta nell'indice (`pieces.ts`). Provato sulle 105 aperte, fonte giusta nei primi 5:

| Pezzi delle chat            | Parole | e5-base | granite 97m | granite 311m |
| --------------------------- | ------ | ------- | ----------- | ------------ |
| Messaggio singolo           | 45     | 68      | 61-62       | 71           |
| Domanda e risposta insieme  | 51     | 64      | 64-65       | 67-68        |
| Finestra di messaggi vicini | 51-52  | 61      | 55-57       | 62-63        |

- **Per le parole conviene il contesto**: la finestra porta dal 45% al 52% e toglie il difetto visto nella parte 1 (i messaggi di una parola in cima). Però al primo posto scende dal 29% al 26%: i vicini di un messaggio giusto salgono insieme a lui.
- **Per il significato conviene il messaggio singolo** con e5-base e granite 311m. Con i vicini l'impronta si diluisce.
- **Fogli per titoli o a paragrafi**: nessuna differenza (al massimo un punto). I fogli del caso sono corti.

Scelte fatte dalla regola scritta nel codice (fonte giusta nei primi 5, poi al primo posto) e fissate in `MEASURE_CHOICES` prima della corsa finale.

## 5. Tempo e fatti superati

La memoria della pratica lascia già fuori i fatti superati. Ma i passaggi dei documenti restano validi: la lettera che annunciava l'aumento a 7,35 si trova ancora, ed è il primo risultato di e5-base e di granite 311m alla domanda «Qual è l'ultimo prezzo dell'ottone?». La fonte giusta (7,10) viene al terzo posto con e5-base e al quinto con granite 311m.

Domande di tempo in cui una fonte superata sta davanti alla prima giusta:

| Braccio                              | Aperte (18) | Tenute fuori (7) |
| ------------------------------------ | ----------- | ---------------- |
| Parole, pezzi della parte 1          | 2           | 0                |
| Significato, e5-base                 | 2           | 0                |
| Significato, granite 97m             | 4           | 0                |
| Significato, granite 311m            | 1           | 1                |
| Parole più significato, granite 311m | 2           | 1                |

Ho provato a mescolare al punteggio la data del posto (messaggio, foglio; la pratica vale come «oggi»), con peso 0,1, 0,2 e 0,3. Sulle aperte il numero delle superate davanti non cambia, e i primi 5 si muovono di un punto in su o in giù. La data da sola non basta: un messaggio recente che non c'entra non deve salire, e la lettera vecchia resta il testo più simile alla domanda. Serve sapere che un valore ne ha sostituito un altro: le chiavi di fatti con il segno «superato», che chiedono un modello che estrae i fatti e non sono in questa parte.

## 6. «Non ne abbiamo parlato»

Soglia sul punteggio del primo risultato, scelta sulle aperte.

| Braccio                           | Separazione | Tace quando deve (aperte, tenute fuori) | Tace quando non deve (aperte, tenute fuori) |
| --------------------------------- | ----------- | --------------------------------------- | ------------------------------------------- |
| Parole, pezzi della parte 1       | 0,43        | 95%, 89%                                | 83%, 83%                                    |
| Significato, e5-base              | 0,54        | 81%, 67%                                | 55%, 61%                                    |
| Significato, granite 97m          | 0,58        | 95%, 100%                               | 68%, 69%                                    |
| Significato, granite 311m         | 0,61        | 95%, 100%                               | 65%, 72%                                    |
| Significato, granite 311m a 8 bit | 0,66        | 81%, 78%                                | 50%, 47%                                    |

«Separazione» è la probabilità che una domanda con risposta abbia un punteggio più alto di una senza: 0,5 è una moneta. Il significato separa meglio delle parole, ma poco. Nessuna soglia è usabile: per tacere su quasi tutte le domande senza risposta bisogna tacere anche su metà o due terzi di quelle con risposta.

Il motivo si vede nell'esempio: alla domanda «Qual è il prezzo del bronzo?» il primo risultato è il messaggio con i prezzi di ottone, acciaio e alluminio, con un punteggio di 0,90. È vicino, ed è sbagliato. Solo qualcosa che legge la fonte può dire che il bronzo non c'è: l'agente che cerca e apre le fonti, oppure un modello di riordino. Tutti e due sono fuori da questa parte.

## 7. Costi veri sul server

Misurati sul server stesso, senza il tunnel, con il contenitore limitato a 2 CPU e 2,5 GB (`tempi-server.py`). 150 domande una alla volta; 200 pezzi uno alla volta; poi tutto il caso (1.985 pezzi, in media 8 parole l'uno) a blocchi di 32.

| Modello              | Impronta di una domanda (metà, 95%) | Impronta di un pezzo (metà, 95%) | Indicizzare il caso | Pezzi al secondo | Memoria del contenitore | Numeri per impronta |
| -------------------- | ----------------------------------- | -------------------------------- | ------------------- | ---------------- | ----------------------- | ------------------- |
| e5-base              | 25 ms, 39 ms                        | 24 ms, 54 ms                     | 58 s                | 34               | 1,54 GB                 | 768                 |
| granite 97m          | 12 ms, 20 ms                        | 11 ms, 29 ms                     | 26 s                | 78               | 0,67 GB                 | 384                 |
| granite 311m         | 31 ms, 47 ms                        | 31 ms, 78 ms                     | 86 s                | 23               | 1,79 GB                 | 768                 |
| e5-base a 8 bit      | 15 ms, 23 ms                        | 15 ms, 32 ms                     | 24 s                | 81               | 0,69 GB                 | 768                 |
| granite 311m a 8 bit | 14 ms, 17 ms                        | 14 ms, 31 ms                     | 36 s                | 55               | 0,66 GB                 | 768                 |

Con pezzi più lunghi (finestra di tre messaggi, in media 18 parole) i pezzi al secondo scendono a 21 per e5-base, 49 per granite 97m e 14 per granite 311m.

**Pesi a 8 bit.** Il programma non ha un interruttore per sceglierli (richiesta aperta 757). Funziona così: una cartella sul server con i file di configurazione del modello e il file ridotto messo al posto di `onnx/model.onnx`, passata al programma come modello locale. Dimezzano i tempi e la memoria; costano fino a sei punti sul posto preciso.

A questi tempi va aggiunto il confronto con le impronte salvate (sotto) e, nel prodotto, la lettura delle impronte dal database.

## 8. Scala

Con i numeri misurati sopra, per e5-base a pesi pieni su 2 CPU:

|                                                               | 100 mila pezzi | 1 milione di pezzi |
| ------------------------------------------------------------- | -------------- | ------------------ |
| Indicizzare, pezzi corti come i messaggi (34 al secondo)      | 49 minuti      | 8 ore              |
| Indicizzare, pezzi di 60 parole (circa 330 parole al secondo) | 5 ore          | 2 giorni           |
| Con i pesi a 8 bit, pezzi corti (81 al secondo)               | 21 minuti      | 3 ore e mezza      |
| Tabella delle impronte, 768 numeri da 4 byte                  | 307 MB         | 3,1 GB             |
| Confronto esatto con una domanda, un filo                     | 0,25 s         | circa 2,9 s        |

- Indicizzare è un costo di una volta sola; dopo si calcola solo il pezzo nuovo (24 ms).
- Il confronto esatto l'ho misurato sul Mac con vettori a caso (`confronto-esatto.mjs`): 3 ms per 2 mila pezzi, 16 ms per 20 mila, 252 ms per 100 mila, 732 ms per 250 mila. Cresce in linea retta: circa 2,9 ms ogni mille pezzi a 768 numeri, la metà a 384.
- **Fino a quante righe basta il confronto esatto.** Per il tempo, fino a circa 100 mila pezzi per spazio (un quarto di secondo). Ma per farlo nel processo dell'app le impronte vanno tenute in memoria: 307 MB ogni 100 mila pezzi. Sul server di prova è troppo già a quella misura. In pratica: fino a 20-30 mila pezzi per spazio si può fare senza estensioni, tenendo le impronte in memoria (60-90 MB, 16-25 ms).
- **Quando serve `pgvector`.** Prima per dove stanno le impronte che per la velocità: con `pgvector` restano nel database, il confronto si fa lì e l'app non le carica. Oltre i 100 mila pezzi per spazio serve anche il suo indice, perché il confronto esatto supera il quarto di secondo. `pgvector` oggi non è installato e non è stato provato in questa misura.
- Il caso di prova ha 1.923 posti. Un'azienda con 1 milione di pezzi non è stata misurata: i numeri di questa tabella sono moltiplicazioni di quelli misurati.

## L'esempio dell'owner

«Sappiamo quanto ci costano le materie prime?» La fonte attesa è la risposta dell'agente del 19 novembre: «barre di ottone da Metalli Brennero 7,10 euro al chilo; acciaio inox 4,20; alluminio 3,15».

| Sistema                              | Primo risultato                                               | Dove sta la fonte giusta                                                          |
| ------------------------------------ | ------------------------------------------------------------- | --------------------------------------------------------------------------------- |
| Oggi                                 | «Le barre esagonali costano 0,25 euro in più al chilo»        | non trovata                                                                       |
| Parole su tutti i depositi           | lo stesso                                                     | non trovata                                                                       |
| Significato, e5-base                 | «A oggi quanto paghiamo il metallo, fornitore per fornitore?» | il messaggio subito dopo nella stessa chat; non fra i primi 20 come posto preciso |
| Significato, granite 311m            | lo stesso                                                     | nono posto                                                                        |
| Parole più significato, granite 311m | lo stesso                                                     | dodicesimo posto                                                                  |

Il significato porta al primo posto la domanda che la titolare aveva fatto all'agente con altre parole, nella chat giusta: chi apre quel risultato legge la risposta nel messaggio sotto. Il conteggio stretto, sul messaggio preciso, lo segna come non trovato. È il caso in cui «domanda e risposta insieme» aiuterebbe, e in media invece non aiuta: un motivo in più per restituire alla persona il messaggio con quello che lo segue.

## Un errore nel rapporto della parte 1

Nella parte 1 avevo scritto che la ricerca per parole mette una fonte superata davanti alla giusta «in 3 domande di tempo su 18». Il 3 era il conto su tutte le 84 domande aperte con risposta; fra le 18 di tempo sono 2. L'ho corretto nel rapporto e nell'esito della parte 1. Gli altri numeri della parte 1 non cambiano: la corsa finale di oggi li ripete uguali.

## Onestà della misura

- Le prove (`--esplora`) hanno girato solo sulle 105 domande aperte: sei modi di spezzare i testi, fusione per ranghi e tre pesi, tre pesi del più recente, per ogni modello. Le scelte le ha fatte una regola scritta nel codice e sono fissate in `MEASURE_CHOICES` (commit `29fca0a2e`).
- Le 45 tenute fuori hanno girato una volta sola, su quel commit. Prima c'è stata una corsa di prova dello stesso percorso sulle sole aperte.
- Durante le prove ho calcolato e salvato l'impronta di tutte le 150 domande, tenute fuori comprese, per non dover riaccendere i modelli alla fine. Un'impronta non è un risultato: nessuna domanda tenuta fuori è stata cercata o contata prima della corsa finale.
- Con cinque varianti e una decina di prove ciascuna, la scelta «migliore sulle aperte» è in parte fortuna. Si vede dal fatto che sulle tenute fuori l'ordine fra e5-base e granite 311m non si conferma, e che granite 97m scende di quindici punti.

## Che cosa i numeri non dimostrano

- Il caso è inventato e l'ha scritto un modello, come le domande e le fonti attese. È italiano pulito, senza errori, sigle interne o messaggi a metà.
- 1.923 posti sono pochi. Con cento volte più testo i vicini sbagliati aumentano e le percentuali scendono; di quanto, non lo dice questa misura.
- Le domande tenute fuori sono 36 con risposta: bastano a dire che il significato batte le parole di venti punti, non a scegliere fra due modelli a tre punti di distanza.
- I tempi sono di un server con 4 CPU, con il contenitore a 2, senza altro carico della misura. Con Koala al lavoro saranno più alti.
- Niente dice se un agente che cerca e apre le fonti, o un modello di riordino, risolve «non ne abbiamo parlato» e i fatti superati. Sono le due cose che questa parte lascia aperte.

## Modello consigliato

**`intfloat/multilingual-e5-base`, pesi pieni.** Licenza MIT.

- Qualità: 68% e 69% sul posto preciso, 88% e 86% sulla chat o sul foglio giusto. Pari a granite 311m dentro il rumore, e più stabile di granite 97m.
- Costo sul server: 25 ms per domanda, 34 pezzi al secondo, 1,54 GB di memoria, 1,1 GB di disco, 768 numeri per impronta.
- Il programma lo fa girare senza accorgimenti; granite chiede `--max-batch-tokens 1024`, altrimenti cade all'avvio.
- Attenzione: vuole i due prefissi, e dimenticarli peggiora i risultati senza dare errore. Legge al massimo 512 token per testo: i testi lunghi vanno spezzati.
- Se la memoria del server non basta: gli stessi pesi a 8 bit (0,69 GB, 15 ms, 81 pezzi al secondo), sapendo che sul posto preciso costano tre-cinque punti.

Per decidere se costruire: il significato da solo dà già il salto grosso (dal 45% al 68%). La fusione con le parole si può lasciare a dopo. Le due mancanze vere, «non ne abbiamo parlato» e i fatti superati, non le risolve nessun modello di impronte.

## Prove

- `apps/api/src/koala-measure/measure.test.ts`: 25 prove (pezzi di chat e di fogli, prefissi, impronte delle domande salvate, modello spento, più recente, soglia di coerenza, scelte scritte per ogni modello), più le 11 di `case.test.ts`.
- Tipi e lint del repository verdi.
- Esiti: `/Users/matteolavoro/orca/artifacts/koala-manager/memoria-misura/parte-2/` (`esplora-<modello>/`, `finale/registro.jsonl`, `finale/misura.json`).

## File

Nuovi: `apps/api/src/koala-measure/pieces.ts`, `part2.ts`. Modificati: `search.ts` (pezzi, più recente, forza della fusione), `fingerprints.ts` (impronte delle domande salvate, modello spento, soglia di coerenza), `corpus.ts` e `case/index.ts` (chi ha scritto un messaggio), `cli.ts` (`--esplora`, bracci della parte 2), `measure.test.ts`. Nessun file dell'originale, nessuna dipendenza.
