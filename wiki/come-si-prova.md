---
title: Come si prova
description: Prove del Koala nuovo sul Mac, sul server di prova e sui telefoni, con dati inventati.
tags:
  - prova
  - koala-nuovo
updated_at: 2026-12-19T03:05:00Z
---
# Come si prova

Tre prove: sul Mac, sul server di prova, sui telefoni. I clic e i comandi interi stanno sul ramo `secondfire/linea-attiva`, in inglese, nei file `docs/secondfire/PRODUCT-CHECK.md` (prova a mano), `CUTOVER.md` (installare e tornare indietro), `PHONES.md` (telefoni) e `LOCAL-DATABASE.md` (database di prova sul Mac). Fino al 10/12 erano in `docs/koala-nuovo/`, in italiano; quei file ora stanno negli artefatti. Qui c'è che cosa deve riuscire. Solo dati inventati. Le password non vanno nel repository. Le iscrizioni restano chiuse.

## Testing changes after v0.47.0

- Block a startup file in a test browser. Check that the page reloads once, then shows a notice with **Try again**. Go offline and check that the button waits for the connection (PR 218).
- In a test space, choose the skills for one bot. Check that the others no longer appear in its skill picker and that a bot you did not change keeps all visible skills (PR 215).
- Rehearse an update that leaves the six recorded removals waiting: update, return, then update again with the same reduced list. Check that invented data stays and that none of the six runs (PR 216).
- In the new look, scroll down a page, open the chat list, search and close it. Check that the page keeps its position. Repeat with the list pinned (PR 171).
- Run a test automation three times in one conversation. Check that the daily total and the detail list both show three runs for a user with access (PR 185).
- Simulate a call with transcript events arriving out of order. Check the speaking order on two devices. Interrupt playback halfway and verify that the reply stays unread (PR 177).
- In the Linux desktop app, open a sample PDF in the packaged window and check that the preview renders (PR 176).

- Turn on **New look** in Settings, General. Check that Home opens, that a draft written there continues in the chat, and that turning the option off restores the previous layout (PRs 160 and 167).
- Hide and reorder the Home tiles, then reset them. Pending requests must stay first even with every tile hidden (PR 178).
- Add an invented appointment in Calendar and check that Home shows it. Disconnect the network: the last list stays, with a way to retry (PR 181).
- Open an HTML preview in a chat through the public address, not only through the local server. The public front door has its own list of allowed files (PR 175).
- For an update from v0.44.1, keep the PostgreSQL image already in use and confirm “Way back: open” on a copy first. The steps are in `docs/secondfire/update-and-return.md` on the development branch.

## Testing changes after v0.43.0

- Every pull request and push on `secondfire/linea-attiva` runs workspace typechecks and code rule checks automatically (PR 151).
- Verify OpenAI voice retirement: existing read-aloud selections show a notice without silently switching providers, dictation uses GPT Transcribe, and voice error tests run offline without network calls (PRs 147, 157 and 163).
- Pilot tests cover the single browser passage, bound screen links, fresh connections for approved sends, broken-step stops and Docker-verified approval release (PRs 142, 145, 149, 154–156 and 158).

- Rehearse the upgrade with synthetic data and the migration list from the running image. Before retiring tasks, check for “Way back: open” and verify that the previous version can still write a callback before its run. Stop if either check fails.
- In a test space, block a fictional number and reopen settings to verify the entry. Remove it and check again.
- Test Pilot on a mock sign-in page. Cancel the manual step and verify that the bot cannot continue with a saved login without the required approval.

- On a configured test installation, add the site to the iPhone Home Screen and enable notifications in Settings. Close the app. Trigger a question, approval and completion with synthetic data. Check that each alert hides the message and opens the correct chat. Sign out and verify that alerts stop.
- On iOS 26 or later, use the built-in speaker or wired headphones with echo cancellation, voice consent and microphone and speech permissions. Speak during a saved reply. Check that playback stops and the bot listens.
- In a test browser, grant standing permission for a saved login. Trigger an explicit Freefall login question. Verify that the login waits for a new approval.

