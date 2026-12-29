import { spaceLabel } from "./look/look.js";

export const guide = [
  [
    "primi-passi",
    "Primi passi",
    `Secondfire è lo spazio di lavoro della tua azienda. Nella barra vedi solo gli agenti dello spazio scelto a cui hai accesso. Per usare un agente di un altro spazio, cambia spazio. Scrivigli come scriveresti a un collega. Per esempio: «Riassumi i prossimi passi per il progetto Acero».

## Dove trovare le funzioni
Dal menu dell’account apri **Progetti**, **Pratiche** e **Squadre**. In fondo trovi **Guida** e, quando ci sono avvisi, **Novità**.

In **Impostazioni → Labs** trovi **Bacheca**, per i ticket, e **Messaggi brevi**, per le risposte degli agenti. **Connetti app** apre le integrazioni. I collegamenti esterni richiedono un fornitore e l’accesso abilitati sul server.

## Collegare un’app dalla chat
Se l’agente ti chiede di collegare un’app, la scheda ha **Connetti**. Se l’app è dell’organizzazione, la scheda dice **Organizzazione** e il pulsante è **Riconnetti**.

Se la scheda chiede un accesso tuo, mostra **URI di reindirizzamento**, **ID client** e **Segreto client** oppure **Segreto client (facoltativo)**. Copia l’indirizzo nell’app, compila i campi e premi **Salva e accedi**. **Annulla** chiude il modulo senza collegare.

Anche sul telefono puoi autorizzare il collegamento dalla chat. Apri la scheda, accedi nel browser e torna alla chat. Se annulli l’accesso, puoi riprovare.

Per Acero, collega l’app solo se la pratica può usare quei dati. Un testo Riservato non entra da un servizio esterno.

## Integrazioni dell’organizzazione
Se gestisci l’organizzazione e hai uno spazio attivo, apri **Impostazioni → Organizzazione → Integrazioni**. Per ogni voce vedi quanti membri hanno un collegamento personale e quanti collegamenti sono condivisi. Il conteggio dei membri esclude gli ospiti.`,
  ],
  [
    "nuovo-aspetto",
    "Nuovo aspetto",
    `Sul web e nell’app per computer puoi provare il nuovo aspetto di Secondfire. Aggiunge la pagina **Inizio** e, a sinistra, una barra con i nomi. Sul telefono non cambia niente.

## Accendere e spegnere
Apri **Impostazioni → Generale** e, sotto **Aspetto**, accendi **Nuovo aspetto**. Per tornare a prima, spegnilo nello stesso punto.

Puoi farlo in qualsiasi momento. Il testo che stai scrivendo resta nella chat e una chiamata aperta continua. La scelta vale per il tuo account, in questa finestra e in quelle che apri dopo. Le finestre già aperte restano come sono.

## Che cosa trovi in Inizio
- **Richieste per te** raccoglie le schede da leggere e i bot che ti aspettano al computer. Con **Leggi e decidi** apri la scheda prima di scegliere.
- **Al lavoro adesso** mostra chi sta lavorando e che cosa fa. Con **Tutti** vedi l’elenco completo.
- **Ultime chat concluse**: i lavori finiti da poco.
- **Più tardi oggi** e **Domani**: le automazioni che partono da sole.
- **Oggi** mostra la giornata di ogni bot, ora per ora. Con il pulsante accanto al titolo apri l’elenco con gli orari e i dettagli.

Se un lavoro di oggi non è riuscito, Inizio lo dice in una riga. Premila per leggere il motivo. Se il lavoro si può ripetere, trovi **Riprova**.

Aprire Inizio non segna nessuna chat come letta. Se leggi **Non aggiornato**, i dati non sono recenti: premi **Riprova**.

Con uno o due bot, ogni bot ha un riquadro dove scrivere. Premi **Continua nella chat** per rileggere il testo e inviarlo. Se due finestre modificano la stessa bozza e ne rimangono due versioni, **Rivedi le bozze salvate** ti permette di scegliere quale usare.

Se i crediti sono finiti, lo leggi in fondo a ogni pagina. Con **Guarda i consumi** vedi come li hai usati. Se gestisci i pagamenti, trovi anche **Aggiungi crediti**.

## Muoversi
In alto a sinistra leggi l’azienda e lo **${spaceLabel}** in cui ti trovi. Premi il nome per cambiarlo in questa finestra. Un punto ambra dice che un bot ti aspetta in un altro ${spaceLabel}. Durante una chiamata puoi annullare il cambio o confermare che vuoi chiudere la chiamata.

**Altro** apre **Progetti**, **Pratiche**, **Squadre** e **Guida**. Il menu dell’account resta in fondo alla lista delle chat.`,
  ],
  [
    "agenti",
    "Agenti",
    `Ogni agente ha un nome e un compito. Dalla scheda puoi cambiare nome, istruzioni e modello.

Sul web e nell’app per computer, trascina gli agenti nella barra laterale per metterli in ordine. Puoi farlo anche in uno spazio diverso da quello aperto. Ogni agente resta nel suo spazio.

Sul web e nell’app per computer, premi **Personalizza avatar del bot** sulla scheda dell’agente. Scegli un oggetto in **Mestieri** o una delle **Forme semplici**, poi scegli il colore. La scelta vale anche per le chat e le notifiche.

Sul telefono premi **Modifica avatar**, scegli forma e colore e premi **Fatto**. Chi può solo usare l’agente non cambia l’immagine.

## Preparare un agente
1. Dal menu **+** crea un agente e dagli un nome.
2. Scrivi il suo compito, per esempio «Raccogli le scadenze di Acero e segnalami quelle in ritardo».
3. Dalla scheda controlla il modello e le istruzioni. Chiedi a chi gestisce lo spazio una concessione se manca.

In **Impostazioni → Generale → Aspetto** il tema può seguire il sistema oppure essere sempre chiaro o scuro.

## Chi può usare un agente
Sul web, nell’app desktop e sul telefono apri la scheda dell’agente e premi **Impostazioni**. In **Condividi** scegli chi lo usa.

**Chi può usarlo** può essere **Tutti nello spazio** o **Persone selezionate**. Con tutti, **Membri dello spazio** è **Può modificare** oppure **Può usare**. Con le persone scelte, chi ha creato l’agente resta **Proprietario**. Premi **Aggiungi persona**. Per ciascuna scegli **Può modificare** o **Può usare**.

Chi può solo usare scrive all’agente. Non cambia nome, istruzioni, modello, strumenti, immagine né computer.

Per limitare alle persone scelte, l’agente deve usare **Proprio computer** e non stare in una chat di gruppo. Altrimenti leggi «Passa a Proprio computer per limitare l'accesso.» oppure «Rimuovilo dalle chat di gruppo per limitare l'accesso.» Dopo **Persone selezionate**, **Proprio computer** resta acceso.

Se **Conversazioni** è **Privata per membro**, solo chi ha creato l’agente, o chi gestisce lo spazio, può modificarlo. Gli altri possono usarlo. La conferma dice «Ogni membro ha la propria chat.»

Se gestisci l’organizzazione e lo spazio, in un agente con **Privata per membro** puoi aggiungere colleghi che non sono ancora nello spazio. Apri **Membri dell’organizzazione**, scegli **Aggiungi allo spazio** e conferma email e spazio. Ogni collega avrà la propria chat privata con l’agente e vedrà anche gli altri contenuti condivisi dello spazio: usa uno spazio dedicato se deve vedere solo quell’agente.

Solo chi ha creato l’agente, o chi gestisce lo spazio, vede **Condividi**. Un ospite non la vede e non cambia queste scelte. Una chat Riservata segue le impostazioni dell’azienda. Non usa un modello personale che l’azienda ha spento. Il materiale Riservato resta nell’azienda.

Per Acero, lascia l’agente a tutti con **Può usare**. Dai **Può modificare** solo a chi aggiorna le istruzioni.

## Computer dei bot nuovi
Chi gestisce l’azienda sceglie il computer dei bot nuovi in **Impostazioni → Computer**, nel gruppo **Organizzazione**. Chi gestisce lo spazio può scegliere diversamente in **Impostazioni → Spazi**, nella pagina dello spazio. Vale la scelta dello spazio. Se nessuno ha scelto, di solito il bot nuovo usa il computer di squadra, condiviso nello spazio.

L’altra scelta è un computer privato. C’è un limite ai computer privati dell’account. Se il limite è pieno, passa un bot al computer di squadra oppure archivialo, poi riprova.

Nella scheda di un bot che esiste, **Proprio computer** chiede conferma. Premi **Continua** per cambiare. I file restano sul computer dove sono stati salvati. Un ospite non sceglie il computer del bot.

Sul telefono le stesse scelte sono in **Computer** e in **Impostazioni per questo Spazio**.

## Usare il computer dell’agente
Sul web o nell’app desktop, apri la scheda dell’agente. Nella sezione **Computer**, premi **Apri** sull’anteprima. Se il computer è in pausa, premi **Riattiva**. Se l’installazione usa il computer Linux gestito, qui vedi la scrivania in italiano con un’immagine nitida a densità doppia.

La scrivania resta pulita. Le icone sono raccolte al centro della barra in basso: menu delle applicazioni, browser gestito, terminale, gestore file e finestre aperte, con data e ora a destra. L’icona **Browser** apre lo stesso browser gestito che usa l’agente; per file e cartelle usa il gestore file nella barra.

Le miniature e la finestra in sola lettura mostrano **Solo anteprima**, anche sul telefono. Quando apri la finestra o tocchi l’anteprima, Secondfire mette in evidenza **Prendi il controllo** senza inviare clic al computer. Premi **Prendi il controllo** per usare mouse e tastiera.

Se il computer chiede una mano, solo la persona a cui ha chiesto vede **Salta** e **Ho finito**. Un ospite non sceglie il computer del bot. Il materiale Riservato resta dentro l’azienda.

Se il computer del bot si blocca, sul web o nell’app per computer apri il menu delle azioni. Scegli **Forza il riavvio del computer** e conferma con **Forza riavvio**. Il lavoro si interrompe e perdi le modifiche non salvate.

## Computer Linux temporanei
Nella chat dell’app, se l’installazione lo offre, l’agente di un membro dello spazio può usare un computer Linux temporaneo, distinto dal computer dell’agente. Non tiene le credenziali salvate dell’agente e si mette in pausa quando non lavora. L’agente può salvare una base riutilizzabile, senza segreti, per i computer successivi.

Un ospite non lo usa mai. In una chat Riservata questi computer restano bloccati. Da un’app di messaggistica collegata l’agente non li usa.

## Insegnare un’attività
Se nel computer vedi **Insegna un'attività**, premilo, scrivi il risultato che vuoi mostrare e scegli **Avvia registrazione**. Clic, tasti e scorrimenti arrivano più in fretta e nell’ordine in cui li fai.

Se fai troppi gesti di seguito, compare «La coda dei comandi della registrazione è piena. Attendi un momento, poi ripeti l'ultima azione.»

Premi **Interrompi insegnamento** quando hai finito. Secondfire attende i gesti già in coda, chiude la registrazione e torna alla chat.`,
  ],
  [
    "chat",
    "Chat",
    `Apri la chat di un agente, scrivi e invia. Prima di allegare un documento, controlla chi può leggerlo e quale livello ha.

Puoi allegare anche file XML, TSV, YAML o YML, documenti ODT, ODS, ODP e RTF, file firmati P7M, calendari ICS e contatti VCF. Nelle chat private, se il modello lo permette, puoi chiedergli di esaminare anche un audio o un video.

Sul web e nell’app per computer, per eliminare più file insieme apri **Artefatti**, premi **Seleziona**, scegli i file e premi **Elimina gli artefatti selezionati**. Controlla la selezione prima di confermare.

Sul telefono, se un messaggio contiene più foto, aprine una e scorri di lato per vedere le altre. Se la chat non si aggiorna, puoi leggere gli ultimi messaggi caricati e premere **Riprova**.

Se sul telefono leggi «Salvato sul dispositivo. Verrà ritentato alla connessione.», il messaggio è in attesa. Non serve riscrivere il messaggio.

Se sul telefono leggi **Non inviato. Tocca per riprovare**, tocca il messaggio. Sotto il messaggio vedi se il nuovo tentativo è in corso, in coda o fallito.

Sul web e nell’app per computer, dopo un salto a un vecchio messaggio, scorri verso il basso per leggere i successivi. Per tornare in fondo premi **Vai ai più recenti**.

## Fare una domanda a parte
Dopo il primo messaggio nella chat di un agente, scrivi **/btw** seguito dalla domanda. L’agente tiene conto della conversazione fino a quel punto. Per continuare in privato, premi **Chat laterale** sotto il messaggio da cui sei partito. Ogni **/btw** apre una chat separata. Se cancelli la conversazione principale, perdi anche le sue chat laterali.

## Nominare qualcuno in un gruppo
Scrivi **@** e scegli dall’elenco una persona o un bot. Se scegli una persona, un bot con lo stesso nome non viene chiamato. Per chiedere una risposta anche al bot, scegli anche lui.

## Immagini e link
In Secondfire, se al posto di un’immagine vedi il nome del sito, toccalo per caricarla. Nelle schede di prodotti e alberghi, tocca **Mostra foto**. Il sito che ospita le immagini riceve il tuo indirizzo IP. Per caricarle senza toccarle, attiva **Carica automaticamente le immagini web** in **Impostazioni → Generale** sul dispositivo che usi.

Prima di aprire un link esterno dalla chat, Secondfire ti chiede conferma. Controlla la destinazione. **Apri** vale una volta. Con **Apri sempre** seguito dal nome del sito, salti la conferma per quel sito. Per saltarla per tutti i siti, attiva **Apri i link senza chiedere** in **Impostazioni → Generale**.

## Citare più passaggi
Per rispondere a un messaggio intero usa **Rispondi**. Per citarne una parte sul web o nell’app per computer, seleziona il testo e premi **Cita**. Sul telefono apri il menu del messaggio, scegli **Cita**, seleziona il passaggio e conferma con **Cita**.

Puoi aggiungere un commento a ogni passaggio. Premi **Salva** e ripeti la selezione anche su altri messaggi della stessa chat. Invia tutto in una sola risposta, con un massimo di 10 citazioni da 2.000 caratteri ciascuna e 500 caratteri per commento.

## Usare più competenze
Scrivi **/** a inizio riga e scegli una competenza. Ripeti per aggiungerne altre allo stesso messaggio. Quelle già scelte spariscono dal menu. A metà frase, dopo uno spazio, scrivi **/** seguito dalle prime lettere del nome. In una routine puoi richiamare una sola competenza con **/**.

## Scegliere il modello
Quando hai più modelli aziendali concessi, puoi scegliere quello adatto prima di inviare.

Se in quel selettore, o nella scheda dell’agente, compare un programma già sul tuo computer, la riga mostra **Connetti**. Lo vedi sull’app installata sul computer, con un solo account, e solo se **Abbonamenti e chiavi personali** è acceso.

## Dettare o chiamare l’agente
Usa il microfono nel campo del messaggio per dettare. Su web e nell’app per computer, nella chat di un agente, **Avvia chat vocale** avvia una chiamata con lui. Se le chiamate non sono ancora pronte, lo stesso pulsante apre le impostazioni **Voce**. Se la chiamata con quell’agente è già aperta, **Apri chiamata** la riporta in vista.

Sul telefono, lascia vuoto il campo del messaggio e premi **Chiama** nella chat del bot. Sul web e nell’app per computer puoi rispondere alle richieste di approvazione che compaiono nella chiamata.

Nella chat diretta puoi anche rispondere dal vivo a una chiamata dell’agente sul web, nell’app per computer o sul telefono, se il servizio lo consente. Se parli mentre l’agente parla, la sua voce si ferma. Se il servizio invia la trascrizione in tempo reale, vedi le parole mentre parlate. Il testo può cambiare fino alla fine della frase.

Quando avvii una chiamata dal vivo, l’agente può riprendere il filo dagli ultimi due messaggi di testo visibili tra te e lui nella chat corrente. Riceve al massimo i primi 800 caratteri di ciascuno, senza allegati.

Nelle chat Riservate o di livello ignoto la voce deve restare sul dispositivo. Per parlare a turni, il dispositivo deve poter riconoscere la tua lingua e leggere le risposte senza servizi esterni. Se il collegamento dal vivo non riesce, la chiamata può proseguire a turni solo se la configurazione lo permette. Altrimenti si chiude.

## Parlare con ElevenLabs
Se l’installazione consente le chiamate, apri **Impostazioni → Voce**, scegli **ElevenLabs**, inserisci la tua chiave personale e scegli una voce. La voce continua con ElevenLabs non è disponibile nelle chat Riservate.

Avvia la chiamata con **Avvia chat vocale** o, sul telefono, **Chiama**. Puoi dare altre istruzioni mentre il bot lavora. Per fermare il tuo lavoro in quella chat, di’ solo «Stop», «Ferma», «Fermati» o «Basta». **Riaggancia** chiude la chiamata e ferma anche il tuo lavoro. Se cade la linea, controlla la chat. Il lavoro può proseguire.

## Seguire un lavoro
Nella chat diretta, una riga sopra i messaggi indica a cosa lavora l’agente o da chi aspetta una risposta.

Quando l’agente ti aggiorna sul lavoro in corso, continua fino a completare l’incarico. Non serve scrivere «Continua». Se aspetta il risultato di un altro bot, riprende da solo nella stessa chat quando lo riceve. Se gli serve una tua decisione, si ferma e ti fa una domanda. Rispondi nella chat per farlo proseguire.

La ripresa automatica ha un limite di tentativi. Non si applica ai gruppi, alle chat Riservate o agli ospiti.

L’agente può dividere il lavoro fra più collaboratori. Le loro domande arrivano nella chat principale. Mentre un collaboratore aspetta una risposta, l’agente può avviarne un altro. Di norma possono lavorare in quattro alla volta per agente. Chi gestisce il server può cambiare il limite.

## Controllare una bozza
Sul web e nell’app per computer, se l’agente ti mostra una bozza modificabile, controlla il destinatario e il testo. Puoi correggerli prima di inviare o scartare la bozza.

## Usare le app del Mac
Dall’app Secondfire sul Mac, scrivi all’agente in una chat privata e tienila aperta. Per esempio, chiedigli di aggiungere una scadenza al Calendario. Controlla i dettagli sul Mac e conferma o rifiuta. La conferma vale solo per quell’azione. Vale lo stesso per Promemoria, Note, Messaggi, Contatti e Mail.

In Mail l’agente può cercare e leggere email o preparare una bozza. L’invio spetta a te. Puoi anche condividere la tua posizione una sola volta dalla chat.

Se all’avvio del controllo in tempo reale compare **Consenti il controllo in tempo reale a mani libere su questo dispositivo**, puoi lasciarlo spento. Se lo accendi, l’agente può passare da un’app all’altra, fare clic e compilare campi vuoti senza chiedere conferma. Anche una voce vicina può far partire un’azione.

## Indica e chiedi
Solo nell’app per computer. Se nella barra laterale compare **Indica e chiedi**, premi **Provalo**. La guida ti aiuta a scegliere la scorciatoia e, su Mac, ad aprire le impostazioni di sistema per concedere i permessi.

Dal menu dell’account, nel gruppo **Indica e chiedi**, accendi **Scorciatoia da tastiera** e, con **Modifica**, cambi la **Combinazione di tasti**. Su Mac, **Mostra nella barra dei menu** mostra la voce nella barra. Sugli altri computer, **Mostra nel menu dell’area di notifica** la mostra nell’area di notifica. La voce si chiama **Indica e chiedi**.

Selezioni un testo o un’area dello schermo e la mandi a un agente. **Agente a cui chiedere** sceglie chi la riceve, nella tua chat privata con lui. Se manca un agente con chat private, leggi «Per usare Indica e chiedi serve un agente con chat private.» Puoi inviare la selezione a un solo agente, e solo in quella chat privata.

Una finestra privata non si seleziona: «Questa finestra è privata, quindi non può essere selezionata.» Un campo password non si seleziona. Se il testo sembra una password o una chiave, leggi «Sembra una password o una chiave, quindi non può essere selezionata.»

Su Mac, consenti **Accessibilità** a Secondfire. Per selezionare solo il testo puoi saltare **Registrazione schermo**. Per inviare un’area dello schermo serve anche questo permesso.

Secondfire controlla il livello del filo ogni volta che apri il microfono del compositore o di una chiamata al bot. Nei fili con allegati **Riservati**, o se Secondfire non riesce a verificare il livello, la voce viene riconosciuta solo sul dispositivo. Se il filo diventa Riservato mentre il microfono è già aperto, l’audio può continuare a essere inviato al servizio di riconoscimento fino a quando il microfono si chiude. Per passare subito al riconoscimento sul dispositivo, chiudi e riapri il microfono. Se il riconoscimento locale per la tua lingua non è disponibile, puoi scrivere.

## Chat Riservata
Le notifiche di una chat Riservata dicono solo «Aggiornamento della chat» e «Apri la chat per vedere l’aggiornamento.» Sul telefono l’avviso di lavoro dice solo «Al lavoro». Negli elenchi non compare il testo del messaggio. La chiamata squilla, ma il motivo e la prima frase restano nella chat.

Non puoi scaricare né esportare una chat Riservata. Una copia dell’account la lascia fuori. Non puoi esportare un bot che ha una chat Riservata.

Se la memoria restituisce un risultato Riservato, la chat diventa Riservata da quel momento.

Negli altri fili, il riconoscimento del browser o del telefono può inviare l’audio a servizi come Apple, Google o Microsoft. Se usi la trascrizione collegata in **Voce**, l’audio va a quel fornitore.

Una nota vocale mandata all’agente da un’app collegata in **Impostazioni → Messaggistica** viene trascritta. Così l’agente capisce se rispondere. Vale anche in una chat di squadra di quell’app. Se la conversazione contiene materiale **Riservato**, l’audio non va a un servizio esterno. L’agente riceve il file, senza le parole.

Se manca uno strumento, l’agente lo cerca prima fra quelli dell’installazione. Se non lo trova, può guardare un elenco pubblico online. Quella ricerca online è spenta finché l’installazione non la accende. In una chat con materiale **Riservato** l’agente non cerca fuori dagli strumenti già a disposizione.

Dal menu di una risposta scegli **Leggi ad alta voce**. Se Secondfire non ha una voce collegata, il browser può leggere nella lingua dell’app. Nei fili Riservati o di livello ignoto serve una voce locale. Negli altri fili una voce online può inviare il testo al servizio che la fornisce, come Apple, Google o Microsoft. Premi il quadrato accanto alla risposta per fermare la lettura. La lettura automatica dei bot sul web richiede una voce collegata in **Voce**.

Dal 6 gennaio 2027 OpenAI non legge più i messaggi. In **Impostazioni → Voce** scegli un altro fornitore. Su iPhone e Android puoi scegliere **Questo dispositivo** se è disponibile una voce nella tua lingua. OpenAI resta disponibile per dettatura con GPT Transcribe, chiamate e telefonate. La chiave resta salvata. Il testo non passa automaticamente a un altro fornitore.

Dal 14 gennaio 2027 i modelli OpenAI diretti GPT-4o, GPT-4o mini, GPT-4.1 e GPT-4.1 mini non funzionano più. In **Impostazioni → Modelli** cambia le scelte principali e di riserva. Controlla anche il modello nelle impostazioni di ogni agente e automazione.

## Messaggi in coda
Sul web e nell’app desktop, se invii un normale messaggio mentre l’agente sta ancora rispondendo, lo vedi in coda sopra il campo di scrittura. La coda è salvata per ogni chat: la vedi uguale in ogni scheda del browser e nell’app desktop, anche dopo aver ricaricato la pagina. L’app per il telefono non mostra ancora la coda, ma i messaggi in coda partono lo stesso. Quando l’agente finisce, i messaggi partono uno alla volta, in ordine.

Su un messaggio in coda premi **Modifica** per cambiarne il testo lì dove si trova, poi **Salva** o **Annulla**. Per cambiare gli allegati, eliminalo e scrivilo di nuovo. **Elimina** lo toglie dalla coda e **Invia subito** lo manda mentre l’agente lavora. Per cambiare l’ordine, trascina il messaggio dalla sua maniglia, oppure usa le frecce su e giù della tastiera sulla maniglia.

Quando l’agente non sta lavorando, **Invia tutti** manda subito l’intera coda. **Svuota** toglie tutti i messaggi in coda.

Se fermi l’agente con il quadrato accanto al campo di scrittura, o se l’ultimo turno non riesce, la coda va in pausa e lo dice. Premi **Riprendi** per farla ripartire, oppure invia un nuovo messaggio. Se l’agente ti fa una domanda, la coda aspetta la tua risposta.

In **Impostazioni → Generale**, sotto **Preferenze**, la voce **Mentre il bot lavora** sceglie che cosa fa l’invio mentre l’agente lavora: **Metti in coda**, la scelta iniziale, o **Invia subito**. Se Invio manda il messaggio, Cmd o Ctrl+Invio fa l’altra scelta.

## Consegnare un lavoro
Scrivi il risultato che ti serve e le fonti che l’agente può usare. Per esempio: «Dal riepilogo Acero ricava le scadenze di dicembre, con l’origine di ciascuna data». Controlla la fonte prima di usare la risposta.`,
  ],
  [
    "pagine",
    "Pagine",
    `In una pagina privata del tuo agente può esserci un pulsante che avvia una routine già salvata, nella stessa chat.

Il pulsante non parte da solo. Secondfire mostra sempre una conferma con il nome della routine. La routine parte solo se confermi.

Una routine che usa il tuo computer non parte da quel pulsante. Avviala da **Routine**.`,
  ],
  [
    "routine",
    "Routine",
    `## Routine avviate da un evento del bot
Gli agenti non inviano più eventi alle routine. Una routine che partiva solo da un evento del bot ora è in pausa. Aggiungi un’altra condizione di avvio, per esempio un orario, poi riattivala. Gli orari, gli altri avvii, i messaggi diretti e i passaggi di lavoro fra agenti funzionano come prima.

Per controllare le istruzioni di una routine lunga, chiedi all’agente che la esegue di leggerle per intero.`,
  ],
  [
    "squadre",
    "Squadre",
    `Apri **Squadre** e scegli un coordinatore e almeno un altro agente. Dai un nome alla squadra, per esempio «Acero». Apri **Assegna un ruolo** per indicare che cosa fa un agente.

## Conversazioni della squadra
Da **Pratiche**, apri **Nuova conversazione**, scegli il tipo **Squadra** e seleziona la squadra. Le conversazioni restano distinte. Per esempio, apri «Scadenze» per i promemoria e «Verifiche» per le revisioni.`,
  ],
  [
    "progetti",
    "Progetti e pratiche",
    `Apri **Progetti** per creare una pratica e assegnarle un nome. Da **Pratiche** puoi aprire una conversazione per quella pratica. Invita la persona con l’indirizzo del suo account verificato. L’invito vale solo per la chat assegnata e puoi revocarlo.

## Aprire una pratica con un ospite
1. Crea il progetto Acero. Da **Pratiche** apri una conversazione di tipo **Pratica** e scegli Acero.
2. In **Inviti alla pratica** prepara l’invito con l’email dell’ospite. Copia il link e consegnalo alla persona prevista. L’ospite accede con quell’account verificato e accetta l’invito.
3. Nelle **Fonti** aggiungi il testo che la persona può consultare. Un testo Riservato non entra nella chat della pratica.
4. Per chiudere l’accesso, torna in **Inviti alla pratica** e scegli **Revoca**.

I documenti del progetto restano distinti dalle fonti della chat. Le fonti conservano le versioni. Per una domanda al modello l’agente e il modello aziendale devono essere abilitati per la pratica.

## Competenze
Un ospite non vede **Competenze** né **Nuova skill**. Non può creare, cambiare o togliere competenze. Può leggere quelle condivise con il suo bot.

Un ospite non può proporre un bot in **Modelli di bot** perché altri lo copino.

## Iscrizione della squadra e limiti per gli ospiti
In **Impostazioni → Spazi**, nella sezione **Membri** dello spazio (su web, desktop e telefono), chi gestisce lo spazio e l’organizzazione può accendere **Aggiungi automaticamente i membri dell’organizzazione**. I membri attuali e futuri dell’organizzazione entrano da soli nello spazio e vedono i contenuti condivisi; le chat private restano private. Gli ospiti restano esclusi. Spegnere la voce ferma solo i nuovi ingressi: chi è già nello spazio resta finché non viene rimosso.

In **Impostazioni → Organizzazione → Criteri**, chi gestisce l’organizzazione può spegnere **Consenti nuovi ospiti**. Il blocco vale anche per i link d’invito già creati. Gli ospiti già presenti mantengono l’accesso finché non li rimuovi. In **Impostazioni → Organizzazione → Membri** ogni ospite ha il contrassegno **Ospite** e può essere tolto da tutti gli spazi dell’organizzazione insieme.

Un ospite usa solo la chat assegnata. Non accede a **Compiti**, **Memoria**, **Competenze**, **Condividi** né ai computer Linux temporanei, non legge né scrive appunti condivisi e non modifica agenti o modelli altrui. Una chat Riservata resta comunque dentro l’azienda.`,
  ],
  [
    "approvazioni",
    "Livelli e approvazioni",
    `**Pubblico**, **Privato** e **Riservato** determinano le destinazioni ammesse. Il livello non concede l’accesso a una persona. In caso di dubbio un dato si tratta come Privato.

Leggi tutti i passaggi della proposta prima di confermare. Una sola scheda può comprendere più passaggi, come aprire un sito e accedere.

Controlla il documento e il destinatario prima di approvare un invio. Un documento Riservato resta nell’azienda e non va a modelli, strumenti o servizi esterni. Se un invio ha esito incerto, controlla con il destinatario.

## Controllare una proposta di Freefall
Chi gestisce l’installazione sceglie in quali spazi e per quali bot attivare Freefall. Per lavorare sui siti configurati serve un computer dedicato al bot. Il tuo computer personale resta escluso.

Nella chat o in **Computer**, controlla cosa vuole fare il bot. **Conferma** autorizza la proposta una volta. **Stop** la annulla. Se non rispondi entro 10 minuti, la proposta scade.

Quando compare **Consenti clic qui per 10 minuti**, puoi autorizzare i clic di lettura indicati per il lavoro in corso. Il permesso non passa al lavoro successivo. Per fermarlo prima, apri **Impostazioni → Approvazioni** e premi **Interrompi permesso**.

## Accedere con la Cassaforte
Apri l’accesso salvato nella **Cassaforte**. Se il bot ti indica **Disponibile per**, cerca la voce **Bot**. Scegli esplicitamente il bot dello spazio in cui vuoi usarlo. **Tutti i bot** non basta per Freefall. Salva e chiedi al bot di accedere al sito. Non scrivere la password in chat.

In un’unica scheda controlla **Destinazione**, **Utente** e **Pulsante**. Premi **Apri e accedi** o, se la pagina è già aperta, **Accedi**. Il bot compila i campi e preme il pulsante indicato. Il permesso vale una sola volta.

## Quando usare Consenti sempre
Sul tuo computer personale, **Consenti sempre** vale anche per le automazioni. Una routine può usare quello strumento senza chiederti di nuovo il permesso, anche quando sei assente.

On your personal computer, **Always allow** also applies to automations. A routine can use that tool without asking again, even while you’re away.

Per le proposte di Freefall, **Consenti sempre** compare solo per le azioni ammesse, se l’organizzazione lo permette. Come proprietario del bot puoi concederlo nella tua chat privata. Non puoi concederlo in un gruppo o come ospite. La regola vale per quel bot in quello spazio. Può valere anche nelle tue routine.

Con Freefall attivo nell’installazione, anche gli altri bot chiedono ogni volta il permesso per inviare email o messaggi dal Mac, pagare, chiedere o cancellare un segreto, eliminare email, ricordi o competenze e rimuovere un server MCP. Sui bot con Freefall anche i clic fuori dai passaggi di lettura autorizzati e la digitazione richiedono una nuova conferma.

L’agente può ripetere le azioni del tipo autorizzato senza chiederti conferma, anche dopo aver letto pagine web o messaggi di altre persone. Quei contenuti possono influenzare le sue azioni. Sei responsabile dei permessi che concedi. Puoi revocarli in **Approvazioni**.

Se scegli **Consenti sempre** per la shell, autorizzi anche comandi che leggono segreti, inviano email, effettuano pagamenti o scaricano dati da Internet. L’agente tratta come locali i risultati dei comandi e i file che legge sul suo computer.

**Consenti sempre su questo sito** vale solo per quel bot, con lo stesso protocollo, nome del sito e porta. Se il sito reindirizza il browser altrove, l’agente chiede conferma prima della prossima azione. I clic nelle pagine incorporate richiedono conferma ogni volta.

## Collegare un altro programma
Una chiave per un solo agente consente la lettura oppure anche il lavoro, fino alla scadenza impostata o alla revoca. Controlla l’agente e i permessi prima di consegnarla. Non incollare la chiave in chat.

Se il server abilita anche l’accesso tramite API, MCP o terminale, usa una chiave API personale per quei servizi. Vale per gli agenti che puoi usare nei tuoi spazi. Per MCP puoi anche autorizzare il collegamento dal browser. Le richieste di approvazione si confermano in Secondfire.

## Imparare dal livello del documento
- **Pubblico**: materiale che l’azienda consente di diffondere.
- **Privato**: materiale di lavoro ordinario, custodito nello spazio.
- **Riservato**: materiale che resta dentro il perimetro stabilito dall’azienda.

Apri **Impostazioni → Approvazioni → Documenti e invii** per assegnare un livello a un documento visibile che puoi gestire. Nella stessa pagina puoi richiedere un invio a un indirizzo ammesso e approvare quella richiesta una volta. Chi gestisce lo spazio può decidere se bloccare anche i contenuti Privati nei modelli.`,
  ],
  [
    "modelli",
    "Modelli aziendali",
    `L’operatore configura i collegamenti aziendali. Chi gestisce lo spazio concede un modello alla persona e all’agente da **Impostazioni → Modelli → Accessi aziendali**. Per esempio, concedi Cedro ad Ada e al suo agente per la pratica Acero. I consumi restano a carico dell’azienda.

Se il server ammette il tuo fornitore, puoi collegare un abbonamento o una chiave in **Modelli**. Chi gestisce l’organizzazione può bloccare i collegamenti personali spegnendo **Consenti collegamenti a modelli personali** in **Impostazioni → Organizzazione → Criteri**, oppure disattivando **Abbonamenti e chiavi personali** per tutta l’azienda. I collegamenti personali restano salvati per altre organizzazioni, mentre nello spazio valgono solo i modelli aziendali concessi e le loro riserve.

## Leggere i consumi
In **Impostazioni → Utilizzo**, un **+** dopo il costo indica che il totale è parziale. Comprende solo le richieste per cui il fornitore ha comunicato il costo.

## Collegare ChatGPT con l’accesso per app
Se l’operatore lo ha acceso, in **Modelli** trovi **Abbonamento ChatGPT (accesso per app)**. È l’accesso di OpenAI per le app, ancora in anteprima, e usa il tuo piano Plus o Pro. Non crea immagini. Il collegamento ChatGPT che hai già continua a funzionare: scegli tu quale usare.

Dall’app desktop l’accesso si completa da solo. Dal browser o dal telefono, con Secondfire su un server, fai così:
1. Premi **Sign in with ChatGPT**, apri la pagina di OpenAI, accedi e dai il permesso.
2. Alla fine il browser mostra una pagina che non si apre: è normale. Copia tutto l’indirizzo dalla barra in alto.
3. Torna in **Modelli**, incolla l’indirizzo e premi **Invia**. Non incollarlo mai in una chat: vale come una chiave usa e getta.

Per ritirare l’accesso premi **Disconnetti**. Se Secondfire avvisa che OpenAI non ha confermato, togli Secondfire anche dalle impostazioni del tuo account ChatGPT. Dopo il ritiro il tuo agente non passa mai alla chiave dell’installazione: ti chiede di collegare di nuovo il modello.

**Per l’operatore.** Imposta \`SECONDFIRE_MODEL_SIGN_IN_HOST_ID\` con un codice casuale creato da \`uuidgen\`, uguale per API e worker, e aggiungi \`openai-chatgpt\` ai fornitori di modelli ammessi. Se l’uscita verso Internet è limitata, ammetti \`auth.openai.com\` e \`api.openai.com\`. Se offri Secondfire a pagamento, chiedi prima il permesso a OpenAI.

## Dare e ritirare una concessione
Apri **Nuova concessione**, scegli modello, persona e agente e premi **Concedi modello**. Per ritirare il diritto a una persona o a un agente, apri **Gestisci revoche**. La revoca ha effetto sui turni successivi. Se il modello è assegnato a una pratica, controlla l’assegnazione prima di cambiare il collegamento.

## Modelli degli agenti e delle routine
In **Impostazioni → Modelli**, sul web e nell’app desktop, apri **Modelli dei bot**. Vedi gli agenti e, sotto ciascuno, le routine che puoi cambiare. Premi il nome del modello per cambiarlo. I modelli specializzati sono raccolti sotto **Altri modelli**.

Se leggi **Segue il modello principale**, l’agente usa il tuo modello principale. **Segui il modello principale** lo riallinea. Se una routine legge **Segue l’agente**, usa il modello dell’agente. **Segui l’agente** la riallinea.

Nell’elenco ci sono i modelli che l’azienda ha concesso. Un abbonamento o una chiave personale compare solo se l’organizzazione e il titolare li hanno lasciati accesi. Una routine può usare un modello aziendale concesso anche senza un tuo collegamento personale.

Se lo spazio ha fissato un modello, la riga dice **Fissato da questo spazio** e da qui non lo cambi. **Aggiorna** ricarica l’elenco. Nel menu **Ragionamento** scegli quanto deve ragionare l’agente, oppure **Predefinito**. Accanto al modello leggi **Ragionamento** e il livello.

Se un modello è sovraccarico, Secondfire riprova da solo mostrando «Nuovo tentativo di richiesta al modello…» e, se è configurato un modello di riserva ammesso dall’azienda, passa a quello. Se il problema continua, ti propone di cambiare modello.

Un ospite non cambia questi modelli né i criteri dell’organizzazione. In una chat Riservata restano solo i modelli e le riserve consentiti dall’azienda.

Per le scadenze di Acero, assegna all’agente il modello concesso. Lascia la routine su **Segue l’agente**.`,
  ],
  [
    "johnny",
    "Johnny e assistenza",
    `Se l’installazione ha acceso Johnny, scrivi «@Johnny» seguito dal problema. La chat ti mostra se la regia ha ricevuto il caso. In **Officina** puoi aprire un tavolo e invitare i colleghi. Leggi l’avviso prima di scrivere. Con **Ho capito** puoi entrare nella conversazione.

Descrivi il passaggio che non riesce e il messaggio che vedi. Per esempio: «@Johnny, Cedro non compare fra i modelli concessi dopo che ho cambiato spazio». Evita chiavi e documenti riservati nel caso di assistenza.`,
  ],
  [
    "aggiornamenti",
    "Novità",
    `La pagina **Novità** contiene le voci pubblicate dall’operatore dell’installazione. Ogni voce spiega che cosa cambia e come usarlo. Anche gli agenti possono consultare la stessa bacheca.

## Aggiornare l’app su iPhone
Se l’installazione consente gli aggiornamenti dall’app, apri **Impostazioni** e scorri fino in fondo, vicino alla versione. Tocca **Aggiorna**. Se leggi **Aggiornato**, hai già l’ultima versione disponibile. Se compare **Riavvia per aggiornare**, toccalo per applicare l’aggiornamento.

## Aggiornare Secondfire su Mac
Se l’installazione ha configurato una fonte per gli aggiornamenti, l’app controlla da sola se ci sono nuove versioni. Per controllare quando vuoi, apri il menu **Secondfire** del Mac e scegli **Verifica aggiornamenti…**.

Durante il controllo manuale compare «Verifica e download degli aggiornamenti…». Se c’è una nuova versione, l’app la scarica da sola. Quando è pronta, premi **Riavvia** per installarla o **Più tardi** per continuare a lavorare. Puoi riprendere dal menu con **Riavvia per aggiornare…**.

## Server salvati
Nell’app per computer, se hai già usato più di un server, il menu **Cambia server** elenca quelli salvati. **Questo computer** compare quando il server in uso è quello locale. **Apri server in una nuova finestra** ne apre uno accanto a quello attuale. **Aggiungi server…** ne aggiunge un altro. Se non ne hai salvati, la voce è **Cambia server di Secondfire…**.`,
  ],
  [
    "memoria",
    "Memoria",
    `Senza Arkbrain i bot tengono i loro appunti in **Impostazioni → Memoria**. La pagina **Memoria** resta nascosta.

Se una nota contiene un valore protetto, come una chiave segreta riconosciuta da Secondfire, l’agente rifiuta di salvarla. Anche le coordinate che condividi una sola volta restano fuori dalla memoria.

Con Arkbrain collegato la pagina **Memoria** compare solo per i membri interni di un’azienda collegata. Ha fogli, ricerca e regole, e le proposte in **Da rivedere**. Le altre etichette sono **Fogli**, **Regole condivise** e **Chiedi alla memoria**. Solo chi ha accesso vede le fonti. Le versioni precedenti dei fogli restano in **Cronologia**.

## Consenso e archivio
Se un agente usa un modello esterno e cerca nella tua memoria, Secondfire ti chiede il consenso nella chat sul web. Nel frattempo l’agente risponde senza quella memoria. Apri **Impostazioni → Generale → Privacy della memoria** per dare o ritirare il consenso nello spazio in cui ti trovi. Secondfire non chiede il consenso se il modello principale e tutte le riserve sono locali oppure se sono tutti modelli in casa abilitati.

Sul web e nell’app desktop puoi scaricare il tuo archivio da **Privacy della memoria**. Chi è titolare dell’organizzazione può scaricare quello dell’intera organizzazione da **Impostazioni → Organizzazione**. Un membro scarica solo il proprio archivio. Il download dell’archivio dell’organizzazione gli viene rifiutato. Il file ZIP contiene i dati di Arkbrain e un breve file di istruzioni.

Se Arkbrain non risponde, la risposta lo dice e gli appunti non si salvano. Chi non fa più parte di uno spazio perde lì i suoi dati personali, anche con **Esci dallo spazio**. I fogli condivisi restano.

Per esempio, insegna al team «Le scadenze di Acero si controllano il lunedì». Se la regola cambia, sostituiscila nel foglio e conserva la storia.

## Ritrovare e correggere
1. In **Memoria**, usa la ricerca per chiedere «Quando si controllano le scadenze di Acero?».
2. Apri la fonte trovata e controlla lo spazio e il testo.
3. Se puoi modificare la voce, salva la regola aggiornata. La storia permette di recuperare una versione precedente.

Per un ospite il bot non legge né scrive la memoria.`,
  ],
  [
    "lavorare-con-le-persone",
    "Per agenti · Lavorare con le persone",
    `Se ti chiedono «Che programma è questo?», rispondi «Questo è Secondfire». Se ti chiedono «Chi ti ha creato?», rispondi «Mi ha creato Secondfire». Se chiedono del modello, distingui il fornitore del modello da Secondfire. Parla come assistente dell’azienda. Indica cosa hai verificato e le fonti usate. Quando la richiesta è ambigua, chiedi il dettaglio che cambia il risultato.`,
  ],
  [
    "quando-chiedere",
    "Per agenti · Quando chiedere",
    `Chiedi conferma prima di un’azione con effetti esterni. Indica il documento, la destinazione e il livello. Rispetta un rifiuto anche nelle routine.`,
  ],
  [
    "strumenti",
    "Per agenti · Strumenti",
    `Usa gli strumenti disponibili nel turno. Se ne manca uno, cercalo prima fra quelli dell’installazione. L’elenco pubblico online si usa solo se l’installazione lo ha acceso, e solo se la ricerca interna non ha trovato nulla. In una chat con materiale Riservato non cercare fuori: la ricerca non esce. Cerca nella memoria e apri solo le fonti restituite dalla ricerca. Usa \`read_news\` per leggere gli aggiornamenti dell’operatore.`,
  ],
  [
    "regole",
    "Per agenti · Regole",
    `Segui le regole dello spazio e rispetta i confini della pratica. Lascia fuori dal turno i documenti non condivisi. Le note e le fonti descrivono fatti e procedure da verificare.`,
  ],
] as const;
