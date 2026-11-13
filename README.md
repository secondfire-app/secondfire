# Koala Manager

Fondamenta locali del prodotto: accesso su invito, aziende, persone, ruoli e reparti. Chat, Stanze, Agenti, Documenti, Prove e Tracce mostrano «In arrivo».

## Requisiti

Servono Node 22, pnpm 11.24, Supabase CLI 2.122, Docker e Colima. Per le prove browser serve Google Chrome già installato. Il progetto non richiede account o servizi esterni. Il primo download delle dipendenze e delle immagini dei contenitori richiede Internet; l’app usa soltanto indirizzi locali.

Controlla gli strumenti:

```sh
node --version
pnpm --version
supabase --version
colima status
```

Se Colima è fermo, avvialo con `colima start`. Non installare altri programmi di sistema senza accordarti con chi gestisce il computer.

## Primo avvio

Dalla radice del repository, nell’ordine:

```sh
pnpm install --frozen-lockfile
pnpm db:start
pnpm db:reset
pnpm env:local
pnpm seed
pnpm dev
```

`db:start` avvia solo database, Auth, API, proxy e raccoglitore di posta. Non avvia Studio, Storage, Realtime, immagini, funzioni, analisi o pool di connessioni.

**`db:reset` cancella i dati della sola pila locale di questo progetto.** Usalo al primo avvio e quando vuoi ricominciare con dati di fantasia. Non serve a ogni avvio.

`env:local` ricava le chiavi dalla pila locale e scrive `apps/web/.env.local`, ignorato da git. Non stampa le chiavi. `.env.example` elenca soltanto i nomi delle variabili. La chiave di servizio resta nei moduli server; il browser non la riceve.

`seed` crea l’azienda zero «Koala Fantasia» e il primo titolare. Genera email e password e le mostra una volta sola. Conservale prima di chiudere il terminale. Nessuna password è scritta nel repository. Lo script non sostituisce utenti o aziende esistenti e annulla l’utente appena creato se non riesce a creare l’azienda.

Apri [Koala Manager locale](http://127.0.0.1:3000/accesso) e usa le credenziali appena stampate. Per uscire premi **Esci**.

Puoi anche scegliere email, password e nome azienda dalla riga di comando:

```sh
pnpm seed --email titolare@example.test --company 'Koala Fantasia'
```

La password viene generata. L’opzione facoltativa `--password` accetta una password da 12 a 128 caratteri: attenzione, la riga di comando può rimanere nella cronologia della shell. Per creare un’altra azienda di prova, usa un’altra email e aggiungi `--not-koala`.

### Se Docker cerca `docker-credential-desktop`

Può essere rimasta una configurazione di Docker Desktop. Crea una configurazione isolata per le immagini pubbliche, senza modificare quella globale:

```sh
mkdir -p .local/docker
printf '{}\n' > .local/docker/config.json
export DOCKER_CONFIG="$PWD/.local/docker"
export DOCKER_HOST="unix://$HOME/.colima/default/docker.sock"
pnpm db:start
```

La cartella `.local` è ignorata da git. Mantieni queste due variabili nella shell usata per i comandi Supabase che scaricano immagini.

## Inviti e reparti

Il titolare o un amministratore apre **Azienda**, crea un reparto e invita un collega con email e ruolo. Tutti i nomi e gli indirizzi delle prove devono essere inventati: usa il dominio `example.test`.

La posta locale si legge nel [raccoglitore Mailpit](http://127.0.0.1:54324). Apri il messaggio e premi **Accetta invito**. Il collega sceglie una password e vede l’azienda. Non esiste iscrizione pubblica, neppure chiamando direttamente l’API Auth.

Una persona può appartenere a più aziende. Un utente già registrato riceve un collegamento alla nuova azienda; la password scelta vale per tutto il suo account. La selezione **Azienda attiva** compare quando le aziende sono più di una. Un invito scade dopo sette giorni, si usa una volta e si può revocare. Per ripeterlo, revoca quello in attesa e invialo di nuovo.

In **Gestisci reparto** puoi rinominare, assegnare persone, indicare il capo e rimuovere un’assegnazione. Puoi eliminare solo reparti vuoti. L’incarico di capo nel reparto è registrato nell’assegnazione; non concede automaticamente permessi amministrativi sull’azienda.

Solo titolare e amministratore gestiscono persone e reparti. Un amministratore non modifica o rimuove un titolare. L’ultimo titolare rimane sempre, anche quando due richieste arrivano insieme.

## Comandi

| Comando | Effetto |
| --- | --- |
| `pnpm dev` | Avvia Next.js su `127.0.0.1:3000` |
| `pnpm lint` | Controlla le regole del codice |
| `pnpm typecheck` | Controlla tutti i pacchetti, gli script e le prove con TypeScript stretto |
| `pnpm test` | Prove del dominio con soglia di copertura 80% |
| `pnpm test:db` | Integrazione contro Supabase locale vero |
| `pnpm test:e2e` | Percorsi Playwright su Google Chrome locale |
| `pnpm build` | Compila l’app per produzione locale |
| `pnpm db:start` | Avvia i soli servizi locali necessari |
| `pnpm db:reset` | Cancella i dati locali e riapplica le migrazioni |
| `pnpm db:types` | Rigenera i tipi TypeScript dal database locale |
| `pnpm env:local` | Prepara l’ambiente dell’app senza stampare chiavi |
| `pnpm seed` | Crea azienda e primo titolare |
| `supabase stop` | Arresta la pila locale, conservandone i dati |

Per le prove database e browser lascia Supabase attivo. Ferma `pnpm dev` prima di `pnpm test:e2e`: Playwright avvia e arresta il proprio server sulla porta 3000. Le prove creano utenti e aziende temporanei di fantasia, poi eliminano soltanto quelli creati dalla suite. Non usare una pila contenente dati reali.

Gli script ricavano sempre le connessioni da `supabase status` e rifiutano indirizzi non locali. Le versioni delle dipendenze sono fissate da `pnpm-lock.yaml`. TypeScript 6 ed ESLint 9 rispettano le dipendenze compatibili di `eslint-config-next`; non aggiornare il solo compilatore senza ricontrollarle.

## Struttura e confini

- `apps/web`: Next.js App Router, moduli server per Auth, componenti shadcn/ui e Tailwind.
- `packages/core`: ruoli, permessi e schemi Zod senza dipendenze dalle schermate.
- `packages/db`: tipi generati e operazioni tipizzate, con validazione degli ingressi.
- `supabase/migrations`: schema, vincoli, funzioni e regole RLS.
- `tests/db`: prove delle sei tabelle, privilegi SQL, ruoli e inviti.
- `tests/e2e`: percorsi completi con email raccolte da Mailpit.

`companies` usa `company_id` come chiave primaria. Le altre tabelle aziendali hanno `company_id NOT NULL`. `profiles` è l’unica eccezione: rappresenta l’identità globale, mentre `memberships` collega persone e aziende. Anche `profiles` ha RLS: si vedono il proprio profilo e quelli dei colleghi nelle aziende condivise.

Le funzioni di appartenenza sono `security definer`, con `search_path` fissato, nello schema privato non esposto dalle API. L’accettazione dell’invito controlla l’email confermata in Auth, non i metadati modificabili dall’utente. I collegamenti fra reparti e persone usano chiavi esterne composte per impedire legami fra aziende diverse.

La grafica è provvisoria. Questo passo non include agenti, chat operative, documenti, memoria, invio di posta esterna o pubblicazione.
