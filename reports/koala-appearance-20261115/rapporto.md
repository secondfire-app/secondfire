# Koala unico e schermata Aspetto — correzioni

Incarico iniziale `task_c768c30ade75`; correzioni `task_3ddb652dceea` sopra `932128bc4`, senza riscrivere la storia. Ramo `matteoeusebi/koala-aspetto-20261115`, base di confronto `f8ff341ee`.

## Stato finale

Ogni figura generata è il koala, anche con `avatarSet: "organic"` o un vecchio codice `::shape_`. Le foto rimangono foto finché la persona non sceglie esplicitamente di rimuoverle. Originale / Koala e le forme originali non compaiono nell'interfaccia; il codice legacy rimane disponibile, non montato, per ridurre i conflitti con l'originale.

Aspetto contiene anteprima, Orecchie, Naso, Colore, Annulla e Salva. Foto, colore e coppia restano in bozza fino a Salva. Modificare orecchie, naso o colore non rimuove una foto. Sul web il pulsante «Usa il koala» e il ripristino sono azioni esplicite; sul telefono lo è «Rimuovi foto». Annulla scarta anche queste azioni. Il telefono non aveva un caricatore di foto in questa schermata: non ne è stato aggiunto uno.

Dentro il koala il grigio rimane `#64748B`; valore salvato, nome e bolla rimangono `#94A3B8`. Bianco: naso nero `#0B0B0B`. Forme e `logo-avatar.css` non modificati in questo giro. Ripristinata sul telefono la reazione al tocco già esistente, rispettando `pokeable`, movimento ridotto e visibilità.

## Dati e assegnazione

La coppia resta in **`bots.koalaAppearance`**, JSONB nullable con oggetto come `{ "ears": "punta", "nose": "rombo" }`. Separarla da colore, foto e `avatarSet` evita che gli aggiornamenti dei campi originali cancellino la scelta e limita il costo delle unioni.

Unica migrazione del fork: `packages/db/prisma/migrations/29990101000000_koala_appearance/migration.sql`. Aggiunge la colonna e assegna le coppie esistenti per spazio in ordine `createdAt, id`, una volta sola. Il prefisso la colloca dopo le migrazioni dell'originale. Rimossa l'alterazione del default di `avatarSet`, anche da `schema.prisma`: il database conserva `organic`, mentre `createBot` scrive esplicitamente `rakazo`. Verificati entrambi sul database temporaneo migrato.

In `packages/db/src/repos.ts`, sotto il lucchetto di creazione dello spazio, `n` conta agenti presenti, archiviati e cancellati definitivamente tramite `bot_deletions`. Una sola query legge le due tabelle nella stessa fotografia: una cancellazione concorrente non può essere contata due volte. Orecchie `n mod 5`, naso `n mod 8`; una coppia esplicita salvata/importata prevale. La duplicazione API non passa più la coppia sorgente e riceve quindi la nuova assegnazione.

Il colore usa nuovamente la selezione precedente al lavoro Koala: stile richiesto/preferenza del proprietario e gruppo degli agenti esistenti. La scrittura di `avatarSet: "rakazo"` non forza più il ramo dei colori deterministici e non salta il bilanciamento originale.

## Correzioni dei dodici punti

