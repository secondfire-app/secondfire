# Aggiornamenti di sicurezza del 20/11/2026: better-auth ed Electron

Permesso dell'owner del 20/11: «Gli aggiornamenti di sicurezza puoi procedere», solo per questi due
pacchetti. Ramo `matteoeusebi/koala-sicurezza-20261120`, base `3cb782197`, commit
dell'aggiornamento `8f08454ff`. Niente push.

## Versioni

| Pacchetto                                                | Prima  | Dopo   | Dove                                     |
| -------------------------------------------------------- | ------ | ------ | ---------------------------------------- |
| `better-auth`                                            | 1.7.18 | 1.7.26 | `packages/auth`, `apps/web`              |
| `@better-auth/passkey`                                   | 1.7.18 | 1.7.26 | `packages/auth`, `apps/web`              |
| `@better-auth/expo`, `@better-auth/scim`                 | 1.7.18 | 1.7.26 | `packages/auth`                          |
| `@better-auth/core`, `telemetry` e i cinque adattatori   | 1.7.18 | 1.7.26 | solo lockfile, li porta `better-auth`    |
| `electron`                                               | 45.2.3 | 45.4.1 | `apps/desktop`                           |
| `better-call` (trascinato)                               | 1.4.5  | 1.4.6  | solo lockfile, versione esatta di 1.7.26 |
| `@noble/hashes` per `better-auth` e la catena di `jsdom` | 2.3.0  | 2.4.0  | solo lockfile, la 2.4.0 c'era già        |

1.7.26 è l'ultima della riga 1.7 (uscita il 18/11) e 45.4.1 l'ultima della riga 45 (uscita il
19/11): non c'è una patch più nuova da prendere. Fonti:
https://github.com/better-auth/better-auth/releases/tag/v1.7.26 e
https://github.com/electron/electron/releases/tag/v45.4.1.

Che cosa correggono:

- `better-auth` 1.7.26: la sfida a due fattori scaduta viene rifiutata prima di mandare un codice
  o contare un tentativo; i valori di verifica scaduti vengono cancellati quando si trovano, non
  più restituiti. Le versioni intermedie (1.7.19–1.7.25) portano anche: cookie di sessione scaduti
  quando si revoca la sessione corrente o si cancella l'utente, `getSession` che non lascia una
  sessione scaduta nel contesto della richiesta.
- `electron` 45.4.1: correzioni di sicurezza di Chromium, V8, ANGLE, Dawn, FFmpeg e PDFium; da
  45.3.3 porta Node.js 24.22.3.

## Che cosa è cambiato nel lockfile

Prima di installare il lockfile è stato risolto da solo (`pnpm install --lockfile-only`) e
confrontato con quello di partenza: 124 righe aggiunte e 207 tolte, tutte nei gruppi qui sotto.

- Voci sostituite: i 10 pacchetti `@better-auth/*` (core, drizzle-adapter, expo, kysely-adapter,
  memory-adapter, mongo-adapter, passkey, prisma-adapter, scim, telemetry), `better-auth`,
  `better-call` ed `electron`, ognuno dalla versione vecchia a quella nuova.
- Voce tolta: `@noble/hashes@2.3.0`. `better-auth`, `@better-auth/utils` 0.5.1 e
  `@better-auth/scim` ora usano la 2.4.0, già presente; per lo stesso motivo la catena di prova
  `jsdom` 30.1.3 (con `whatwg-url`, `data-urls`, `html-encoding-sniffer`, `@exodus/bytes`) e le
  voci di `vitest` che la nominano passano alla 2.4.0. Nessuna versione nuova scaricata per
  questo.
- Nessun pacchetto nuovo oltre a questi: l'installazione ne ha scaricati 13 (gli 11 di
  `better-auth`, `better-call` ed `electron`).
- Le dipendenze di `electron` sono le stesse delle 45.2.3 (`@electron/get`,
  `@electron-internal/extract-zip`, `@types/node`).

`better-call` 1.4.6 e il passaggio a `@noble/hashes` 2.4.0 sono stati segnalati a chi guida prima
di installare e accettati (20/11): `better-call` 1.4.6 è chiesta con versione esatta da
`better-auth` 1.7.26; la 2.4.0 era già nel lockfile.

