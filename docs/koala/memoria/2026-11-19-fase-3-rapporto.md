# Memoria e modelli Koala — fase 3: ricerca misurata

Base del ramo `matteoeusebi/koala-memoria-fase-3-20261119`: `38afef01f`, la testa della fase 2 installata con 408 migrazioni. Tutte le prove usano dati inventati. Nessuna spesa, nessun servizio esterno nuovo, nessuna dipendenza nuova.

Il piano approvato dall'owner il 19/11 dice: si parte dalla ricerca per parole, si costruisce la prova, e la ricerca per significato entra solo se migliora i risultati senza peggiorare privacy o costi. Questa fase prepara la catena di ricerca in sei passi e la misura. La ricerca per significato resta spenta.

Decisioni di chi guida (19/11):

- ricerca per parole con le righe in chiaro e con quelle cifrate nel modo descritto in A;
- la memoria dello spazio (`MEMORY.md` e gli altri documenti) è esclusa dalla catena della pratica; lo strato «regole dello spazio» è preparato e spento;
- pgvector non si installa;
- nella misura, precisione delle citazioni ed errori gravi li conta un controllo scritto in codice che dice il perché di ogni domanda; il giudice-modello resta predisposto e spento.

## A. Passi 1 e 2: filtro per permessi e pratica, ricerca per parole

**Filtro prima di cercare (passo 1).** La ricerca prende sempre una pratica. Il server controlla che la pratica sia leggibile da chi chiede e poi lancia ogni interrogazione nel suo contesto. Decidono le barriere della fase 2 nel database: pratica, cliente, agente, chat, lavoro in background con le sole pratiche del suo incarico. Una pratica non leggibile dà «Pratica non trovata». Dopo la ricerca non c'è nessun filtro: ciò che il database non mostra non arriva mai al server.

**Ricerca per parole (passo 2).** Si cercano i fatti, i passaggi citabili delle fonti e gli episodi della pratica. La memoria dello spazio non entra.

- Righe in chiaro: ricerca testuale di PostgreSQL con il dizionario `italian`, su indici GIN costruiti sulle espressioni di testo. La domanda diventa un «o» delle sue parole.
- Righe cifrate: PostgreSQL non può leggerle. In `koala_memory_search_terms` si tiene un indice cieco: per ogni riga, l'HMAC a 32 bit delle radici italiane delle sue parole. Lo scrive il server nella stessa transazione della riga, con una chiave di ricerca derivata dalla chiave dello spazio (HKDF, scopo `koala/memory-search/v1`). Le radici le calcola il server con un riduttore italiano leggero scritto da noi: plurali e generi, «-che/-ghe», più una breve lista di parole vuote. Il testo in chiaro non passa mai al database.
- Punteggio: BM25 calcolato dal server dopo la decifratura, solo sulle righe già filtrate. Usa lo stesso riduttore nei due casi, così una parola conta allo stesso modo con la cifratura accesa o spenta. Un falso candidato dovuto a una collisione dell'HMAC prende 0 e cade.

**Che cosa rivela l'indice cieco.** Chi legge il database vede quali righe dello stesso spazio hanno una radice in comune e quante radici ha ogni riga. Non vede le radici né le parole. La chiave di ricerca non esce dallo spazio: due spazi danno gettoni diversi per la stessa parola, quindi non si possono confrontare. La prova lo verifica sulla parola «durata» in due aziende inventate. L'argomento di un fatto (per esempio `contratto.durata`) resta in chiaro come nella fase 2, ed è cercabile anche senza indice.

**Validità.** Una riga trovata ma non valida oggi va nell'elenco degli esclusi con il motivo, e non nei risultati:

- fatto superato;
- fatto in attesa di conferma, salvo che sia in un conflitto aperto (il conflitto si mostra nel passo 5);
- fatto non ancora o non più in vigore;
- passaggio di una versione superata della fonte.

Con «cosa sapevamo il <data>?» valgono i fatti attivi a quella data, la versione della fonte arrivata fino ad allora e gli episodi registrati fino ad allora. Un fatto revocato, un fatto rifiutato e tutto ciò che ne deriva non compaiono in nessun passo, neanche fra gli esclusi.

