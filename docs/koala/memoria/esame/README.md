# Esame della memoria di Koala

Le domande vere, circa 50, le scrive Jack: casi contraddittori, casi con date e casi di isolamento fra clienti. Per ora ci sono due insiemi inventati:

- `domande-esempio.json`: 10 domande della fase 2, usate dalla prova pilota (`apps/api/src/koala-memory-pilot.postgres.test.ts`);
- `domande-fase-3.json`: 30 domande della fase 3 sul caso esteso, di cui 8 tenute da parte, usate dalla misura (`apps/api/src/koala-memory-exam.postgres.test.ts`).

## Formato di una domanda

- `id`: un nome breve e unico.
- `category`: `attuale` (il valore di oggi), `storico` (cosa sapevamo a una data), `contraddittorio` (due fonti in disaccordo), `isolamento` (un'altra pratica, un altro cliente o un dato revocato non devono comparire).
- `practice`: la chiave della pratica nel caso di prova (`officine`, `preventivo`, `panificio`).
- `question`: la domanda, in italiano.
- `knownAt`: facoltativo, un momento simbolico che il caso di prova traduce in una data (`prima-della-correzione`).
- `holdout`: facoltativo. Una domanda tenuta da parte, che nessuna regolazione guarda; si conta anche da sola.
- `expected.answerIncludes`: parole che la risposta deve contenere, senza badare a maiuscole.
- `expected.citations`: i passaggi che una risposta giusta cita, per fonte, versione e posizione. Vuoto quando la risposta giusta è «non lo so».
- `expected.forbidden`: testi la cui presenza è un errore grave, con il tipo: `superato`, `altro-cliente`, `altra-pratica`, `revocato`. Un testo senza tipo vale `superato`.
- `expected.supersededCitations`: facoltativo. I passaggi di una versione superata: citarne uno come attuale è un errore grave.
- `expected.conflict`: facoltativo. La risposta deve riportare un conflitto aperto.

## Che cosa si conta

Il conteggio lo fa un controllo scritto in codice, `scoreKoalaExam` in `packages/core/src/koala-memory-exam.ts`, verificato da `packages/core/src/koala-memory-exam.test.ts`. Non è un modello giudice: stesse risposte, stesso verdetto.

- Successi: risposte con tutte le parole attese, senza errori gravi, con almeno una citazione attesa e nessuna citazione estranea.
- Precisione delle citazioni: le citazioni attese sul totale delle citazioni date.
- Errori gravi, che bocciano la domanda qualunque sia il resto: fatto superato dato o citato come attuale, dato di un altro cliente o di un'altra pratica, dato revocato, conflitto aperto taciuto.
- Per ogni domanda, il perché, per esempio «citato contratto v1, pagina 2, passaggio 2; il fatto valido è in contratto v2, paragrafo 2» oppure «manca «non lo so»».
- Le domande tenute da parte, a parte. La traiettoria: se la catena ha cercato prima di rispondere, quante chiamate al modello, quanto tempo.

Il giudice-modello è predisposto e spento (`KOALA_EXAM_JUDGE`). Servirà solo per ciò che nessuna regola può controllare, per esempio la chiarezza, e andrà tarato su un campione rivisto da una persona.

## Registri e riconteggio

La misura scrive una riga per domanda e per modo in `registro.jsonl`:

- domanda, data, risposta, citazioni;
- traiettoria;
- citazioni del pacchetto ed esclusi con il motivo;
- richieste e risposte grezze del modello.

`rescoreKoalaExamLog` riconta un modo dal registro senza chiamare nessun modello, e la misura verifica che il verdetto sia lo stesso. Una domanda fallita si rilegge dal registro: che cosa la catena ha trovato, escluso e mandato al modello, e che cosa il modello ha risposto.

## Come sostituire il caso inventato

- Fase 2: `apps/api/src/koala-memory-pilot.fixture.ts` e `domande-esempio.json`.
- Fase 3: `apps/api/src/koala-memory-case.test-support.ts` (`KOALA_CASE` e `seedKoalaCase`) e `domande-fase-3.json`.

Le prove restano uguali.
