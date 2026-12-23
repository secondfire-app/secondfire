# Try Secondfire

When the operator has installed the candidate, open the trial URL from the operator's local deployment configuration, for example `https://secondfire.example.test`. Use only invented data. In this walkthrough the company is **Studio Acero**, the owner is **Nora**, the member is **Ada**, the guest is **Ivo** and the accountant is **Elena**. To change person, use a private window or a separate browser profile.

Quoted labels are the Italian text on screen when the preset locale is Italian. Do not invent replacements for them.

## 01 · First sign-in

On an empty database the operator creates the first account with the upstream command `node dist/cli/bootstrap-owner.js` in the API container, passing `OWNER_EMAIL` and `OWNER_PASSWORD` in private. The password must be at least 16 characters. Use the container's application login. Do not put passwords in the repository and do not open sign-up. [Install and the full command](CUTOVER.md)

1. On **Accedi a Secondfire**, fill **Email** and **Password** and press **Accedi**.
2. Enter the personal space. The first sign-in prepares the bot **Chief** in the space **Personal**. Before a model is granted, a provider error can appear.
3. Check that an anonymous visit shows the sign-in form. With mail off and sign-up closed, the server does not create public accounts and does not send recovery links.

## 02 · Company and spaces

1. Open the profile menu at the bottom, enter the row with the current organization name and choose **Nuova organizzazione**.
2. In **Crea organizzazione**, write `Studio Acero` in **Nome** and press **Crea**. You should enter the organization you just created.
3. In the sidebar open **Crea** (the **+**), then **Nuovo spazio privato**. Create **Interno Acero** and **Area ospiti** with **Crea spazio**.
4. Switch spaces from the sidebar. A message, a bot or a source from **Interno Acero** must not appear in **Area ospiti**.

## 03 · Member, guest and accountant without mail

