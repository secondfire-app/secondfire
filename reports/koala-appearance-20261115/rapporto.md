# Koala unico e schermata Aspetto

Incarico `task_c768c30ade75`, ramo `matteoeusebi/koala-aspetto-20261115`, base `f8ff341ee`.

## Cambiamento

Ogni figura generata è il koala, anche per dati con `avatarSet: "organic"` o vecchi codici `::shape_`. Le foto usano ancora il loro percorso di visualizzazione. La scelta Originale / Koala e le tessere delle forme originali sono rimosse dal web e dall'app per telefono. I nomi interni e i valori legacy rimangono compatibili.

La schermata **Aspetto** mostra l'anteprima a 112 px, cinque orecchie, otto nasi e undici colori. Ogni tessera di 58 × 58 mostra un koala di 38 px con le altre scelte correnti. Salva scrive colore e coppia; Annulla scarta la bozza. Il salvataggio dell'aspetto non invia impostazioni di modelli, fornitori o accessi. Restano caricamento e ripristino delle foto.

Dentro il koala il grigio è `#64748B`; il colore salvato, il pallino del selettore e i colori del testo e delle bolle restano `#94A3B8`. Il bianco mantiene il naso nero `#0B0B0B`.

## Dati e compatibilità con l'originale

La coppia è salvata in **`bots.koalaAppearance`**, colonna JSONB nullable con oggetto `{ "ears": "punta", "nose": "rombo" }`. È separata dal colore, dalle foto e da `avatarSet`: gli aggiornamenti dei campi originali non la cancellano e il confronto con l'originale resta locale.

Unica migrazione: `packages/db/prisma/migrations/20261115090000_koala_appearance/migration.sql`. Aggiunge la colonna, imposta il default di `avatarSet` a `rakazo` e inizializza gli agenti esistenti usando `row_number()` per spazio, ordinato per `createdAt, id`. Il secondo criterio risolve i timestamp uguali in modo identico per tutti. L'assegnazione viene salvata una volta: cancellazioni, filtri e riordini non cambiano l'aspetto degli agenti rimasti. Nessuna tabella o colonna cancellata; colori, foto e stili legacy non riscritti.

`packages/db/src/repos.ts` assegna `n mod 5` e `n mod 8` ai nuovi agenti dentro il blocco transazionale per spazio già esistente. Il conteggio comprende gli agenti archiviati. La coppia esplicita prevale quando si importa o copia un profilo salvato. Le risposte complete e compatte, i gruppi, le chiamate, le menzioni, le notifiche e l'esportazione/importazione trasportano la coppia.

## File principali

- `packages/contracts/src/koala-appearance.ts`: chiavi ammesse, schema API e regola iniziale; gli schemi create/update rifiutano coppie invalide o incomplete.
- `packages/core/src/koala-forms.ts`: poligoni approvati; sostituisce integralmente i due orecchi e il naso, lasciando testa, occhi e ordine originali.
- `packages/core/src/koala-motion.ts`: corrispondenza nativa dei quattro movimenti già presenti nel CSS web, senza nuove reazioni. `logo-avatar.css` non modificato.
- `packages/ui-web/src/{bot-avatar,logo-avatar,logo-avatar-body}.tsx`: rendering comune delle coppie; `notification-avatar.ts` nel core usa gli stessi poligoni.
- `apps/web/src/pages/shell/{avatar-studio-popover,koala-appearance-picker,bot-panel}.tsx`: selettore e salvataggio web.
- `apps/mobile/components/{logo-avatar,bot-avatar,bot-look-picker}.tsx` e `apps/mobile/app/bot-settings.tsx`: corrispondenti nativi.
- `packages/i18n/src/koala-appearance.ts` e tutti i 16 cataloghi: voci condivise; italiano completo, insieme ai cataloghi en/pl/zh-CN/zh-TW richiesti dai controlli del ramo. Gli altri cataloghi hanno le nuove voci con il fallback inglese previsto dal repository.
- Gli altri componenti modificati passano la coppia al ritratto già presente. Nessuna modifica funzionale ai fornitori di modelli o agli accessi.

## Verifica visuale

La pagina di riferimento `anteprima.html` è stata aperta prima dell'implementazione. Confrontati `05-quaranta-coppie.png` e `06-selettore.png`. Controllo puntuale dei dati: tutte le cinque orecchie e gli otto nasi coincidono integralmente con `koala-forme.json`, SHA-256 `29a9a1b7c86e381396177d5a7b38d4d27dd28c291f60786070f7c3d8f190ea0c`.

Fixture ripetibile, senza connessioni API e con il solo agente inventato Legale:

```sh
corepack pnpm --filter @rakazo/web exec vite --config e2e/koala-appearance.vite.ts
```

Aprire `http://127.0.0.1:55832/e2e/fixtures/koala-appearance.html`, aggiungendo `?theme=dark` per il tema scuro.