Come è fatto il prodotto: [Koala nuovo](./koala-nuovo.md). Decisioni: [decisioni](./decisioni.md). Che cosa manca: lo stato aggiornato è nella wiki locale (Open Knowledge).

Dal 19/12, sul Mac, `koala-nuovo/unione-2` è a `96a771ef35`: sopra l'unione v0.33.0 (`5049178e1c`) c'è solo la Guida, con citazioni, più competenze, scorrimento ai più recenti, chiamata dal vivo e routine da un evento. La mappa non è cambiata (663 file, 2.438 segni, 21 eccezioni) e non è stata ricontrollata, perché sul Mac gira già il controllo completo del candidato. La rilettura della Guida è chiusa. Il candidato con la v0.35.0 (`5a5db7e29e`) è superato dalla linea attiva.

Dal 24/12 tutte le prove sul database girano ogni notte su GitHub, oltre a quelle di ogni PR (PR 90 e 92): una prova saltata compare come saltata e un errore nuovo rende rosso il giro. Pilot è stato provato dall'inizio alla fine nel computer vero del bot, su GitHub e con dati inventati: un lavoro riuscito, un invio trattenuto, uno Stop. Mancano telefoni veri, chiamate vere e la prova dell'owner.

Il passaggio al nome nuovo è riuscito su una copia dei dati, ma l'installazione vera del 25/12 si è fermata per il tempo di copia dei file. La prossima prova deve avere almeno 416.000 file, come il server ([lezioni](./lezioni.md)).

Rehearse upgrades on an isolated machine with synthetic data (PR 103). Match both the file count and total size. Run the initial copy online, change a sample file, then verify the final sync and database migration. Test recovery before upgrading. For routine updates, follow the server update guide introduced in PR 101.

Nella notte del 23/12 girava `2cc33cd3f4`. Si entra da secondfire.app; il vecchio indirizzo di prova è spento dal 22/12. Provati dall'owner il 22/12: collegamento del Mac ai bot, lettura di Gmail anche con il filtro acceso, voce continua su iPhone, una sola domanda per volta in Mexal. Per Gmail, nel progetto Google del collegamento devono essere attive sia Gmail API sia Gmail MCP API. Il filtro si prova solo con email inventate: una normale deve passare, una con istruzioni ingannevoli deve essere trattenuta. Se il controllo di Google non risponde, l'email viene trattenuta e il bot deve rileggerla. Su iPhone la versione dell'aggiornamento si legge in Impostazioni → Account, sotto il numero dell'app, che non cambia.

Il 21/12 sul server girava `95e8ed6051` (originale fino a v0.38.0). Prove del 21/12: l'accesso salvato di Freefall è riuscito su un sito di prova con un account inventato, con un solo invio e senza traccia della password nei registri; allegare e riscaricare un file XML in chat funziona, provato dall'owner. Prima di provare un accesso salvato, assegna la voce della Cassaforte allo spazio e al bot in «Disponibile per», altrimenti Freefall si ferma al primo passo. La voce continua è ancora da provare: serve un'app aggiornata, perché quella vecchia usa la voce a turni senza avvisare. Se l'app iPhone ha scaricato un aggiornamento e non lo applica, chiudila del tutto e riaprila.

Dal 19/12 il ramo delle prove è `secondfire/linea-attiva` su GitHub: ogni PR fa girare da sola i controlli, compreso quello della mappa. Dalla sera del 19/12 sul server girava `c83f9c70b1` (originale v0.36.0, proposte Freefall con Conferma e Stop, «Consenti sempre»). Stop è stato provato nel laboratorio con dati finti su iPhone fisico (Safari), nell'app per computer, in Chrome su Mac e in Chrome con profilo Android emulato; manca un Android fisico. Per vedere «Consenti sempre» serve una nuova richiesta del bot; sull'iPhone con l'app vecchia il pulsante può chiamarsi «Consenti sempre questo strumento». L'app iPhone nuova, con il tasto «Aggiorna», va installata una prima volta con il cavo. Iscrizione pubblica e cancellazione dell'account restano chiuse.

