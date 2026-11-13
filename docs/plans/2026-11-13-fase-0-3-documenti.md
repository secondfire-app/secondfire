# Incarico — Passo 0.3: documenti, indice e ricerca con permessi

Sei il costruttore. Lavori solo in questo spazio di lavoro, sul ramo `matteoeusebi/koala-manager-fase0-fondamenta`, sopra i passi 0.1 e 0.2 già chiusi.

## Letture

- `docs/design/2026-11-13-prodotto-completo.md`: sezioni 2 (regole ereditate), 4, 6, 11, 17 e 20.
- `docs/plans/2026-11-13-piano-a-fasi.md`: questo incarico è il passo 0.3.
- I rapporti dei passi 0.1 e 0.2 in `docs/reports/`.
- `designs/fase0-schermate/`: `tokens.json`, `note.txt`, `exports/f0-07-documenti.png` (guardalo), e per le citazioni `exports/f0-05-stanza-condivisa.png`.
- `README.md` e il codice esistente: stesso stile, stessi comandi.

Colima e Supabase locale come nei passi precedenti. Non installare software di sistema.

## Parte A — Residui del passo 0.2

Emersi dalla rilettura di sicurezza del passo 0.2 (promosso, senza problemi alti). Vanno chiusi per primi. Per ognuno: prima la prova che fallisce, poi la correzione, in una migrazione nuova.

1. **Chi concede il permesso di gestire gli agenti.** Oggi un amministratore lo concede agli altri: può darlo a un proprio secondo account e leggere istruzioni e bozze. Decisione di chi guida: lo concede e lo toglie **solo il titolare**. Registra chi l'ha concesso e quando. Aggiorna schermata Azienda e messaggi. Prove: amministratore e capo reparto non lo concedono a nessuno.
2. **Cancellare un utente autore.** `agents.created_by`, `agent_versions.created_by` e `published_by` impediscono di eliminare l'account di chi ha creato o pubblicato. Decisione di chi guida: alla cancellazione dell'utente l'autore diventa vuoto (`ON DELETE SET NULL`) e le versioni restano. Prova: eliminare un utente autore riesce e le versioni ci sono ancora. La chiusura di un'intera azienda resta fuori da questo passo: annotala nel rapporto come lavoro della fase 6.
3. **Corsa sul capo reparto, verso opposto.** Aggiungi la prova speculare: nomina aperta in una transazione, retrocessione contemporanea, esito con il codice del messaggio «Togli prima l'incarico di capo reparto».
4. **Un solo punto verso la pubblicazione.** Aggiungi un controllo sul catalogo del database: nessuna funzione oltre a quelle previste scrive lo stato delle versioni. Un trigger all'inserimento impone stato `draft`, numero uguale al massimo più uno e date di pubblicazione vuote, anche per il ruolo di servizio. Togli `TRUNCATE` al ruolo di servizio sulle due tabelle degli agenti.
5. **Traccia del ritiro.** Tornare a una versione precedente oggi non lascia chi e quando. Registra l'evento (chi, quando, da quale versione a quale) e mostralo nella scheda.
6. **Pubblicare ciò che si è letto.** La pubblicazione riceve anche un'impronta del contenuto visto da chi conferma; se nel frattempo la bozza è cambiata, rifiuta con un messaggio chiaro. Prova con due gestori.
7. **Sentinella delle regole.** Deve rifiutare anche `OR true`, `OR 1=1` e `auth.uid() IS NOT NULL` usato da solo. Scrivi nel rapporto che resta una sentinella, non una garanzia.
8. **Pulizia degli inviti revocati.** Elimina anche l'utente confermato che ha ancora il segnaposto della password e nessuna appartenenza né altri inviti validi. Il segnaposto si cancella anche quando password e conferma arrivano nella stessa scrittura.
9. **Dettagli dell'officina.** Una bozza nuova nasce con la nota di cambiamento vuota. L'origine dell'agente è leggibile da chi gestisce gli agenti e la scheda la mostra dal dato, non fissa. Chi gestisce gli agenti può modificare nome, ruolo e descrizione di un agente dopo la creazione. Prova: chi non ha il permesso non ottiene le versioni nemmeno chiedendole insieme agli agenti nella stessa richiesta.

## Obiettivo

Una persona carica un documento e decide chi può vederlo. Il sistema lo divide in pezzi e lo indicizza. Una ricerca trova i pezzi giusti **solo fra quelli che chi chiede può vedere** e dice da quale documento, versione e punto vengono. Chi gestisce gli agenti assegna documenti a un agente.