1. `packages/adapters/src/{run-notifications,stuck-work,call-request}.ts`: aggiunti i campi mancanti nei select e nelle mappature. `notification-identity.ts` passa la coppia validata a `notificationAvatarSource` e la include nella chiave di cache. Prove con proiezioni dei select e immagini effettivamente rasterizzate.
2. Aggiornati i sei file Playwright richiesti: `avatar-studio`, `bot-style-setting`, `group-chats`, `peer-messages`, `avatar-motion`, `bot-crud`. Conservate prove foto, persistenza, annullamento, animazioni e visibilità; sostituite o eliminate solo le asserzioni dell'interfaccia ritirata.
3. Conteggio storico e prova PostgreSQL «quattro agenti, cancello il secondo, creo il quinto». Aggiunta anche la prova della cancellazione che termina durante la creazione.
4. Migrazione rinominata `29990101000000_koala_appearance`; default originale preservato.
5. Ripristinato il bilanciamento del colore; prova con undici colori distinti sui primi undici agenti.
6. Foto separate dalla bozza del colore su web e telefono. Caricamento e ripristino web non salvano subito; rimozione telefono annullabile. Prove di conservazione della foto modificando la coppia, caricamento in bozza, salvataggio e annullamento.
7. Ripristinati i sette file indicati dalla base, con piccoli agganci al fork; misura sotto. Ripristinata la prova originale di nome e stato premuto del selettore in `bot-avatar.test.tsx`. Le vecchie asserzioni che richiedevano di disegnare forme organic non sono ripristinate perché contraddicono il requisito koala unico; restano le prove di conversione a koala.
8. Sotto le anteprime di creazione web e telefono: «Orecchie e naso si assegnano alla creazione, poi li cambi da Aspetto».
9. `apps/api/src/routes/bots.ts`: il duplicato non eredita `koalaAppearance`.
10. `apps/mobile/components/koala-avatar.tsx`: riusa `usePoke` e `avatarPokeFrame`, senza aggiungere movimenti o un secondo orologio continuo. Ripristinata la prova del tocco in `avatar-life.test.tsx`.
11. `packages/i18n/src/koala-appearance.ts`: contesti Lingui `Koala ears`, `Koala nose`, `Koala color` in tutti i 16 cataloghi. Le parole generiche dell'originale non ereditano le traduzioni del selettore. Lo shim macro del testkit ora considera il contesto, come la macro reale; prova con catalogo italiano. Le nuove frasi seguono la regola del ramo: en/it/pl/zh-CN/zh-TW completi, altre lingue con voce e fallback inglese.
12. Didascalie costruite con le sole parti disponibili: nessuna virgola finale web, nessun ripiego fisso su blu sul telefono. Prove con un colore personalizzato.

## Riduzione dei diff rispetto alla base

Misurata con `git diff --numstat f8ff341ee 932128bc4 -- <file>` e `git diff --numstat f8ff341ee -- <file>` dopo le correzioni. Numeri: righe aggiunte / rimosse; non il diff incrementale dell'ultimo commit.

| File | Prima | Dopo |
| --- | ---: | ---: |
| `packages/ui-web/src/bot-avatar.tsx` | +22 / −264 | +8 / −5 |
| `packages/core/src/notification-avatar.ts` | +8 / −44 | +9 / −12 |
| `apps/mobile/components/logo-avatar.tsx` | +107 / −395 | +3 / −1 |
| `apps/mobile/components/bot-look-picker.tsx` | +95 / −116 | +3 / −1 |
| `apps/web/src/pages/shell/avatar-studio-popover.tsx` | +157 / −245 | +11 / −5 |
| `apps/web/src/pages/AccountSettingsOverlay.tsx` | +0 / −49 | +2 / −1 |
| `apps/mobile/app/(settings)/general.tsx` | +1 / −53 | +2 / −1 |

Totale: da 1.556 a 64 righe. Nessun file escluso dal ripristino richiesto. Il disegno nativo sta nel nuovo `koala-avatar.tsx`, il selettore nativo in `koala-appearance-picker.tsx`, l'editor web in `koala-appearance-editor.tsx`. La costante del fork `KOALA_ONLY_AVATARS` abilita il koala e nasconde la vecchia scelta globale senza cancellare le implementazioni originali.

## Prove di questo giro

Node 24.22.3, pnpm 12.18.0. Un comando pesante alla volta; controlli soltanto sui pacchetti toccati, concorrenza dei pacchetti 1 e `--maxWorkers=1`. Non rilanciati il controllo globale né la serie completa del repository.

### Tipi

```sh
corepack pnpm --filter @rakazo/contracts --filter @rakazo/core \
  --filter @rakazo/db --filter @rakazo/i18n --filter @rakazo/ui-web \
  --filter @rakazo/adapters --filter @rakazo/api --filter @rakazo/mobile \
  --filter @rakazo/web --filter @rakazo/testkit \
  -r --workspace-concurrency=1 run check
```

**Uscita 0, dieci pacchetti controllati**, compreso il TypeScript delle prove Playwright. Expo segnala il controllo dipendenze offline, senza errori. Dopo l'ultima modifica alla query del conteggio: `corepack pnpm --filter @rakazo/db run check`, ancora **uscita 0**.

