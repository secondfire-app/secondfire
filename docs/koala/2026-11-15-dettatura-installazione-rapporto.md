# Dettatura con il server dell'installazione

Ramo: `matteoeusebi/koala-audio-20261115`, base `f8ff341ee`.

## Modifiche

- `packages/adapters/src/openai-compatible-voice.ts`: convalida delle nuove variabili
  `KOALA_DEFAULT_TRANSCRIPTION_URL` e `KOALA_DEFAULT_TRANSCRIPTION_MODEL`, riusando le regole
  dell'adattatore Self-hosted. Il modello è facoltativo; un modello senza URL impedisce l'avvio.
- `apps/api/src/env.ts` e `packages/adapters/src/run-runtime.ts`: convalida all'avvio di API e
  worker. Senza URL non viene aggiunta alcuna configurazione di riserva.
- `apps/api/src/voice.ts`: un solo punto di riserva, in `transcribeVoice`. Il fornitore personale
  selezionato nelle impostazioni applicabili allo spazio mantiene la precedenza se può trascrivere, anche senza una
  voce per la sintesi. Se manca o serve solo per la sintesi, si usa il server dell'installazione.
  Un errore del fornitore personale non provoca il passaggio al server dell'installazione.
- `apps/api/src/app.ts`, `router.ts`, `routes/account.ts` e
  `packages/contracts/src/domain.ts`: lo stato autenticato della voce può includere
  `dictationTranscribe: true`. Non include l'URL dell'installazione e non cambia `configured`,
  `ready`, `transcribe`, `provider` o `voiceId`.
- Web: `Shell.tsx` usa la nuova disponibilità solo per il compositore; `dictation.ts` distingue
  la dettatura dalle chiamate nel corpo della richiesta.
- Telefono: `voice-call-entry.ts` e `composer-dictation.ts` consentono la dettatura tramite il
  server senza configurazione personale. La preferenza per il riconoscimento sul dispositivo
  continua a valere. `call-session.ts` contrassegna le richieste delle chiamate con
  `purpose: "call"`, che esclude la riserva. Le chiamate continuano a richiedere la voce personale.
- `user-error.ts` di web e telefono e tutti i 16 cataloghi Lingui: messaggio localizzato per
  l'indisponibilità del server. L'API risponde in italiano con HTTP 503 e codice
  `DEFAULT_TRANSCRIPTION_UNAVAILABLE`; nessun indirizzo interno o testo dell'errore remoto
  raggiunge la persona. I dettagli dell'errore sono registrati dall'API.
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

| Campo | Valore |
| --- | --- |
| `file` | Byte dell'audio e MIME originale; nome `speech.webm`, `speech.ogg`, `speech.wav`, `speech.mp3` o `speech.m4a` |
| `model` | Modello configurato; se omesso, `mlx-community/whisper-large-v3-turbo-asr-fp16` |
| `response_format` | `json` |
| `language` | Facoltativo, codice breve come `it`; il client web lo invia quando disponibile |

Risposta richiesta: HTTP 200, `Content-Type: application/json`, `{"text":"parole trascritte"}`.
L'adattatore esistente accetta anche una trascrizione `text/plain`. Il testo viene ripulito dagli
spazi iniziali e finali. Un URL base con un segmento di versione conserva quel percorso;
altrimenti viene aggiunto `/v1`. Il suffisso è sempre `/audio/transcriptions`.

Restano il limite audio di 8 MiB, il limite del corpo JSON HTTP, l'autenticazione e il contesto
della persona. L'adattatore interrompe la richiesta dopo 60 secondi. Non segue redirect.
L'esenzione dagli indirizzi privati riguarda esclusivamente la riserva dell'installazione;
gli indirizzi personali restano soggetti a `MCP_ALLOW_PRIVATE_ENDPOINT`.

## Prove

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
- `lint`: uscita 0, 37 avvisi e 21 note; nessun errore.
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

## Limiti della verifica

La prova usa audio inventato e un server finto: verifica il protocollo, non la qualità del
riconoscimento. Non sono stati provati un modello reale, il microfono fisico, un telefono reale
o un browser avviato con il prodotto. Le prove PostgreSQL richiedono il relativo ambiente di
verifica e non usano il database con dati reali.

Le prove HTTP esercitano route e adattatore reali con un autenticatore finto e una persona
inventata. La convalida dell'avvio è provata chiamando `loadEnv` e
`runRuntimeEnvFromProcess`: non sono stati avviati gli entrypoint API/worker con variabili
non valide. Dopo l'ultima suite il coordinatore ha chiesto di consegnare senza altri controlli.

La suite generale resta al coordinatore, come richiesto per limitare il carico del Mac.
`packages/testkit/src/backup-scripts.test.ts` e
`packages/testkit/src/compose-installer-smoke.test.ts` non fanno parte dei pacchetti modificati
e non sono stati eseguiti in questo incarico. Non vengono dichiarati riusciti.
