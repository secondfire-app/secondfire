# Koala Manager

Versione locale con accesso su invito, aziende, persone, ruoli, reparti e officina degli agenti. Chat, Stanze, Documenti, Prove e Tracce mostrano «In arrivo».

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

Puoi anche scegliere email e nome azienda dalla riga di comando:

```sh
pnpm seed --email titolare@example.test --company 'Koala Fantasia'
```

La password viene generata e mostrata una sola volta. Per sceglierla tu, mettila nella variabile d’ambiente `KOALA_SEED_PASSWORD` (da 12 a 128 caratteri), per esempio leggendola senza mostrarla con `read -s KOALA_SEED_PASSWORD && export KOALA_SEED_PASSWORD`; in quel caso lo script non la stampa. La riga di comando non accetta password, perché resterebbe visibile in `ps` e nella cronologia della shell. Per creare un’altra azienda di prova, usa un’altra email e aggiungi `--not-koala`.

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

La posta locale si legge nel [raccoglitore Mailpit](http://127.0.0.1:54324). Apri il messaggio e premi **Accetta invito**. Una persona nuova sceglie la sua prima password e vede l’azienda; la password viene salvata solo dopo che l’invito è stato accettato. Non esiste iscrizione pubblica, neppure chiamando direttamente l’API Auth.

Una persona può appartenere a più aziende. Un utente già registrato riceve un collegamento alla nuova azienda e accetta senza cambiare password. Il cambio di password richiede un accesso recente (`secure_password_change`). La selezione **Azienda attiva** compare quando le aziende sono più di una. Revocare l’ultimo invito elimina anche l’utente invitato mai confermato, se non ha altre appartenenze o inviti in attesa. La prima password richiede almeno un’appartenenza; il database elimina il segnaposto nella stessa transazione del salvataggio. Un invito scade dopo sette giorni (il database non accetta inviti che durano più di quattordici), si usa una volta e si può revocare. Per ripeterlo, revoca quello in attesa e invialo di nuovo.

In **Gestisci reparto** puoi rinominare, assegnare persone, indicare il capo e rimuovere un’assegnazione. Puoi eliminare solo reparti vuoti. Ogni reparto ha al massimo un capo, e può esserlo solo chi in azienda è capo reparto, amministratore o titolare; finché guida un reparto, non può tornare membro semplice. L’incarico di capo nel reparto è registrato nell’assegnazione; non concede automaticamente permessi amministrativi sull’azienda.

Solo titolare e amministratore gestiscono persone e reparti. Solo un titolare può nominare o invitare un altro titolare. Un amministratore non modifica o rimuove un titolare. L’ultimo titolare rimane sempre, anche quando due richieste arrivano insieme.

## Officina degli agenti

Il titolare può sempre gestire gli agenti. Un amministratore tecnico non riceve questo permesso automaticamente: titolare e amministratore lo concedono e lo tolgono nella riga della persona, in **Azienda**, con **Gestire gli agenti** e **Salva permesso**. Un amministratore non può concedersi questo permesso da solo.

Chi ha il permesso apre **Agenti**, crea una scheda con nome e ruolo, scrive le istruzioni della prima bozza e sceglie il livello Standard o Avanzato. **Salva bozza** conserva il testo; **Pubblica la versione** pubblica la bozza salvata, dopo conferma. Le versioni pubblicate diventano immutabili. **Crea nuova bozza** copia la pubblicata e assegna il numero successivo. **Ritira e torna alla versione** ripristina una precedente, dopo conferma, conservando tutte le altre nello storico.

Un collega senza permesso vede nella squadra virtuale soltanto nome e ruolo degli agenti pubblicati; può leggere la descrizione attraverso l’API. Non vede le voci Agenti, Prove e Tracce, né istruzioni, bozze o metadati delle versioni, nemmeno interrogando direttamente il database. I permessi valgono separatamente per ogni azienda.

Documenti assegnati e Prove sono segnaposto. Nessun modello viene chiamato. Il controllo di pubblicabilità è concentrato in `private.agent_version_can_publish`: nel passo 0.2 consente sempre; il passo 0.6 aggiungerà le prove bloccanti lì. Pubblicazione, ritiro e nuova bozza bloccano la stessa riga agente per serializzare le richieste concorrenti.

Il tema chiaro usa i valori dei disegni della fase 0. Geist arriva dal pacchetto ufficiale `geist`, servito dall’app senza richieste a servizi di caratteri esterni. Gli stili e le dimensioni comuni sono in `tokens.css`, `globals.css` e `workspace.css`.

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
- `tests/db`: prove delle otto tabelle, privilegi SQL, ruoli e inviti.
- `tests/e2e`: percorsi completi con email raccolte da Mailpit.

`companies` usa `company_id` come chiave primaria. Le altre tabelle aziendali hanno `company_id NOT NULL`. `profiles` è l’unica eccezione: rappresenta l’identità globale, mentre `memberships` collega persone e aziende. Anche `profiles` ha RLS: si vedono il proprio profilo e quelli dei colleghi nelle aziende condivise.

Le funzioni di appartenenza sono `security definer`, con `search_path` fissato, nello schema privato non esposto dalle API. L’accettazione dell’invito controlla l’email confermata in Auth, non i metadati modificabili dall’utente. I collegamenti fra reparti e persone usano chiavi esterne composte per impedire legami fra aziende diverse.

Questo passo non include chat operative, documenti, prove degli agenti, memoria, invio di posta esterna o pubblicazione in rete.
