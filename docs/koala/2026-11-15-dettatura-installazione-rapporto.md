# Dettatura con il server dell'installazione

Ramo: `matteoeusebi/koala-audio-20261115`. Prima implementazione: `601691531`, su base
`f8ff341ee`. Primo giro di correzioni: `f12b4367e`. Questo rapporto comprende anche
il secondo giro di tre ritocchi sopra `f12b4367e`, senza riscrivere la storia del ramo.

## Modifiche

- `packages/adapters/src/openai-compatible-voice.ts`: convalida delle nuove variabili
  `KOALA_DEFAULT_TRANSCRIPTION_URL` e `KOALA_DEFAULT_TRANSCRIPTION_MODEL`, riusando le regole
  dell'adattatore Self-hosted. Il modello è facoltativo; un modello senza URL impedisce l'avvio.
- `apps/api/src/env.ts` e `packages/adapters/src/run-runtime.ts`: convalida all'avvio di API e
  worker. Senza URL non viene aggiunta alcuna configurazione di riserva.
- `apps/api/src/default-transcription.ts`: logica della riserva separata dal codice originale;
  `transcribeVoice` in `voice.ts` mantiene un solo aggancio di due righe e l’ordine originale. Il fornitore personale
  selezionato nelle impostazioni applicabili allo spazio mantiene la precedenza se può trascrivere, anche senza una
  voce per la sintesi. Se manca o serve solo per la sintesi, si usa il server dell'installazione.
  Un errore del fornitore personale non provoca il passaggio al server dell'installazione.
- `apps/api/src/app.ts`, `router.ts`, `routes/account.ts` e
  `packages/contracts/src/domain.ts`: lo stato autenticato della voce può includere
  `dictationTranscribe: true`. Non include l'URL dell'installazione e non cambia `configured`,
  `ready`, `transcribe`, `provider` o `voiceId`.
- Web: `Shell.tsx` usa la nuova disponibilità per il compositore e l’elenco delle scorciatoie;
  `dictation.ts` distingue
  la dettatura dalle chiamate nel corpo della richiesta. Il microfono e la scorciatoia funzionano
  anche con `PHONE_CALLS_ENABLED=false` quando la riserva dell’installazione è attiva.
  Il solo fornitore personale non rende visibile il microfono con chiamate spente. Il pulsante
  delle chiamate resta subordinato a quella variabile. Con `dictationTranscribe: true`,
  anche Chrome usa il server e non il riconoscimento vocale del browser; senza la riserva
  mantiene la scelta precedente.
- Telefono: `voice-call-entry.ts` e `composer-dictation.ts` consentono la dettatura tramite il
  server senza configurazione personale. La preferenza per il riconoscimento sul dispositivo
  continua a valere. `call-session.ts` contrassegna le richieste delle chiamate con
  `purpose: "call"`, che esclude la riserva. Le chiamate continuano a richiedere la voce personale.
- `user-error.ts` di web e telefono e tutti i 16 cataloghi Lingui: messaggi localizzati per
  indisponibilità e occupazione della riserva. L’API usa messaggi inglesi e i codici
  `DEFAULT_TRANSCRIPTION_UNAVAILABLE` (HTTP 503) e `DEFAULT_TRANSCRIPTION_BUSY` (HTTP 429).
  In italiano il secondo diventa «Sto ancora trascrivendo, riprova fra poco.». Nessun
  indirizzo interno o testo dell’errore remoto raggiunge la persona. I registri contengono
  solo nome dell’errore e stato HTTP, aggiunto all’errore dall’adattatore Self-hosted.
- La riserva ammette una richiesta in corso per persona, anche fra spazi diversi, e due
  complessive nel processo API. Il controllo precede l’invio al server; i posti si liberano
  dopo successo, errore e annullamento. I fornitori personali non usano questi posti.
  Un segnale abortito viene rilanciato senza conversione o registrazione come guasto;
  sulla route HTTP un annullamento chiude con stato 499.
- `.env.example` e `docs/voice-and-calls.md`: variabili, funzionamento e protocollo del server.