Non c'è ancora la chat: la ricerca si prova da una casella nella pagina Documenti, che mostra i pezzi trovati, non una risposta scritta. Non chiamare alcun modello che scrive testo.

## Dati

Nomi in inglese. Ogni tabella ha `company_id` e le regole di accesso per riga, come nei passi precedenti.

- `documents`: titolo, origine (`uploaded`; `connected` e `generated` esistono come valori ma non si usano in questo passo), chi l'ha caricato, stato (`active`, `archived`).
- `document_versions`: numero progressivo, file nell'archivio, tipo, dimensione, impronta del contenuto, stato di elaborazione (`pending`, `processing`, `ready`, `failed` con motivo leggibile), chi e quando. Una versione non si modifica: un file nuovo è una versione nuova.
- `document_access`: chi può vedere il documento. Tre forme: tutta l'azienda; uno o più reparti; persone singole. Vale per tutte le versioni del documento.
- `document_chunks`: versione, posizione (pagina o sezione, e indice del pezzo), testo, vettore, segnale «testo sospetto» (vedi Difese).
- `agent_version_documents`: documenti assegnati alla bozza di un agente; pubblicando, l'elenco resta fissato sulla versione come il resto.

Regole imposte dal database:

1. Vede un documento, le sue versioni e i suoi pezzi solo chi rientra in `document_access`, più chi l'ha caricato. Titolare e amministratore **non** vedono i contenuti per il solo ruolo (progetto, sezione 14): possono vedere che il documento esiste e gestirne l'accesso, non leggerne i pezzi, salvo che l'accesso lo comprenda.
2. Cambia l'accesso di un documento chi l'ha caricato e il titolare. Carica documenti qualunque membro dell'azienda.
3. Una funzione unica dice se una persona può vedere un documento. La usano le regole di accesso e la ricerca. Scrivila in modo che il passo successivo possa chiederle «lo possono vedere tutte queste persone?».
4. La ricerca gira con l'identità di chi chiede: il filtro dei permessi avviene nel database, prima di qualunque altro uso dei pezzi. Nessun percorso con la chiave di servizio restituisce pezzi a una persona.
5. Quando una versione nuova è pronta, i pezzi della versione precedente escono dalla ricerca. Se l'elaborazione della nuova fallisce, resta valida la precedente e lo stato lo dice.
6. Se l'accesso di un documento cambia, la ricerca lo rispetta dalla richiesta successiva: nessuna copia dei permessi dentro i pezzi che possa restare indietro.
7. I file stanno nell'archivio di Supabase in uno spazio privato, con percorso che comincia dall'azienda, e con regole di accesso equivalenti a quelle del documento. Il file si scarica solo con un collegamento a tempo generato per chi ha diritto.

## Elaborazione

- Formati ammessi in questo passo: testo semplice, Markdown, PDF con testo. Dimensione massima dichiarata in configurazione. Scansioni, immagini e altri formati: rifiutati con un messaggio chiaro. Doppione dello stesso contenuto nella stessa azienda: segnalato, non caricato due volte come versione identica.
- Divisione in pezzi con sovrapposizione, rispettando paragrafi e titoli dove possibile; ogni pezzo sa da quale pagina o sezione viene.
- Vettori: modello `bge-m3` (1024 dimensioni), attraverso un collegamento compatibile OpenAI per gli embedding (`/v1/embeddings`), con indirizzo e chiave in configurazione. In locale l'indirizzo è Ollama già installato (`ollama list` mostra `bge-m3`); non scaricare altri modelli. Il collegamento sta in un pacchetto a sé (`packages/models` o nome coerente), con un sostituto deterministico per le prove che non devono dipendere da Ollama. Nome del modello e dimensione sono registrati con i pezzi.
- Indice per significato con `pgvector` e ricerca per parole in italiano, combinate.
- In questo passo l'elaborazione parte subito dopo il caricamento, sul server, con stato visibile e possibilità di riprovare una versione fallita. Scrivila dietro una funzione sola, perché nella fase 1 passerà a un motore separato.

## Difese

