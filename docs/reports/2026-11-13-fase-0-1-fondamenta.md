# Passo 0.1 — Fondamenta di Koala Manager

Data: 13 novembre 2026. Ramo: `matteoeusebi/koala-manager-fase0-fondamenta`.

## Esito

Implementazione locale verificata: **72 prove superate** — 26 unità, 42 integrazione sul database vero, 4 percorsi browser. Nessuna prova finale fallita o saltata. Copertura di `packages/core`: 100% su istruzioni, rami, funzioni e righe. Anche lint, TypeScript, build, controllo SQL e advisors terminano con codice 0.

Commit del codice verificato: `122cb47b700aa71d19e4da679779ee3b92057890`. Il rapporto viene consegnato in un commit successivo.

Il passo è pronto per la revisione del coordinatore. Non è stato pubblicato né integrato nel ramo principale.

## Cosa è stato costruito

- Monorepo pnpm con `apps/web`, `packages/core` e `packages/db`.
- Next.js App Router, TypeScript stretto, Tailwind e componenti Button/Input generati dalla CLI ufficiale shadcn/ui. Interfaccia in italiano, adattabile a schermi stretti, volutamente provvisoria.
- Accesso email/password, uscita e accettazione dell’invito con scelta della password. Inviti anche a utenti già presenti in un’altra azienda; posta nel Mailpit locale.
- Barra laterale, scelta dell’azienda attiva, persone con ruoli e reparti, invito e revoca, cambio di ruolo, creazione/rinomina/eliminazione dei reparti vuoti, assegnazione delle persone e indicazione dei capi.
- Sei tabelle: `companies`, `profiles`, `memberships`, `departments`, `department_members`, `invitations`. Due migrazioni generate dal database locale, poi provate con reset completo. Tipi generati dalla CLI e funzioni tipizzate di lettura/scrittura.
- Schemi Zod per ingressi delle azioni, identificativi, credenziali, inviti, assegnazioni e ambiente. Errori delle schermate in italiano, senza messaggi grezzi del database.
- Script manuale `pnpm seed`: crea l’azienda zero e il titolare, genera credenziali se mancanti e le stampa una sola volta. Se fallisce la creazione dell’azienda, tenta esplicitamente di annullare l’utente appena creato e segnala eventuali errori di pulizia.
- README italiano con avvio, posta locale, prove, semina, arresto e rimedio per la vecchia configurazione Docker Desktop.

## Separazione e permessi

Tutte le tabelle hanno RLS. `companies` usa direttamente `company_id` come chiave primaria; ogni altra tabella aziendale ha `company_id NOT NULL`.

L’unica eccezione è `profiles`: identità globale collegata a `auth.users`, necessaria per l’appartenenza molti a molti. L’eccezione è motivata nel database e nel test di copertura. RLS consente di vedere il proprio profilo e i colleghi delle aziende condivise. Non concede modifiche dirette dei profili tramite le API del prodotto.

Le funzioni di appartenenza sono `security definer`, con `search_path` vuoto e nomi qualificati, nello schema `private` non esposto dalle API. Le chiavi esterne composte impediscono di assegnare al reparto persone di altre aziende. Le regole non leggono ruoli dai metadati modificabili dall’utente.

Solo titolari e amministratori gestiscono inviti, ruoli e reparti. Un amministratore non modifica o cancella un titolare. Un trigger blocca la riga dell’azienda durante la rimozione/demozione dei titolari; una prova con richieste concorrenti conferma che ne rimane uno. Un vincolo differito richiede un titolare alla creazione dell’azienda.

L’accettazione controlla l’email confermata in `auth.users`, la scadenza e i permessi attuali dell’invitante; inserisce l’appartenenza e consuma l’invito nella stessa transazione. Un invito non cambia il ruolo di una persona già presente.

Oltre a RLS, sono revocati `TRUNCATE`, `TRIGGER` e gli altri privilegi non necessari agli utenti applicativi. Le prove verificano anche questi privilegi. La chiave di servizio è confinata nei moduli `server-only`; il controllo della build non la trova in nessuno dei 14 asset pubblici.

## Versioni e fonti

