---
title: Koala nuovo
description: Come è fatto il Koala nuovo, su quali rami sta, e come si prova.
tags:
  - koala-nuovo
  - prova
updated_at: 2026-12-19T03:05:00Z
---
# Koala nuovo

Dal 7/12/2026 Koala Team in prova è una copia pulita dell'originale, non un'altra unione sul fork di oggi. Le decisioni stanno in [decisioni](./decisioni.md). Lo stato aggiornato è nella wiki locale (Open Knowledge).

## Come è fatto

L'originale resta intero nel codice. Sopra ci sono le regole nostre: livelli dei documenti, modelli concessi alla persona e all'agente, ospite nello spazio assegnato, commercialista nella sola pratica invitata. Le funzioni che parlano con l'esterno non sono tolte dal codice: si accendono o si spengono dalla configurazione dell'installazione (`apps/secondfire/deployment.sh` sul ramo). È la strada A dell'8/12. Dal 10/12 sul server di prova modelli e computer sono accesi come nell'originale (vedi sotto); posta, messaggistica, voce dei fornitori e Johnny restano spenti.

Dal 10/12 valgono due regole dell'owner per il codice ([decisioni](./decisioni.md)):

- ogni funzione nostra sta in file e moduli nostri; nei file dell'originale solo agganci di poche righe, perché gli aggiornamenti restino facili;
- nel codice tutto è in inglese (documenti, mappa, commenti, identificativi); l'italiano resta solo nei testi che legge l'utente (catalogo italiano, Guida).

La mappa `docs/secondfire/MAP.md` elenca ogni funzione nostra, i file dell'originale che tocca e le prove. Il controllo `pnpm secondfire:check-map` (o `node scripts/secondfire/check-map.mjs`) verifica che ogni modifica nei file dell'originale sia segnata. Il 25/12 dice: 1.025 file dell'originale toccati, 4.558 segni, 27 eccezioni. Le traduzioni italiane nostre stanno in cataloghi nostri, uniti a quelli dell'originale al momento della costruzione: i cataloghi dell'originale restano identici a monte.