Sintesi vocale, scelta della voce, messaggi vocali ricevuti dalle integrazioni, fornitori di
modelli, accessi e tabelle non sono stati modificati. Non sono stati installati server di
trascrizione, avviati servizi sulle porte 5173/3100/7091, letti dati sotto `~/.koala-manager/`
o eseguiti push.

## Protocollo del server di trascrizione

Esempio di configurazione:

```dotenv
KOALA_DEFAULT_TRANSCRIPTION_URL=http://127.0.0.1:8989
KOALA_DEFAULT_TRANSCRIPTION_MODEL=whisper-1
```

La richiesta è `POST http://127.0.0.1:8989/v1/audio/transcriptions`, con
`Content-Type: multipart/form-data; boundary=...` e senza `Authorization`.

| Campo             | Valore                                                                                                        |
| ----------------- | ------------------------------------------------------------------------------------------------------------- |
| `file`            | Byte dell'audio e MIME originale; nome `speech.webm`, `speech.ogg`, `speech.wav`, `speech.mp3` o `speech.m4a` |
| `model`           | Modello configurato; se omesso, `mlx-community/whisper-large-v3-turbo-asr-fp16`                               |
| `response_format` | `json`                                                                                                        |
| `language`        | Facoltativo, codice breve come `it`; il client web lo invia quando disponibile                                |

Risposta richiesta: HTTP 200, `Content-Type: application/json`, `{"text":"parole trascritte"}`.
L'adattatore esistente accetta anche una trascrizione `text/plain`. Il testo viene ripulito dagli
spazi iniziali e finali. Un URL base con un segmento di versione conserva quel percorso;
altrimenti viene aggiunto `/v1`. Il suffisso è sempre `/audio/transcriptions`.

Restano il limite audio di 8 MiB, il limite del corpo JSON HTTP, l'autenticazione e il contesto
della persona. L'adattatore interrompe la richiesta dopo 60 secondi. Non segue redirect.
L'esenzione dagli indirizzi privati riguarda esclusivamente la riserva dell'installazione;
gli indirizzi personali restano soggetti a `MCP_ALLOW_PRIVATE_ENDPOINT`. I nomi di host
normalmente sono trattati come pubblici e possono passare dal proxy; le eccezioni locali
e `RAKAZO_OPENAI_COMPAT_PRIVATE_HOSTS` sono descritte in `docs/voice-and-calls.md`.
`RAKAZO_LOOPBACK_HOST` può riscrivere `127.0.0.1` prima della richiesta.

## Prove della prima implementazione (`601691531`)

I risultati di questa sezione sono storici e non sono presentati come nuove esecuzioni
del giro di correzioni.

Strumenti: Node `24.22.3`, pnpm `12.18.0`. Dipendenze recuperate dalla cache con
`corepack pnpm install --frozen-lockfile --offline`; nessun nuovo script approvato.

Le prove sono state scritte prima del codice:

- `apps/api/src/default-transcription.test.ts`: prima esecuzione con 31 fallimenti attesi e
  10 prove già riuscite. Esercita il vero adattatore contro un server HTTP finto su una porta
  assegnata dal sistema: richiesta multipart, precedenza personale, autorizzazione locale
  limitata alla riserva, comportamento senza variabili, sessione assente, audio vuoto o troppo
  grande, limite del corpo, chiamate escluse, stato del microfono, errore remoto, risposta
  malformata, redirect, server lento e server spento. È stata aggiunta anche la verifica dello
  stato attraverso la procedura RPC autenticata.
- Prove web e telefono prima delle modifiche: 8 fallimenti attesi e 258 prove riuscite,
  relativi a indicatore delle chiamate, disponibilità della dettatura e traduzione degli errori.

Prima verifica mirata dopo il codice:

