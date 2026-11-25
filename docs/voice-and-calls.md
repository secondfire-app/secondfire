# Voice and calls

Talk to your bots instead of typing, have them read replies aloud, or call them.

## Set up a voice provider

Your server may supply a default voice connection. To use your own, open **Settings → Voice**,
pick a **Provider** and add its **API key**:

- **ElevenLabs**, **OpenAI**, **Fish Audio** and **xAI** can speak and transcribe. If xAI is
  connected in **Models**, with a SuperGrok or X Premium sign-in or a key, leave the **API key**
  empty to use that connection.
- **OpenRouter** speaks and transcribes with models from many providers. If OpenRouter is
  connected in **Models**, leave the **API key** empty to use that connection. **Speech model**
  suggests the models OpenRouter lists, and each model has its own voices. A model that returns
  only raw audio is converted to WAV, so it still plays. Speech is billed on your OpenRouter
  account; Rakazo does not track that spend.
- **Cartesia** speaks only.
- **Self-hosted** uses your own OpenAI-compatible speech server, such as Kokoro or Whisper. Enter its
  **Server URL**. If another server transcribes, enter it as **Transcription server URL**, with its own
  **Transcription API key** if it needs one.
- **macOS** uses the voices installed on the Mac running your server, with no key. It appears only
  when the server runs on a Mac.

Then choose a **Voice**, and use **Hear a sample** to check it. **Speech model** and
**Transcription model** let you pick the provider's models.

Voice settings apply to every [space](./spaces.md). A space can customize them in its settings.

## Talk instead of typing

Chi gestisce l'installazione può impostare `KOALA_DEFAULT_TRANSCRIPTION_URL` (URL base HTTP/S) e
`KOALA_DEFAULT_TRANSCRIPTION_MODEL` (facoltativa) nell'ambiente di API e worker, poi riavviarli.
La dettatura nella casella di scrittura diventa disponibile senza configurare la voce per ogni
persona. Il fornitore personale selezionato ha la precedenza se trascrive; senza questa variabile
il comportamento resta invariato. Lettura delle risposte, chiamate e messaggi vocali ricevuti
dalle integrazioni mantengono il fornitore personale.

Esempio: `KOALA_DEFAULT_TRANSCRIPTION_URL=http://127.0.0.1:8989` e
`KOALA_DEFAULT_TRANSCRIPTION_MODEL=whisper-1`. L'indirizzo può essere locale anche con
`MCP_ALLOW_PRIVATE_ENDPOINT=false`: questa eccezione vale solo per il server scelto da chi
gestisce l'installazione, mai per gli indirizzi salvati dalle persone. URL e modello non validi
impediscono l'avvio; il modello senza URL è un errore. URL vuoto disattiva la riserva.
Credenziali nell'URL, query, frammenti, indirizzi metadata e link-local non sono ammessi.

Un indirizzo con nome di host, anziché un IP, normalmente segue il percorso degli indirizzi
pubblici e può passare dal proxy HTTP(S). Fanno eccezione i nomi locali riconosciuti
(`localhost`, `host.docker.internal`) e quelli elencati in `RAKAZO_OPENAI_COMPAT_PRIVATE_HOSTS`.
Inoltre `RAKAZO_LOOPBACK_HOST`, se impostata, riscrive `127.0.0.1` e gli altri indirizzi di
loopback prima della richiesta: il server raggiunto e il percorso diretto o tramite proxy
dipendono quindi anche da questa variabile.

Il server deve accettare `POST /v1/audio/transcriptions` con `multipart/form-data`:
`file` contiene l'audio (nome `speech.webm`, `speech.ogg`, `speech.wav`, `speech.mp3` o
`speech.m4a` secondo il formato), `model` il modello configurato, `response_format=json` e
`language` il codice della lingua, se disponibile. Non viene inviata una chiave API.
Se l'URL include già un segmento di versione, quel percorso viene conservato; altrimenti viene
aggiunto `/v1`, quindi `/audio/transcriptions`. Risposta attesa: HTTP 200,
`Content-Type: application/json`, corpo `{"text":"parole trascritte"}`; è accettato anche
`text/plain`. Il modello predefinito è `mlx-community/whisper-large-v3-turbo-asr-fp16`.
Il server deve supportare i formati registrati dai dispositivi, tra cui WebM e M4A.

Restano necessari una sessione valida e il rispetto dei limiti audio esistenti. La riserva
accetta una sola trascrizione in corso per persona, anche fra spazi diversi, e due complessive
nel processo API dell'installazione. Oltre questi limiti risponde HTTP 429 con codice
`DEFAULT_TRANSCRIPTION_BUSY`: il client mostra «Sto ancora trascrivendo, riprova fra poco».
I posti vengono liberati anche dopo errori e annullamenti; i fornitori personali non consumano
questi posti. I contatori sono in memoria: più repliche API richiederebbero un limite condiviso.

Ogni richiesta al server scade dopo 60 secondi. Gli errori dell'API hanno testo inglese e codice
stabile; web e telefono li traducono nella lingua della persona, senza indirizzi interni.
I registri contengono solo il nome dell'errore e lo stato HTTP, quando disponibile.
Gli annullamenti del client non sono guasti del server. Questo codice non installa né avvia
il server di trascrizione. Sul web, quando la dettatura dell'installazione è attiva, l'audio
passa dall'API senza usare il riconoscimento vocale del browser; il microfono è disponibile
anche se le chiamate sono disattivate.

On web and desktop, hold the microphone in the composer and speak; release to send. Slide up to
lock recording so you don't have to keep holding.

On mobile, tap the microphone to dictate into the message box. Tap **Stop dictating** to finish,
then review or send the text.

## Hear replies

- To hear one reply, choose **Speak this reply** on the message.
- To hear every reply from a bot, open its settings, expand **Advanced**, and turn on
  **Read replies aloud**. The **Voice** next to it overrides your default voice for that bot.

## Call a bot

On web and desktop, choose **Call** at the top of the chat. On mobile, open a one-to-one bot chat
and tap the waveform **Call** button beside the empty message box. **Send** appears there instead
when there's something to send. During a call you can
**Mute**, open the **Transcript**, minimize the call and keep using the app, or **Hang up**. The
transcript stays in the chat afterwards.

To switch languages during a call, turn on **Detect call language automatically** in
**Settings → Voice**. This setting applies to new calls on this device. It uses the configured
transcription provider instead of the device or browser recognizer and asks before sharing audio.
Supported languages and any charges depend on the provider.

Bots can call you too: ask "call me at 5 to go over the day", or a bot may call when you've missed
the same reminder several times. You'll see that the bot is calling you; answer or **Decline**. A
missed call shows **Call back** in the chat.

## On mobile

Choose **Device voice** in a bot's settings to have the phone read its replies. Automatic call
language still uses the configured provider to transcribe your microphone audio.

During calls, the microphone stays closed while the bot speaks and reopens after a short pause to
avoid picking up the reply from the speaker. When the app is in English, on-device speech
recognition follows the phone's preferred language. To use Portuguese recognition on a phone
set to English, choose **Português (Brasil)** in **Settings → General → Language**.

On Android, a call keeps going with the screen off.

## Join a meeting

Open **Meetings** in a bot chat to send the bot to Zoom, Google Meet, or a Microsoft Teams work meeting and get a speaker-labeled transcript. See [Meetings](./meetings.md) to join a call, find the transcript, and ask about it.
