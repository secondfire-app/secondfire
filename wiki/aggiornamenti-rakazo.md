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
- Prodotto: ramo `matteoeusebi/koala-manager-fork`. Copia accesa dell'owner: ramo `matteoeusebi/koala-copia-owner`, che deve restare identico al fork.
- Si unisce con `git merge`, mai rebase né cherry-pick: così l'unione del giorno dopo contiene solo le novità del giorno.

## Giro di un aggiornamento

1. **Misura.** `git fetch --no-tags rakazo-ufficiale main`; quanti commit nuovi (`git rev-list --count matteoeusebi/koala-manager-fork..rakazo-ufficiale/main`); prova di unione senza toccare nulla (`git merge-tree --write-tree --name-only matteoeusebi/koala-manager-fork rakazo-ufficiale/main`). Zero commit nuovi: fine, si scrive una riga nel registro.
2. **Unione.** Un costruttore in uno spazio nuovo dal fork unisce la testa ufficiale del momento, fissata con il suo identificativo. Nei conflitti vince Koala dove la modifica è voluta (marchio, italiano, servizi dell'autore tolti, abbonamenti, variabili `KOALA_*`, regole comuni), l'originale nel resto. Ciò che l'originale aggiunge e parla con l'esterno resta spento in partenza. Le voci nuove si traducono in italiano. Se non sa chi deve vincere, chiede.
3. **Due rapporti nel ramo**, in `docs/koala/aggiornamenti-rakazo/<data>-rapporto.md` (tecnico: conflitti e decisioni, dipendenze con script di installazione, migrazioni, prove) e `<data>-novita.md` (per l'owner: funzioni nuove in italiano semplice, accese o spente, e correzioni importanti).
4. **Verifica di chi guida.** `check`, `lint`, serie Vitest completa in ordine normale e mescolato, aggiornatore, controlli dell'installatore; una rilettura indipendente e in sola lettura, che guarda soprattutto: modifiche volute di Koala ancora intatte, nulla dell'autore riacceso, dipendenze e migrazioni nuove, prove tolte o indebolite. Una prova fallita si ripete da sola prima di dare la colpa al lavoro.
5. **Pubblicazione.** Solo se la verifica passa: il fork avanza e si pubblica. Se non passa, il fork resta com'è e si dice all'owner che l'aggiornamento del giorno è saltato e perché.
6. **Copia dell'owner.** Contiene dati veri. Si aggiorna solo quando nessuno la usa (nessuna esecuzione attiva e nessun messaggio di una persona nell'ultima ora), dopo una copia di sicurezza di banca dati, memoria degli agenti e file dei segreti in `~/.koala-manager/backup/`. Poi unione della testa del fork nel ramo della copia, `pnpm check`, riavvio, controllo che web, servizio, indirizzo pubblico, memoria e accesso rispondano e che agenti e documenti dello spazio ci siano ancora. Se dopo il riavvio qualcosa non risponde: si torna al commit di prima e si ripristina la banca dati dalla copia di sicurezza solo se una migrazione l'ha cambiata.
7. **All'owner.** Il contenuto del file delle novità, in parole semplici: che cosa è arrivato, che cosa è acceso, che cosa è stato lasciato spento, e se c'è qualcosa da decidere.
8. **Registro.** Una riga qui sotto. Spazio di lavoro chiuso.

## Automazione giornaliera

Dal 15/11/2026 il giro parte da solo: automazione Orca `koala-aggiornamento-rakazo` (`c4a484f8-6630-4425-9b66-66a10c4140f0`), ogni giorno alle 03:30 ora di Roma, costruttore Codex `gpt-6-astra`, spazio nuovo a ogni giro dal fork.

- Precontrollo `/Users/matteolavoro/orca/artifacts/koala-manager/aggiornamenti-rakazo/precontrollo.sh`: se l'originale non ha commit nuovi il giro si salta.
- Incarico: `.../aggiornamenti-rakazo/incarico-giornaliero.md` (passi 1, 2 e 3 di questa pagina, più la serie completa con `.../aggiornamenti-rakazo/verifica.sh`).
- Il costruttore non pubblica nulla. Lascia `.../aggiornamenti-rakazo/<data>-esito.md` («PRONTO PER LA VERIFICA», «NESSUNA NOVITÀ» o «FERMO») e prova ad avvisare la chat che guida.
- **Chi guida, a ogni apertura di chat, guarda quella cartella**: per ogni esito «PRONTO» non ancora nel registro fa i passi 4–8 (rilettura indipendente, pubblicazione, copia dell'owner, novità all'owner, registro, chiusura dello spazio).
- Per fermarla: `orca automations edit --id c4a484f8-6630-4425-9b66-66a10c4140f0 --disabled`. Per provarla subito: `orca automations run --id ...` (salta il precontrollo).

## Che cosa di Koala non si perde in un'unione

Aggiunta del 15/11 sera: casella di scrittura sugli schermi stretti e tastiera del telefono (`koala-composer-space`, `koala-chat-viewport`, con agganci in `Shell.tsx`, `composer.tsx`, `chat-header.tsx`, `transcript.tsx`) e modello sempre cambiabile nella chat (niente più `pinned`/`effortFixed` nel contratto del pulsante).

Marchio e italiano; servizi dell'autore spenti; abbonamenti come nel fork; `KOALA_MODEL_PROVIDERS`; `KOALA_DISABLED_BUILTIN_TOOLS`; regole comuni dello spazio (`RULES.md`); koala unica figura e schermata «Aspetto» (`koalaAppearance`, file `koala-*`); pagina «Memoria» (`KOALA_MEMORY_DIR`, `KOALA_MEMORY_SPACE_ID`, `memory-sheets`, `pages/memory`); dettatura dell'installazione (`KOALA_DEFAULT_TRANSCRIPTION_URL`, `default-transcription`); pulsante modello ed effort (`koala-chat-model`, `koala-composer-model`); memoria condivisa da tutto lo spazio (`KOALA_SPACE_MEMORY_MCP_URL`, `KOALA_SPACE_MEMORY_MCP_SLUG`, `space-memory-*`); errori tradotti del fork (`koala-auth-error`, `koala-rpc-error`); preparazione comune delle prove `scripts/koala-test-setup.ts`; migrazioni con prefisso `2999…`. Quando Koala guadagna una funzione nuova si aggiunge qui e nell'incarico giornaliero.

## Prove attese rosse su questo Mac

`packages/testkit/src/backup-scripts.test.ts`, `packages/testkit/src/compose-installer-smoke.test.ts` (script per server Linux: bash 3.2, `flock` e `dpkg` assenti) e `apt-security` nell'aggiornatore. Instabili sotto carico, da ripetere da sole: `packages/adapters/src/computer-idle.test.ts`, `packages/adapters/src/linux-desktop.focus.test.ts`.

## Registro

| Data | Testa ufficiale | Commit | Conflitti | Esito |
| --- | --- | --- | --- | --- |
| 15/11/2026 | `dabfddefc` | 265 | 67 risolti | Fatto. Unione `f8ff341ee` nel fork e pubblicata; copia dell'owner a `e0cd87e55` (albero identico al fork), aggiornata alle 02:36 con copia di sicurezza `*-20261115-0236-prima-aggiornamento-rakazo.*`. Prove: `check` e `lint` verdi; Vitest 26.489 passate e 24 fallite, uguali in ordine normale e mescolato, tutte in `packages/testkit/src/backup-scripts.test.ts` e `compose-installer-smoke.test.ts`; aggiornatore 1 fallita (`apt-security`). Le 25 sono script per server Linux identici all'originale (nessuna differenza con `dabfddefc`) che su questo Mac non girano: bash 3.2 (`recipients[@]: unbound variable`), `flock` e `dpkg` assenti. Sei controlli dell'installatore verdi. Dopo il riavvio: web, servizio, indirizzo pubblico 200; accesso, elenco agenti e fornitori (solo `anthropic`, `openai-codex`, `xai`) rispondono; conteggi uguali a prima (3 account, 3 agenti, 36 messaggi, 3 chat). |