```sh
corepack pnpm exec vitest run apps/api/src/default-transcription.test.ts apps/api/src/voice.test.ts apps/api/src/env.test.ts packages/adapters/src/openai-compatible-voice.test.ts packages/adapters/src/run-runtime.test.ts apps/mobile/lib/voice-call-entry.test.ts apps/mobile/lib/call-session.test.ts apps/mobile/lib/composer-dictation.test.tsx apps/mobile/lib/user-error.test.ts apps/web/src/lib/dictation.test.ts apps/web/src/lib/user-error.test.ts --maxWorkers=2
```

Esito: 11 file e 508 prove riuscite. Il primo controllo dei tipi ha poi rilevato due errori
nelle nuove prove web (`dictation.test.ts`, firma del mock; `user-error.test.ts`, tipo del
catalogo). Sono stati corretti e il comando completo è stato rilanciato.

```sh
corepack pnpm check --concurrency=2
pnpm lint
corepack pnpm exec vitest run apps/api/src packages/adapters/src packages/contracts/src apps/web/src apps/mobile/lib packages/i18n/src --maxWorkers=1
```

- `check`: uscita 0, 24 attività riuscite su 24; una nota di deprecazione nel sito pubblico.
- `lint`: uscita 0, 37 avvisi e 21 note nella prima esecuzione, precedente all’aggiunta
  di questo rapporto. Il commit consegnato conteneva invece un errore di formattazione
  nella tabella Markdown del rapporto; individuato e corretto nel giro seguente.
- Suite dei sei pacchetti modificati: uscita 0, **1.124 file riusciti e 86 saltati**;
  **19.635 prove riuscite e 669 saltate**, su 20.304 prove. Durata riportata: 713,79 secondi.
  Sono incluse le prove esistenti dei limiti tra chiamate in
  `packages/adapters/src/call-request.test.ts`. Due avvisi riguardano le mappe sorgente di Expo.

La prima esecuzione della suite dei pacchetti, con `--maxWorkers=2`, è stata interrotta
con uscita 130 dopo la richiesta del coordinatore di ridurre il carico a un solo processo.
Non aveva prodotto un risultato finale. È stata rilanciata con `--maxWorkers=1`.

Registri locali delle esecuzioni: `/tmp/koala-audio-red.log`,
`/tmp/koala-audio-ui-red.log`, `/tmp/koala-audio-green.log`,
`/tmp/koala-audio-check.log`, `/tmp/koala-audio-lint.log` e
`/tmp/koala-audio-packages-one-worker.log`.

## Prove del primo giro di correzioni (`f12b4367e`)

Una sola verifica pesante alla volta; controlli dei tipi limitati ai cinque pacchetti
modificati e prove con un solo worker.

```sh
corepack pnpm exec biome check --max-diagnostics=200 --diagnostic-level=error
```

Prima delle correzioni: uscita 1, un errore, `format` nella tabella di
`docs/koala/2026-11-15-dettatura-installazione-rapporto.md`. Nessun errore di codice
rilevato da questo comando; la tabella è stata formattata con Biome.

Le nuove prove sono state scritte prima del codice:

```sh
corepack pnpm exec vitest run apps/api/src/default-transcription.test.ts apps/web/src/pages/shell/composer.test.tsx apps/web/src/lib/dictation.test.ts apps/web/src/lib/user-error.test.ts apps/mobile/lib/user-error.test.ts --maxWorkers=1
```

Prima esecuzione: uscita 1, **17 prove fallite e 295 riuscite in 5 file**. Le prove rosse
riguardavano `default-transcription.test.ts` (limiti per persona e installazione, registri,
annullamenti e messaggio inglese), `composer.test.tsx` (pulsante e scorciatoia con chiamate
spente), `dictation.test.ts` (Chrome sul server) e i due `user-error.test.ts` (traduzione
italiana e inglese del limite). Il server HTTP finto esercita il vero adattatore su una
porta assegnata dal sistema; le richieste sospese consentono di verificare occupazione,
rilascio dei posti e indipendenza dai fornitori personali.

Nomi delle prove inizialmente fallite:

- API: `limits concurrent fallback requests per person and releases cancellations`,
  `limits concurrent fallback requests per installation and releases cancellations`,
  `logs only the error kind and HTTP status`,
  `rethrows a client cancellation without logging a server failure`,
  `does not report cancelled HTTP requests as installation failures`,
  `hides installation details on error/invalid/offline/redirect/stall` (cinque casi).