### Prove mirate

```sh
corepack pnpm exec vitest run \
  packages/contracts/src/koala-appearance.test.ts \
  packages/core/src/koala-forms.test.ts \
  packages/core/src/koala-motion.test.ts \
  packages/core/src/bot-look.test.ts \
  packages/core/src/bot-attention.test.ts \
  packages/ui-web/src/bot-avatar.test.tsx \
  packages/ui-web/src/logo-avatar.test.tsx \
  packages/ui-web/src/group-avatar.test.tsx \
  packages/ui-web/src/notification-avatar.test.tsx \
  packages/ui-web/src/koala-appearance.test.tsx \
  packages/adapters/src/run-notifications.test.ts \
  packages/adapters/src/stuck-work.test.ts \
  packages/adapters/src/call-request.test.ts \
  packages/adapters/src/notification-identity.test.ts \
  packages/adapters/src/koala-delivery.test.ts \
  packages/db/src/bot-avatar-choice.test.ts \
  packages/i18n/src/koala-appearance.test.ts \
  apps/web/src/pages/AccountSettingsOverlay.test.tsx \
  apps/web/src/pages/shell/avatar-studio-popover.test.tsx \
  apps/web/src/pages/shell/create-bot-dialog.test.tsx \
  apps/web/src/lib/logo-avatar-render.test.tsx \
  apps/web/src/lib/italian-catalog.test.ts \
  apps/web/src/lib/i18n-catalog.test.ts \
  apps/web/src/type-scale.test.ts \
  apps/mobile/lib/account-screen.test.tsx \
  apps/mobile/lib/bot-avatar-render.test.tsx \
  apps/mobile/lib/avatar-life.test.tsx \
  apps/mobile/lib/avatar-clock.test.tsx \
  apps/mobile/lib/bot-settings-voice.test.tsx \
  apps/mobile/lib/group-avatar.test.tsx \
  apps/api/src/router.test.ts --maxWorkers=1
```

**31 file, 823 prove passate**, nessun fallimento. Dopo l'ultima modifica al conteggio, rilanciati `apps/api/src/router.test.ts` e `packages/db/src/bot-avatar-choice.test.ts` con `--maxWorkers=1`: **2 file, 448 prove passate**. Sono un sottoinsieme delle 823, non prove aggiuntive.

### PostgreSQL reale

Database nuovo e temporaneo, distinto dalla copia con dati reali:

```sh
DATABASE_URL=postgresql://koala_test@127.0.0.1:55439/koala_appearance_review \
  corepack pnpm --filter @rakazo/db exec prisma migrate deploy
VERIFY_DATABASE=1 \
  DATABASE_URL=postgresql://koala_test@127.0.0.1:55439/koala_appearance_review \
  corepack pnpm exec vitest run \
  packages/db/src/koala-creation.postgres.test.ts \
  packages/db/src/koala-appearance.postgres.test.ts --maxWorkers=1
```

**Tutte le migrazioni applicate**, inclusa `29990101000000_koala_appearance` per ultima. **2 file, 5 prove passate** nell'ultimo rilancio dopo la correzione della cancellazione concorrente. Coprono quaranta coppie, creazioni concorrenti, scelta salvata, agenti preesistenti, timestamp uguali, spazi distinti, foto, cancellazione definitiva e bilanciamento colori. Query di controllo: default di `bots.avatarSet` ancora `'organic'::text`.

### Lint

`BIOME_MAX_THREADS=1 corepack pnpm exec biome check <38 file TS/TSX modificati o nuovi>`: **uscita 0, nessun errore, un avviso preesistente** `lint/performance/useDomNodeTextContent` in `apps/web/e2e/group-chats.spec.ts:221`. Nessuna modifica automatica nell'ultimo controllo. `git diff --check`: nessun errore.

Log locali: `/tmp/koala-review-check.log`, `/tmp/koala-review-db-check-final.log`, `/tmp/koala-review-unit-final.log`, `/tmp/koala-review-retest-router.log`, `/tmp/koala-review-migrate.log`, `/tmp/koala-review-postgres-final.log`, `/tmp/koala-review-lint-final.log`.

### Prove rosse osservate e poi rilanciate

