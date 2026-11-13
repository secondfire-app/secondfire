# Incarico — Passo 0.1: fondamenta di Koala Manager

Sei il costruttore. Lavori solo in questo spazio di lavoro, sul ramo `matteoeusebi/koala-manager-fase0-fondamenta`.

## Contesto

Koala Manager è un'app per piccole e medie imprese dove persone e dipendenti virtuali lavorano insieme. Oggi il repository contiene solo documenti e disegni: nessun codice. Leggi prima:

- `docs/design/2026-11-13-prodotto-completo.md` (progetto; sezioni 3, 4, 16, 17)
- `docs/plans/2026-11-13-piano-a-fasi.md` (piano; questo incarico è il passo 0.1)
- `AGENTS.md`

`AGENTS.md` dice che non si sceglie lo stack prima dell'approvazione del design. L'owner ha chiesto il 13/11 di «incominciare dalle fondamenta»: lo stack di questo incarico è deciso da chi guida. Non modificare `AGENTS.md`, `wiki/` né `designs/`.

## Obiettivo

Lo scheletro del prodotto, che gira sul computer senza alcun account: accesso delle persone, azienda, persone, reparti, ruoli, e la separazione fra aziende imposta dal database e provata.

Niente agenti, documenti, chat, memoria: arrivano nei passi successivi. Non anticiparli.

## Stack

- Node 22 e pnpm già installati (`node --version`, `pnpm --version`). Progetto a più pacchetti con pnpm.
- `apps/web`: Next.js con App Router, TypeScript in modalità stretta, Tailwind, componenti shadcn/ui.
- Supabase in locale con la CLI già installata (`supabase --version`): database, accessi, regole di accesso per riga. Cartella `supabase/` alla radice con `config.toml` e migrazioni SQL.
- `packages/db`: tipi generati dal database e funzioni tipizzate per leggerlo e scriverlo.
- `packages/core`: regole di dominio senza dipendenze dalle schermate (ruoli, controlli di permesso, validazione).
- Validazione degli ingressi con uno schema (zod) a ogni confine.
- Prove: Vitest per le unità; prove di integrazione contro il database locale vero; Playwright per i percorsi nel browser.

Le versioni si leggono dalla documentazione ufficiale al momento dell'installazione, non a memoria; restano fissate dal file di blocco di pnpm.

Il motore dei contenitori è Colima (`colima status`; se è fermo, `colima start`). Il disco ha poco spazio libero: avvia Supabase escludendo i servizi che non servono a questo passo (per esempio `supabase start -x studio,imgproxy,edge-runtime,logflare,vector,supavisor`; verifica i nomi con `supabase start --help`). Non installare altro software di sistema: se manca qualcosa, fermati e chiedi.

## Modello dei dati

Nomi di tabelle e colonne in inglese; testi delle schermate in italiano.

- `companies`: azienda. Campo `is_koala` per l'azienda zero (Koala stessa).
- `profiles`: persona, legata all'utente dell'accesso.
- `memberships`: persona in un'azienda, con ruolo: `owner` (titolare), `admin` (amministratore), `department_head` (capo reparto), `member` (membro). Una persona può appartenere a più aziende: è una relazione molti a molti fin da ora.
- `departments`: reparti di un'azienda.
- `department_members`: persone in un reparto; il capo reparto è indicato qui.
- `invitations`: inviti in attesa.

Regole fisse:

1. Ogni tabella con dati di un'azienda ha `company_id` obbligatorio e le regole di accesso per riga attive.
2. Le regole usano una funzione di appartenenza dichiarata `security definer` con `search_path` fissato, per non richiamare se stesse.
3. Solo `owner` e `admin` invitano persone, creano reparti e cambiano i ruoli. Un `owner` non può essere rimosso da un `admin`. L'azienda ha sempre almeno un `owner`.
4. La chiave di servizio di Supabase resta sul lato server e non arriva mai al browser.
5. Nessuna iscrizione pubblica: si entra solo su invito. La prima azienda e il primo titolare nascono da uno script di semina eseguito a mano, che riceve email e password da riga di comando o le genera e le stampa una volta sola. Nessuna password nel repository.

