# Provare Koala Team

Apri [Koala Team di prova](https://test.koalamanager.com) quando l’operatore avrà installato il candidato. Usa solo dati inventati. In questa guida l’azienda è **Studio Acero**, la titolare è **Nora**, il membro è **Ada**, l’ospite è **Ivo** e la commercialista è **Elena**. Per cambiare persona usa una finestra in incognito o un profilo del browser separato.

## 01 · Primo accesso

Su un database vuoto l’operatore crea il primo account con il comando dell’originale `node dist/cli/bootstrap-owner.js` nel container API, passando in privato `OWNER_EMAIL` e `OWNER_PASSWORD`. La password deve avere almeno 16 caratteri. Usare il login applicativo del container. Non inserire password nel repository e non aprire le iscrizioni. [Installazione e comando completo](./passaggio.md)

1. Su **Accedi a Koala Team**, compila **Email** e **Password** e premi **Accedi**.
2. Entra nello spazio personale. Il primo accesso prepara il bot **Chief** nello spazio **Personal**. Prima della concessione del modello può comparire un errore del provider.
3. Controlla che l’accesso anonimo mostri il modulo di login. Con posta spenta e iscrizioni chiuse il server non crea account pubblici né invia link di recupero.

## 02 · Azienda e spazi

1. Apri il menu del profilo in basso, entra nella voce con il nome dell’organizzazione corrente e scegli **Nuova organizzazione**.
2. In **Crea organizzazione**, scrivi `Studio Acero` in **Nome** e premi **Crea**. Dovresti entrare nell’organizzazione appena creata.
3. Nella barra laterale apri **Crea** (il **+**), poi **Nuovo spazio privato**. Crea **Interno Acero** e **Area ospiti** con **Crea spazio**.
4. Passa da uno spazio all’altro dalla barra laterale. Un messaggio, un bot o una fonte di **Interno Acero** non devono apparire in **Area ospiti**.

## 03 · Membro, ospite e commercialista senza posta

Fai creare al gestore anche gli account di Ada, Ivo ed Elena con lo stesso comando, uno per indirizzo. Il comando inizializza il loro spazio personale e verifica l’account localmente. Consegna a ogni persona la sua password separatamente. L’account deve già esistere per usare un invito. [Account dell’originale](../self-host-accounts.md#set-up-a-team)

1. Nel profilo apri **Impostazioni**, poi **Organizzazione**. Apri **Membri**, scrivi l’email di Ada e premi **Invita**. Con posta spenta il link viene copiato subito. Per copiarlo di nuovo apri **Azioni per ada@example.test** e scegli **Copia link di invito**.
2. Nella finestra di Ada apri il link, accedi con la stessa email e premi **Unisciti**. La titolare deve vedere Ada in **Membri**. Il ruolo normale è **Membro**. Ogni account inizializzato dal comando si chiama **Account**. Per riconoscerlo, accedi come Ada, apri **Impostazioni**, poi **Generale**. In **Account** premi **Modifica**, scrivi `Ada` in **Nome** e premi **Salva**. Da titolare, passa il puntatore sulla riga **Interno Acero**, apri **Impostazioni per Interno Acero**, scegli **Invita** e seleziona Ada.
3. Nelle impostazioni di **Area ospiti** scegli **Invita**, poi **Copia link di invito**. Fai aprire il link nella sessione di Ivo e premi **Unisciti**. Ivo deve vedere **Area ospiti** e i suoi spazi, senza entrare in **Interno Acero** o diventare membro dell’azienda. Il link di spazio vale una volta e scade dopo sette giorni.
4. Lascia Elena fuori da azienda e spazi. La commercialista riceve il solo invito alla pratica del passo 09. È un accesso alla conversazione, senza promozione a un ruolo dell’azienda.

## 04 · Bot e modello aziendale

1. In **Interno Acero**, dal **+** scegli **Nuovo bot**. Scrivi il **Nome** e premi **Crea** per ognuno dei due bot, **Cedro** e **Olmo**. Il bot è l’agente che risponde in chat. Puoi rinominarlo dal suo pannello.
2. Dal profilo apri **Modelli aziendali**. Apri **Nuova concessione**. Scegli **Modello** `cedro`, **Persona** `Ada` e **Agente** `Cedro`. Premi **Concedi modello**. Devono comparire due righe, una per la persona e una per l’agente. Per provare anche come titolare, ripeti per Nora.
3. Nella sessione di Ada apri Cedro e scegli il modello dal compositore o dal pannello del bot. Scrivi `Rispondi con una frase di prova.` e invia. Il finto Cedro restituisce sempre **Risposta di prova di Cedro.** Il contenuto non misura comprensione, ragionamento o uso di strumenti.
4. Apri Olmo e prova a usare lo stesso modello. Senza concessione all’agente il turno deve essere rifiutato, senza chiamare il modello. In chat compare **Il provider del modello ha restituito un errore.** In **Gestisci revoche** puoi togliere la concessione e riprovare con Cedro.

## 05 · Chat, gruppi e privacy

1. Apri Cedro e invia un secondo messaggio. Apri il menu di un messaggio e prova la risposta citata. Devi vedere il riferimento al messaggio scelto nel compositore.
2. Dal **+** scegli **Nuova chat di gruppo**. Compila **Nome**, seleziona almeno due bot e premi **Crea gruppo**. Il gruppo deve comparire nello spazio. Per chiedere una risposta, menziona un bot concesso. Le risposte automatiche selezionate dal giudice a modello sono spente.
3. Per la nuova funzione originale di chat privata, premi il nome del bot in alto, apri **Impostazioni** e trova **Conversazioni**. Scegli **Privata per membro** e conferma con **Rendi privata**. Quando il bot è privato, aprilo con Nora e Ada e scrivi due testi diversi. Ognuna deve ritrovare il proprio testo e la propria bozza. File, memoria e routine della chat privata non devono apparire nella chat dell’altra persona. Il computer privato e le app di messaggistica restano spenti.

## 06 · Routine, file e pagine

1. Clicca sul nome del bot in alto. In **Routine** apri **Nuova routine**. Inserisci **Nome** e **Istruzione**, poi **Aggiungi trigger**. Scegli **Secondo una pianificazione**, poi **Ogni giorno**. Imposta un orario di prova e premi **Salva**. Usa **Esegui ora**. L’esecuzione deve comparire nella cronologia e la risposta finta nella chat prevista. Se compare la scheda **Su cosa vuoi che inizi?**, puoi chiuderla. Il testo nella scheda può arrivare in inglese dal modello di prova. Le routine che sorvegliano fonti esterne non possono funzionare con questa configurazione.
2. Nel compositore premi **Allega file** e scegli un file di testo inventato, per esempio `campione-acero.txt`, e invialo. Verifica che il file si apra dalla chat e resti dopo il ricaricamento. Dal profilo apri **Artefatti** e controlla che il file sia nello spazio corretto.
3. Controlla le pagine e gli artefatti dallo spazio che li contiene. Un file o una pagina di un altro spazio deve restare fuori dalla vista. Il finto modello non crea una pagina né esegue azioni per costruire artefatti.

## 07 · Livelli e approvazioni

1. Apri **Livelli e approvazioni**. In **Livelli dei documenti**, scegli **Riservato** per `campione-acero.txt`. Verifica che il blocco del livello Riservato risulti sempre attivo.
2. Torna alla chat e prova a inviare il documento riservato. L’invio al modello deve essere rifiutato. Il file deve restare leggibile alle persone che ne hanno il diritto.
3. Se appare **Richiedi invio**, prova una destinazione inventata fuori dall’elenco autorizzato dell’installazione. Il server deve rifiutarla. Con le uscite chiuse la prova non può dimostrare la consegna a un servizio esterno.

## 08 · Progetti e squadre

1. Dal profilo apri **Progetti**, poi **Nuovo progetto**. In **Nome** scrivi `Bilancio Acero` e premi **Crea progetto**. Il progetto deve essere selezionabile in **Progetto**.
2. Scegli **Aggiungi una fonte di testo**. In **Titolo** scrivi `Calendario Acero`, in **Testo** scrivi `Il fascicolo di prova scade venerdì.`, seleziona **Privato** e premi **Aggiungi fonte**. Sotto **Fonti** apri il titolo e verifica che compaia il testo.
3. Apri **Squadre**, poi **Nuova squadra**. In **Nome** scrivi `Conti Acero`, scegli **Cedro** come **Coordinatore**, seleziona **Olmo** in **Agenti della squadra** e premi **Crea squadra**. Espandi **Conti Acero**. Cedro deve risultare **Coordinatore**. Con **Assegna un ruolo**, scegli Olmo, scrivi `Controllo` e premi **Salva ruolo**.

## 09 · Pratica con la commercialista e rifiuto all’ospite

1. In **Pratiche** apri **Nuova conversazione**. Inserisci un **Nome** come `Chiusura Acero`, scegli **Pratica** in **Tipo di chat** e seleziona **Bilancio Acero** in **Progetto**. Premi **Apri chat**. Il nome deve comparire in **Conversazione**.
2. In **Messaggio** scrivi un testo inventato e premi **Invia messaggio**. Con **Aggiungi una fonte di testo** prova una fonte **Privato**, poi una **Riservato**. La fonte privata ammessa deve apparire. La fonte riservata deve essere respinta per la chat con la commercialista.
3. Apri **Inviti alla pratica**. In **Email dell’ospite** indica Elena e premi **Prepara invito**. Premi **Copia link di invito** e consegna il link a Elena.
4. In incognito, accedi come Elena, apri il link e premi **Accetta invito alla pratica**. Deve vedere **Chiusura Acero**, i messaggi e le fonti condivise in quella pratica. Non deve vedere **Interno Acero**, le altre pratiche, le squadre o la memoria interna. Nella sessione di Nora l’invito deve risultare **Accettato**.
5. Con Ivo, che non è stato invitato, apri lo stesso link. Deve apparire **Invito non disponibile.** I messaggi e le fonti di **Chiusura Acero** restano fuori dalla vista.
6. Seleziona **Modello per la pratica** solo se serve una risposta dell’agente. Il modello richiede concessione e deve rispettare i livelli. **Chiedi all’agente** con il modello finto verifica il percorso di richiesta, senza misurare la qualità della risposta.

## 10 · Memoria

1. Torna a **Interno Acero**. Apri **Memoria** e **Nuovo foglio**. In **Titolo** scrivi `Calendario Acero`. In **Testo** scrivi `Il fascicolo di prova scade venerdì.` e premi **Salva**. Scrivi `fascicolo` in **Chiedi alla memoria** e premi **Cerca**. Apri **Calendario Acero · Foglio** sotto **Fonti** e confronta l’estratto con il testo salvato.
2. Apri **Memoria** dallo spazio ospiti nella sessione di Ivo. Deve apparire **La memoria è riservata allo spazio.** e il testo interno resta fuori dalla vista. Il modello finto non dimostra l’affidabilità della ricerca per significato.
3. In **Impostazioni memoria** verifica lo stato dello scrittore. Lascialo spento se vuoi una prova di sola lettura. Se lo abiliti, prova **Condividi un estratto** su una fonte ammessa e confronta il testo pubblicato con quello approvato. Le fonti private senza permesso non devono diventare comuni. La memoria esterna è disponibile quando l’operatore collega un fornitore. Nel preset di prova non è collegata.

## 11 · Aspetto, Guida e Novità

1. Apri **Aspetto**. In **Tema** scegli **Scuro**, ricarica la pagina e verifica che il tema resti. Torna a **Chiaro** o **Sistema**.
2. Scegli un **Agente**, cambia **Naso**, **Orecchie** o **Pelo**, premi **Salva aspetto** e ricarica. Devi ritrovare la scelta e vedere il disegno aggiornato.
3. Apri **Guida**, usa **Cerca nella Guida** e apri un capitolo. Una parola senza corrispondenze deve mostrare **Nessun capitolo trovato.**
4. Apri **Novità**, poi **Leggi la novità** se l’operatore ha caricato una voce finta. Senza voci compare **Nessuna novità pubblicata.**

## 12 · Officina

1. Con Johnny abilitato dall’operatore, premi **Officina**. Premi **Nuovo tavolo**, scrivi `Prova Acero` in **Nome del tavolo** e premi **Crea tavolo** lasciando **Solo Johnny**. Premi **Ho capito**, descrivi il rifiuto del documento riservato in **Messaggio al tavolo** e premi **Invia**.
2. Il messaggio deve apparire nella conversazione. La risposta di Johnny richiede un account revisore e il ponte; il semplice modello finto non simula il revisore. Nello scenario insieme, con revisore finto, la richiesta si apre, viene presa in carico e torna nella chat. Il flusso non concede automaticamente accessi o modelli.

## 13 · Impostazioni e accessi dell’originale

1. Nel menu account apri **Impostazioni**, poi **Generale**. In **Preferenze** verifica **Lingua** e **Fuso orario**. Il fuso deve coincidere con quello mostrato in **Quando eseguire** nella routine.
2. In **Utilizzo** controlla i turni dopo la prova con Cedro. Con il modello finto puoi controllare le voci d’uso quando disponibili, senza misurare spesa reale.
3. In **Approvazioni** verifica le regole del tuo account. **Cassaforte** conserva gli accessi che i bot potrebbero usare. Lascia vuoti gli accessi esterni in questa prova. Il percorso Koala per il passaggio di un documento è **Livelli e approvazioni**.
4. Dal menu del profilo apri **Artefatti** e **Pagine condivise con te**. Gli artefatti appartengono allo spazio selezionato. La pagina delle condivisioni elenca ciò che ti è stato condiviso e può essere vuota. In **Impostazioni → Generale → Dati**, **Esporta** avvia l’esportazione del tuo account. Usa solo il profilo inventato.
5. Le voci originali **Modelli** e **Voce** sono ancora nel menu. Nel preset il catalogo live, i fornitori vocali e i modelli esterni sono spenti dalla configurazione. Il computer del bot mostra **I computer sono disattivati su questo server.** Per capire quali servizi si possono riattivare, consulta l’[inventario](./inventario-originale.md).

## 14 · Labs, integrazioni e abbonamenti personali

1. Apri **Impostazioni → Labs**. Prova **Bacheca** per la bacheca e **Messaggi brevi** per le risposte brevi. Sono due funzioni dell’originale.
2. Apri **Connetti app** dalla barra. Con le uscite chiuse puoi consultare i collegamenti disponibili senza aggiungere credenziali reali. Con un servizio finto autorizzato, prova un’azione con dati inventati e controlla che arrivi soltanto al servizio previsto.
3. Con una connessione personale di prova configurata dall’operatore, invia un testo inventato da Ada. Da Nora spegni **Abbonamenti e chiavi personali** in **Modelli aziendali** e riprova nello stesso spazio e in un secondo spazio della stessa azienda. Il turno con il modello personale deve fermarsi. Ripeti con Cedro per verificare la concessione aziendale. Riaccendi l’interruttore e riprova il modello personale.
4. In una chat di prova separata, classifica un allegato come **Riservato**. Riprova con la connessione personale e con uno strumento MCP finto. Controlla che l’allegato resti leggibile da chi è autorizzato e che il modello e lo strumento non ricevano il contenuto.
5. Prova la voce con dati inventati, prima in un filo senza allegati Riservati e poi nel filo del punto 4.
   - **Con il preset e senza fornitore.** Apri una chat con un bot. Controlla che il compositore vuoto mostri il microfono e che su web e desktop la cornetta apra **Voce**. Nel menu di una risposta del bot scegli **Leggi ad alta voce**, ascolta nella lingua dell’app e premi il quadrato per fermare. Dopo aver classificato l’allegato come Riservato, prova nel filo già aperto. Se il browser ha una voce locale, deve usare quella. Se ha solo voci online e il comando è ancora visibile, deve apparire «In questa chat serve una voce disponibile sul dispositivo». Ricaricando il filo, il comando scompare. La prova automatica simula il caso con sole voci online, anche su Mac dove sono disponibili voci locali. La lettura automatica dei bot richiede una voce server.
   - **Dettatura locale.** Prova il microfono in un filo Riservato. Con una lingua disponibile sul dispositivo compare il testo dettato. Se il dispositivo non supporta il riconoscimento locale per quella lingua o l’app desktop è troppo vecchia, il microfono resta spento e appare un avviso.
     - **Chrome.** Usa una versione con riconoscimento locale. Se Chrome indica che puoi scaricare la lingua, esegui il codice qui sotto nella console della scheda di prova. Poi fai clic in un punto vuoto della pagina. Il clic avvia il download. Aspetta che la console mostri `true`, quindi riapri il microfono. [Installare i pacchetti lingua di Chrome](https://developer.mozilla.org/en-US/docs/Web/API/SpeechRecognition/install_static)

       ```js
       document.addEventListener("click", () => {
         SpeechRecognition.install({ langs: ["it-IT"] }).then(console.log, console.error);
       }, { once: true, capture: true });
       ```

     - **iPhone.** Serve una nuova build nativa con la patch di `expo-speech-recognition`. Nega il permesso per la voce o per il microfono e controlla che l’avviso indichi le impostazioni del dispositivo.
     - **Android.** Servono Android 13 o successivo e la lingua scaricata.
     - **Livello ignoto.** Apri il filo in Chrome e blocca la richiesta `threads/get` dal pannello Rete prima di premere il microfono. Controlla che al servizio vocale non arrivino audio o richieste di trascrizione.
     - **Cambio di livello.** Koala controlla il livello quando apri il microfono. Se il filo diventa Riservato mentre stai dettando o parlando con un bot, il servizio di riconoscimento può continuare a ricevere l’audio fino alla chiusura del microfono. Chiudi e riapri il microfono per usare solo il dispositivo.
   - **Preparazione dell’operatore.** In un’installazione isolata imposta `MCP_ALLOW_PRIVATE_ENDPOINT=true` per ammettere il fornitore vocale finto locale e `VOICE_SUMMARY_MIN_CHARS=100` per fare scattare il riassunto sopra 100 caratteri pronunciabili. Usa `AGENT_RUNTIME=pi` e configura per l’agente un collegamento personale di prova o un modello finto di installazione, come indicato nei [limiti dei lavori ausiliari](./passaggio.md#limiti-noti). Con `AGENT_RUNTIME=scripted` il riassunto è spento. Configura da **Voce** il servizio finto compatibile con OpenAI, con sintesi e trascrizione attive, scegli una voce e concedi l’uso richiesto. Nei container il servizio finto deve essere raggiungibile dall’API, anche con le reti del preset isolate. Lascia disattivata la telefonia.
   - **Filo senza allegati Riservati.** Fai leggere una risposta breve e una sopra soglia. Controlla che al servizio vocale arrivino rispettivamente la risposta e il riassunto. Sul web, con il compositore vuoto e senza allegati o competenze selezionate, detta una frase e controlla che appaia in chat come messaggio già inviato. Sul telefono, detta una frase e controlla che compaia nel compositore. Su Chrome desktop la dettatura prova prima il riconoscimento del browser. Per provare la trascrizione del server, usa un browser privo di Web Speech con accesso al microfono, oppure fai eseguire all’operatore questo comando nella console della scheda Chrome di collaudo prima di premere il microfono. Ricaricando la pagina si ripristina il riconoscimento del browser. Nell’app del telefono, per provare il fornitore, disattiva la voce del dispositivo in **Voce**.

     ```js
     for (const name of ["SpeechRecognition", "webkitSpeechRecognition"]) {
       Object.defineProperty(window, name, { value: undefined, configurable: true });
     }
     ```

   - **Filo con allegato Riservato e fornitore collegato.** Usa una risposta di prova già presente nel filo. La lettura tramite il server deve essere rifiutata. La dettatura deve cercare solo un riconoscitore locale anche quando il fornitore sa trascrivere. Controlla i registri del servizio vocale e del modello finto. In **Voce**, l’anteprima continua a funzionare con una frase campione del server.
   - **Cornetta nel filo Riservato.** Prova una chiamata al bot sul telefono con la voce del dispositivo. In Chrome e nell’app desktop collega prima la voce finta della preparazione. Prova anche a rispondere a uno squillo con quella voce. Con il riconoscitore locale disponibile, pronuncia una frase di prova e controlla che compaia nel testo della chiamata. La sintesi del server può essere rifiutata, compreso il saluto. Ripeti senza il riconoscitore locale. Il microfono deve rimanere silenziato e mostrare lo stesso avviso del compositore, anche se il saluto fallisce. Con la chiamata aperta e il microfono silenziato, cambia il livello dell’allegato in Riservato e riattiva il microfono. Il vincolo deve valere alla riapertura. Controlla che non parta alcuna richiesta di trascrizione al fornitore.
   - **Pilota spento.** Esegui lo stesso collaudo con una build senza pilota. Senza voce pronta sul server il browser non offre **Leggi ad alta voce**. L’interruttore originale `PHONE_CALLS_ENABLED` continua a decidere la presenza del microfono e della cornetta. La dettatura segue le impostazioni e i riconoscitori originali. Se colleghi una build Koala a un server con il pilota spento, la build tratta il livello di ogni filo come ignoto e chiede il riconoscimento locale.
   - Con il pilota acceso, Exact e l’estensione Apple Watch inviano richieste vocali senza indicare il filo. Il server le rifiuta anche nei fili senza allegati Riservati.
   - Sul telefono, con il pilota acceso, se il filo non è ancora caricato serve una connessione a Koala per avviare una chiamata al bot con un fornitore vocale. Se non riesce a verificare il filo, la dettatura usa solo il dispositivo.
6. Dal menu verifica **Scarica l’app mobile**, **Documentazione** e la **Guida alla configurazione** del computer. Devono aprire la Guida di Koala.

## Esito del collaudo precedente

Chromium ha eseguito i passaggi con quattro sessioni separate e account inventati, dall’accesso fino al tavolo di Officina. La prova ha usato il preset di produzione Koala, lo stack Compose isolato e un modello finto su loopback. Le schermate numerate `01`–`13` sono in `$HOME/orca/artifacts/koala-manager/separazione-modifiche/guida/`. La correzione `443e3280c` ha ripristinato dal browser l’invio dei moduli di progetto, squadra, concessione, pratica e invito. Vedi anche la [misura dell’unione](./misura.md#quinta-unione-reale).

Lo scenario insieme ha verificato il rifiuto del documento allegato prima della chiamata al modello e la risposta di Johnny tramite il ponte finto. La prova manuale ha verificato il livello e il suo interruttore, il rifiuto della fonte Riservata in pratica e l’invio al tavolo. Restano da provare la consegna autorizzata verso un servizio, le azioni generate da un modello reale, il ripristino delle revisioni e il test sui dispositivi fisici. Le prove con dati inventati non hanno scaricato un export account, installato competenze o modificato le regole della Cassaforte. Per installare i pacchetti, vedi [Telefoni](./telefoni.md).

Per i servizi che restano spenti e le condizioni per abilitarli, vedi [Inventario dell’originale e del pilota](./inventario-originale.md).