Documentazione ufficiale consultata durante il lavoro; versioni risolte interrogando il registro dei pacchetti e confermate con `pnpm list -r --depth 0`. `pnpm-lock.yaml` conserva le versioni effettive. Nessuno strumento di sistema è stato installato o aggiornato.

| Componente | Versione verificata | Fonte |
| --- | --- | --- |
| Node | 22.23.2, già installato | `node --version`; [Node](https://nodejs.org/en/download/releases/) |
| pnpm | 11.24.0, già installato | `pnpm --version`; [pnpm](https://pnpm.io/settings) |
| Supabase CLI | 2.122.0, già installata | `supabase --version`; [CLI](https://supabase.com/docs/reference/cli/introduction) |
| PostgreSQL locale | 17.11 | `SHOW server_version`; [Supabase locale](https://supabase.com/docs/guides/local-development/overview) |
| Next.js / eslint-config-next | 16.4.6 | [Installazione Next.js](https://nextjs.org/docs/app/getting-started/installation) |
| React / React DOM | 19.3.1 | [Versioni React](https://react.dev/versions) |
| TypeScript | 6.0.3 | [Documentazione TypeScript](https://www.typescriptlang.org/docs/) e compatibilità dichiarata dal parser ESLint installato |
| ESLint | 9.39.5 | [ESLint](https://eslint.org/docs/latest/use/getting-started) e peer dependencies di eslint-config-next |
| Tailwind / @tailwindcss/postcss | 4.3.5 | [Tailwind con Next.js](https://tailwindcss.com/docs/installation/framework-guides/nextjs) |
| shadcn CLI | 4.23.0 | `pnpm dlx shadcn@latest --version`; [shadcn per Next.js](https://ui.shadcn.com/docs/installation/next) |
| @supabase/supabase-js | 2.119.0 | [Installazione client](https://supabase.com/docs/reference/javascript/installing) |
| @supabase/ssr | 0.12.7 | [Client SSR](https://supabase.com/docs/guides/auth/server-side/creating-a-client) |
| Zod | 4.6.7 | [Zod](https://zod.dev/) |
| Vitest / @vitest/coverage-v8 | 5.1.0 | [Vitest](https://vitest.dev/guide/) |
| @playwright/test | 1.65.0 | [Playwright](https://playwright.dev/docs/intro) |
| Google Chrome | 157.0.8103.38, già installato | Eseguibile locale con `--version`; usato tramite `channel: 'chrome'` |
| tsx / postgres | 4.23.15 / 4.1.1 | Pacchetti risolti nel lockfile; [tsx](https://tsx.is/), [Postgres.js](https://github.com/porsager/postgres) |
| Componenti e utilità UI | radix-ui 1.8.1, @radix-ui/react-slot 1.5.0, class-variance-authority 0.7.1, clsx 2.1.1, cn 0.5.2, tailwind-merge 3.7.0 | Dipendenze dei componenti ufficiali e `pnpm list -r --depth 0` |
| Tipi / confine server | @types/node 22.20.5, @types/react 19.3.0, @types/react-dom 19.3.0, server-only 0.0.1 | Manifest e lockfile verificati |

La prima installazione delle versioni più recenti proponeva TypeScript 7.0.2 ed ESLint 10.14.0. I peer installati non li supportavano: scelti TypeScript 6.0.3 ed ESLint 9.39.5. Il controllo finale `pnpm peers check` non trova conflitti. pnpm segnala ESLint 9 come non più supportato: rimane un limite della combinazione di dipendenze compatibili, da ricontrollare al prossimo aggiornamento dello stack.

## Verifiche finali

Esecuzioni reali il 13/11, dopo il reset delle migrazioni. I log completi locali sono in `.local/checks/` e nei file `/tmp/koala-*.log`; non sono versionati e non sono necessari per ripetere le prove.

| Comando | Codice | Risultato letto dall’uscita |
| --- | --- | --- |
| `pnpm install --frozen-lockfile` | 0 | Lockfile aggiornato, installazione riproducibile con pnpm 11.24.0 |
| `pnpm lint` | 0 | Nessun errore o avviso |
| `pnpm typecheck` | 0 | Tre pacchetti, route Next, script e prove controllati |
| `pnpm test` | 0 | 1 file, **26 prove superate** |
| `pnpm test:db` | 0 | 2 file, **42 prove superate** |
| `pnpm test:e2e` | 0 | **4 prove superate**, ultimo giro 13,9 secondi |
| `pnpm build` | 0 | Build completata; 7 route elencate e proxy |
| `pnpm db:reset` | 0 | Entrambe le migrazioni applicate da zero |
| `pnpm db:types` | 0 | Tipi rigenerati dal database locale; spazi finali normalizzati |
| `pnpm env:local` | 0 | File locale scritto e verificato come ignorato da git |
| `pnpm seed` | 0 | Azienda zero e titolare creati; credenziali temporanee eliminate dopo la verifica |
| `pnpm exec tsx scripts/with-local-env.ts tsx scripts/check-client-secrets.ts` | 0 | **14 asset pubblici**, nessuna chiave di servizio |
| `supabase db lint --local` | 0 | `No schema errors found` |
| `supabase db advisors --local --type all --level warn --fail-on error` | 0 | `No issues found`, lista vuota |
| `supabase migration list --local` | 0 | 2 migrazioni locali e applicate, allineate |
| `pnpm peers check` | 0 | `No peer dependency issues found` |
| `git diff --check` e controllo della modifica completa | 0 | Nessuno spazio finale dopo normalizzazione |

Copertura effettiva di `packages/core`, con soglia obbligatoria 80% in configurazione:

```text
Statements : 100% (26/26)
Branches   : 100% (14/14)
Functions  : 100% (3/3)
Lines      : 100% (24/24)
```

Le 42 prove database comprendono 24 verifiche CRUD contro l’altra azienda, una per operazione e tabella; censimento di tutte le tabelle pubbliche; accesso anonimo; iscrizione pubblica; spostamento di righe fra aziende; privilegi SQL; funzioni privilegiate; ruoli; reparti; inviti validi, scaduti e ripetuti; titolari concorrenti.

I quattro percorsi browser verificano: accesso e uscita, reparto e invito con lettura dell’email vera da Mailpit, accettazione del collega, isolamento di una seconda azienda anche con cookie manipolato, invito di un utente esistente e selezione azienda, errori di accesso, assegnazione/capo/rinomina/eliminazione e cambio ruolo. Dopo il salvataggio sono controllati anche i valori visualizzati dai selettori. Il controllo a larghezza 390 pixel non rileva scorrimento orizzontale.

Il database è stato lasciato senza fixture: query finale **0 aziende e 0 utenti**. L’owner può inizializzarlo con `pnpm seed`. Supabase resta attivo; il server web delle prove è stato arrestato da Playwright.

## Tentativi precedenti e correzioni

Le prove del dominio, dell’isolamento/ruoli e i percorsi browser sono stati scritti prima del codice corrispondente. I tentativi non riusciti sono riportati qui, distinti dalle verifiche finali. Le uscite non zero non sono state considerate consegne riuscite.

| Comando / tentativo | Uscita osservata | Causa ed esito |
| --- | --- | --- |
| `pnpm test`, caricamento iniziale | 1 file fallito, nessuna prova eseguita | Modulo non ancora presente; predisposte firme provvisorie |
| `pnpm test`, contratto iniziale | **26 fallite** | Regole non implementate, poi implementate |
| `pnpm test`, primo schema email | 1 file fallito, nessuna prova | `.max()` era dopo `.pipe()`; corretto l’ordine |
| `pnpm test`, implementazione e giro finale | **26 superate** in entrambi i giri | Copertura 100% |
| `pnpm test:db`, avvio Auth | 2 suite fallite, **40 saltate** | Flag email disabilitava anche gli accessi; corretto e riavviato |
| `pnpm test:db`, prima dello schema | 2 suite fallite, **40 saltate** | `public.companies` non esisteva ancora |
| `pnpm test:db`, primo schema completo | **40 superate** | Prima verifica delle sei tabelle |
| `pnpm test:db`, estensione privilegi | 2 suite fallite, **42 saltate** | Helper di prova richiedeva dati da scritture senza `.select()`; corretto |
| `pnpm test:db`, regressione privilegi reale | **1 fallita, 41 superate** | Privilegi predefiniti includevano TRUNCATE/TRIGGER; revocati |
| `pnpm test:db`, dopo revoca, dopo reset e finale | **42 superate** in ciascuno dei tre giri | Confermata riproducibilità delle protezioni |
| `pnpm test:e2e`, primo avvio | **1 fallita, 2 non eseguite** | Auth era in riavvio |
| `pnpm test:e2e`, collegamento schermate | **3 fallite** | Relazione PostgREST ambigua: indicata la FK esplicita; corretti controlli successivi |
| `pnpm test:e2e`, primo giro completo | **3 fallite** | Selettori troppo generici e riuso della stessa password nel caso utente esistente |
| `pnpm test:e2e`, dopo correzione | **3 superate** | Percorsi principali completati |
| `pnpm test:e2e`, aggiunta gestione reparto | **1 fallita, 3 superate** | Selettore del ruolo includeva anche un’opzione nascosta |
| `pnpm test:e2e`, gestione corretta | **4 superate** | Gestione reparto/ruolo completa |
| `pnpm test:e2e`, regressione selettori salvati | **3 fallite, 1 superata** | Azienda mostrata dal selettore rimaneva precedente; anche un’asserzione applicata al caso con una sola azienda e dipendenza fra passi |
| `pnpm test:e2e`, dopo correzione, verifica complessiva e ultimo giro | **4 superate** in ogni giro | Selettori rimontati sul valore salvato; sequenza browser dichiarata seriale |
| `pnpm typecheck`, primi due giri | Codice 2 | Risposte nullable e tipi degli helper; corretti senza disabilitare strict |
| `pnpm typecheck`, giri successivi | Codice 0 | Incluso il nuovo script di generazione tipi |
| `pnpm lint`, primo giro | Codice 0, **1 avviso** | Export anonimo PostCSS; corretto, giri successivi senza avvisi |
| `pnpm build`, tutti e quattro i giri | Codice 0 | Compilazione completata |
| `git diff --check`, prima normalizzazione | Codice 2 | Spazi finali prodotti dalla CLI; normalizzati e ricontrollati |

Altre anomalie risolte:

- Docker cercava `docker-credential-desktop`, assente. Usata configurazione Docker isolata sotto `.local/docker`, collegata a Colima. Nessuna modifica al gestore credenziali globale.
- La CLI Supabase locale rifiutava SQL con più istruzioni in `db query --file`: usato `psql` già presente nel contenitore. Le migrazioni sono poi state generate con `db pull --local`, non applicate a progetti remoti.
- `[auth] enable_signup = false` blocca le iscrizioni; `[auth.email] enable_signup = true` mantiene attivo il provider email in questa CLI. Verificati i valori effettivi del contenitore e una chiamata diretta a `signUp` che viene rifiutata. Riferimento: [issue del repository ufficiale](https://github.com/supabase/cli/issues/7055).
- Next 16.4 generava automaticamente `apps/web/AGENTS.md`. `agentRules: false`, documentato anche nei file installati di Next, disabilita la generazione e ha rimosso quel solo file generato. I documenti di istruzioni preesistenti non sono stati modificati.
- I file SQL generati e la configurazione commentata della CLI superano indicativamente le 400 righe; i file applicativi sono piccoli. Sono stati conservati i commenti della configurazione generata.

## Limiti e lavoro escluso

La telemetria di Next.js è disabilitata nei comandi di sviluppo, build e avvio. Nessun account, servizio ospitato, acquisto, chiave esterna, dato reale, push, merge o PR. Nessuna modifica a `wiki/`, `designs/`, `AGENTS.md`, `CLAUDE.md`, `docs/design/` o `docs/plans/` preesistenti.

Non sono stati realizzati i passi 0.2 e successivi. Le sezioni future sono soltanto segnaposto. Non sono stati provati invio di posta esterna, hosting, produzione, Firefox/Safari o dispositivi mobili fisici. Il browser provato è Chrome locale; l’adattamento mobile è stato verificato alla larghezza indicata. Il controllo visivo delle schermate è provvisorio e non sostituisce il passo 0.7.

Resta al coordinatore la revisione indipendente prevista per le modifiche ai permessi e all’isolamento. Nessun sottoagente è stato avviato dal costruttore.