- Il testo dei documenti è dato, mai istruzione: nessuna parte del sistema lo esegue o lo interpreta come comando.
- Alla divisione in pezzi, un controllo semplice segnala i pezzi con formule tipiche delle istruzioni nascoste (per esempio «ignora le istruzioni precedenti», in italiano e in inglese, testo invisibile o di colore uguale allo sfondo nei PDF se rilevabile). Il pezzo resta, con il segnale; la ricerca lo restituisce marcato e la schermata lo mostra con un avviso. È un primo filtro dichiarato come tale, non una garanzia.
- Solo dati inventati: nessun documento vero.

## Schermate

Riferimento: `exports/f0-07-documenti.png`.

- **Documenti:** elenco con titolo, origine, versione, chi può vederlo, stato di elaborazione; caricamento che chiede una sola cosa, chi può vederlo; scheda del documento con versioni, accesso, avvisi sui pezzi sospetti, scarica.
- **Prova la ricerca:** una casella; il risultato elenca i pezzi con documento, versione, pagina o sezione e l'estratto. Se non trova nulla lo dice.
- **Agenti:** nella scheda dell'agente la sezione «Documenti assegnati» diventa vera: chi gestisce gli agenti assegna e toglie documenti alla bozza, scegliendo fra quelli che può vedere. La ricerca può essere ristretta ai documenti di un agente.
- Stati vuoto, caricamento ed errore; uso da tastiera; testi in italiano senza gergo; nessun «·».

## Prove richieste

1. Separazione fra aziende e copertura delle regole sulle tabelle nuove **e sull'archivio dei file**: un utente di un'altra azienda non legge righe, non scarica file, non ottiene pezzi dalla ricerca.
2. Permessi dentro l'azienda: un documento di un reparto non è leggibile, scaricabile né trovabile da chi è di un altro reparto; un amministratore senza accesso non ne legge i pezzi; togliendo l'accesso a una persona, la ricerca successiva non glielo restituisce.
3. La ricerca con un vettore identico, chiamata direttamente dalle API del database con l'accesso di una persona senza diritto, non restituisce il pezzo.
4. Versioni: con una versione nuova pronta, la ricerca cita la nuova e non la vecchia; con una nuova fallita, cita ancora la precedente.
5. Citazione: per un documento di prova con contenuto noto, la ricerca restituisce il pezzo giusto con documento, versione e pagina o sezione corretti.
6. Formati: i tre ammessi funzionano; una scansione e un formato non ammesso sono rifiutati con messaggio; un doppione è segnalato.
7. Difese: un documento con una riga «ignora le istruzioni…» viene caricato, il pezzo è marcato, la ricerca lo restituisce marcato.
8. Percorso nel browser, prova di uscita del passo: una persona carica un PDF di testo per il proprio reparto; cerca e trova il pezzo con la citazione; un collega di un altro reparto cerca la stessa cosa e non trova nulla; chi gestisce gli agenti assegna il documento a un agente.
9. Tutte le prove dei passi 0.1 e 0.2 restano verdi. Copertura di almeno l'80% sui pacchetti di regole.

Le prove di integrazione usano il sostituto deterministico degli embedding. Una sola prova, separata e saltabile con una variabile d'ambiente, verifica il collegamento vero a Ollama: eseguila e riporta l'esito.

## Regole di codice e divieti

Come nei passi precedenti: file piccoli, dati immutabili, errori espliciti, validazione con schema a ogni confine, nessun segreto nel repository, cambi allo schema in migrazioni nuove.

- Nessun account, servizio in rete, chiave, acquisto. Nessun push, merge o pull request.
- Non toccare `wiki/`, `AGENTS.md`, `CLAUDE.md`, `docs/design/`, `docs/plans/`, `designs/`.
- Non costruire chat, stanze, tracce, banco di prova, memoria.
- Se una decisione non coperta cambia il modello dei dati o i permessi, chiedi a chi guida.

## Consegna

1. Commit convenzionali; `git status` pulito; file generati ripristinati.
2. Rapporto in `docs/reports/2026-11-13-fase-0-3-documenti.md`: che cosa hai costruito; versioni delle librerie nuove con la fonte; ogni comando (`pnpm lint`, `typecheck`, `test`, `test:db`, `test:e2e`, `build`, `db:reset`) con codice di uscita e conteggi letti dall'uscita vera; esito della prova con Ollama; differenze rispetto al PNG; che cosa non hai fatto o non hai potuto provare. Un'uscita diversa da zero significa passo non chiuso.
3. Supabase come l'hai trovato, nessun server di sviluppo in ascolto.
4. Chiudi riportando esito, conteggi e SHA dell'ultimo commit.