Il 17/12 la testa del ramo `koala-nuovo/unione-2` era `14f1e2340b` (originale v0.32.0), solo sul Mac: passano mappa (656 file, 2.422 segni), tipi, lint e 39.598 test; dei controlli strutturali 384 su 395, e gli 11 rossi lo erano già prima. Non girati: installazione, prove sul database vero, prove E2E, verifiche a occhio. Sul server dal 16/12 sera c'è `1b623ad249` (nome Secondfire, bot che non si fermano): 157 test su 157 passati sul server; la prova dal vivo dei bot che non si fermano la fa l'owner con un bot vero, perché gli account finti non hanno un modello collegato. L'invito alla pratica con «Consenti nuovi ospiti» spento è provato con dati finti: si prepara (resta «In attesa»); l'accettazione non è provata. La pagina Criteri ha ancora le voci in inglese.

Il 16/12 mattina la testa era `a0da124d28`: originale fino a `304fcc1544`, nome provvisorio Pixel. Sul Mac passano il controllo della mappa (448 file, 1.882 segni) e i tipi; la rilettura di Claude ha dato via libera dopo una correzione. Non sono girati i test della coda con PostgreSQL e il controllo completo. Sul server: migrazioni da 461 a 486, accesso riuscito per i tre utenti di prova; il computer del bot si ricrea alla prossima accensione dall'app. Da verificare: l'invito alla pratica del commercialista con «Consenti nuovi ospiti» spento.

Il 15/12, con `000bc70e1e` (originale v0.30.0), sul Mac passavano il controllo della mappa (390 file, 1.649 segni), i tipi, il lint, 4.582 test mirati, 96 test con PostgreSQL e l'immagine Docker che risponde; restano fuori le prove E2E della CI, l'uso a mano su iPhone e Mac e i servizi vocali veri. La prova che un ospite non ha gli ambienti Linux temporanei passa sul Mac; sul server non c'è ancora un ospite invitato per ripeterla. Sotto ci sono anche: separazione finita, memoria con Arkbrain collegato all'organizzazione di prova, protezioni delle chat Riservate, computer privato dei bot, scrivania XFCE e insegnamento veloce, seconda versione della coda dei messaggi, modelli e computer come l'originale, modello finto, Johnny spento, ricerca di strumenti online spenta.

Le prove nel browser le fa il bot da solo, sulla pagina che l'owner apre su Brave, e all'owner porta l'esito (decisione del 10/12 in [decisioni](./decisioni.md)).

## Prima

Serve il via dell'owner per l'host e per la finestra. Si annota il commit. Si parte da un checkout pulito del ramo. Il preset è `apps/secondfire/deployment.sh`. Il file di ambiente sta fuori dal repository. Le funzioni esterne restano spente finché l'owner non sceglie fornitore e costo. Il modello di prova è finto e resta sul computer del server.

Prima di ogni build servono almeno 15 GB liberi. Una build alla volta.

## Sul Mac

Sul Mac si costruisce l'immagine e si accende lo stack locale: PostgreSQL 18 nel container, migrazioni, API, worker, web e Caddy. Servono Docker con rete isolata, BuildKit, Compose che capisce `!reset` e `!override`, e Node. I comandi sono in `CUTOVER.md`. Le prove PostgreSQL del prodotto girano su un database locale con un proprietario non superuser, come in produzione (`LOCAL-DATABASE.md`); quelle della memoria con Arkbrain usano un Arkbrain vero con Studio Acero. Test e fixture git si lanciano sempre con un ambiente senza variabili `GIT_*`. Un controllo pesante alla volta sul Mac.