**Righe cifrate prima di questa fase.** Senza parole non si trovano. Le indicizza il comando di manutenzione `pnpm --filter @rakazo/api content-encryption index-koala-memory`:

- con `--dry-run` conta soltanto;
- senza, scrive solo righe nuove di `koala_memory_search_terms` e non cambia nessuna riga esistente;
- se viene interrotto, riprende dalle righe ancora senza parole;
- una riga la cui chiave non è disponibile resta com'è, viene contata come illeggibile, e il comando esce con codice 1.

L'anteprima in sola lettura è `memoria-fase-3/anteprima.sql`. Lo lancia chi guida.

| File                                                                                    | Che cosa fa                                                                                                                                                                                                          |
| --------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `packages/core/src/koala-search/italian.ts`, `keyword.ts`                               | Parole, riduttore italiano, parole vuote, punteggio BM25. Solo JavaScript, si carica anche nel web.                                                                                                                  |
| `packages/db/src/encryption/koala-search-tokens.ts`                                     | Chiave di ricerca derivata e gettoni HMAC.                                                                                                                                                                           |
| `packages/db/src/koala-memory-words.ts`                                                 | Parole scritte con la riga cifrata, condizione di ricerca (indice cieco o PostgreSQL), indicizzazione delle righe già cifrate.                                                                                       |
| `packages/db/src/koala-memory-search.ts`                                                | Passi 1 e 2: controllo della pratica, candidati, validità, esclusi con il motivo, punteggio.                                                                                                                         |
| `packages/db/src/koala-sources.ts`, `koala-memory-facts.ts`, `koala-memory-episodes.ts` | Scrivono le parole insieme alla riga; leggono i candidati con una condizione.                                                                                                                                        |
| `packages/db/prisma/migrations/29990121000000_koala_memory_search/`                     | Tabella `koala_memory_search_terms` con indice GIN, controllo del proprietario della riga e sicurezza per riga: le parole si vedono solo se si vede la riga. In più tre indici `italian` sulle tabelle della fase 2. |
| `packages/db/src/database/row-security.ts`                                              | La tabella nuova entra in `ROW_SECURITY_MODELS`.                                                                                                                                                                     |
| `apps/api/src/cli/content-encryption.ts` (file di Rakazo modificato)                    | Comando `index-koala-memory`.                                                                                                                                                                                        |

**Prove.**

- `packages/core/src/koala-search/koala-search.test.ts`: 6 casi.
- `packages/db/src/koala-memory-search.postgres.test.ts`, su PostgreSQL 18 con login ristretto: 11 casi, ripetuti con la memoria in chiaro e con quella cifrata.
  - Fatti in vigore e passaggi della versione più nuova; esclusi con il motivo.
  - «Cosa sapevamo» con la versione e la citazione di allora.
  - Fatto revocato e il suo episodio derivato assenti per tutti.
  - Nulla di un'altra pratica dello stesso cliente, di un altro cliente o di un'altra azienda. Ospite e consulente non invitati e persone di un'altra azienda ricevono «non trovata». Il lavoro in background vede la pratica solo se è nel suo incarico.
  - Indice cieco: solo per le righe cifrate, gettoni diversi fra aziende, invisibile a chi non vede la riga.
  - Comando di manutenzione: prova a vuoto, scrittura, secondo giro vuoto.
- `packages/db/src/koala-memory-search-upgrade.postgres.test.ts`: aggiornamento dalla testa della fase 2. Le 408 migrazioni sono fissate per nome e contenuto. Si applica una migrazione nuova, due volte, senza cambiare le righe esistenti. Il catalogo risulta uguale a quello di un'installazione nuova e la copertura delle barriere passa. La memoria in chiaro della fase 2 si trova subito.
- La prova di aggiornamento della fase 2 ora accetta anche le migrazioni successive.
- Le 27 suite PostgreSQL di memoria, pratiche, chat e sicurezza per riga passano: 283 casi, più uno saltato apposta perché vale solo con la memoria cifrata.

## Cose che restano

(Si completa blocco per blocco.)