Script di installazione: nessuno nuovo approvato. `better-call` non ne ha. Lo script di
`electron` resta fuori da `allowBuilds` come prima, quindi il binario di Electron non viene
scaricato. pnpm segnala ancora «Agent skills awaiting approval: @insforge/instabox-sdk, dotenv»:
c'era già prima di questo lavoro e non è stato approvato.

## Note di rilascio con «Action required»

Lette quelle da 1.7.19 a 1.7.26. Nessuna tocca il nostro uso, quindi nessuna modifica al codice:

- CORS con `Access-Control-Expose-Headers` proprio (1.7.23): riguarda le sfide `WWW-Authenticate`
  del fornitore OAuth e di MCP, plugin che non usiamo.
- SCIM con un adattatore senza transazioni (1.7.21): usiamo Prisma su PostgreSQL, che le ha; le
  prove di `directory-provisioning` passano.
- `sendVerificationEmail` che lancia un errore per rifiutare un'iscrizione (1.7.21): il nostro non
  lo usa per rifiutare.
- `rpID` delle passkey coperto da un jolly in `allowedHosts`, `getJwks` personalizzato, DPoP:
  non usati.

Il plugin a due fattori non è attivo nel prodotto (in `packages/auth` ci sono `emailOTP`,
`passkey`, `bearer`, `organization`, `lastLoginMethod`, `genericOAuth`, SCIM ed Expo): la
correzione della sfida scaduta non ha un percorso nostro da provare; quella sui valori di verifica
scaduti vale per i codici email, la verifica dell'indirizzo e il ripristino della password.

## Prove

Tutte con Node 24 e dalla coda dei lavori pesanti.

| Prova                                   | Uscita | Risultato                               |
| --------------------------------------- | ------ | --------------------------------------- |
| `pnpm install --frozen-lockfile`        | 0      |                                         |
| Accesso senza banca dati (A)            | 0      | 37 file, 994 prove                      |
| Accesso su PostgreSQL vero (B)          | 0      | 20 file, 715 prove                      |
| App per Mac, `apps/desktop/src` (C)     | 0      | 47 file, 891 prove; 1 file solo Windows |
| `verifica.sh`: install, check, lint     | 0      |                                         |
| `verifica.sh`: sei controlli installat. | 0      |                                         |
| `verifica.sh`: Vitest, ordine normale   | 1      | solo i rossi attesi                     |
| `verifica.sh`: Vitest mescolato         | 1      | attesi più `KoalaCollaboration`, sotto  |
| `verifica.sh`: aggiornatore             | 1      | solo `apt-security`, atteso             |
| `verifica-db.sh`: migrazioni, due volte | 0      |                                         |
| `verifica-db.sh`: `postgres-app`        | 0      | 23 file, 753 prove                      |
| `verifica-db.sh`: `postgres-db`         | 1      | `koala-access-barrier`, tempo, sotto    |
| `verifica-db.sh`: serie larga, 268 file | 1      | 5 prove in 3 file, sotto                |

- A: `packages/auth/src` (password, codici email, passkey, accesso aziendale, SCIM), uscita in
  `apps/web/src/lib/auth` e nei crediti, cancello del consulente in `apps/web`,
  `apps/api/src/auth/*.test.ts`, `consultant-access`, `away-summary-auth`.
- B: `apps/api/src/auth/*.postgres.test.ts` (sessioni, rinnovo del cookie, dispositivi, SCIM,
  permessi), membri dello spazio e dell'organizzazione con il ruolo ospite, `raw-routes`,
  consulente (`consultant`, `consultant-review`, `consultants`), accessi Koala, `authorization`,
  eventi di sicurezza. Contenitore `koala-sicurezza-db`, porta 55481, tolto alla fine.
- C: Vitest con Electron simulato; il file saltato è `host-screen.windows.test.ts`.
- `verifica.sh` e `verifica-db.sh` sono girati su `8f08454ff`, seme del giro mescolato 20261120.
- `postgres-app` sono le prove del fork col ruolo ristretto, con `consultant-review` e la
  sicurezza per riga.