Prima di mandare al server un commit che tocca la configurazione della costruzione, si prova l'immagine vera con `docker run` (per il web, con `vite preview`).

Poi si ripetono nel browser gli stessi controlli del server. L'app desktop firmata, con Developer ID e notarizzazione, è una decisione ancora aperta. L'account Apple in uso per i telefoni è quello gratuito.

Per tornare indietro si spegne il candidato senza cancellare i volumi e si riaccende la configurazione precedente. Se il candidato ha già migrato il database, si segue il ritorno descritto in `CUTOVER.md`. I dati del Koala di oggi non si copiano in questa prova.

## Sul server di prova

Il Koala nuovo è sul server di prova. Il vecchio è spento e i suoi dati restano. L'8/12 il server è passato da `db7147f011` a `c9426cd5f1` e poi a `d5c12daf2a`, con una copia di sicurezza e il ritorno indietro pronti a ogni passo. Il bot Server ha verificato `d5c12daf2a`: migrazioni, indice nuovo valido, API e worker senza uscita verso Internet, microfono e cornetta nel browser. Il 9/12 alle 20:32 il server è passato a `480d5139cb`, con migrazioni da 424 a 432. Il 10/12 ci sono state sette installazioni, l'ultima alle 22:53 su `3e87a9829f` (438 migrazioni); l'11/12 `51a9de9855` e `23d7a301ee` (con un riavvio del server); il 12/12 alle 03:23 `2b0486394f`, alle 10:36 `5544c6bc35` (seconda versione della coda) e poi `936e90ca4b` (consenso, archivio e pulizie di Arkbrain, senza Arkbrain). La notte del 13/12 `357ec41bf4` con Arkbrain collegato è tornato indietro a `936e90ca4b` (archivio dell'organizzazione chiesto da un membro: errore 500 invece di 403; pagina Privacy della memoria invisibile); dopo le correzioni e il sì dell'owner delle 02:57, `e4dab7e742` (originale v0.27.0, migrazioni da 453 a 455, fermo di 11 minuti e mezzo). Il 14/12 `b2e2ad5859` (originale v0.28.1, migrazioni fino a 458, fermo di 4 minuti); il 15/12 `000bc70e1e` (originale v0.30.0, migrazioni da 458 a 461), al terzo tentativo con circa 7 minuti di fermo in tutto. L'elenco sta nella pagina di stato locale.

L'app per Mac si aggiorna dal server con «Verifica aggiornamenti…»: dal 14/12 il canale offre la 0.28.1. La prova su una copia a parte arriva fino al download, identico byte per byte; il clic su «Riavvia» non è provato, perché lo schermo del Mac era bloccato (l'owner ha scelto di finire senza la prova a schermo). Chi scarica l'app per la prima volta può ricevere per qualche ora il file di prima, che Cloudflare tiene in cache per 4 ore; l'aggiornamento dal pulsante non ne risente.

Arkbrain gira sul server come servizio a parte, raggiungibile da Koala solo da un socket montato nei container API e worker. Con `e4dab7e742` il bot Server ha provato con gli account inventati: Privacy della memoria visibile per Elena, archivio della titolare scaricato e integro, archivio dell'organizzazione rifiutato ad Ada (403), uscita di Ada da uno spazio con i suoi dati tolti. La prova del consenso non si fa ancora: la richiesta nasce solo in un turno con un modello vero, e gli account di prova non ne hanno.

Dal 12/12 l'installazione segue istruzioni a fasi, ognuna con un «Fermati se», e i controlli delicati sono piccoli programmi provati sul Mac (`install-scripts/` nel pacchetto): verifica del commit, costruzione amd64 con prova del browser del computer, immagini di ritorno controllate prima, copia del database con prova di ripristino (con GNU tar), prova privata con il pubblico chiuso, e «INSTALLATO» solo dopo tutte le prove. Le istruzioni devono conoscere com'è fatto il server oggi: tunnel, tutti i file Compose in uso e la cartella da cui partono i download dell'app per Mac. Il bot Server costruisce l'immagine dal commit esatto, fa una copia di sicurezza prima e lascia pronto il ritorno alla versione precedente. Se l'installazione non parte, torna da solo alla versione di prima (è successo il 10/12 alle 22:25, con il sito fermo circa 3 minuti). Prima di una prova nuova si controlla quale commit è acceso.

