# Aggiornamento Rakazo del 21/11 sul server di prova (21/11/2026)

Incarico `task_70927d10f42c`. Base: testa del ramo unico `matteoeusebi/koala-server-prova-20261120` a `aabdd15c2`. Ramo: `matteoeusebi/koala-rakazo-21-11-unione`. Solo dati inventati. Regole: `incarico-giornaliero.md`.

## In breve

- Unito il candidato del giro automatico `58283743f`: Rakazo ufficiale `d5dc1d2e3` (396 commit) sopra il fork `0ff40d869`. Il candidato del 20/11 (`0fd280933`) non serve.
- Il ramo unico, dopo `0ff40d869`, ha 65 commit (50 senza unioni): Johnny, chat condivisa, agenti nella chat, team, lettura dei siti, tre scelte sulle schede di conferma, competenze grafiche, collaudo.
- 26 file in conflitto: 10 di codice e 16 cataloghi. Tutti risolti tenendo le due parti.
- Dopo l'unione un solo errore di tipo, corretto: Rakazo ha spostato un controllo dei nomi usato dall'importazione delle competenze.
- Nuova prova d'aggiornamento dalla base del server di prova (`aabdd15c2`, 438 migrazioni) alle 16 migrazioni nuove.
- Anteprima in sola lettura: `/Users/matteolavoro/orca/artifacts/koala-manager/rakazo-21-11/anteprima.sql`.

## Commit

| Commit      | Che cosa                                                                           |
| ----------- | ---------------------------------------------------------------------------------- |
| `ef2e99e42` | Unione di `58283743f` in `aabdd15c2` (`git merge --no-ff`)                         |
| `ac4287a77` | L'importazione delle competenze usa `assertNameFreeWhereAvailable` di `@rakazo/db` |
| `03a8cfdc4` | Prova d'aggiornamento dal server di prova; ordine delle migrazioni attese          |
| `e6f0685f5` | Unione della testa del ramo unico `89613276a` (nessun conflitto)                   |
| `ea68d092b` | Orario della routine inventata nella prova d'aggiornamento                         |

## Conflitti

