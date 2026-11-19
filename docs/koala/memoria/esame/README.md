# Esame della memoria di Koala

Scheletro dell'esame della fase 2. Le domande vere, circa 50, le scrive Jack: casi contraddittori, casi con date e casi di isolamento fra clienti. Qui ci sono 10 domande inventate di esempio, in `domande-esempio.json`, che la prova pilota usa.

## Formato di una domanda

- `id`: un nome breve e unico.
- `category`: `attuale` (il valore di oggi), `storico` (cosa sapevamo a una data), `contraddittorio` (due fonti in disaccordo), `isolamento` (un altro cliente non deve comparire).
- `practice`: la chiave della pratica nel caso di prova (`officine`, `panificio`).
- `question`: la domanda, in italiano.
- `knownAt`: facoltativo, un momento simbolico che il caso di prova traduce in una data (`prima-della-correzione`).
- `expected.answerIncludes`: parole che la risposta deve contenere, senza badare a maiuscole.
- `expected.citations`: i passaggi che una risposta giusta cita, per fonte, versione e posizione. Vuoto quando la risposta giusta è «non lo so».
- `expected.forbidden`: testi la cui presenza è un errore grave, per esempio un valore superato dato per attuale o un dato di un altro cliente.

## Che cosa si conta

Il conteggio lo fa `scoreKoalaExam` (`packages/core/src/koala-memory-exam.ts`), verificato da `packages/core/src/koala-memory-exam.test.ts`:

- successi: risposte con tutte le parole attese, senza testi vietati, con almeno una citazione attesa e nessuna citazione estranea;
- precisione delle citazioni: le citazioni attese sul totale delle citazioni date;
- errori gravi: testi vietati nella risposta, e citazioni dove la risposta giusta non ne ha.

## Come sostituire il caso inventato

Il caso inventato sta in `apps/api/src/koala-memory-pilot.fixture.ts`: clienti, pratiche, testo delle due stesure del contratto e fatti iniziali. Per il caso vero di Jack e dell'owner si sostituiscono quel file e `domande-esempio.json`, e la prova `apps/api/src/koala-memory-pilot.postgres.test.ts` resta uguale.