Dal 10/12 pomeriggio modelli e computer sono come nell'originale: l'elenco dei fornitori è aperto, API e worker escono verso Internet, i computer di squadra girano in Docker sul server con un tetto per persona e per spazio. Nessun modello vero è collegato: lo collega l'owner da Impostazioni → Modelli. Al primo avvio lo schermo del computer può dire «Impossibile connettersi» per meno di un minuto.

Computer dell'agente, dal 12/12: un computer nuovo deve mostrare la scrivania XFCE in italiano, il browser «Agente» e nessun «rakazo»; insegnando un'attività, clic, testo, Invio, scorrimento e trascinamento devono arrivare in ordine. Va provato anche un computer già usato prima del 12/12: i programmi installati dall'agente devono funzionare ancora.

Coda dei messaggi: serve un account con un modello (anche il finto). Mentre il bot risponde si scrivono due messaggi; devono partire uno alla volta, nella loro chat, e si devono poter modificare o mandare subito.

App per Mac: il server serve il file di installazione e gli aggiornamenti. Con un'app installata più vecchia, «Verifica aggiornamenti…» nel menu deve trovare la versione nuova, scaricarla e proporre il riavvio. Cloudflare tiene in cache il file di installazione per 4 ore (il manifesto degli aggiornamenti no): un file nuovo per la prima installazione può arrivare in ritardo.

Dal 9/12 il tunnel del Koala usa http2 invece di QUIC: con QUIC metà delle richieste restava ferma da 2 a 30 secondi, anche con il server a riposo. Dopo molti accessi di fila il login risponde «Too many requests» per circa 15 minuti: è un limite dell'originale, si aspetta. Una chat rifiutata dopo una prova a mano può dipendere dallo stato lasciato dalla prova (un file Riservato nella chat, un bot senza concessione): si riprova in una chat nuova.

L'azienda di prova è Studio Acero. La titolare è Nora, il membro è Ada, l'ospite è Ivo, la commercialista è Elena. Per cambiare persona si usa una finestra in incognito. Il primo account lo crea l'operatore con il comando dell'originale nel container API. La password ha almeno 16 caratteri. Con la posta spenta e le iscrizioni chiuse il server non crea account pubblici e non manda link di recupero.

Controlli, nell'ordine della guida:

1. Accesso con email e password. Uno sconosciuto vede solo il modulo di login.
2. Nuova organizzazione Studio Acero. Due spazi, Interno Acero e Area ospiti. Un messaggio di uno spazio non compare nell'altro.
3. Ada entra come membro e viene invitata in Interno Acero. Ivo entra solo in Area ospiti, senza diventare membro. Elena resta fuori da azienda e spazi.
4. Due bot, Cedro e Olmo. La concessione del modello finto `cedro` vale per Ada e per Cedro. Ada riceve la frase fissa di prova. Olmo, senza concessione, viene rifiutato e il modello non viene chiamato. Il codice è sul server da `c9426cd5f1`; il collaudo completo del passo è stato fatto sul Mac, con Chromium e lo stack isolato.
5. Citazione in chat e gruppo con almeno due bot. Il giudice automatico è spento. La chat privata del bot tiene testo e bozza separati tra Nora e Ada. Il computer del bot e la messaggistica restano spenti.
6. Una routine giornaliera si esegue subito e lascia la risposta finta in chat. Un file di testo inventato resta nello spazio giusto dopo il ricaricamento. Il modello finto non crea pagine.
7. Un file Riservato non parte verso il modello. Resta leggibile a chi ne ha diritto. Una destinazione fuori elenco viene rifiutata. Con le uscite chiuse non si dimostra una consegna esterna.
8. Progetto Bilancio Acero, una fonte di testo privata, squadra Conti Acero con Cedro coordinatore e Olmo nel ruolo Controllo. Il codice è sul server da `c9426cd5f1`; il collaudo completo del passo è stato fatto sul Mac, con Chromium e lo stack isolato.
9. Pratica Chiusura Acero. La fonte privata entra. La fonte riservata no. Elena accetta l'invito e vede solo quella pratica. Ivo, non invitato, vede «Invito non disponibile.» Il codice è sul server da `c9426cd5f1`; il collaudo completo del passo è stato fatto sul Mac, con Chromium e lo stack isolato.
10. Un foglio di memoria in Interno Acero si ritrova con la ricerca. Dallo spazio ospiti Ivo vede che la memoria è riservata allo spazio. Valeva per `480d5139cb`. Da `83c2e1970c`, senza Arkbrain, la pagina Memoria è nascosta: si controlla invece che il bot non legga né cambi gli appunti dello spazio quando scrive Ivo, che Ivo non cambi le istruzioni dei bot dello spazio ma possa modificare un bot creato da lui, e che chi lascia lo Studio riceva la ricevuta con il nome dello spazio.
11. Il tema scuro resta dopo il ricaricamento. Naso, orecchie o pelo dell'agente restano. La Guida cerca un capitolo. Novità può essere vuota.
12. Officina, se Johnny è acceso: un tavolo e un messaggio. Il modello finto da solo arriva al messaggio. Per la risposta di Johnny servono prima l'account del revisore e il ponte; lo scenario separato usa anche un revisore finto. Oggi sul server Johnny è spento, quindi questo passo non si chiude.
13. Lingua, fuso e utilizzo. La Cassaforte resta vuota. La voce dei fornitori risulta spenta. Da `8c8b642845` in Impostazioni c'è «Computer dei bot nuovi», per l'azienda e per lo spazio: un bot nuovo prende il computer di squadra o quello privato secondo la scelta, e lo spazio vince sull'azienda.

Da `54fd587014` l'ospite Ivo non può creare, cambiare o togliere competenze (risposta 403); da `51a9de9855` non vede più «Competenze» e «Nuova skill» nel menu. In una chat Riservata, da `51a9de9855`, notifiche, anteprime e chiamate mostrano solo un testo generico e la chat non si esporta.
14. Strada A: Labs, bacheca e messaggi brevi si aprono. Non si aggiungono credenziali vere. Se l'operatore ha acceso una connessione personale di prova, spegnere «Abbonamenti e chiavi personali» ferma quel modello. Un allegato Riservato non arriva al modello né a uno strumento.
15. Voce, con dati inventati. Il compositore vuoto mostra il microfono; su web e app per computer la cornetta apre **Voce**. Senza fornitore, «Leggi ad alta voce» usa la voce del browser. In una chat Riservata, o non ancora classificata, dettatura e chiamata al bot usano solo il riconoscimento del dispositivo: se non c'è, il microfono resta spento con un avviso, e al servizio vocale non arriva audio. Se la chat diventa Riservata con il microfono aperto, la frase in corso può ancora uscire: si chiude e si riapre il microfono. Fuori dalle chat Riservate, su iPhone il riconoscimento può passare da Apple: non è una prova offline. La voce con audio vero non è ancora provata.

Una prova già fatta con Chromium, quattro sessioni e il modello finto, è arrivata dall'accesso fino al tavolo di Officina. Restano la consegna verso un servizio vero, le azioni di un modello vero, il ripristino delle revisioni e i telefoni fisici.

## Sui telefoni