## Schermate

Funzionanti e sobrie, con i componenti standard: i disegni definitivi arrivano da un altro incarico (passo 0.7) e sostituiranno l'aspetto, non la struttura.

- Accesso (email e password) e uscita. Accettazione di un invito con scelta della password.
- Guscio dell'app: barra laterale con Chat, Stanze, Agenti, Documenti, Prove, Tracce (pagine segnaposto con la scritta «In arrivo») e Azienda. Scelta dell'azienda attiva se la persona ne ha più di una.
- Azienda: elenco delle persone con ruolo e reparti; invito; cambio di ruolo; reparti (crea, rinomina, elimina se vuoto, assegna persone, indica il capo).
- Messaggi di errore chiari in italiano; nessun dettaglio tecnico mostrato alla persona.

In locale la posta degli inviti finisce nel raccoglitore di posta della pila locale di Supabase.

## Prove richieste

Scrivi le prove prima del codice che fanno passare.

1. **Separazione fra aziende** (integrazione, database vero): con due aziende e due utenti, l'utente di A non legge, non inserisce, non modifica e non cancella alcuna riga di B, su ogni tabella.
2. **Copertura delle regole:** una prova elenca tutte le tabelle dello schema pubblico e fallisce se una non ha le regole di accesso attive o non ha `company_id`, salvo un elenco esplicito e motivato di eccezioni.
3. **Ruoli:** un `member` non invita, non crea reparti, non cambia ruoli; un `admin` non rimuove un `owner`; l'ultimo `owner` non si può togliere.
4. **Percorso nel browser:** il titolare entra, crea un reparto, invita un collega; il collega accetta e vede l'azienda; l'utente di una seconda azienda non vede nulla della prima.
5. Unità sulle regole di `packages/core`, con copertura di almeno l'80% su quel pacchetto.

## Comandi che devono esistere

`pnpm dev`, `pnpm lint`, `pnpm typecheck`, `pnpm test` (unità), `pnpm test:db` (integrazione), `pnpm test:e2e` (browser), `pnpm db:reset`, `pnpm seed`.

`README.md` alla radice: come avviare tutto in locale, passo per passo, in italiano semplice.

## Regole di codice

- File piccoli e coesi (indicativamente sotto 400 righe), funzioni brevi, niente annidamenti profondi.
- Dati immutabili: si creano copie, non si modifica sul posto.
- Errori gestiti in modo esplicito a ogni livello; mai inghiottiti in silenzio.
- Nessun segreto nel codice. `.env.example` con i soli nomi delle variabili; i file `.env*` veri restano ignorati da git.
- Nessun valore fisso sparso: costanti o configurazione.

## Divieti

- Nessun account, servizio in rete, chiave, acquisto. Tutto in locale.
- Nessun dato vero di persone o aziende: solo nomi di fantasia.
- Nessun push, merge o pull request.
- Non toccare `wiki/`, `designs/`, `AGENTS.md`, `CLAUDE.md`, `docs/design/`, `docs/plans/`.
- Non costruire nulla dei passi 0.2 e successivi.

## Consegna

1. Commit convenzionali sul ramo; `git status` pulito.
2. Rapporto in `docs/reports/2026-11-13-fase-0-1-fondamenta.md`: che cosa hai costruito, le versioni installate con la fonte, ogni comando di prova eseguito con il suo esito e i conteggi letti dall'uscita vera, che cosa non hai fatto o non hai potuto provare e perché. Un'uscita diversa da zero di un comando di prova significa passo non chiuso: dillo, non nasconderlo.
3. Chiudi il compito riportando esito, conteggi delle prove e SHA dell'ultimo commit.

Se una decisione non è coperta da questo incarico e cambia il modello dei dati o i permessi, chiedi a chi guida invece di scegliere da solo.