Dal 16/12 il nome definitivo del prodotto è Secondfire (decisione dell'owner in [decisioni](./decisioni.md); dal 15/12 era il provvisorio Pixel). Cambia solo ciò che vede l'utente: logo «Tagli netti» (fiamma a lati diritti con la S, bianco su blu #4F5BD5), avatar a fiamma in colori tenui al posto delle forme Morbide, Koala Manager come editore nelle email e nel sito, scrivania del computer del bot minimal con la selezione blu. Identificativi, tabelle, cartella dei dati e chiave del portachiavi dell'app per Mac erano rimasti come prima: sono cambiati nel codice il 23/12, con la [rinomina](#rinomina-in-secondfire). Il 19/12 l'owner ha approvato avatar nuovi (dodici forme originali, due occhi semplici, colori vivi). Non sono sul server: oggi resta l'avatar a fiamma. Entrano con la prossima installazione, dopo il controllo completo.

Il Koala di oggi, commit `f28c3ee2b` del 5/12, non si tocca: è il riferimento. Il ramo `main` di questo repository resta impianto, wiki, design e piano. Il codice del Koala nuovo non è su `main`.

## Dove sta il codice

| Ramo | A che serve | Commit |
| --- | --- | --- |
| `koala-nuovo/pilota` | Prima copia e gruppi del 7/12 | `40fdaef597` (8/12) |
| `koala-nuovo/unione-1` | Unioni e giri fino ai pacchetti telefono | `78c3365f72` (8/12) |
| `koala-nuovo/unione-2` | Unioni fino alla v0.33.0 e Guida; fermo dal 18/12 | `96a771ef35` (18/12, solo sul Mac) |
| `secondfire/linea-attiva` | Active development branch | Includes v0.49.0, Freefall 0.6.0 and the optional new look. |

I due checkout sul Mac sono `koala-nuovo-pilota` (unione-1) e `koala-nuovo-guida` (unione-2). I documenti stanno sul ramo, in inglese, nella cartella `docs/secondfire/`:

- `MAP.md` — mappa delle funzioni nostre, agganci, prove.
- `CUTOVER.md` — installare, accendere una funzione, tornare indietro.
- `PRODUCT-CHECK.md` — prova a mano con dati inventati (Studio Acero).
- `PHONES.md` — iPhone con account Apple gratuito e APK Android.
- `PRESET.md` — che cosa è acceso e che cosa è spento nel preset.
- `LOCAL-DATABASE.md` — database di prova locale per le prove PostgreSQL.
- `UPSTREAM` — l'ultima versione dell'originale unita.
- `install-and-rollback.md` — portare un'installazione esistente al nome nuovo e tornare indietro.

Dal 10/12 i vecchi rapporti in italiano di `docs/koala-nuovo/` (rapporti dei giri, strada A, misura, agganci) non sono più nel repository: stanno negli artefatti, cartella `docs-koala-nuovo-archivio`. Le lezioni che li citano come fonte si leggono lì. L'indagine del 7/12 sulla separazione sta in `artifacts/koala-manager/separazione-modifiche/`; i rapporti della separazione del 10/12 in `artifacts/koala-manager/differenze-originale/`.

## Aggiornamenti dall'originale

Il 18/12, sul Mac, l'unione `5049178e1c` porta l'originale alla v0.33.0 e ai dieci commit successivi, fino a `8276a2bec3`. Le novità nel codice includono sottotitoli durante la voce dal vivo, citazioni di più passaggi in un messaggio, più competenze dal menu `/` e scorrimento in avanti dopo il salto a un messaggio vecchio. La disponibilità dipende dalle impostazioni dell'installazione. Sopra, `96a771ef35` aggiorna solo la Guida: citazioni, più competenze, scorrimento ai più recenti, contesto e sottotitoli della chiamata dal vivo, e un capitolo sulle routine avviate da un evento (web, app per computer e telefono). La mappa non cambia: 663 file, 2.438 segni, 21 eccezioni. Solo sul Mac. [Come si prova](./come-si-prova.md)

Dal 9/12 il ramo segue sempre l'ultima versione dell'originale ([decisioni](./decisioni.md)). Ogni notte alle 00:30 un controllo automatico guarda se l'originale ha commit nuovi; l'unione la fanno i worker sul ramo, con una rilettura di un'altra famiglia. Installare sul server resta un sì dell'owner. Unioni fatte:

- v0.23.0 il 9/12 (80 commit, `d8a1bde2b5`);
- fino a `9da791ff06` il 10/12 (20 commit, `a14f9b55df`, 7 file in conflitto);
- v0.24.0 e v0.25.0 l'11/12 (80 commit, fino a `bf9e90ffae`; unione `1d0644e9ec`, 13 conflitti, riletta da Grok). Toccano le nostre regole due novità: la condivisione di un bot come modello, rifiutata agli ospiti; il pulsante «Aggiorna il server» per chi installa da sé, spento dalla configurazione perché scaricherebbe le immagini dell'originale;
- v0.26.0 l'11/12 (52 commit, unione `10c85ac5fb`, 4 conflitti, ricontrollata da Gemini) e altri 18 commit il 12/12 notte (fino a `cb29b57e2a`), tutti sul server con `2b0486394f`. Le tre app nuove dell'originale (Mail, Calendar, Collections) restano spente dal preset;
- v0.27.0 il 13/12 notte (unione `24b28516dc` fino a `a2b0a6cbb3`, riletta da Claude, quattro rilievi corretti in `e4dab7e742`), sul server dal 13/12. Novità: chiamata vocale dal campo di scrittura, trascrizione delle note vocali nelle chat di squadra, ricerca di strumenti in un elenco pubblico online, pulsante nelle Pagine che lancia una routine con conferma, iscrizioni chiuse che portano all'accesso, GPT-6.3 Astra nel catalogo. Le nostre regole sopra: nelle chat Riservate le note vocali e la ricerca di strumenti non escono; la ricerca di strumenti resta spenta sul server finché l'owner non decide; i pacchetti nuovi di Skill restano nascosti agli ospiti.
- v0.28.1 il 14/12 notte (unione `864b0f2ae7` fino a `c0cb649229`, 85 commit, 16 conflitti; correzioni fino a `b2e2ad5859`). Fatta da Grok, riletta tre volte da Gemini: 5 bloccanti alla prima rilettura, tutti chiusi con prove. Novità: accesso per singolo agente e ruoli di modifica, modelli di agenti e routine visibili e modificabili nelle impostazioni, fornitori CLI locali nei selettori dei modelli, impostazione delle app OAuth dalle schede di collegamento. Le nostre regole sopra: ospiti, chat Riservate e modelli personali restano dietro le impostazioni dell'azienda; una nota di Arkbrain su un agente ristretto chiede di essere membri dello spazio; la ricerca nelle altre chat resta chiusa agli ospiti e alle chat Riservate; il controllo Riservato sulle immagini vale per ogni modo di scrivere il percorso; «Send feedback» non porta all'originale. Sul server dal 14/12;
- v0.29.0 e v0.30.0 il 15/12 notte (unione `59aaf2753f` fino a `7bf8c292e5`, 42 commit, 17 conflitti; testa `000bc70e1e`), fatta da Codex, riletta da Grok senza bloccanti, sul server dal 15/12. Novità: voce dal vivo con interruzioni e ritorno alla voce a turni, ambienti Linux temporanei per gli agenti, Indica e chiedi nell'app per computer (si seleziona un pezzo dello schermo e lo si manda a un bot), avatar personalizzabili. Le nostre regole sopra: web e app per computer non usano la voce remota se la chat chiede la voce del dispositivo o non è ancora classificata; il server ricontrolla l'accesso prima di mandare una risposta delegata; gli ambienti Linux temporanei sono solo per i membri dello spazio, mai per gli ospiti (decisione dell'owner del 15/12), e nelle chat Riservate restano bloccati.
- 284 commit dopo v0.30.0, il 16/12 notte (unione `7835c50df8` fino a `304fcc1544`, 47 conflitti; testa `a0da124d28`), fatta da Grok, riletta da Claude: un bloccante (rinominare una skill personale lasciava il vecchio nome nelle routine degli altri spazi) e una pagina offline dell'app per computer con il vecchio nome, corretti. Sul server dal 16/12 con il sì dell'owner. Novità: chat di squadra cifrate, condivisione dei bot privati, password e chiavi nascoste in automatico nei messaggi, limiti sui modelli decisi dall'azienda con modello di riserva, ingresso aziendale (OIDC, SCIM), restrizioni per gli ospiti, bot che entrano nelle riunioni del calendario e registrazione delle riunioni in presenza, computer del bot che si riprende da solo dopo un blocco. Non girati prima dell'installazione: i test della coda con PostgreSQL e il controllo completo.
- v0.31.0 e v0.32.0 il 17/12 notte (141 commit fino a `7864386286`, 26 conflitti; testa `14f1e2340b`), fatta da Codex con Astra 6.3, riletta da Grok senza bloccanti (Claude era al limite della settimana). Passano mappa (656 file, 2.422 segni, 21 eccezioni), tipi, lint e 39.598 test; 11 controlli strutturali erano già rossi prima. Otto migrazioni nuove, due con indici da creare fuori transazione. Novità: collaboratori del bot che lavorano mentre un altro aspetta una risposta (quattro per bot, configurabile sul server), approvazione di una singola azione sulle app Apple nelle chat private del Mac, guida all'impostazione di Indica e chiedi, consumi con «+» quando il costo è parziale, riordino dei bot tra spazi, conteggio di chi usa un'integrazione, script isolati per le routine (servono Deno configurato). Le nostre regole sopra: memoria e ricerca di strumenti rispettano i dati riservati, l'invito alla pratica resta separato dagli ospiti. Solo sul Mac: l'installazione aspetta il sì dell'owner.

Dal 19/12 le unioni entrano con le PR sulla linea attiva:

- fino a v0.38.0 il 21/12 (PR 36, `7c1ecc0adb`), sul server di prova dallo stesso giorno. Le nostre regole sopra: le chat laterali prendono il livello Riservato dalla chat da cui nascono; finché il livello non è noto la chat resta protetta; le immagini dal web si caricano con un tocco; una chiamata smette di mandare audio fuori quando la chat diventa Riservata;
- v0.39.0 e 50 commit successivi il 22/12 (PR 50, 112 commit in tutto, 11 conflitti), solo nel codice. Nei gruppi si possono nominare anche le persone, e un messaggio che nomina solo persone non avvia un bot. Caso ancora aperto: un nome con la chiocciola nel titolo automatico della pagina può far partire un bot; succedeva già prima;
- altri 4 commit il 22/12 (PR 51, `e273f0ab10`), solo nel codice. Da sapere per le installazioni: se il database è occupato durante un aggiornamento con più istruzioni, l'aggiornamento non riprova da solo e va ripreso a mano.

- v0.40.0 e 310 commit successivi il 23/12 (PR 67), sul server di prova dallo stesso giorno. Novità: elenchi dentro le pagine, risposte brevi per i bot nuovi, menzioni nelle chat condivise. Le nostre regole sopra: un ospite apre una pagina condivisa ma non vede i suoi elenchi; ogni invio Gmail chiede ancora una persona. Gli accessi di Chrome portati sul computer del bot restano spenti.
- v0.41.0 (PR 80) added bot events, muting and progress details for long tasks.
- v0.42.0 (PR 96) added app events for routines and shared password collections for bots.

- v0.43.0 (PR 105) added list visibility settings in the sidebar. Board migrations check copied records before dropping old data.
- In v0.43.0, Account on iPhone and Android shows the Secondfire release separately from the native build number. An over-the-air update can change the release while the build number stays the same (PR 111).

### In the code, not installed yet

These changes entered the development branch after the build that runs on the test server.

- An optional **New look** for web and desktop adds a Home page and a labeled section bar. It is off by default, and the phone apps do not change (PRs 160 and 167).
- With the new look, each person can choose and order the Home tiles. Pending requests always stay first (PR 178).
- On the first day, Home offers an editable first task and shows which accounts are connected. Only the chat sends the draft (PR 180).
- Home shows today's appointments from the Secondfire calendar. It does not list events from an external calendar (PR 181).
- The server can hold one reviewed email for five seconds so that the person can cancel it. The visible controls are not there yet (PR 169).
- When a voice service repeats a tool request with the same identifier during a call, the work is done once (PR 183).
- GitHub can build unsigned Mac and iPhone previews without Apple credentials. They are for checks only and do not update themselves (PR 168).

- In the new look, the chat list opens over the page. You can search it, pin it or close it without losing your place (PR 171).
- Home can request totals for tasks completed today and daily automation runs over two weeks. Three runs in one chat count as three. The same access rules apply to totals and details (PR 185).
- Correcting a pending email creates a new request without sending the message. The old request expires immediately. The Home editor is still pending (PR 187).
- Call transcripts follow speaking order across devices. A reply is marked as read only after the device confirms full playback of the identified line. This requires a new iPhone build (PR 177).
- The v0.48.0 integration includes 99 upstream commits. The menu bar chat requires a new Mac build. With push previews disabled, notifications omit both message text and bot names (PR 190).
- Pilot uses the unmodified official Freefall 0.6.0 and stays off by default. Approval applies only to the plan shown on the card. Freefall keeps the selected model and cannot switch to another one (PRs 191 and 214).
- The optional TestFlight workflow separates building from signing. It remains disabled (PR 193).
- The v0.49.0 integration includes the next 116 upstream changes. You can choose which skills each bot may use. Existing bots keep all visible skills. Wait for the next upstream import before installing it (PR 215).
- If a startup file fails to load, the web and desktop apps reload once while online. If that fails, a notice offers **Try again**. Offline, the app waits for the connection (PR 218).
- An update can leave six recorded database removals waiting and keep the previous way back. After a return, the same reduced migration list works again. The steps are in `docs/secondfire/update-and-return.md` on the development branch (PR 216).

### v0.47.1

v0.47.1 has run on the test server and in the Mac and iPhone apps since 30 December 2026. It is v0.47.0 with small fixes and runs no database migrations.

- The public site serves the files that HTML previews and apps inside chats need, so they no longer stay blank (PR 175).
- Approval requests show hidden characters that reverse text. On the phone dashboard, an email approval lists every recipient (PR 182).

### v0.47.0

v0.47.0 (PR 161, 139 upstream commits) was installed on the test server and in the Mac and iPhone apps on 29 December 2026. The build also includes PRs 164 to 166.

- An explicit ChatGPT model choice is never replaced silently. Renewing access keeps the saved model.
- Suggestions while the bot works stay off until a person selects them.
- A saved **Always allow** covers the same command again when it reads a file or standard input. Protected files, variable paths and nested commands still ask (PR 166).
- The iPhone app needs a native build for this version. An over-the-air update is not enough.

### Changes between v0.43.0 and v0.47.0

The v0.47.0 build includes everything in this list.

- OpenAI read-aloud is retired ahead of the January 6, 2027 shutdown, and direct GPT-4o and GPT-4.1 models leave the picker ahead of January 14, 2027; existing read-aloud choices show a notice without switching providers, dictation moves to GPT Transcribe, and calls keep working (PR 147).
- ChatGPT voice call failures explain the problem in Italian and prompt for a fresh sign-in on rejection (PR 157).
- Pilot browser traffic goes through a single passage, copied screen links are bound and unusable elsewhere, approved requests leave on a fresh connection, broken steps never continue, and standing approvals are released only on proof that the browser container is gone (PRs 142, 144, 145, 148–150, 152–156 and 158).
- Workspace references to the upstream name are replaced with Secondfire while preserving existing clients, workspace type and lint checks run on every PR and active branch push, and `node-forge` is updated to 1.5.0 for two security advisories (PRs 143, 146, 151 and 162).

- In v0.46.0, choosing a primary bot and allowing unsolicited suggestions are separate options. Both start off (PR 140).
- Space settings let you manage blocked phone numbers. Booking calls can handle a confirmation spoken in parts and read the outcome aloud (PRs 133 and 134).
- Bot avatars use brighter colors and objects that identify their roles (PR 135).
- With Pilot enabled for testing, a person can take over the browser to sign in. A site may refuse this browser. Passkeys are unavailable (PR 125).

- Web notifications for questions, approvals and completed tasks require server configuration and opt-in on each device. Opening an alert takes you to the chat without exposing message text in the alert (PR 114).
- On supported iPhones, speaking interrupts a saved reply or spoken wait message. Outbound calls use the selected live voice model. Installations can opt into ordinary Italian landline and mobile numbers with `TELEPHONY_ALLOWED_COUNTRIES` (PRs 113, 116, 118 and 121).
- Pilot checks outgoing requests throughout a job, including after a click. Freefall 0.3.2 requires fresh approval whenever the engine explicitly asks about a saved login, even with standing permission (PRs 112, 117 and 124).

Per contare le novità si parte dal commit scritto in `docs/secondfire/UPSTREAM`, non dal confronto fra i rami: ogni PR entra in un commit unico, git perde la parentela e conta anche il lavoro già unito.

## Rinomina in Secondfire

Il 23/12 il codice è passato al nome Secondfire, in tappe: segni e mappa (PR 68), pacchetti, cartelle e file (PR 69), indirizzi delle pagine (PR 70), file dei computer dei bot (PR 71), nomi salvati nei dati (PR 72), database (PR 73), contenitori, rete e volumi (PR 75), app per Mac e telefoni (PR 76). The test server has since moved to these names. Gli indirizzi e i nomi vecchi nei dati si leggono ancora, così ciò che esiste non si rompe.

Per un'installazione che c'è già il passaggio si fa a sito chiuso, con gli script e la guida `docs/secondfire/install-and-rollback.md`. La prova generale (PR 79) gira su GitHub con dati inventati: installazione, due modi per tornare indietro e ripartenza, anche con uno script interrotto a metà. Ogni comando che cambia qualcosa controlla prima di parlare con il Docker giusto. Il 24/12 il passaggio è riuscito anche su una copia dei dati, in una macchina temporanea isolata. Gli strumenti ora leggono il nome della banca dati da ciò che l'applicazione usa davvero e confrontano la copia con quella banca (PR 95).

PR 97 copies files while the site is online. During downtime, copy the remaining changes and migrate the database. See [testing](./come-si-prova.md).

L'app per Mac cambia nome interno e ha un canale di aggiornamento suo: va reinstallata a mano una volta. L'app iPhone tiene il suo nome interno.

## Freefall e Pilot

Freefall è il programma che fa usare il computer a un bot. Si usa quello ufficiale, senza modifiche; le nostre protezioni stanno intorno ([decisioni](./decisioni.md)).

Deployment checks for v0.41.0 and later

- Freefall vale solo per i bot scelti, su un computer dedicato al bot;
- accesso salvato: Secondfire inserisce i dati della Cassaforte con una sola scheda di conferma. Il modello non vede la password. La voce della Cassaforte deve essere assegnata a quello spazio e a quel bot;
- modo continuo, anche su uno schermo remoto disegnato: installato e spento per tutti.

Pilot è installato ma spento per tutti: la scelta bot per bot, ancora senza schermata nell'app (PR 47); una conferma nuova ogni volta per inviare, pagare o cancellare (PR 48); il banco di prova con dati inventati (PR 45); lo Stop (PR 49). Lo Stop spegne il computer privato del bot e dice «fermato» solo quando lo spegnimento è provato; poi si riaccende lo stesso computer, con gli stessi file temporanei. Vince sempre lo Stop più recente. Prima di accendere Pilot va risolto un limite: se il computer è pieno di processi, lo Stop può restare «non confermato». L'elenco completo è in `docs/secondfire-freefall.md`.

Solo nel codice dal 24/12:

- Freefall 0.3.1 (PR 81): chiede sempre prima di accedere, firmare o pagare. Un percorso che passa da una sezione con un nome da acquisto, come «Acquisti», si ferma lì;
- «Consenti sempre» e il permesso di dieci minuti valgono solo per i pulsanti di un elenco chiuso di nomi che mostrano, cercano, filtrano o ordinano (PR 84). Tutti gli altri chiedono ogni volta, anche se il permesso era già dato.

Pilot is disabled by default. Users choose the model. Guests cannot enable Pilot.

- il ponte che fa usare a Freefall il modello del bot senza dargli chiavi o accessi (PR 82). I modelli che girano in un programma separato, come Claude Code, sono rifiutati;
- l'interruttore bot per bot, il consenso al fornitore che riceve le immagini e lo Stop su web, computer e telefono (PR 83). Senza consenso Pilot si ferma e non manda niente;
- Screen actions are scoped to a site and a limited time window (PR 87). A saved login approval is separate from permission to send a form.

Pilot checks the button label again before clicking (PR 94). Review the draft before sending. If the outgoing form differs, Pilot asks again. The history marks interrupted actions as uncertain. Check the destination before retrying (PR 102). Approval for a message does not cover traffic over a persistent connection (PR 104).

## Gmail e Google

Dal 22/12 un bot usa Gmail solo per leggere conversazioni, preparare bozze e inviare, nei limiti dei permessi configurati (PR 58). Sul server di prova:

- ogni invio chiede una conferma alla persona, con destinatari, copie, testo e allegati; vale una volta sola e non si può rendere permanente (PR 60);
- se Google rifiuta un connettore, Secondfire dice che cosa controllare e non mostra l'elenco degli strumenti (PR 61);
- il filtro controlla con un servizio di Google, in Europa, ciò che il bot legge o prepara con Gmail (PR 62 e 64). Le email sospette, troppo grandi o non controllate vengono trattenute; se il servizio non risponde la posta non si legge. Il server si collega a Google senza una chiave statica. Il filtro aiuta ma non basta: la conferma prima dell'invio resta la protezione principale.

Restano da fare i ritocchi al filtro, compreso un nuovo tentativo automatico quando il collegamento resta appeso, e la verifica dell'app da parte di Google.

## Chat e modelli

In una chat privata il bot fa un solo giro di lavoro alla volta e il testo delle schede si legge intero (PR 63). Restano da decidere i casi con una conferma aperta e le chat di gruppo.

Il catalogo dei modelli è aggiornato (PR 65). Chi collega un abbonamento Claude parte da Opus 5.6, chi usa una chiave Anthropic da Sonnet 5.6 (PR 53). Le scelte salvate di Claude, OpenAI e OpenRouter restano anche se il modello esce dal catalogo; se un modello non è disponibile il turno si ferma con un messaggio chiaro. 

Dal 24/12, solo nel codice (PR 78), i modelli nuovi di Claude e Grok compaiono da soli per chi usa un abbonamento personale. Secondfire legge ogni 6 ore un elenco pubblico, aspetta 24 ore da quando esce e ne verifica firma e provenienza; non esegue codice scaricato e non usa mai la chiave dell'installazione. ChatGPT leggeva già da solo i modelli nuovi. Gemini non è ancora compreso.

Nelle chiamate il bot dà una risposta sola, dopo aver controllato (PR 74, solo nel codice). Se ci mette tempo dice «Un attimo» e risponde a «ci sei?». Limite noto: con alcune voci dirette può ancora scappare una frase prima del controllo.

Entrati il 24/12, solo nel codice:

- chiamate a turni: dopo circa un secondo e mezzo il bot dice «Un attimo, guardo»; se la voce del servizio si guasta, continua quella del dispositivo. Sul telefono non si può ancora interrompere parlando (PR 91);
- accesso ufficiale di OpenAI per gli abbonamenti ChatGPT, accanto a quello di prima e spento finché chi gestisce l'installazione non lo accende. Non crea immagini (PR 88);
- messaggi e posta del Mac: il bot chiede una volta per ogni chat (PR 85);
- dopo un riavvio il bot riceve l'elenco di ciò che aveva già fatto, per non ripetere un invio; il lavoro in coda di chi perde l'accesso si annulla; cancellando uno spazio si cancellano i suoi file (PR 89). Un bot in «Non chiedere mai» può ancora ripetere un'azione se ignora l'elenco.

## Separazione dall'originale

Dal 10/12 una serie di giri sposta le nostre funzioni fuori dai file dell'originale ([decisioni](./decisioni.md)); ogni giro è riletto da un'altra famiglia e misurato con il controllo della mappa:

- giro 1: strumenti dell'ospite, modello aziendale e controlli della memoria in moduli nostri; mappa e documenti tradotti in inglese;
- giro 2: un buco vero chiuso, un ospite poteva creare, cambiare e cancellare competenze (anche chiedendolo all'agente, da un indirizzo, con un plugin, importando un agente o portandole da un'altra sua azienda); ora non può, e una prova controlla che ogni azione nuova dell'originale su memoria, appunti e competenze sia classificata;
- giro 3: traduzioni italiane in cataloghi nostri, con un controllo che avvisa quando l'originale cambia un testo che abbiamo tradotto noi;
- giro 4: voce solo sul dispositivo in file nostri, schermata chat del telefono più vicina all'originale, «Competenze» e «Nuova skill» nascoste all'ospite;
- giro 5 (11/12): app dei telefoni con il nome Koala Team, con scansioni che fanno fallire la costruzione se resta un indirizzo dell'autore dell'originale; preset di distribuzione e prove di avvio separati. Con il giro 5 il piano di separazione è finito.

## Computer dei bot

Dal 10/12 i computer funzionano come nell'originale: un computer di squadra per spazio, condiviso dai bot dello spazio, ognuno con il suo schermo. In più c'è la scelta nostra «Computer dei bot nuovi»: chi gestisce l'azienda o lo spazio sceglie se i bot nuovi partono con il computer di squadra o con un computer privato. Lo spazio vince sull'azienda; quando si cambia tipo a un bot che esiste c'è un avviso sui file; i computer privati hanno un limite. Le preferenze stanno in una tabella nostra.

Dal 12/12 (sul server con `2b0486394f`) il computer Linux dell'agente ha una scrivania XFCE in italiano, con cartelle e menu delle applicazioni; «Browser web» nel menu apre il browser gestito, che si chiama «Agente». Le scorciatoie pericolose di XFCE sono tolte. Un secondo schermo con XFCE costa circa 125 MiB in più (contro 33 con la scrivania di prima). Il nome dell'utente Linux è un'impostazione sola, per ora «agente», provvisorio finché non c'è il nome definitivo: cambiandola, i computer già usati spostano da soli i loro file e lasciano un collegamento nascosto con il nome vecchio, così i programmi installati dall'agente continuano a funzionare. Nell'interfaccia del computer non compare più «rakazo».

Insegnare un'attività è più veloce: clic, testo, Invio, scorrimento e trascinamento arrivano in ordine, la coda dei gesti ha un limite (con un avviso quando è piena) e dopo un rifiuto il flusso riparte da solo. Stop chiude in al massimo 3 secondi. La foto «schermo catturato» si salva solo dopo una lettura riuscita dello schermo.

Dal 15/12 (sul server con `d97d24eb46`, poi con le versioni successive) la scrivania è più semplice: icone al centro e una sola barra. Nel visore l'anteprima dice «Solo anteprima» e un clic indica «Prendi il controllo». Lo schermo del computer passa da 1280×800 a 2560×1600 a densità doppia: sul Mac Retina il testo era sgranato perché veniva ingrandito; i clic degli agenti e del visore restano giusti. L'owner l'ha trovato «nitido e fluido». Un computer acceso prende la versione nuova solo dopo averlo spento e riacceso dall'app. In attesa dell'owner: il tema della scrivania (tre sfondi neutri) e un modo più veloce per usare i gestionali, anche quelli installati su Windows come il client di Mexal.

## Coda dei messaggi

Un messaggio scritto mentre il bot sta ancora rispondendo resta in coda nella chat; si può modificare o mandare subito (decisione del 12/12 in [decisioni](./decisioni.md)). La prima versione, nel browser della persona, è sul server con `2b0486394f`: ogni messaggio parte una volta sola e nella sua chat, i file restano con il loro messaggio, una domanda del bot non vista non riceve risposte dalla coda. La seconda versione, come in Orca, tiene la coda sul server per ogni chat: un messaggio per turno in ordine, una modifica ferma l'invio, dopo uno stop o un errore la coda si ferma con «Riprendi», e si sceglie fra coda e invio subito. È unita nel ramo dal 12/12 ed è sul server dal 12/12 mattina (`5544c6bc35`); l'owner l'ha provata dal vivo sul suo account. Vale sul web e nell'app per computer; il telefono non è ancora fatto.

## App per Mac

L'app per Mac di Koala Team segue l'originale (Electron). Dall'11/12 si aggiorna da sola da un canale configurato nell'installazione, con «Verifica aggiornamenti…» nel menu: scarica la versione nuova e propone il riavvio. È firmata con un certificato nostro gratuito, «Koala Team Self-Signed» (decisione dell'owner dell'11/12): niente Developer ID né notarizzazione per ora. La costruzione si ferma se c'è un indirizzo di aggiornamento senza firma. Il server di prova serve il file di installazione e gli aggiornamenti: dal 14/12 la versione 0.28.1, con la 0.25.2 salvata per tornare indietro.

Dal 14/12 l'app contiene solo l'italiano e l'inglese: con un'altra lingua del sistema si apre in inglese. Nessun testo visibile dice «Rakazo» (finestra Informazioni con «Koala Manager», configurazione del server, menu, barra in alto, accesso, messaggi di Docker, etichette per l'accessibilità), e la costruzione si ferma se ricompare. «Cambia server» ricorda il server salvato.

Il 15/12 nel canale degli aggiornamenti sono entrate, ognuna con il sì dell'owner e le copie della precedente salvate sul server: la 0.30.0; la 0.30.1, che corregge «Riavvia» (l'app ricordava pronto un aggiornamento il cui file non c'era più e restava aperta senza errore; ora ricontrolla e riscarica); la 0.30.2, firmata con un certificato Apple Development gratuito al posto di quello nostro senza Team ID, così il portachiavi del Mac non chiede più la password a ogni aggiornamento (va installata a mano una volta dal file di installazione; il certificato è personale dell'owner e scade a dicembre 2027); la 0.30.3 e la 0.30.4 con il nome Pixel, anche nel Dock, nel menu in grassetto e nei permessi del Mac. L'owner ha provato la 0.30.4 dal pulsante sul suo Mac: nessuna richiesta del portachiavi, chat e progetti ritrovati. Il Dock può mostrare ancora il vecchio nome salvato: si sistema togliendo e rimettendo l'app nel Dock.

Il 23/12 è uscita la 0.40.0, con il nome Secondfire: installata sul Mac dell'owner e pubblicata nel canale. In una copia separata il tasto «Aggiorna» ha trovato, scaricato e riavviato la versione nuova. L'app iPhone 0.40.0 è stata installata con il cavo. La PR 77, solo nel codice, corregge la preparazione degli aggiornamenti per iPhone e si ferma prima se serve il cavo; non è ancora provata su un telefono vero.

## Memoria

La memoria di base funziona come nell'originale, con organizzazione, spazi e più utenti. Arkbrain, un prodotto nostro a parte, si collega come memoria esterna: con il collegamento acceso note dei bot, fogli e regole vanno lì; chat, allegati e pratiche restano in Koala. Le decisioni del 9/12 sono in [decisioni](./decisioni.md).

Il passo 2, la memoria senza Arkbrain, è sul server dal 10/12:

- senza Arkbrain restano gli appunti dei bot e la pagina Memoria è nascosta;
- chi lascia l'azienda perde i dati personali e riceve una ricevuta con il nome dello spazio; fogli e regole condivisi restano senza il suo nome;
- l'ospite non legge né cambia la memoria dello spazio, i ticket e le istruzioni dei bot dello spazio; il resto dell'originale gli resta aperto, e può modificare i bot che ha creato lui;
- i segreti si tolgono dai testi che escono, e il Riservato non entra nei riassunti.

I passi con Arkbrain seguono le consegne di Arkbrain (1a persone e confini, 1b documenti, 1c pulizie e uscite, 1d-1g scritture ripetute, lotti, consenso e archivio):

- passo 3 (10/12, sul server spento): luogo del modello, persone, ruoli e stati sincronizzati con Arkbrain. Per ora nessun bot si presenta «in casa» (tetto di livello 2 per tutti), finché il turno non sa il livello dei risultati;
- passo 4a (10/12, sul ramo): note, archivio e Memoria Koala vanno su Arkbrain quando l'azienda è collegata, senza ripieghi locali; un risultato di livello 3 rende Riservata la chat;
- passo 4b (11/12, sul ramo): riemissione delle chiavi delle persone, semina dei nuovi spazi, eventi dalla chat, pulizie e uscite;
- passo 4c (11/12): migrazione dalla memoria di base ad Arkbrain a lotti con archivio cifrato, ritorno alla base, scollegamento; spostando la memoria non si cancella mai niente in Arkbrain.

I passi 4a, 4b e 4c sono sul server dall'11/12. Il 12/12 Koala si è adattato alle consegne di Arkbrain 1d-1e (`5fa77f0dae`: scritture ripetute senza doppioni, lotti in più parti, controlli sull'intero tenant e ripartenza pulita di una migrazione fermata) e 1f-1g (`09051d577c` e `936e90ca4b`):

- uscita da uno spazio: Koala ferma le scritture in corso, revoca le chiavi della persona e cancella davvero i suoi dati personali in Arkbrain; i fogli condivisi restano;
- consenso: se un agente usa un modello esterno e cerca nella memoria, Koala chiede il consenso in chat (web e app per computer); si dà o si ritira in Impostazioni → Generale → Privacy della memoria, per spazio. Senza consenso l'agente risponde senza quella memoria. Se modello e riserve sono tutti in casa, il consenso non si chiede;
- archivio: ognuno scarica il suo da Privacy della memoria; chi è titolare scarica quello dell'organizzazione, a un membro è rifiutato (403).

Arkbrain si collega solo da un socket sul server, in un elenco dell'installazione: l'accesso a indirizzi privati resta chiuso per tutto il resto, MCP compresi (`92cc353bff`, documento `docs/koala/arkbrain-socket.md`). Dal 13/12 Arkbrain è installato sul server di prova e collegato all'organizzazione di prova (vedi [Come si prova](./come-si-prova.md)). Restano aperti: consenso e archivio solo dal web e dall'app per computer, non dal telefono. Le prove PostgreSQL girano con un proprietario del database non superuser, come in produzione, e le prove d'integrazione usano un Arkbrain vero con Studio Acero.

## Chat Riservate

Nelle chat Riservate chiamate e dettatura dal telefono usano sempre e solo il riconoscimento del dispositivo (dal 10/12). Su Android, se manca solo la lingua scaricata, l'avviso dice di scaricarla e dove.

Dal passo 4a (sul server dall'11/12) nessun testo di una chat Riservata esce dalla chat: notifiche, avvisi sul telefono (anche Live Activities), notifiche del browser e dell'app per computer, anteprime negli elenchi, risposte delle modifiche ai gruppi e chiamate usano solo un testo generico. La chiamata squilla ancora, ma motivo e prima frase restano nella chat. Le chat Riservate non si esportano né si scaricano.

## Come si prova

I passi sul Mac, sul server di prova e sui telefoni stanno in [Come si prova](./come-si-prova.md). Le prove girano sul server di prova. Solo dati inventati. L'azienda di prova si chiama Studio Acero.

Check the running server and both app versions separately. A merged change does not establish which version is running.

Il 21/12 girava `95e8ed6051`: originale fino a v0.38.0, accesso salvato di Freefall con una sola scheda, voce continua con ElevenLabs, modo continuo spento.

Il 20/12, ogni volta con il sì dell'owner, Server ha installato sul server di prova: le migliorie di Freefall (`a6e93b37e3`: letture raggruppate, permesso per un lavoro o per 10 minuti, notifica che apre la scheda giusta, letture di sola consultazione dei registri), il logo morbido sull'app e sul sito (15:52), il motore ufficiale di Freefall in modalità Demo (19:21, `d950a1508e`, solo sui computer dedicati a un bot; prove automatiche passate, prova dal vivo con un bot vero ancora da fare) e il sito nuovo in italiano e inglese (22:08). Per fare spazio ha tolto tre versioni vecchie non usate.

Dal 19/12 sera sul server girava `c83f9c70b1` della linea attiva, installato con il sì dell'owner dopo una copia di sicurezza: originale v0.36.0, proposte Freefall con Conferma e Stop per le azioni vere dei bot sul computer, pulsante «Consenti sempre» per bot e strumento, aggiornamento dell'app iPhone senza cavo con il tasto «Aggiorna» (serve ancora una prima installazione con il cavo), in ogni spazio solo i suoi bot, una delle aziende su un suo sottodominio e l'app per Mac 0.32.2 che si apre su secondfire.app/app. Sul server restano la versione che gira e quella per tornare indietro; le immagini vecchie sono tolte. Prima, dal 16/12 sera, la base era `1b623ad249`: originale fino a `304fcc1544` (dopo v0.30.0), nome Secondfire con logo e avatar a fiamma, scelta dell'icona dell'app nascosta, bot che non si fermano a metà lavoro con la riga di stato sopra la chat, scrivania minimal del computer del bot con la selezione blu, menu laterale riordinato, separazione finita, memoria con Arkbrain collegato all'organizzazione di prova, computer privato dei bot, scrivania XFCE, insegnamento veloce, seconda versione della coda dei messaggi, modelli e computer come l'originale. Il 19/12, con il sì dell'owner, sopra questa base è stato installato solo l'ingresso completo su secondfire.app per il suo account e la correzione dello schermo del computer. Il vecchio ingresso non cambia. Lo schermo non si apre ancora: mancano due percorsi e la domanda è aperta. Il candidato con la v0.35.0 (`5a5db7e29e`) è superato dalla linea attiva con la v0.36.0.

La voce, in tre punti da non mescolare:

- Nel browser, sul telefono e nell'app per computer ci sono il microfono per dettare e la cornetta per chiamare il bot (`PHONE_CALLS_ENABLED` acceso nel preset).
- Nelle chat Riservate, o non ancora classificate, dettatura e chiamata al bot usano solo il riconoscimento del dispositivo. Se il dispositivo non ci riesce, il microfono resta spento con un avviso. Limite: se il microfono è già aperto quando la chat diventa Riservata, la frase in corso può ancora uscire.
- «Leggi ad alta voce» usa la voce del server se c'è un fornitore, altrimenti la voce del browser; nelle chat Riservate solo voci che restano sul computer.

Un turno di prova usa il modello finto locale, finché l'owner non collega un modello vero da Impostazioni → Modelli.