Il 17/12 Secondfire è stata installata tramite Xcode su un iPhone fisico con account Apple gratuito. Usa lo stesso server di prova dell’app per Mac. Il titolare ha verificato la nuova posizione dello stato della chat e il layout di Computer del team. Sul Mac è installata l’app di prova 0.32.0. La prova di aggiornamento automatico dal canale remoto resta da fare per questa versione. Fonti: voci 410, 430, 443 e 456.

Il prototipo Freefall si prova a parte, nel laboratorio con un computer simulato. In Chromium, con schermo da iPhone 15, «Scorri giù» e «Stop» hanno funzionato senza inviare comandi al computer. La prova in Safari su iPhone fisico resta da fare. Fonte: voce 459. [Decisione sul prototipo](./decisioni.md#18122026--freefall-sui-computer-di-secondfire-e-sui-dispositivi-personali)

I pacchetti storici erano stati rifatti l'8/12 dal commit `d5c12daf2a`, con la voce nuova (commit locale `c54b305e7f`). Non risultano provati su un iPhone o un Android fisico. Non contengono le correzioni del 10/12 sulle chat Riservate (chiamate solo sul dispositivo, avviso Android per la lingua da scaricare) né quelle successive: per provarle vanno rifatti da un commit recente del ramo. I passi oggi stanno in `docs/koala/PHONES.md`, in inglese. La firma iOS e l'installazione restano da fare. L'account Apple è quello gratuito: il profilo personale dura 7 giorni e si rinnova collegando di nuovo il telefono.

L'app punta al server di prova e si costruisce con `EXPO_PUBLIC_KOALA_PILOT=1`. Sul Mac servono Node `^24.15.0` oppure `>=26.0.0`, e pnpm `12.18.0`. Scrivere solo «Node 24» ammette versioni troppo vecchie.

iPhone. Nella copia preparata negli artefatti, `koala-team-xcode`, si apre `apps/mobile/ios/KoalaTeam.xcworkspace`. La copia contiene anche la patch di `expo-speech-recognition` per la dettatura solo sul dispositivo; lo workspace non è tracciato da Git. Da una copia pulita si rigenera come descritto in `PHONES.md`. In Xcode si entra con l'Apple ID, si firma in automatico con il Personal Team e si lancia in Release sull'iPhone collegato col cavo. Il bundle della copia preparata è `com.koalamanager.team.pilot`. Se si rigenera il progetto, si sceglie un identificatore proprio e si tolgono le capacità che il profilo gratuito non copre: notifiche push, gruppi di app, domini associati e Sign in with Apple. I passi sono in `PHONES.md`.

Android. Il pacchetto da provare è `koala-team-arm64.apk` negli artefatti della separazione, cartella `telefoni`, costruito da `d5c12daf2a`, pacchetto `com.koalamanager.team`, firma di debug. Accanto resta quello precedente, con `-c9426cd5f1` nel nome. Un altro file con lo stesso nome sta nella cartella artefatti `strada-a` ed è più vecchio: non va scambiato. Si controlla il riassunto SHA-256, si copia sul telefono e si installa. Un'app vecchia con lo stesso nome e un'altra firma va tolta prima.

Prima di consegnare un pacchetto si lancia `python3 apps/secondfire/check-mobile-package.py` sul file APK o sulla cartella `KoalaTeam.app`.

Sui due telefoni l'owner controlla accesso, cambio di spazio, ruoli, pratica condivisa con una risposta, Memoria, Aspetto, dettatura, lettura e chiamata al bot, anche in una chat Riservata (solo riconoscimento del dispositivo). Fuori dalle chat Riservate, su iPhone il riconoscimento può passare da Apple: non è una prova offline. La voce dei fornitori resta spenta. Annota modello del telefono, versione del sistema, commit e esito di ogni passo.

## Che cosa non chiude il passaggio

Fornitori veri e Koala Gateway. Telefoni fisici. Johnny acceso. App desktop firmata. Un trasferimento dei dati del Koala di oggi chiede una decisione a parte e una prova su dati inventati.