Le regressioni sono state scritte o ripristinate prima delle relative correzioni e osservate fallire. Nomi delle prove:

- `koala-creation.postgres.test.ts`: `counts permanently deleted agents when assigning the fifth pair`, `keeps automatic colors balanced across existing agents`, `uses one snapshot if a permanent deletion commits during creation`.
- `notification-identity.test.ts`: `renders a saved pair and invalidates the notification cache when only that pair changes`; inoltre `sends the organic avatar at the largest size within the app's limit`, `sends the shape avatar at the largest size within the app's limit`, `sends the dark shape avatar at the largest size within the app's limit`. Le ultime tre aspettavano dimensioni delle figure ritirate: adeguate alla compressione effettiva del koala.
- `koala-delivery.test.ts`: `carries the saved pair through a run notification lookup`, `carries the saved pair through a member notification lookup`, `returns the saved pair with incoming calls`. Quest'ultima era ancora rossa nel primo rilancio intermedio: corretto anche il select annidato mancante e verificata nella serie finale.
- `stuck-work.test.ts`: `ignores a young queue and a row the scan cannot classify`, estesa con il contratto del select.
- `avatar-studio-popover.test.tsx`: `keeps a reset photo removed when the appearance editor saves`, `keeps a photo when only the saved pair or koala color changes`, `cancels an explicit switch from a photo to the koala`, `keeps an uploaded photo in the draft until Save`, `does not append an empty color to a custom-color caption`.
- `bot-settings-voice.test.tsx`: `keeps a saved photo when changing the pair on the phone`, `does not label a custom nose color as blue`.
- `avatar-life.test.tsx`: `stays tappable for its reaction (the poke curves are tested in core)`.
- `packages/i18n/src/koala-appearance.test.ts`: `keeps shape translations in Koala contexts instead of changing generic words`.

Il primo tentativo PostgreSQL falliva anche su `creates forty distinct pairs even concurrently, and a saved pair wins after reload` perché il cluster temporaneo non ascoltava ancora sulla porta prevista. Corretto l'avvio sulla 55439 e rilanciate le prove. Nessuna di queste prove resta rossa negli ultimi comandi sopra. Durante la formattazione erano emersi tre `noExplicitAny` nel nuovo test delle proiezioni: sostituiti con tipi espliciti; lint rilanciato.

## Verifiche visuali e limiti

Le immagini seguenti appartengono al primo giro, non costituiscono una nuova verifica nel browser delle correzioni:

- [Aspetto, chiaro](koala-appearance-light.png)
- [Aspetto, scuro e grigio](koala-appearance-dark.png)
- [Schermo stretto](koala-appearance-narrow.png)
- [Quaranta agenti nell'ordine di assegnazione](koala-forty.png)

Nel primo giro le geometrie erano state confrontate integralmente con `koala-forme.json`, SHA-256 `29a9a1b7c86e381396177d5a7b38d4d27dd28c291f60786070f7c3d8f190ea0c`. I poligoni non sono cambiati. Rimane disponibile la fixture isolata `apps/web/e2e/koala-appearance.vite.ts` su porta 55832.

**Playwright non eseguito in questo giro:** la verifica di `chromium.executablePath()` con `existsSync` restituisce `installed: false` per Chromium 1248 in `/Users/matteolavoro/Library/Caches/ms-playwright/`. Non installato un browser. I sei file aggiornati sono controllati nei tipi ma il comportamento reale richiede ancora il loro lancio con browser installato.

Nessuna nuova verifica su simulatore o dispositivo iOS/Android: rendering, foto e tocco sono coperti dai test dei componenti e dalle curve del core. Le due prove note del Mac `packages/testkit/src/backup-scripts.test.ts` e `packages/testkit/src/compose-installer-smoke.test.ts` non sono state eseguite in questo giro; non sono dichiarate superate.

Nessun prodotto avviato sulle porte 5173, 3100 o 7091; nessun accesso a `~/.koala-manager/`, nessun dato reale. Il solo servizio avviato per queste correzioni è PostgreSQL temporaneo su 55439, fermato prima della consegna. Nessuna modifica a fornitori, accessi o menu laterale oltre ai punti richiesti. Nessun push, pubblicazione o rilascio.