| File                                                             | Chi ha vinto | Perché                                                                                                                                                                                                                                                                                                                                                    |
| ---------------------------------------------------------------- | ------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `apps/api/package.json`                                          | Entrambi     | Lo script `build` compila sia `src/cli/computer-allowance.ts` (Rakazo) sia `src/cli/koala-import-skills.ts` (competenze grafiche).                                                                                                                                                                                                                        |
| `apps/web/src/components/integrations/plugin-marketplace.tsx`    | Entrambi     | La riga del catalogo tiene le descrizioni italiane (`useKoalaCatalogDescription`) e prende `useLingui` per i nomi accessibili nuovi di Rakazo.                                                                                                                                                                                                            |
| `apps/web/src/pages/settings/SettingsOverlay.test.tsx`           | Entrambi     | Resta la finta della lettura dei siti; entrano le finte nuove di Rakazo (pannello dell'organizzazione, computer nel cloud, dispositivi).                                                                                                                                                                                                                  |
| `packages/adapters/src/approvals/approval-ask.ts`                | Entrambi     | Import di `TEAM_CHAT_RULES_MAX_LENGTH` (Rakazo) e dei tipi `KoalaKindRule`, `KoalaOnceReason` (tre scelte sulle schede).                                                                                                                                                                                                                                  |
| `packages/adapters/src/computers/computer-lifecycle.ts`          | Entrambi     | `bestEffort` (Rakazo) e le tre funzioni dell'accensione manuale del computer di Koala.                                                                                                                                                                                                                                                                    |
| `packages/adapters/src/runs/assembly/run-instructions.prompt.ts` | Entrambi     | `fleetClause` con il nuovo secondo argomento di Rakazo (aiutanti in sottofondo), poi l'istruzione Koala delle chat condivise e dei team.                                                                                                                                                                                                                  |
| `packages/adapters/src/runs/executor/executor.test.ts`           | Entrambi     | Riga `spawn_bot` di Koala (con «Creating a bot shares nothing…»), riga `update_bot` nuova di Rakazo: sono le due righe che il codice produce.                                                                                                                                                                                                             |
| `packages/adapters/src/runs/tools/run-tool-gate.ts`              | Entrambi     | Rakazo ha spostato la revisione e il registro in `run-tool-review.ts` e `run-tool-audit.ts`: tolti gli import inutili, tenuti quelli Koala (chat condivisa, team, lettura dei siti). Regola Koala di `remember` (solo contenuti esterni di questo turno), poi il controllo nuovo di Rakazo sulle pagine del computer.                                     |
| `packages/adapters/src/tools/builtin-tool-bridge.test.ts`        | Entrambi     | Limite di Rakazo (36.154) più i 651 byte del candidato e i 1.489 di oggi (chat condivisa 806, agenti nella chat 580, team 102, memoria 16 KB 1). Misurati 38.199 byte su 38.294: resta il margine di 95 byte del candidato.                                                                                                                               |
| `packages/db/src/database/row-security.ts`                       | Entrambi     | `koala_web_reading_settings` e le tre tabelle nuove delle pagine (`PageGrant`, `PageComment`, `PageRevisionRequest`).                                                                                                                                                                                                                                     |
| 16 cataloghi `packages/i18n/locales/*/messages.po`               | Entrambi     | Voce per voce con una copia di `unisci-cataloghi.py` che riconosce le voci obsolete `#~` (lo script ufficiale si ferma su di esse). Nell'italiano tre voci delle schede («Allow once», «Always allow {site}», «Always allow this tool»): testo Koala del 21/11 («Solo questa volta», «Sempre per…»), riferimenti di Rakazo. Poi `lingui extract --clean`. |

Dopo l'estrazione:

- 3.640 voci in ognuno dei 17 cataloghi;
- italiano senza voci vuote;
- le 52 voci di oggi ci sono tutte, anche nel catalogo thailandese nuovo (vuote, ripiegano sull'inglese);
- `--clean` toglie 27 voci che Rakazo non usa più e 4 frasi dell'accesso con codice che il candidato aveva rimesso a mano e che nessun file usa (`2. Enter this code at {host}`, `Sign in at {host}, then paste the code it shows you here.`, `This code expired. Start again.`, `Waiting for you to sign in. The code expires in about {minutes} minutes.`).

Copia dello script: `/Users/matteolavoro/orca/artifacts/koala-manager/rakazo-21-11/unisci-cataloghi-obsoleti.py`.

## Migrazioni

La storia del server di prova (`aabdd15c2`) ha 438 migrazioni e finisce con `29990127000000_koala_agent_teams`. L'unione ne aggiunge 16, tutte del candidato. Elenco e reversibilità nel rapporto del giro automatico (`docs/koala/aggiornamenti-rakazo/2026-11-21-rapporto.md` del ramo `matteoeusebi/auto-koala-aggiornamento-rakazo-run-6-20261121T0230`).

Le 15 di Rakazo hanno nomi `20261230…` e `20261231…`: vengono prima delle `2999…` nell'ordine, ma su un'installazione esistente si applicano dopo. `29990125050000_koala_refresh_upstream_barriers` sta fra Johnny (`29990125040000`) e le chat di oggi (`29990126000000`). Per questo le prove d'aggiornamento di Johnny e della chat di pratica ora attendono l'elenco ordinato.

Migrazioni di Rakazo che toccano righe esistenti:

| Migrazione                                        | Righe toccate                                                                                                                                                     |
| ------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `20261230130400_computer_size_allowance`          | Colonne nuove con valore predefinito: `organization.computerSize` (`standard`), `computers.runningSize`, `runningSizeSince`, `computer_runs.size` (vuote).        |
| `20261230130400_routine_resume_on_restore`        | `routines.resumeOnRestore` (`false`).                                                                                                                             |
| `20261231140000_computer_size_per_computer`       | `computers.size` (`standard`) e un `UPDATE` dalla dimensione dell'organizzazione. Quella colonna nasce nella stessa versione con `standard`: nessuna riga cambia. |
| `20261231140100_drop_organization_computer_size`  | Rimandata (`-- deferred`): toglie al giro di migrazioni successivo la colonna nata qui.                                                                           |
| `20261231130000_push_registrations_unmirror`      | Trigger sulle cancellazioni future, solo se esiste ancora `push_tokens`.                                                                                          |
| `20261231130100_drop_push_registrations_unmirror` | Rimandata: toglie quel trigger al giro successivo.                                                                                                                |
| `20261231150000_usage_record_billing`             | `usage_records.billing` (vuota).                                                                                                                                  |

Le due migrazioni rimandate restano in attesa dopo l'installazione: le applica la prossima installazione (comportamento di Rakazo).

Prova d'aggiornamento `packages/db/src/koala-server-nov21-upgrade.postgres.test.ts`:

1. storia di `aabdd15c2` fissata: 438 migrazioni, impronta SHA-256 di nomi e SQL;
2. dati inventati: azienda, due persone, capo e aiutante, permesso, team, computer, routine;
3. primo giro: 14 migrazioni, le due rimandate restano fuori; secondo giro: le due rimandate; terzo: niente;
4. righe uguali a prima, colonne nuove ai valori predefiniti, tabelle nuove vuote;
5. politiche, tabelle, colonne, trigger e funzioni `koala*` uguali a un'installazione nuova; copertura degli accessi e delle chat.

## Dipendenze, servizi esterni, flussi di GitHub

- **Dipendenze.** Le stesse del candidato: `@earendil-works/pi-*` 1.5.2, `effect` 3.22.4, `expo-calendar` 58.0.8, `expo-store-review` 58.0.3, più una correzione a `expo-speech` (`patches/expo-speech@58.0.4.patch`). Il candidato ha verificato che nessuna ha script d'installazione. `allowBuilds` non cambia.
- **Servizi esterni.** Come nel candidato: generazione di immagini, voce OpenRouter, proxy PAC del browser, Concentrate AI, Ollama Cloud e revisore Microsoft restano spenti in partenza. Crediti, assistenza e valutazioni negli store dell'autore restano tolti.
- **Flussi di GitHub.** Nessuno nuovo. Cambiano solo due script in `.github/scripts/`, che nessun flusso avvia.

## Prove

Lavoro in PAUSA dal 21/11/2026 su richiesta di chi guida (Mac al limite di memoria): lo chiude un costruttore di integrazione. Passi e comandi in `/Users/matteolavoro/orca/artifacts/koala-manager/rakazo-21-11/passaggio.md`.

| Comando                                                                           | Esito                                                                        |
| --------------------------------------------------------------------------------- | ---------------------------------------------------------------------------- |
| `corepack pnpm install --frozen-lockfile`                                         | 0                                                                            |
| `corepack pnpm intl:extract`                                                      | 0; 3.640 voci per catalogo, italiano completo                                |
| `corepack pnpm check --concurrency=2` su `ef2e99e42`                              | 1: solo `koala-skill-import.ts` (TS2459), corretto in `ac4287a77`            |
| `corepack pnpm --filter @rakazo/api check` su `ac4287a77`                         | 0                                                                            |
| Vitest mirato, 22 file (cataloghi, conflitti, chat condivisa, team, siti)         | 0: 542 prove                                                                 |
| PostgreSQL: `db:migrate` su banca dati nuova                                      | 0                                                                            |
| PostgreSQL: prove d'aggiornamento `koala-upstream-nov21`, Johnny, chat di pratica | 0: tre verdi                                                                 |
| PostgreSQL: `koala-server-nov21-upgrade`, primo giro                              | 1: dato inventato senza `crons`, corretto in `ea68d092b`; non ancora rifatta |

Non fatti: `verifica.sh`, `verifica-db.sh`, il controllo dei tipi completo dopo `ac4287a77`, l'installazione e il giro dal vivo.