Have the operator create Ada, Ivo and Elena with the same command, one address each. The command initializes their personal space and verifies the account locally. Give each person their password separately. The account must already exist before an invite can be used. [Upstream accounts](../self-host-accounts.md#set-up-a-team)

1. In the profile open **Impostazioni**, then **Organizzazione**. Open **Membri**, write Ada's email and press **Invita**. With mail off, the link is copied at once. To copy it again, open **Azioni per ada@example.test** and choose **Copia link di invito**.
2. In Ada's window open the link, sign in with the same email and press **Unisciti**. The owner must see Ada in **Membri**. The ordinary role is **Membro**. Every account the command initializes is named **Account**. To recognize it, sign in as Ada, open **Impostazioni**, then **Generale**. In **Account** press **Modifica**, write `Ada` in **Nome** and press **Salva**. As the owner, hover the **Interno Acero** row, open **Impostazioni per Interno Acero**, choose **Invita** and select Ada.
3. In the **Area ospiti** settings choose **Invita**, then **Copia link di invito**. Have Ivo open the link and press **Unisciti**. Ivo must see **Area ospiti** and his own spaces, without entering **Interno Acero** or becoming a company member. A space link works once and expires after seven days.
4. Leave Elena out of the company and the spaces. The accountant receives only the practice invite in step 09. That is access to the conversation, not a company role.

## 04 · Bot and company model

1. In **Interno Acero**, from the **+** choose **Nuovo bot**. Write the **Nome** and press **Crea** for each of the two bots, **Cedro** and **Olmo**. The bot is the agent that replies in chat. You can rename it from its panel.
2. From the profile open **Impostazioni → Modelli → Accessi aziendali**. Open **Nuova concessione**. Choose **Modello** `cedro`, **Persona** `Ada` and **Agente** `Cedro`. Press **Concedi modello**. Two rows must appear, one for the person and one for the agent. To try it as the owner too, repeat for Nora.
3. In Ada's session open Cedro and choose the model from the composer or the bot panel. Write `Rispondi con una frase di prova.` and send. The fake Cedro always returns **Risposta di prova di Cedro.** The content does not measure understanding, reasoning or tool use.
4. Open Olmo and try the same model. Without a grant to the agent the turn must be refused, without calling the model. Chat shows **Il provider del modello ha restituito un errore.** In **Gestisci revoche** you can remove the grant and try Cedro again.

## 05 · Chat, groups and privacy

1. Open Cedro and send a second message. Open a message menu and try a quoted reply. You must see the reference to the chosen message in the composer.
2. From the **+** choose **Nuova chat di gruppo**. Fill **Nome**, select at least two bots and press **Crea gruppo**. The group must appear in the space. To ask for a reply, mention a granted bot. Automatic replies chosen by a model judge are off.
3. For the upstream private-chat feature, press the bot name at the top, open **Impostazioni** and find **Conversazioni**. Choose **Privata per membro** and confirm with **Rendi privata**. When the bot is private, open it as Nora and as Ada and write two different texts. Each person must find her own text and her own draft. Files, memory and routines of the private chat must not appear in the other person's chat. The private computer and messaging apps stay off.

## 06 · Routines, files and pages

1. Click the bot name at the top. In **Routine** open **Nuova routine**. Enter **Nome** and **Istruzione**, then **Aggiungi trigger**. Choose **Secondo una pianificazione**, then **Ogni giorno**. Set a trial time and press **Salva**. Use **Esegui ora**. The run must appear in the history and the fake reply in the expected chat. If the card **Su cosa vuoi che inizi?** appears, you can close it. Text on that card can arrive in English from the trial model. Routines that watch external sources cannot work with this configuration.
2. In the composer press **Allega file** and choose an invented text file, for example `campione-acero.txt`, and send it. Check that the file opens from the chat and remains after reload. From the profile open **Artefatti** and check that the file is in the correct space.
3. Check pages and artifacts from the space that contains them. A file or a page from another space must stay out of view. The fake model does not create a page and does not run actions that build artifacts.

## 07 · Levels and approvals

1. Open **Impostazioni → Approvazioni → Documenti e invii**. In **Livelli dei documenti**, choose **Riservato** for `campione-acero.txt`. Check that the Reserved-level block stays on.
2. Return to the chat and try to send the reserved document. The send to the model must be refused. The file must stay readable to the people who are allowed to read it.
3. If **Richiedi invio** appears, try an invented destination outside the install's allowed list. The server must refuse it. With egress closed, the trial cannot prove delivery to an external service.

## 08 · Projects and teams

1. From the profile open **Progetti**, then **Nuovo progetto**. In **Nome** write `Bilancio Acero` and press **Crea progetto**. The project must be selectable in **Progetto**.
2. Choose **Aggiungi una fonte di testo**. In **Titolo** write `Calendario Acero`, in **Testo** write `Il fascicolo di prova scade venerdì.`, select **Privato** and press **Aggiungi fonte**. Under **Fonti** open the title and check that the text appears.
3. Open **Squadre**, then **Nuova squadra**. In **Nome** write `Conti Acero`, choose **Cedro** as **Coordinatore**, select **Olmo** in **Agenti della squadra** and press **Crea squadra**. Expand **Conti Acero**. Cedro must be **Coordinatore**. With **Assegna un ruolo**, choose Olmo, write `Controllo` and press **Salva ruolo**.

## 09 · Practice with the accountant, and refusal for the guest

1. In **Pratiche** open **Nuova conversazione**. Enter a **Nome** such as `Chiusura Acero`, choose **Pratica** in **Tipo di chat** and select **Bilancio Acero** in **Progetto**. Press **Apri chat**. The name must appear in **Conversazione**.
2. In **Messaggio** write invented text and press **Invia messaggio**. With **Aggiungi una fonte di testo** try a **Privato** source, then a **Riservato** source. The allowed private source must appear. The reserved source must be rejected for the chat with the accountant.
3. Open **Inviti alla pratica**. In **Email dell'ospite** enter Elena and press **Prepara invito**. Press **Copia link di invito** and give the link to Elena.
4. In a private window, sign in as Elena, open the link and press **Accetta invito alla pratica**. She must see **Chiusura Acero**, the messages and the sources shared in that practice. She must not see **Interno Acero**, the other practices, the teams or the internal memory. In Nora's session the invite must show **Accettato**.
5. As Ivo, who was not invited, open the same link. **Invito non disponibile.** must appear. The messages and sources of **Chiusura Acero** stay out of view.
6. Select **Modello per la pratica** only if you need an agent reply. The model requires a grant and must respect the levels. **Chiedi all'agente** with the fake model checks the request path. It does not measure reply quality.

## 10 · Memory

1. In **Area ospiti**, have the operator prepare a test bot with a base memory note containing invented text. As Nora, open the bot's **Impostazioni** and check that the note is readable.
2. With the application database login, call `memory/list` for the same bot in **Area ospiti** using its `botId`. Nora must receive the base note. Ivo must receive an empty list because PostgreSQL hides base notes from guests. To check private memory, call `memory/list` as Ivo with `scope: "member"` and the ID of a private bot in that space. The API must return an empty list.
3. Check that the Secondfire **Memoria** entry is absent from the workspace menu for both users. As Nora, open `/ext/koala-memoria/` on the trial server and check that the panel is unavailable. Test sheets, search, protected writing and Arkbrain when those features are enabled.

## 11 · Appearance, Guide and News

1. Open **Impostazioni → Generale → Aspetto**. Choose **Scuro**, reload the page and check that the theme stays. Return to **Chiaro** or **Sistema**.
2. Check that the theme also changes on the phone for the same account. Verify a change made from the phone on the web.
3. Open **Guida**, use **Cerca nella Guida** and open a chapter. A word with no matches must show **Nessun capitolo trovato.**
4. With a published test entry, open **Novità**, then **Leggi la novità**. With no published entries, check that **Novità** disappears and **Guida** remains. The saved URL `/app/x/koala-news` should still show **Nessuna novità pubblicata.**

## 12 · Workshop

1. With Johnny enabled by the operator, press **Officina**. Press **Nuovo tavolo**, write `Prova Acero` in **Nome del tavolo** and press **Crea tavolo**, leaving **Solo Johnny**. Press **Ho capito**, describe the refusal of the reserved document in **Messaggio al tavolo** and press **Invia**.
2. The message must appear in the conversation. Johnny's reply needs a reviewer account and the bridge. The fake model alone does not stand in for the reviewer. In the together scenario, with a fake reviewer, the request opens, is taken up and returns to the chat. The flow does not grant access or models by itself.

## 13 · Upstream settings and access

1. In the account menu open **Impostazioni**, then **Generale**. In **Preferenze** check **Lingua** and **Fuso orario**. The time zone must match the one shown in **Quando eseguire** on the routine.
2. In **Utilizzo** check the turns after the Cedro trial. With the fake model you can check the usage rows when they are available, without measuring real spend.
3. In **Approvazioni** check the rules of your account. **Cassaforte** stores access data the bots might use. Leave external access empty in this trial. The Secondfire path for handing a document on is **Livelli e approvazioni**.
4. From the profile menu open **Artefatti** and **Pagine condivise con te**. Artifacts belong to the selected space. The shares page lists what was shared with you and can be empty. In **Impostazioni → Generale → Dati**, **Esporta** starts the export of your account. Use only the invented profile.
5. The upstream rows **Modelli** and **Voce** are still in the menu. In the preset the live catalog, voice vendors and external models are off by configuration. The bot computer shows **I computer sono disattivati su questo server.** To see which services can be turned back on, read the [preset](PRESET.md).

## 14 · Labs, integrations and personal subscriptions

1. Open **Impostazioni → Labs**. Try **Bacheca** for the board and **Messaggi brevi** for short replies. Those are two upstream features.
2. Open **Connetti app** from the bar. With egress closed you can look at the available connections without adding real credentials. With an authorized fake service, try an action with invented data and check that it reaches only the expected service.
3. With a personal trial connection the operator configured, send invented text as Ada. As Nora, turn off **Abbonamenti e chiavi personali** in **Modelli aziendali** and try again in the same space and in a second space of the same company. The turn with the personal model must stop. Repeat with Cedro to check the company grant. Turn the switch back on and try the personal model again.
4. In a separate trial chat, classify an attachment as **Riservato**. Try again with the personal connection and with a fake MCP tool. Check that the attachment stays readable by people who are allowed to read it, and that the model and the tool do not receive the content.
5. Try voice with invented data, first in a thread with no Reserved attachments and then in the thread from point 4.
   - **With the preset and no vendor.** Open a chat with a bot. Check that the empty composer shows the microphone and that on web and desktop the handset opens **Voce**. In the menu of a bot reply choose **Leggi ad alta voce**, listen in the app language and press the square to stop. After you classify the attachment as Reserved, try it in the thread that is already open. If the browser has a local voice, it must use that voice. If it has only online voices and the command is still visible, «In questa chat serve una voce disponibile sul dispositivo» must appear. After you reload the thread, the command disappears. The automatic test simulates the online-voices-only case, including on a Mac where local voices exist. Automatic bot reading needs a server voice.
   - **Local dictation.** Try the microphone in a Reserved thread. With a language available on the device, the dictated text appears. If the device does not support local recognition for that language, or the desktop app is too old, the microphone stays off and a warning appears.
     - **Chrome.** Use a version with local recognition. If Chrome says you can download the language, run the code below in the trial tab's console. Then click an empty part of the page. The click starts the download. Wait until the console shows `true`, then open the microphone again. [Install Chrome language packs](https://developer.mozilla.org/en-US/docs/Web/API/SpeechRecognition/install_static)

       ```js
       document.addEventListener("click", () => {
         SpeechRecognition.install({ langs: ["it-IT"] }).then(console.log, console.error);
       }, { once: true, capture: true });
       ```

     - **iPhone.** A new native build with the `expo-speech-recognition` patch is required. Deny the speech or microphone permission and check that the warning points at the device settings.
     - **Android.** Android 13 or later is required, and the language must be downloaded.
     - **Unknown level.** Open the thread in Chrome and block the `threads/get` request from the Network panel before you press the microphone. Check that no audio or transcription request reaches the voice service.
     - **Level change.** Secondfire checks the level when you open the microphone. If the thread becomes Reserved while you are dictating or talking to a bot, the recognition service can keep receiving audio until the microphone closes. Close and reopen the microphone to use only the device.
   - **Operator setup.** On an isolated install set `MCP_ALLOW_PRIVATE_ENDPOINT=true` so the local fake voice vendor is allowed, and `VOICE_SUMMARY_MIN_CHARS=100` so the summary starts above 100 speakable characters. Use `AGENT_RUNTIME=pi` and configure a personal trial connection or a fake install model for the agent, as the [auxiliary-job limits](CUTOVER.md#known-limits) describe. With `AGENT_RUNTIME=scripted` the summary is off. From **Voce**, configure the fake OpenAI-compatible service, with synthesis and transcription on, choose a voice and grant the use you need. Inside the containers the fake service must be reachable from the API, even with the preset networks isolated. Leave telephony off.
   - **Thread with no Reserved attachments.** Have it read a short reply and one above the threshold. Check that the voice service receives the reply and the summary, respectively. On the web, with an empty composer and no attachments or skills selected, dictate a sentence and check that it appears in chat as a message already sent. On the phone, dictate a sentence and check that it appears in the composer. On desktop Chrome, dictation tries the browser recognizer first. To try server transcription, use a browser without Web Speech that can use the microphone, or have the operator run this command in the trial Chrome tab's console before pressing the microphone. Reloading the page restores the browser recognizer. In the phone app, to try the vendor, turn off the device voice in **Voce**.

     ```js
     for (const name of ["SpeechRecognition", "webkitSpeechRecognition"]) {
       Object.defineProperty(window, name, { value: undefined, configurable: true });
     }
     ```

   - **Thread with a Reserved attachment and a connected vendor.** Use a trial reply that is already in the thread. Reading through the server must be refused. Dictation must look only for a local recognizer, even when the vendor can transcribe. Check the voice-service logs and the fake-model logs. In **Voce**, the preview still works with a server sample sentence.
   - **Handset in the Reserved thread.** Try a bot call on the phone with the device voice. In Chrome and the desktop app, connect the fake voice from the setup first. Also try answering a ring with that voice. With the local recognizer available, say a trial sentence and check that it appears in the call text. Server synthesis can be refused, including the greeting. Repeat without the local recognizer. The microphone must stay muted and show the same warning as the composer, even if the greeting fails. With the call open and the microphone muted, change the attachment level to Reserved and turn the microphone back on. The constraint must apply when it reopens. Check that no transcription request goes to the vendor.
   - **Pilot off.** Run the same check with a build that has no pilot. Without a ready voice on the server, the browser does not offer **Leggi ad alta voce**. The upstream switch `PHONE_CALLS_ENABLED` still decides whether the microphone and the handset are present. Dictation follows the upstream settings and recognizers. If you point a Secondfire build at a server with the pilot off, the build treats every thread level as unknown and asks for local recognition.
   - With the pilot on, Exact and the Apple Watch extension send voice requests without naming the thread. The server refuses them even in threads with no Reserved attachments.
   - On the phone, with the pilot on, if the thread is not loaded yet, a connection to Secondfire is required to start a bot call with a voice vendor. If it cannot check the thread, dictation uses only the device.
6. From the menu, check **Scarica l'app mobile**, **Documentazione** and the computer **Guida alla configurazione**. They must open the Secondfire Guide.

An earlier manual pass, with numbered screenshots, is not part of this procedure. Phone packages are in [PHONES.md](PHONES.md). Services that stay off, and the conditions for turning them on, are in [PRESET.md](PRESET.md) and [CUTOVER.md](CUTOVER.md#turning-upstream-features-on).
