---
title: Koala sul fork di Rakazo
description: "Scheda del lavoro di adattamento: che cosa è stato fatto nel passo 1, che cosa è rimandato."
tags:
  - compito
---
# Koala sul fork di Rakazo

Inizio 13/11/2026. Ramo `matteoeusebi/koala-manager-fork`, base `koala-fork-base` (`5c57f459c759839b86f3c52590a667b17ed5b9db`).

## Partenza

- Tolti dall'originale: skill che scaricano ed eseguono programmi, i flussi di lavoro di GitHub, i file di strumenti di revisione dell'autore. Nuovo `AGENTS.md` del ramo.
- Nomi interni lasciati come sono, per poter riportare le novità dell'originale.

## Passo 1a — marchio e pulizia (chiuso il 14/11)

Metodo: costruttore Codex `gpt-6-astra` xhigh; quattro giri di prove rifatte da chi guida; tre riletture Claude Opus in sola lettura; correzioni con agenti Opus; grafica giudicata da Leonardo in tre passaggi.

Commit di codice, in ordine: `e822befa7`, `320cc08db`, `91bfe3da8`, `005f4f9ec`, `62b922100`, `e466db858`. Rapporto del costruttore: `docs/koala/2026-11-13-passo-1a-rapporto.md` nel ramo.

Che cosa fa:

- Nome «Koala Manager» o «Koala» ovunque una persona lo legge, da un solo modulo (`packages/contracts/src/brand.ts`). Il testo scritto dalle persone non viene toccato.
- Logo animato al posto del personaggio dell'originale, quattro stati: fermo, pensa, scrive, errore. Sotto i 24 px resta fermo.
- Avatar degli agenti: riquadro `#0B0B0B`, koala chiaro, occhi neri, colore dell'agente solo nel naso; bianco, nero e grigi con naso nero.
- Nessun collegamento o servizio dell'autore raggiunto senza configurazione: menu, email, aggiornamenti, negozi, registri di immagini, documentazione.
- Accesso con abbonamento Claude tolto; un gettone `sk-ant-oat` è rifiutato al salvataggio e all'uso in modelli, voce, server MCP e fonti di strumenti.

Difetti trovati dalle riletture e chiusi:

- immagini di Koala senza indirizzo, lette da Docker come nomi di Docker Hub;
- gettone dell'abbonamento Claude accettato come chiave API;
- aggiornatore che trattava il repository dell'autore come un fork e poteva ricostruire dal suo codice.

Ultime prove di chi guida, su `e466db858`: tipi 24 su 24, lint 0 errori, 21.593 prove passate e 1 fallita (instabile, passata da sola 3 volte su 3), aggiornatore 182 su 182, sei controlli dell'installatore.

Giudizio finale di Leonardo: «va bene tutto». Suoi file nell'archivio locale sul Mac, fuori dal repository (`logo-nel-prodotto-20261113/`).

## Rimandato, da fare prima di mettere Koala in rete

Raggiungibili solo con la chiave dell'operatore e una fonte di aggiornamento configurata:

- il repository dell'autore si raggiunge ancora con varianti del nome (`www.`, `ssh.github.com`, punto finale, `.GIT`): confrontare solo il percorso, oppure ammettere solo la fonte configurata e l'origine della copia;
- un operatore non può più costruire gli aggiornamenti dal proprio fork;
- il controllo del registro guarda solo il prefisso esatto `ghcr.io/elie222/`, e l'installatore non lo rifiuta.

Altri resti minori: `Dockerfile.pitr` ha ancora un nome senza indirizzo (fissato per digest, sempre sovrascritto); il disegno del personaggio nell'app mobile non è stato rifatto; avatar delle notifiche a 64 px per restare sotto 1.050 byte.

## Passo 1b — italiano (pubblicato il 14/11)

Incarico `docs/koala/2026-11-13-passo-1b-italiano.md` nel ramo. Italiano lingua di partenza per tutti, «bot» diventa «agente», più un messaggio chiaro quando un agente usa la connessione Claude ritirata.

Chi l'ha fatto: costruttore Codex `gpt-6-astra` xhigh, tre consegne (`f5fe214dc`, `a6ba65aad`, `6229fd53e`); dopo ognuna prove rifatte da chi guida e una rilettura Claude Opus nuova, in sola lettura. Ramo `matteoeusebi/koala-manager-fork` su GitHub a `6229fd53e`.

Che cosa c'è: 2.232 voci del catalogo italiano allineate all'inglese (segnaposto e plurali verificati con uno script dal revisore), cataloghi a mano per accesso, desktop, pagine e app native; l'app parte in italiano senza guardare la lingua del browser; le email seguono la lingua salvata, poi la scelta esplicita mandata con l'intestazione `x-koala-ui-locale`, poi l'italiano; «Abbonamento Claude» tolto alla fonte da ogni elenco di fornitori (trovato dal vivo da chi guida nella pagina `/onboarding/model`); nessuna dipendenza, chiamata di rete o flusso nuovi.

Prove di chi guida su `6229fd53e`: `check` 0 (24 su 24), `lint` 0, Vitest 21.673 passate, 625 saltate e 1 fallita (`packages/adapters/src/computer-idle.test.ts`, attesa scaduta: file non toccato dal passo, passata da sola 3 volte su 3, fallita con la copia dell'owner accesa sulla stessa macchina), aggiornatore 181 su 182 (`apt-security`, manca `dpkg` su macOS), sei controlli dell'installatore a 0. Schermate guardate da chi guida: italiano ovunque, niente tagli.

Errore del costruttore da ricordare: nella seconda consegna ha scritto «Vitest tutto verde» mentre `apps/mobile/lib/ask-action-label.test.ts` falliva in modo stabile; l'ha trovato la serie rifatta da chi guida.

Aperto dopo la terza rilettura, nessuno è un difetto di sicurezza:

- la scelta locale di lingua si cancella solo all'uscita esplicita; restano cancellazione dell'account sul web (`apps/web/src/components/AccountAccess.tsx:194-196`), scadenza della sessione (`apps/mobile/lib/api.ts:582-586`), cambio di server su mobile (`apps/mobile/lib/api-server.ts:333`): su un dispositivo condiviso la lingua di chi esce può finire sull'account di chi entra. Rimedio indicato: legare la scelta all'utente invece di inseguire i percorsi di uscita;
- `apps/mobile/lib/i18n.ts:51` attiva «it» al caricamento e nel progetto Vitest condiviso può far fallire prove che attendono l'inglese secondo l'ordine (`board.test.ts:44`, `computer.test.ts:203`, `user-error.test.ts:41`);
- una seconda scheda mostra la lingua vecchia finché non ricarica; la schermata di accesso mobile tiene la lingua di chi è uscito;
- la prova e2e italiana non è mai stata eseguita con il lanciatore del progetto: su questo Mac manca Chromium di Playwright.
