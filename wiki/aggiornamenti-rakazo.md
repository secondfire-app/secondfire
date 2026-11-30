---
title: Aggiornamenti dal Rakazo ufficiale
description: Procedura per portare ogni giorno nel fork gli aggiornamenti ufficiali di Rakazo e dire all'owner le funzioni nuove; registro degli aggiornamenti fatti.
tags:
  - procedura
  - rakazo
---
# Aggiornamenti dal Rakazo ufficiale

Decisione dell'owner del 15/11/2026, con le sue parole nel [diario](./log.md): gli aggiornamenti ufficiali di Rakazo entrano nel nostro prodotto ogni giorno, e ogni volta gli si dicono le funzioni nuove arrivate. Dove siamo: [Stato](./STATO.md).

## Punti fissi

- Archivio ufficiale: remoto `rakazo-ufficiale`, `https://github.com/elie222/rakazo.git`, ramo `main`.
- Punto di partenza: ramo `koala-fork-base` (`5c57f459c`). Non si cancella.
- Prodotto: ramo `matteoeusebi/koala-manager-fork`. La copia sul Mac è stata rimossa il 21/11. Il ramo `matteoeusebi/koala-copia-owner` conserva la vecchia versione.
- Si unisce con `git merge`, mai rebase né cherry-pick: così l'unione del giorno dopo contiene solo le novità del giorno.
- Rakazo Exact (`apps/exact`, nell'originale dal 29/11/2026): con l'unione di notte si prende dall'originale così com'è, non si traduce e resta fuori da costruzioni e rilasci; `release-exact.yml` non si lancia; Rakazo Cloud non è mai il server di serie in una costruzione Koala. Se ne riparla solo quando si avverano insieme tre condizioni: Exact pubblica una versione con un numero; Rakazo Exact ha le traduzioni e almeno tre funzioni su quattro della mappa; Rakazo la mette al posto dell'app per computer o per telefono. Koala Update lo segnala nell'unione. Decisioni del 30/11/2026 in [decisioni](./decisioni.md).

## Giro di un aggiornamento

1. **Misura.** `git fetch --no-tags rakazo-ufficiale main`; quanti commit nuovi (`git rev-list --count matteoeusebi/koala-manager-fork..rakazo-ufficiale/main`); prova di unione senza toccare nulla (`git merge-tree --write-tree --name-only matteoeusebi/koala-manager-fork rakazo-ufficiale/main`). Zero commit nuovi: fine, si scrive una riga nel registro.
2. **Unione.** Un costruttore in uno spazio nuovo dal fork unisce la testa ufficiale del momento, fissata con il suo identificativo. Nei conflitti vince Koala dove la modifica è voluta (marchio, italiano, servizi dell'autore tolti, abbonamenti, variabili `KOALA_*`, regole comuni), l'originale nel resto. Ciò che l'originale aggiunge e parla con l'esterno resta spento in partenza. Le voci nuove si traducono in italiano. Se non sa chi deve vincere, chiede.
3. **Due rapporti nel ramo**, in `docs/koala/aggiornamenti-rakazo/<data>-rapporto.md` (tecnico: conflitti e decisioni, dipendenze con script di installazione, migrazioni, prove) e `<data>-novita.md` (per l'owner: funzioni nuove in italiano semplice, accese o spente, e correzioni importanti).
4. **Verifica di chi guida.** `check`, `lint`, serie Vitest completa in ordine normale e mescolato, aggiornatore, controlli dell'installatore; una rilettura indipendente e in sola lettura, che guarda soprattutto: modifiche volute di Koala ancora intatte, nulla dell'autore riacceso, dipendenze e migrazioni nuove, prove tolte o indebolite. Una prova fallita si ripete da sola prima di dare la colpa al lavoro.
5. **Pubblicazione.** Solo se la verifica passa: il fork avanza e si pubblica. Se non passa, il fork resta com'è e si dice all'owner che l'aggiornamento del giorno è saltato e perché.
6. **Installazione sul server di prova.** Contiene dati veri. Si aggiorna solo quando nessuno la usa (nessuna esecuzione attiva e nessun messaggio di una persona nell'ultima ora), dopo aver messo al sicuro la banca dati, la memoria degli agenti e i file dei segreti. Sul server la procedura di aggiornamento salva la banca dati in `/var/backups/koala/`. Per i file della memoria e dei segreti serve una copia separata. Poi verifica della versione del fork, `pnpm check`, installazione sul server e riavvio, controllo che web, servizio, indirizzo pubblico, memoria e accesso rispondano e che agenti e documenti dello spazio ci siano ancora. Se dopo il riavvio qualcosa non risponde: si torna al commit di prima e si ripristina la banca dati dalla copia di sicurezza solo se una migrazione l'ha cambiata.
7. **All'owner.** Il contenuto del file delle novità, in parole semplici: che cosa è arrivato, che cosa è acceso, che cosa è stato lasciato spento, e se c'è qualcosa da decidere.
8. **Registro.** Una riga qui sotto. Spazio di lavoro chiuso.

## Automazione giornaliera

Dal 15/11/2026 il giro parte da solo: automazione Orca `koala-aggiornamento-rakazo` (`c4a484f8-6630-4425-9b66-66a10c4140f0`), ogni giorno alle 03:30 ora di Roma, costruttore Codex `gpt-6-astra`, spazio nuovo a ogni giro dal fork.

- Precontrollo `/Users/matteolavoro/orca/artifacts/koala-manager/aggiornamenti-rakazo/precontrollo.sh`: se l'originale non ha commit nuovi il giro si salta.
- Incarico: `.../aggiornamenti-rakazo/incarico-giornaliero.md` (passi 1, 2 e 3 di questa pagina, più la serie completa con `.../aggiornamenti-rakazo/verifica.sh`).
- Il costruttore non pubblica nulla. Lascia `.../aggiornamenti-rakazo/<data>-esito.md` («PRONTO PER LA VERIFICA», «NESSUNA NOVITÀ» o «FERMO») e prova ad avvisare la chat che guida.
- **Chi guida, a ogni apertura di chat, guarda quella cartella**: per ogni esito «PRONTO» non ancora nel registro fa i passi 4–8 (rilettura indipendente, pubblicazione, installazione sul server di prova, novità all'owner, registro, chiusura dello spazio).
- Per fermarla: `orca automations edit --id c4a484f8-6630-4425-9b66-66a10c4140f0 --disabled`. Per provarla subito: `orca automations run --id ...` (salta il precontrollo).

## Che cosa di Koala non si perde in un'unione

Aggiunta del 15/11 sera: casella di scrittura sugli schermi stretti e tastiera del telefono (`koala-composer-space`, `koala-chat-viewport`, con agganci in `Shell.tsx`, `composer.tsx`, `chat-header.tsx`, `transcript.tsx`) e modello sempre cambiabile nella chat (niente più `pinned`/`effortFixed` nel contratto del pulsante).

Marchio e italiano; servizi dell'autore spenti; abbonamenti come nel fork; `KOALA_MODEL_PROVIDERS`; `KOALA_DISABLED_BUILTIN_TOOLS`; regole comuni dello spazio (`RULES.md`); koala unica figura e schermata «Aspetto» (`koalaAppearance`, file `koala-*`); pagina «Memoria» (`KOALA_MEMORY_DIR`, `KOALA_MEMORY_SPACE_ID`, `memory-sheets`, `pages/memory`); dettatura dell'installazione (`KOALA_DEFAULT_TRANSCRIPTION_URL`, `default-transcription`); pulsante modello ed effort (`koala-chat-model`, `koala-composer-model`); memoria condivisa da tutto lo spazio (`KOALA_SPACE_MEMORY_MCP_URL`, `KOALA_SPACE_MEMORY_MCP_SLUG`, `space-memory-*`); errori tradotti del fork (`koala-auth-error`, `koala-rpc-error`); preparazione comune delle prove `scripts/koala-test-setup.ts`; migrazioni con prefisso `2999…`. Si verificano anche il gateway e i livelli dei dati, la chat di pratica, Johnny e Officina, le barriere di accesso, la ricerca per significato e lo scrittore della memoria. Quando Koala guadagna una funzione nuova si aggiunge qui e nell'incarico giornaliero.

## Prove attese rosse su questo Mac

`packages/testkit/src/infra/backup-scripts.test.ts`, `packages/testkit/src/infra/compose-installer-smoke.test.ts` (script per server Linux: bash 3.2, `flock` e `dpkg` assenti) e `apt-security` nell'aggiornatore. Instabili sotto carico, da ripetere da sole: `packages/adapters/src/computers/computer-idle.test.ts`, `packages/adapters/src/computers/screens/linux-desktop.focus.test.ts`.

## Registro

| Data | Testa ufficiale | Commit | Conflitti | Esito |
| --- | --- | --- | --- | --- |
| 15/11/2026 | `dabfddefc` | 265 | 67 risolti | Fatto. Unione `f8ff341ee` nel fork e pubblicata; copia dell'owner a `e0cd87e55` (albero identico al fork), aggiornata alle 02:36 con copia di sicurezza `*-20261115-0236-prima-aggiornamento-rakazo.*`. Prove: `check` e `lint` verdi; Vitest 26.489 passate e 24 fallite, uguali in ordine normale e mescolato, tutte in `packages/testkit/src/backup-scripts.test.ts` e `compose-installer-smoke.test.ts`; aggiornatore 1 fallita (`apt-security`). Le 25 sono script per server Linux identici all'originale (nessuna differenza con `dabfddefc`) che su questo Mac non girano: bash 3.2 (`recipients[@]: unbound variable`), `flock` e `dpkg` assenti. Sei controlli dell'installatore verdi. Dopo il riavvio: web, servizio, indirizzo pubblico 200; accesso, elenco agenti e fornitori (solo `anthropic`, `openai-codex`, `xai`) rispondono; conteggi uguali a prima (3 account, 3 agenti, 36 messaggi, 3 chat). |
| 16/11/2026 | `2325bda3a` | 134 | 74 risolti | Fatto, primo giro dell'automazione (Codex Astra, ramo `matteoeusebi/auto-koala-aggiornamento-rakazo-run-1-20261116T0230`). L'automazione aveva scritto «FERMO» per `linux-desktop.focus.test.ts`: riprovata da sola 3 volte su 3 verde, instabile sotto carico già nota. Fork a `3e6be5823` (su GitHub), copia dell'owner a `0184baff6` (albero identico), aggiornata alle 05:04 con copia di sicurezza `*-20261116-050408.*`. Rilettura indipendente: nessun punto grave (cancello del consulente, `@persona` con il nuovo `@all`, Controlli, ricevute, modello sempre modificabile, sicurezza per riga integri; funzioni nuove che mandano dati fuori o costano tutte spente in partenza: `DUB_API_KEY`, `SANDBOX_COMPUTER_COMPUTE_GPUS`, `COMPUTER_DEFAULT_MODE`, `RAKAZO_COMPUTER_PROXY`, `OBJECT_STORAGE_PROTOCOL`). Prove: `check` verde, `lint` verde dopo aver formattato il rapporto; Vitest normale e mescolato rossi solo `backup-scripts` e `compose-installer-smoke`; aggiornatore solo `apt-security`; sei controlli verdi; banca dati vera 80 più 525 passate (rossa solo la prova delle ricevute che vuole il ruolo ristretto, artefatto noto del giro con l'amministratore). Migrazioni nuove provate anche sopra una banca dati già a `ba74a13a6`: applicate, seconda corsa applica `20261223120000_drop_signup_settings_columns` (rinviata apposta dall'originale). Dopo il riavvio: web, servizio, indirizzo pubblico 200; conteggi invariati (3, 3, 77, 3, 45); nessuna migrazione a metà. **Attenzione al ritorno indietro:** dopo la cancellazione rinviata delle colonne delle iscrizioni la versione `ba74a13a6` non parte più: per tornare indietro serve ripristinare la copia di sicurezza. Le iscrizioni restano chiuse dalla chiave `SIGNUPS_ENABLED` del file di impostazioni. Minori per la rifinitura: persa la memoria dell'ultima scheda del pannello agente (`lastBotTab` in `Shell.tsx`); tolta la guardia esplicita `botId === "memory"` in `use-space-roster.ts`; un `Routines` senza contesto Koala in `bot-panel.tsx`; fixture con colonne cancellate in `packages/auth/src/password-policy.test.ts`. |
| 17/11/2026 | `c4401868a` | 178 | 100 risolti | Non integrato. L'automazione si è fermata su quattro prove di parità dei cataloghi non italiani (40 testi nuovi dell'originale assenti dagli altri cataloghi). Ramo costruito sul fork di prima della tappa 2, quindi superato: tolto. Incarico notturno corretto (le voci nuove si aggiungono a tutti i cataloghi, senza traduzioni inventate; confronto PostgreSQL largo; barriere degli accessi e delle chat da tenere). Si riparte stanotte dalla testa del fork `286be6cbd`. Rapporto e novità salvati in `artifacts/koala-manager/aggiornamenti-rakazo/2026-11-17-prove/`. |
| 18/11/2026 | `7e851b0e5` | 279 | 324 risolti (due sessioni) | Fatto, unione grande scelta dall'owner (gruppi 1-3 accesi, memoria Koala tenuta, gruppo 4 spento). Fork a `9002f173b`, copia owner `0826704cd` alle 20:40, 401 migrazioni. All'avvio mancava la barriera Koala su `mcp_oauth_sessions` (migrazione dinamica già applicata): riparata a mano, poi corretta con `29990119110000_koala_refresh_barriers` e la prova di aggiornamento (installata alle 22:15, fork `f14e7b19a`, 402 migrazioni). Dettagli in STATO. |
| 19/11/2026 | `e7096b13f` | giro notturno run-4 | 78 risolti, poi 28 contro le fasi 1-2 della memoria | Fatto. L'automazione aveva scritto «FERMO» per una prova di tempi (`koala-chats-performance`, 17 ms contro 10 sotto carico, indice usato: solo carico). Unito sopra le fasi 1-2 (`3746c80ef`, prove d'orologio prese dall'ora del database), poi con la fase 3 della memoria in `9679f8fe3`. Installato il 19/11 alle 18:17 (copia owner `2d7a8163c`, 415 migrazioni). Riunioni nuove passano dal Gateway e restano fuori dalla ricerca della memoria. |
| 20/11/2026 | `5a9b562af` | 163 | 85 | Giro pronto per la verifica, senza installazione in quel giro. |
| 21/11/2026 | `d5dc1d2e3` | 396 | 151 | Giro chiuso con fork e server a `a899e609c`. |
| 22/11/2026 | `31b9ebaaa` | 162 | 122 | Giro fermo sulla prova di `update_bot.role`. Il lavoro è stato ripreso il 23/11. |
| 23/11/2026 | `9f99e71a0` | 290 | 2 + 112 | Installato `0b454ad6d` dopo l’unione in due passi. |
| 24/11/2026 | `42e7c4279` | 81 | 70, poi 19 nella seconda unione | Installato `f7383e56c`. |
| 25/11/2026 | `4300bc88f` | 83 | 61 | Installato `1cecf0b49`. |
| 26/11/2026 | `294b0db08` | 41 | 70 | Installato `a0d7b632f`. |