Esiti in `/Users/matteolavoro/orca/artifacts/koala-manager/sicurezza-20261120/prove` e
`/Users/matteolavoro/orca/artifacts/koala-manager/sicurezza-20261120/prove-db`.

Rossi attesi su questo Mac, gli stessi dei giri di aggiornamento: `backup-scripts.test.ts` (35
prove) e `compose-installer-smoke.test.ts` (1), ora sotto `packages/testkit/src/infra/`, script
per server Linux; nell'aggiornatore `compose-service.test.ts` › «runs the apt security helper
smoke».

`apps/web/src/pages/collaboration/KoalaCollaboration.test.tsx` › «is one tap from the phone's
menu, with the number of requests waiting» (prova della fase 5, `db3e7572e`) è rossa solo nel
giro mescolato: il pulsante mostra «Approvals» senza il numero 3. Non usa `better-auth` né
Electron. Da sola, otto giri per parte: 4 rossi su 8 con le dipendenze nuove, 3 su 8 con il
lockfile della base `3cb782197` reinstallato senza rete. È instabile anche prima di questo
lavoro; la causa probabile è che la prova legge il pulsante prima che React Query abbia
consegnato i dati al componente. Non è corretta qui: è fuori dal permesso di questo lavoro.
Registri in `/Users/matteolavoro/orca/artifacts/koala-manager/sicurezza-20261120/prove/koala-collaboration`.

Rossi di `verifica-db.sh`, ripetuti da soli tre volte nello stesso modo della serie (copia della
banca dati, ruolo ristretto, cifratura accesa) in un contenitore proprio, porta 55521, tolto alla
fine. Registri in
`/Users/matteolavoro/orca/artifacts/koala-manager/sicurezza-20261120/prove-db/ripetute`.

- `packages/testkit/src/koala-access.postgres.test.ts` › «independent review: keeps owner (e
  owner_and_admins) oversight explicit, dated and read-only»: il messaggio scritto dopo il cambio
  di riservatezza risulta 27 ms più vecchio del confine (`created` 11:11:57.042, `since`
  11:11:57.069), quindi il titolare non lo legge e la chiamata HTTP risponde 404. La prima ora
  viene dal Mac, la seconda dalla banca dati nella macchina virtuale di Colima; la prova aspetta
  20 ms proprio per questo. Da sola: 3 su 3 verdi, e verde anche nel giro mirato dell'accesso.
  Causa probabile: orologi del Mac e della macchina virtuale scostati sotto carico (misurati
  8–20 ms, con una finestra di misura di circa 100 ms). Non tocca `better-auth`.
- `apps/api/src/koala-memory-keeper.postgres.test.ts` › «stops at the budget, after two rounds
  without improvement, or at the goal»: il giro rifiutato finisce con «goal» al primo giro invece
  di «no_progress» al secondo. Da sola: 3 su 3 verdi. Il custode della memoria non usa
  `better-auth` né Electron.
- `packages/db/src/koala-chats-performance.postgres.test.ts` (2 prove) e
  `packages/db/src/koala-access-barrier.postgres.test.ts` (1 prova): budget di tempo delle query.
  Misurati 10,6–17,2 ms su un budget di 10 e 31,7–35,8 ms su 30; `koala-access-barrier` 13,6 ms
  su 10. Da sole: `koala-chats-performance` verde 1 volta su 3, `koala-access-barrier` 3 su 3.
  Erano già rosse per tempo nei giri precedenti: `koala-chats-performance` il 18/11 e il 19/11
  (17,2 ms su 10), `koala-access-barrier` il 18/11 (11,4 ms su 10). Sono query SQL pure; durante
  la prova giravano le banche dati di altri due lavori.

Nessuna prova è stata tolta, saltata o cambiata.

Due fattori: non provati, il plugin non è nel prodotto (vedi sopra).

Non provato: l'avvio di Electron vero (`apps/desktop` `test:e2e` con Playwright). La prova
scarica il binario di Electron al primo uso (`e2e/electron-binary.ts`), cosa che le regole di
questo lavoro escludono (`ELECTRON_SKIP_BINARY_DOWNLOAD=1`, script di `electron` non approvato,
incidente del 13/11 nel rapporto del passo 1a). Per provarlo serve una decisione di chi guida.