Nel browser verificati: 40 SVG, 40 coppie e 40 geometrie distinte a 38 px; Salva e riapertura; Annulla senza scrittura; naso grigio `#64748B` con valore salvato `#94A3B8`; larghezza del dialogo 760 px; schermo stretto 390 × 844 senza scorrimento orizzontale e pulsanti raggiungibili scorrendo.

Schermate dei componenti reali nella fixture:

- [Aspetto, chiaro](koala-appearance-light.png)
- [Aspetto, scuro e grigio](koala-appearance-dark.png)
- [Schermo stretto](koala-appearance-narrow.png)
- [Quaranta agenti nell'ordine di assegnazione](koala-forty.png)

## Prove e limiti

Ambiente: Node 24.22.3 e pnpm 12.18.0, dipendenze installate offline con lockfile congelato e senza cambiare gli script ammessi.

Comandi eseguiti, con esito reale:

1. `corepack pnpm --filter @rakazo/db exec prisma migrate deploy`, con URL del database temporaneo: tutte le migrazioni applicate, inclusa quella nuova.
2. `corepack pnpm check --concurrency=2`: **24 pacchetti riusciti su 24**, ultima esecuzione completata dopo tutte le modifiche funzionali; resta un suggerimento Astro preesistente.
3. `corepack pnpm exec vitest run packages/contracts/src packages/core/src packages/ui-web/src apps/web/src apps/mobile/lib packages/db/src apps/api/src packages/i18n/src --maxWorkers=2`: **901 file passati, 99 saltati, 1 fallito; 12.654 prove passate, 650 saltate, 1 fallita**. La sola prova rossa era `apps/web/src/type-scale.test.ts > web type scale > sizes text from the scale, or says why not`: il formatter aveva spostato il commento esplicativo dei 11,5 px due righe sopra la misura. Corretto il commento senza cambiare la misura.
4. Rilancio dopo la correzione: `corepack pnpm exec vitest run apps/web/src/type-scale.test.ts apps/web/src/pages/shell/avatar-studio-popover.test.tsx apps/mobile/lib/new-group.test.tsx apps/mobile/lib/bot-settings-voice.test.tsx packages/core/src/koala-forms.test.ts --maxWorkers=2`: **5 file e 77 prove passati**, compresa la prova precedentemente rossa e la regressione del ripristino foto.
5. `VERIFY_DATABASE=1 DATABASE_URL=postgresql://koala_test@127.0.0.1:55439/koala_appearance_test corepack pnpm exec vitest run packages/db/src/koala-creation.postgres.test.ts packages/db/src/koala-appearance.postgres.test.ts --maxWorkers=2`: **2 file e 2 prove passati** su PostgreSQL reale temporaneo. Verificano assegnazione degli agenti preesistenti, timestamp uguali, spazi distinti, foto, cancellazioni, scelta salvata e quaranta creazioni in piccoli gruppi concorrenti.
6. `BIOME_MAX_THREADS=1 corepack pnpm lint`: **uscita 0, zero errori**, 37 avvisi e 21 segnalazioni informative. Tre difetti di formattazione in `new-group.tsx`, `message-view.tsx` e `transcript.tsx` sono stati corretti prima di questo ultimo rilancio.
7. `git diff --check`: nessun errore.

La serie completa `corepack pnpm test --maxWorkers=2` era stata avviata ed è stata **interrotta**, senza risultato Vitest complessivo, al messaggio del coordinatore che richiedeva solo i pacchetti toccati e controlli sequenziali. Le due rosse attese su questo Mac, `packages/testkit/src/backup-scripts.test.ts` e `packages/testkit/src/compose-installer-smoke.test.ts`, non hanno quindi un esito finale in questa consegna: le rilancia il coordinatore. Non sono presentate come superate.

Log completi locali: `/tmp/koala-packages-final.log`, `/tmp/koala-retest-final.log`, `/tmp/koala-db-final.log`, `/tmp/koala-check-final.log`, `/tmp/koala-lint-final.log`, `/tmp/koala-migrate-all.log`.

Le prove iniziali richieste sono state scritte prima dell'implementazione e osservate fallire: regola e validazione API, rendering legacy e grigio, migrazione degli agenti senza coppia. Una prova aggiunta durante la verifica ha scoperto che Salva ripristinava una foto appena rimossa: corretta la sincronizzazione della bozza e rilanciata la prova. Le prove delle animazioni verificano ogni fotogramma dichiarato nel CSS originale.

Non è stata avviata una copia completa del prodotto. Nessun uso delle porte 5173, 3100 o 7091, nessun accesso a `~/.koala-manager/`, nessun dato reale. PostgreSQL temporaneo separato su porta 55439, dati inventati; fixture web su 55832 e riferimento del disegnatore su 55831. Tutti e tre i servizi avviati per la verifica sono stati fermati prima della consegna.

Non verificato su simulatore o dispositivo iOS/Android: il rendering nativo è coperto dai test dei componenti e dalle trasformazioni dei quattro movimenti, non da una registrazione del dispositivo. Resta al coordinatore il confronto finale delle schermate con il disegnatore e l'esecuzione della serie completa, come richiesto nel suo messaggio `msg_6f5bba53798a`. Nessun push o rilascio.