- Web: `dictates with calls disabled through the button`,
  `dictates with calls disabled through the shortcut`,
  `keeps Chrome audio on the installation server only when enabled (true)`.
- Web e telefono: `translates the shared transcription limit in it` e
  `translates the shared transcription limit in en` (quattro casi complessivi).

```sh
corepack pnpm intl:extract
```

Uscita 0. I blocchi pertinenti sono stati generati dal comando Lingui e mantenuti nella
posizione canonica; le modifiche estranee prodotte dall’estrazione sono state escluse.
La nuova traduzione è presente in tutte le 16 lingue. Anche la voce già esistente per
l’indisponibilità è stata ricollocata dal risultato generato, invece di restare in fondo.
Gli avvisi sulle traduzioni mancanti di altre voci preesistenti non sono stati corretti.

Il primo passaggio Biome ha rilevato `useIterableCallbackReturn` su due callback `forEach`
nella nuova prova API: sostituite con cicli `for...of` prima di rilanciare le prove.

```sh
corepack pnpm exec vitest run apps/api/src/default-transcription.test.ts apps/api/src/voice.test.ts packages/adapters/src/openai-compatible-voice.test.ts apps/web/src/pages/shell/composer.test.tsx apps/web/src/pages/shell/chat-header.test.tsx apps/web/src/lib/dictation.test.ts apps/web/src/components/composer/HoldToTalk.test.tsx apps/web/src/lib/user-error.test.ts apps/mobile/lib/user-error.test.ts --maxWorkers=1
```

Dopo le correzioni: uscita 0, **9 file e 435 prove riuscite**, durata 20,92 secondi.
Comprende la prova che il pulsante delle chiamate resta nascosto con chiamate disattivate,
la scelta precedente di Chrome senza riserva e le regressioni di accesso, precedenza,
indirizzi privati e dimensioni audio già presenti.
Lo stesso comando è stato rilanciato dopo le correzioni dei tipi descritte sotto:
uscita 0, **9 file e 435 prove riuscite**, durata 16,38 secondi.

```sh
corepack pnpm check --concurrency=1 --only --filter=@rakazo/api --filter=@rakazo/adapters --filter=@rakazo/web --filter=@rakazo/mobile --filter=@rakazo/i18n
```

Prima esecuzione: uscita 1, quattro pacchetti riusciti e API fallito con due errori:
`TS2322` in `default-transcription.test.ts` (risposta Hono sincrona o promessa) e
`TS2769` in `voice.ts` (499 escluso dai tipi dello stato Hono). Corretti usando
`Promise.resolve` nella prova e una `Response` standard per l’annullamento HTTP.
Rilancio dello stesso comando: uscita 0, **5 attività riuscite su 5**, quattro dalla cache
dell’esecuzione appena conclusa; API ricontrollata dopo le due correzioni.

```sh
corepack pnpm lint
```

Uscita 0, **nessun errore, 37 avvisi e 21 note**, su 4.429 file. Il controllo comprende
questo rapporto; l’errore di formattazione rilevato nel commit precedente è risolto.
`git diff --check` è riuscito. Un controllo dei 16 cataloghi conferma entrambe le voci
pertinenti presenti una sola volta, con traduzioni non vuote.

Registri del giro: `/tmp/koala-audio-review-lint-red.log`,
`/tmp/koala-audio-review-red.log`, `/tmp/koala-audio-review-extract.log`,
`/tmp/koala-audio-review-green.log`, `/tmp/koala-audio-review-check.log` e
`/tmp/koala-audio-review-check-final.log`, `/tmp/koala-audio-review-green-final.log`,
`/tmp/koala-audio-review-lint.log` e `/tmp/koala-audio-review-lint-final.log`.

## Secondo giro di correzioni sopra `f12b4367e`

Modifiche limitate ai tre punti della seconda rilettura:

- `apps/web/src/pages/shell/composer.tsx`: disponibilità del tieni-premuto subordinata a
  `phoneCallsEnabled || dictationServerOnly === true`. Senza riserva e con chiamate spente,
  un fornitore personale capace di trascrivere non mostra più il microfono.
- `apps/web/src/pages/Shell.tsx`: l’elenco delle scorciatoie usa la stessa condizione,
  leggendo `voiceStatus.dictationTranscribe === true` come il valore passato al compositore
  in `dictationServerOnly`. La voce Ctrl+D compare anche con la sola riserva attiva.
- `apps/api/src/default-transcription.ts`: riuso di `voiceContext` importato da `voice.js`,
  eliminando la copia locale del contesto.

La prova di regressione è stata scritta prima della correzione:

```sh
corepack pnpm exec vitest run apps/web/src/pages/shell/composer.test.tsx --maxWorkers=1
```

Prima esecuzione: uscita 1, **1 prova fallita e 136 riuscite**. La prova fallita si chiama
`keeps dictation hidden for a personal provider when calls and installation dictation are off`:
con `dictationTranscribe=true`, `dictationServerOnly=false` e `phoneCallsEnabled=false`
il pulsante risultava visibile. La prova verifica anche che Ctrl+D non avvii la registrazione.

```sh
corepack pnpm exec vitest run apps/web/src/pages/shell/composer.test.tsx apps/web/src/pages/shell/shell-shortcuts.test.ts apps/api/src/default-transcription.test.ts apps/api/src/voice.test.ts --maxWorkers=1
```

Dopo i tre ritocchi: uscita 0, **4 file e 273 prove riuscite**, durata 8,87 secondi.
Sono comprese le prove già presenti del microfono e di Ctrl+D con riserva attiva e chiamate
spente, insieme alle prove API sul server finto dopo il riuso del contesto.

```sh
corepack pnpm check --concurrency=1 --only --filter=@rakazo/api --filter=@rakazo/web
```

Uscita 0, **2 attività riuscite su 2**, entrambe eseguite senza cache.

```sh
corepack pnpm exec biome check apps/api apps/web docs/koala/2026-11-15-dettatura-installazione-rapporto.md
```

Uscita 0, **nessun errore, 10 avvisi e 10 note**, su 1.112 file. Controllo limitato ai
due pacchetti toccati e al rapporto aggiornato. Anche `git diff --check` è riuscito.

Registri: `/tmp/koala-audio-review2-red.log`, `/tmp/koala-audio-review2-green.log` e
`/tmp/koala-audio-review2-check.log`, `/tmp/koala-audio-review2-lint.log` e
`/tmp/koala-audio-review2-lint-final.log`.

## Limiti della verifica

La prova usa audio inventato e un server finto: verifica il protocollo, non la qualità del
riconoscimento. Non sono stati provati un modello reale, il microfono fisico, un telefono reale
o un browser avviato con il prodotto. Le prove PostgreSQL richiedono il relativo ambiente di
verifica e non usano il database con dati reali.

Le prove HTTP esercitano route e adattatore reali con un autenticatore finto e una persona
inventata. La convalida dell'avvio è provata chiamando `loadEnv` e
`runRuntimeEnvFromProcess`: non sono stati avviati gli entrypoint API/worker con variabili
non valide. Il primo giro di correzioni ha ripetuto le 435 prove mirate; il secondo giro
ne ha eseguite 273 nei soli pacchetti API e web. Non è stata ripetuta l’intera suite dei
pacchetti della prima implementazione. L’allineamento della condizione nell’elenco delle
scorciatoie è stato verificato sul codice, senza una nuova prova di rendering di `Shell.tsx`.
I contatori sono in memoria nel processo API dell’installazione: più repliche API
richiederebbero un limite condiviso.

La suite generale resta al coordinatore, come richiesto per limitare il carico del Mac.
`packages/testkit/src/backup-scripts.test.ts` e
`packages/testkit/src/compose-installer-smoke.test.ts` non fanno parte dei pacchetti modificati
e non sono stati eseguiti in questo incarico. Non vengono dichiarati riusciti.
