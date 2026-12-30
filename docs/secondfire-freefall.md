# Freefall in Secondfire

[Licenza MIT di Freefall e avvisi delle dipendenze](secondfire-freefall-notices.md)

Per provare la navigazione con il modello locale e verificare gli aggiornamenti, seguire la [guida al prototipo](secondfire-freefall-updates.md).

## Ambiente di prova

Il motore ufficiale [Freefall 0.4.0](https://github.com/walidboulanouar/freefall/releases/tag/v0.4.0) lavora sul computer che esegue il gesto. La prova copre l'apertura reversibile della scheda di un documento inventato. Usare soltanto l'applicazione di prova e computer dedicati. Non usare dati, siti o credenziali aziendali. Un'applicazione che dichiara di aprire una scheda potrebbe eseguire altro codice. La verifica del risultato non annulla un'azione.

La build scarica il sorgente alla revisione fissata, controlla SHA-256 e installa solo pacchetti binari con le impronte del progetto. Ogni sessione avvia il gestore WebSocket di `freefall serve` su una coppia di socket già collegati. Non ci sono porta di servizio, MCP, accesso dal telefono o modello remoto. Il programma usa Demo, regole locali e una routine ufficiale di un passo. Voce, note e registrazione della sessione sono spente. La prova verifica il protocollo e il risultato visibile, senza misurare la capacità di un modello di interpretare richieste libere.

Se cambia l'impronta di un archivio generato da GitHub, la build si ferma. Anche a parità di revisione, GitHub può rigenerare l'archivio. Prima di aggiornare l'impronta, confrontare i file estratti con il sorgente della revisione fissata e far rileggere la modifica. Mantenere attiva la verifica.

## Scegliere i bot

Su API e worker impostare gli stessi valori. `SECONDFIRE_PILOT=1` e `SECONDFIRE_COMPUTER_LAB=1` rendono disponibile Freefall: da quel momento chi gestisce un bot con un computer Docker privato può accendere Pilot nelle sue impostazioni, da web, computer e telefono. Gli elenchi qui sotto servono solo alle prove con sito o schermate fissate. I bot già assegnati in `SECONDFIRE_FREEFALL_TARGETS` sono selezionati. Per chiedere conferma delle azioni di altri bot senza assegnare un sito, aggiungerli a `SECONDFIRE_FREEFALL_BOTS`. Esempio con valori inventati

```json
[{ "spaceId": "space-1", "botId": "bot-2" }]
```

Un bot in elenco segue sempre le regole di Pilot, anche a Pilot spento: in quel caso non usa il computer. Per un bot fuori dagli elenchi ogni corsa decide all'inizio se è di Pilot e non cambia più; se nessuno accende Pilot, il bot conserva i suoi strumenti normali. Pilot resta spento per ogni bot finché il proprietario del bot o dello spazio non lo accende. Un ospite non può accenderlo, nemmeno sul proprio bot, ma può sempre spegnerlo; se un membro diventa ospite, Pilot sui suoi bot si spegne e si annullano anche le corse in coda che sarebbero partite con Pilot. Su un bot condiviso le regole valgono per la corsa di ogni membro. La corsa di un ospite non è mai di Pilot. Con Pilot acceso, una corsa di un ospite o partita prima dell'accensione non usa il computer del bot, nemmeno per guardare lo schermo: riceve un rifiuto e continua senza computer. All'accensione un solo avviso nomina i fornitori salvati che ricevono le immagini dello schermo di Pilot, anche quelli di riserva. Se poi un modello porterebbe le immagini a un fornitore mai accettato, la corsa si ferma prima di inviare qualcosa, una riserva nuova viene saltata, e un avviso in chat e nelle impostazioni chiede il consenso a chi gestisce il bot. L'avviso conta tutti quelli che usano il bot, comprese le routine senza un modello proprio e quelle in pausa, e resta finché arriva il consenso o nessuno usa più quel fornitore. Una routine ferma per questo non va in pausa: dopo il consenso riparte al suo orario successivo, senza recuperare i giri saltati. Prima di ogni azione sul computer il server ricontrolla persona, spazio, bot e scelta salvata. Spegnere Pilot funziona sempre: ferma i lavori Pilot di quel bot, chiunque li abbia avviati, i loro aiutanti e quelli in coda che sarebbero partiti con Pilot, mette in pausa la coda dei messaggi come dopo uno Stop, spegne il computer come lo Stop e dice com'è andata. Vale anche per la finestra sul computer personale, per ogni gesto di una sessione a schermo già avviata e per i controlli programmati. Ogni accensione è nuova: le conferme chieste prima di uno spegnimento, o prima che il bot esca dagli elenchi, non valgono più, nemmeno sul computer personale, e la loro scheda non può più salvare permessi per 10 minuti o «Consenti sempre». Una risposta già in corso finisce prima che Pilot si spenga o si riaccenda. Se nello stesso momento il bot viene eliminato, la risposta non salva niente e nessuna operazione resta bloccata. Le regole permanenti ammesse restano valide. Nessun altro bot può usare il computer privato di un bot in elenco, e un bot in elenco non usa il computer privato di un altro bot. Per togliere un bot dalla prova con sito fissato, toglierlo da entrambi gli elenchi e riavviare API e worker insieme. In ogni installazione Secondfire, con il laboratorio e Pilot accesi o spenti, tutti i bot richiedono comunque una conferma ogni volta per inviare email o messaggi dal Mac, pagare, chiedere o dimenticare un segreto, eliminare posta, memorie o competenze e rimuovere un server MCP, anche in gruppo e nelle routine; un vecchio «Consenti sempre» per queste azioni non vale. Accendere o spegnere Pilot non cambia queste conferme. Un elenco illeggibile blocca gli strumenti del computer finché viene corretto. Anche un bot solo in `SECONDFIRE_FREEFALL_BOTS` cambia soltanto un computer Docker privato di quel solo bot, perché lo Stop spegne il computer. Su un computer di squadra o di altro tipo legge pagine e file ma non agisce, Pilot non si accende e il bot chiede di scegliere il computer privato. Lo stesso vale per un bot con Pilot acceso. Per usare il motore ufficiale seguire la procedura qui sotto.

Se l’organizzazione lo permette, **Consenti sempre** vale nella chat privata del proprietario e nelle sue routine programmate o avviate a mano sullo stesso bot. La chat principale deve essere accessibile solo al proprietario. Una regola dell’account per lo strumento esatto, per esempio `shell`, vale solo dove il proprietario l’ha confermata in privato per lo stesso bot e spazio. La migrazione `20270301000200_secondfire_freefall_rule_origins` registra questo legame per i nuovi consensi. Le vecchie regole e quelle create nelle impostazioni senza un bot richiedono una nuova conferma in Freefall. Revocare la regola elimina il legame. Per il browser serve il permesso sul sito e, quando prevista, sulla ditta. Restano escluse le richieste di altri utenti, degli ospiti, dei gruppi e dei canali, gli avvii esterni e i controlli che allegano dati all’avvio. Le conferme obbligatorie e gli accessi salvati restano separati.

In chat privata, un bot con Pilot acceso può anche lavorare da solo nel browser del suo computer: un sì vale dieci minuti per i gesti normali di quel lavoro, e ogni azione delicata chiede un sì nuovo. Regole, limiti e casi che non riconosce sono nella [guida al prototipo](secondfire-freefall-updates.md#pilot-work).

Il permesso breve vale solo per il documento o la sezione indicati nella scheda. Scade dopo dieci minuti, alla fine del lavoro o quando si spegne Pilot, a seconda di cosa succede prima. Un vecchio permesso per tutto il sito o per avviare il browser non vale più. Un clic senza verifica o un tasto possono inviare, pagare o cancellare. Pilot chiede conferma ogni volta, anche con una vecchia regola salvata. Restano invariate le scelte della Cassaforte per gli accessi salvati.

## Computer del bot

Scegliere **Privato per ogni bot** (**Private per bot**) e attendere la fine del cambio di computer. Prima di installare questa versione, dare un computer privato a ogni bot degli elenchi che oggi usa il computer di squadra: dopo l'installazione lì non può più agire. Usare un computer nuovo e un solo bot per ditta. Un computer di squadra resta condiviso anche quando lo usa un solo bot. Su un computer di squadra, per membro o con più bot, Freefall resta spento e Secondfire mostra come scegliere il computer privato.

Secondfire verifica la proprietà prima di leggere la pagina, proporre il gesto, registrare il permesso ed eseguire il clic. Un bot degli elenchi (`SECONDFIRE_FREEFALL_BOTS` o `SECONDFIRE_FREEFALL_TARGETS`) su un computer di squadra può sempre leggere la pagina e i file, con Pilot acceso o spento; ogni azione è rifiutata con la richiesta di un computer privato. Finché un bot assegnato usa per errore un computer di squadra, Secondfire blocca gli strumenti degli altri bot su quel computer, compresi browser, terminale e lettura dei file. Un permesso già salvato non supera il controllo. Prima di cambiare l'assegnazione fermare i lavori e chiudere le pagine di prova. Per passare a un'altra ditta usare un bot e un profilo nuovi.

Abilitare `SECONDFIRE_PILOT=1` e `SECONDFIRE_COMPUTER_LAB=1` in un ambiente isolato. Impostare anche `SECONDFIRE_FREEFALL_TARGETS` su API e worker con lo stesso elenco JSON. Esempio con valori inventati

```json
[
  {
    "spaceId": "space-1",
    "userId": "user-1",
    "botId": "bot-1",
    "company": "Officina Luna",
    "site": "https://records.example.test"
  }
]
```

Per ogni bot dedicato indicare una persona, una ditta e un'origine esatta. HTTPS è obbligatorio salvo per `localhost` nella prova isolata. La configurazione vuota lascia disponibili le regole Secondfire esistenti. Se una voce identifica spazio e bot ma ha un campo errato o doppio, il blocco riguarda le assegnazioni coinvolte. Se manca l'identità di un bot o il JSON è illeggibile, Secondfire non sa quali computer proteggere e blocca tutti gli strumenti finché l'elenco non viene corretto. La configurazione è gestita dall'installazione. Aggiornare insieme immagine, supervisore, API e worker prima di assegnare bot. Una vecchia immagine non può eseguire il comando.

1. Dalla chat privata della persona abilitata, aprire la pagina di prova nel browser del bot e leggere la pagina. La navigazione resta soggetta alle regole del browser.
2. Chiedere di aprire la scheda D14. Il bot indica un solo pulsante nella pagina principale. Il modello non fornisce codice, selettori, coordinate o autorizzazioni al motore.
3. Secondfire ricontrolla identità, lavoro, controllo dello schermo, origine, ditta, documento e pulsante. Il motore riceve solo il ritaglio del pulsante e il suo nome accessibile. La routine risolve il pulsante sulla nuova immagine e applica le regole di sicurezza. La sessione di anteprima termina senza clic.
4. La scheda mostra ditta, documento, sito e pulsante. La conferma obbligatoria di Freefall vale una volta e scade entro un minuto. Negli altri casi si applicano le regole Secondfire, comprese le autorizzazioni temporanee sullo stesso lavoro per dieci minuti al massimo. Le autorizzazioni per ditta restano separate sullo stesso sito. Revocare il sito rimuove anche quelle per ditta.
5. Con autorizzazione valida, Secondfire ripete i controlli in una nuova sessione privata e confronta proposta, immagine e bersaglio. Un solo esecutore consuma il bersaglio prima del clic. La scheda deve aprirsi nella stessa pagina e mostrare il documento richiesto. Stop, scadenza, perdita della finestra o esito incerto impediscono la ripresa automatica. Se manca un riscontro, controllare il documento a mano prima di iniziare un nuovo lavoro.

La pagina di riferimento è [record.html](../infra/sandboxes/computer/secondfire-freefall/tests/record.html). La ditta è sia nel titolo sia in `data-secondfire-company`. Il pulsante indica il documento e controlla la sezione nascosta con `aria-controls`. La sezione ripete il documento in `data-secondfire-record` e nel titolo. Il computer rifiuta i campi di inserimento, le cornici, le finestre modali e i pulsanti fuori vista. Un cambio di scheda o una modifica durante l'attesa invalidano il bersaglio anche tornando alla situazione iniziale.

Sul computer del bot, anche muovere il puntatore durante l'attesa annulla il bersaglio. XInput2 rileva l'intervento della persona durante la preparazione e l'esecuzione. Secondfire controlla il contatore di inattività di X11 tra le due sessioni. Non registra tasti o posizioni. Se il controllo dello schermo manca o passa a un altro lavoro, il gesto si ferma.

Il controllo dei gesti non governa le API esterne. Nella prova isolata, disabilitare i connettori e le richieste a pagamento e tenere l'applicazione di esempio fuori dalla rete. Il bot assegnato non può usare neppure la sandbox di sviluppo. Verificare sempre sul sito di prova che i dati mostrati dopo il clic siano attendibili. Una pagina ostile può dichiarare un risultato falso.

## Regola dello Stop

Lo Stop di Pilot spegne il computer del bot e, se è acceso, quello di Pilot. Vale solo per le corse Pilot: gli altri bot e lo Stop normale restano com'erano. Se Pilot viene spento mentre una corsa nata con Pilot è ancora viva, lo Stop continua a fermarla come corsa Pilot: è la scelta più sicura. Con Pilot spento, uno Stop che non trova corse nate con Pilot non scrive niente, non chiama il computer e non aggiunge l'esito Pilot alla risposta.

A. **Avvio bruciato.** Un avvio del computer per cui è stato chiesto uno Stop è bruciato. Il server lo segna nel database nella stessa transazione che ferma la corsa. Il segno resta anche se si cancellano chat, corse, bot o il record del computer, e va via solo con lo spazio. «Fermato» richiede la prova che il computer ha dato, registrata con il segno: una riga sparita dal database non è una prova.

B. **Ammissione.** Ogni accensione del computer passa dalla stessa ammissione: corsa, sveglia manuale, competenze insegnate, controlli delle routine, riavvio, recupero e aggiornamento, anche per un bot fuori elenco. La sveglia manuale passa dall'ammissione anche quando il database dice «running», se uno Stop ha bruciato un avvio non ancora provato o dopo l'ultima accensione. Prima ripete lo spegnimento degli avvii bruciati senza prova, poi accende il computer, poi entra sotto lo stesso blocco con cui lo Stop segna gli avvii. Uno Stop arrivato dopo la richiesta vince su di essa. Una richiesta senza un lavoro (sveglia, riavvio, competenze, controlli delle routine) conta gli avvii bruciati al suo arrivo: se il numero cambia, finisce con un rifiuto chiaro («Press Start again») e non ritenta; una richiesta nuova riaccende lo stesso container. Una corsa rifà il giro solo finché non è stata fermata, letto insieme agli avvii bruciati prima di ogni giro e di nuovo sotto il blocco; una corsa partita dopo lo Stop, per esempio per un messaggio mandato dopo, viene ammessa. Un lavoro ammesso prima dello Stop finisce con quell'avvio; uno ammesso dopo non lo usa mai. Nessuna transazione resta aperta mentre si aspetta il computer. Senza prova il lavoro viene rifiutato con un messaggio chiaro, e il tentativo dopo riprova.

C. **Spegnimento.** Dopo uno Stop si riaccende lo stesso container, con i suoi file: niente viene rimosso o sostituito. La prima accensione dopo lo Stop, di qualunque lavoro, riaccende quel container con l'ID esatto e la configurazione che ha già, anche se nel frattempo è cambiato per esempio il fuso orario; la configurazione nuova si applica a un'accensione successiva, per la via normale. Se nel frattempo un arresto normale ha restituito la rete del bot, il container ci si ricollega prima di accendersi. Se quel container non c'è più, l'accensione viene rifiutata e non ne nasce un altro al suo posto. Solo **Riavvia computer** in quel caso ne crea uno nuovo con la cartella personale, e l'app dice che i file temporanei non ci sono più. Se il container non è più su quell'avvio, acceso o spento, la richiesta viene rifiutata senza toccare niente e l'API decide di nuovo: se l'ha fermato uno Stop successivo, chiede quell'avvio; se è ripartito fuori dall'ammissione, per esempio con `docker restart`, si accende per la via normale. Per lo Stop il supervisore non usa l'arresto di Docker. Lancia dentro il computer un comando che chiede al primo processo di chiudersi e dopo due secondi chiude a forza il resto. Quel comando, come ogni comando Pilot, controlla dentro il computer di essere ancora sull'avvio giusto: l'identità dell'avvio è l'avvio del kernel più il momento in cui è partito il primo processo. «Fermato» lo prova Docker: quell'avvio non gira più, oppure il computer ha un avvio successivo, oppure Docker non conosce più il container con quell'ID completo. Se la prova non arriva entro 12 secondi da quando lo Stop è arrivato, attesa del blocco del bot compresa, l'esito è «non confermato». Una lettura di Docker fatta sotto quel blocco per aprire il computer aspetta al massimo 15 secondi, così una risposta persa non trattiene il bot. Il supervisore non tiene niente in sospeso: un arresto che Docker crea o lancia in ritardo non tocca un avvio successivo. Il comando di spegnimento non carica librerie che i file del bot possono cambiare. Appena lanciato lo spegnimento, il supervisore chiude le richieste di quell'avvio e i loro output: Docker dà l'avvio per finito solo quando nessun output di un comando aspetta più chi lo legga. Se il computer non è più del solo bot (condiviso, bot o persona cambiati, record rimosso), non si spegne niente: si chiede soltanto se l'avvio è finito. **Riavvia computer**, dopo uno Stop, usa invece l'arresto di Docker da fuori (`force`), che non ha bisogno di un processo dentro il computer: vale solo per quell'avvio, resta sotto il blocco del bot fino alla fine e non scollega la rete. Poi riparte lo stesso container.

D. **Richieste in corso.** Ogni richiesta di una corsa Pilot porta l'avvio su cui è nata. Se il computer è spento o ha un altro avvio, il supervisore risponde 409. Ogni comando Pilot parte dietro il controllo dell'avvio: se Docker lo lancia tardi, su un avvio successivo, esce con codice 125 senza fare niente. Le azioni e le letture dello schermo di una corsa Pilot non passano dal servizio di controllo del computer, che ha lo stesso token per ogni avvio, ma da un comando con il controllo. Quando l'avvio è provato spento, le richieste vengono interrotte e i loro output chiusi, anche se nessuno li legge. Ogni avvio ha il suo segnale: una richiesta arrivata tardi per un avvio finito non interrompe quelle dell'avvio nuovo. Ogni chiamata a Docker ha un limite di tempo.

E. **Ripresa.** Una corsa nata Pilot tiene il suo avvio fino alla fine, anche se cambiano la scelta o l'elenco dei bot. Se quell'avvio non gira più, la corsa non riaccende il computer e finisce con un errore chiaro. Anche la configurazione di avvio che la riapertura rifà (gli alias della cartella personale) passa dal controllo dell'avvio: su un avvio successivo viene rifiutata. Riaccendere o sostituire si decide sulla stessa lettura del controllo, e una richiesta Pilot non sostituisce mai il computer.

F. **Esito.** Ogni Stop riceve un esito esplicito: «fermato», «non confermato» oppure «niente da fermare». Lo stesso ID ridà lo stesso esito o uno più avanzato: «non confermato» può diventare «fermato», mai il contrario. L'esito dura quanto l'ID, anche se la corsa viene cancellata. Uno Stop senza ID, per esempio un secondo tocco dopo una risposta persa, ripete solo le richieste non confermate di quella chat, per i bot che ferma ora e per le corse della persona quando ferma solo quelle. I membri del gruppo si rileggono sotto il blocco della chat che prende anche la rimozione: un bot tolto dal gruppo non si tocca, anche se esce mentre lo Stop arriva, e uno Stop limitato a un helper o a una routine ripete solo quello. Senza richieste da ripetere non chiama il computer. Sul dispositivo della persona un comando già «incerto» conta come non confermato. Una risposta arrivata dopo chiude lo Stop solo se prova che il comando è finito. L'esito compare su web, computer e telefono. Se resta «non confermato», la chat e le impostazioni del bot mostrano un avviso con **Riavvia computer**.

**Quando resta «non confermato».** Capita se Docker non risponde, se il computer non si spegne entro 12 secondi perché il suo primo processo è bloccato, oppure se il bot ha riempito il limite di processi del computer e lo tiene pieno e Docker non riesce a lanciare lo spegnimento. Il lavoro nuovo su quel computer viene rifiutato con il messaggio «The computer has not confirmed an earlier Stop». Per ripartire senza perdere i file usare **Riavvia computer** nell'app: spegne quell'avvio da fuori e riaccende lo stesso container. Se nemmeno Docker risponde, il riavvio viene rifiutato e va ripetuto dopo aver riavviato Docker, senza rimuovere il container.

### Punti che accendono o spengono il computer

| Punto                                                                            | Regola                                                                                                             | Prova                                                                                                                  |
| -------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------- |
| Corsa, anche fuori elenco (`provisionComputer`)                                  | B                                                                                                                  | PostgreSQL: gara con lo Stop nei due ordini, per una corsa Pilot e per il lavoro fuori elenco                          |
| Sveglia manuale (`apps/api/src/routes/computer.ts`), anche con la riga «running» | B                                                                                                                  | PostgreSQL, RPC vera: rifiutata con uno Stop non confermato, riaccende dopo uno Stop provato                           |
| Competenze insegnate, controlli delle routine                                    | B, nell'aggancio di `provisionComputer`                                                                            | `pilot-admission.test.ts`: con uno Stop senza prova nessuna accensione parte                                           |
| Riavvio, recupero, aggiornamento (`replaceComputer`)                             | B: passano da `provisionComputer`                                                                                  | Come sopra, stessa funzione                                                                                            |
| Chiusura dell'app desktop (`stopRunningComputers`)                               | C: segna solo il computer come sospeso; non lo accende e non conferma lo Stop                                      | PostgreSQL: Stop confermato e non confermato, poi riparte lo stesso container                                          |
| Supervisor, riaccensione e sostituzione (POST /computers)                        | E: una richiesta Pilot non riaccende un avvio finito, non sostituisce, e rifà la configurazione solo sul suo avvio | `stop-gate.test.ts`; Docker vero: configurazione creata dopo un riavvio, rifiutata                                     |
| Blocco del bot (POST /computers, Stop)                                           | C: lettura di Docker limitata, Stop limitato dall'arrivo                                                           | `stop-gate.test.ts`; Docker vero: lettura senza risposta, Stop «non confermato» entro 15 secondi, apertura dopo libera |
| `freefall_stop`                                                                  | C: comando dentro il computer, con il controllo dell'avvio                                                         | `stop-gate.test.ts`; Docker vero: risposta persa, arresto mai arrivato a Docker, arresto creato dopo un riavvio        |
| `freefall_stop` con `force`, solo da **Riavvia computer**                        | C: arresto di Docker da fuori, solo su quell'avvio, sotto il blocco del bot                                        | `stop-gate.test.ts`; Docker vero: computer con i processi al limite                                                    |
| `freefall_stop` di sola lettura                                                  | C: computer non più del solo bot                                                                                   | `stop-gate.test.ts`; PostgreSQL: record del computer cancellato                                                        |
| Comandi Pilot: exec, browser, freefall, scrittura di file                        | D                                                                                                                  | `stop-gate.test.ts`; Docker vero: comando creato dopo la riaccensione, uscita 125, `late.txt` assente                  |
| Azioni e letture dello schermo Pilot                                             | D: niente servizio HTTP del computer                                                                               | `stop-gate.test.ts`; Docker vero: l'azione passa da un comando con il controllo                                        |
| Sospensione, rimozione, `stopBotContainers`, rete dei peer                       | Spengono soltanto, fuori da Pilot; la riaccensione passa dalla prima riga                                          | Letto nel codice                                                                                                       |
| Stop senza ID                                                                    | F                                                                                                                  | PostgreSQL: gruppo lasciato anche durante lo Stop, altra persona, helper, altra routine, altra chat                    |
| Pilot spento                                                                     | Regola iniziale                                                                                                    | PostgreSQL: la corsa nata Pilot si ferma; lo Stop normale non scrive, non chiama il computer, non dà l'esito Pilot     |
| Chat, corsa, bot o record del computer cancellati                                | A                                                                                                                  | PostgreSQL: «non confermato» finché il computer non prova la fine dell'avvio                                           |

Dopo la riaccensione restano i file nella cartella personale e il profilo del browser. Si perdono le pagine aperte, il testo non inviato e quello che un programma non aveva ancora scritto su disco. Lo Stop dura pochi secondi; il lavoro successivo aspetta che il desktop si riaccenda.

## Before turning Pilot on

The confirmations that do not depend on Pilot are in [mandatory-confirmations.md](secondfire/mandatory-confirmations.md).

Limiti noti dello Stop, da chiudere o accettare prima di accendere Pilot:

- **Risposta persa.** Se la rete cade durante lo Stop, l'app conserva l'identificativo solo in memoria: chiudendo l'app o ricaricando la pagina prima che la rete torni, l'avviso con l'esito si perde. Lo Stop resta valido.

- **Limite di processi pieno.** Un bot che riempie il limite di processi del computer e continua a riempirlo può impedire a Docker di lanciare lo spegnimento. A volte Docker ci riesce lo stesso e lo Stop è «fermato»; altrimenti resta «non confermato» e il lavoro nuovo su quel computer viene rifiutato finché una persona non sceglie **Riavvia computer**, che lo spegne da fuori e conserva container, file e rete. Alzare il limite per un momento non basta, perché il bot si prende subito anche i posti nuovi (provato su Docker vero).
- **Docker o primo processo bloccati.** Stesso esito e stessa ripartenza, senza perdere file.
- **Output aperti fuori dalla corsa.** Docker dà l'avvio per finito solo quando nessun output di un comando aspetta un lettore. Lo Stop chiude quelli delle richieste Pilot di quell'avvio nel supervisore che lo esegue; un comando non Pilot sullo stesso computer con l'output fermo, o una richiesta tenuta da un altro processo del supervisore, lascia lo Stop «non confermato» finché quell'output non si chiude.
- **Letture e comandi della persona sul computer acceso.** File, lettura dei file, controllo dello schermo e importazione di un agente usano un computer che il database dice «running» senza passare dall'ammissione. Non lo riaccendono; con uno Stop non confermato possono lavorare sull'avvio da spegnere finché lo Stop non si conferma.
- **Pilot spento a livello di installazione.** Con `SECONDFIRE_PILOT` spento lo Stop continua a fermare le corse nate con Pilot, ma l'ammissione e la ripetizione senza ID non guardano più gli avvii bruciati di prima.
- **Prima accensione interrotta a metà.** Se Docker riaccende il container ma la sua configurazione d'avvio (gli alias della cartella personale) fallisce, l'accensione risponde con un errore e il container resta acceso. L'accensione dopo segue la via normale: con un'impostazione cambiata, per esempio il fuso orario, può sostituire il container e perdere i file fuori dalla cartella personale.
- **Stop fra la decisione e l'accensione.** L'ammissione legge in una volta sola gli avvii bruciati e la coppia da chiedere, ma uno Stop che arriva fra quella lettura e il momento in cui il supervisore accende viene visto solo dopo, sotto il blocco: la richiesta senza un lavoro finisce allora con il rifiuto, la corsa rifà il giro, e una corsa fermata in quel momento viene rifiutata. In questi casi il computer può essere già stato riacceso, su un avvio nuovo che nessuno Stop ha bruciato, e resta acceso. Se in quel giro il container era stato trovato ripartito fuori dall'ammissione, la via normale può averlo già sostituito per un'impostazione cambiata.
- **Riavvio voluto.** Dopo uno Stop di Pilot il riavvio conserva il container. Negli altri casi lo toglie, come prima, e solo dopo entra nell'ammissione: conta gli avvii bruciati da quel momento, non dalla pressione del tasto.
- **Per-start request entries.** Every computer start with Pilot requests leaves an entry in the supervisor's memory until the same process handles that start's Stop, or until the supervisor restarts; the memory grows with the number of starts.
- **Other Docker calls under the bot's lock.** Only finding the computer and reading it give up after 15 seconds. If another Docker call made under the bot's lock never answers, for example reading the image, Stop still answers "unconfirmed" within 12 seconds, but new starts of that computer can wait until that call ends or the supervisor restarts.

## Accesso salvato sul computer del bot

Usare un sito HTTPS di prova assegnato al bot, con un solo modulo HTML visibile nella pagina principale. Il modulo deve avere un campo di testo o email, un campo `type=password` e un pulsante di invio. Entrambi i campi devono essere vuoti, con nome ed etichetta. L’invio deve usare POST sulla stessa origine, con codifica standard del modulo e un percorso semplice senza parametri o frammenti. Un’altra porta, un sottodominio, una cornice, un campo sostituito o un cambio di scheda fermano l’operazione. I moduli con invio automatico, i flussi su più pagine e il secondo fattore richiedono intervento manuale.

1. Nel deposito dell’utente salvare un accesso di prova per l’origine principale esatta. Selezionare esplicitamente il bot nello spazio. Una voce disponibile a tutti i bot non basta. Usare un nome utente inventato come `test@example.test` e una password di prova. Mai scrivere la password in chat.
2. Dalla chat privata chiedere l’accesso indicando la voce salvata e la pagina. Il bot usa una sola azione `browser_act` di tipo `fill_secret`, con `field` impostato a `login`. Se la pagina non è aperta, Chromium legge prima l’HTML pubblico in una sessione temporanea. Usa lo stesso proxy e lo stesso User-Agent del browser, senza cookie personali, credenziali o reindirizzamenti. Il browser apre la pagina solo dopo la conferma. Se il modulo si crea solo con JavaScript, l’anteprima pubblica non è disponibile.
3. Controllare la destinazione completa, la voce della Cassaforte, l’utente e il pulsante. Scegliere «Apri e accedi» oppure «Accedi» se la pagina è già aperta. Il nome utente compare solo nella richiesta aperta del proprietario. La cronologia conserva un segnaposto. La richiesta vale una volta e scade dopo dieci minuti. Stop annulla la richiesta. Se cambiano sito, campi o destinazione prima dell’invio, serve una nuova conferma su un modulo valido.
4. Verificare l’esito sul sito. La conferma del clic non dimostra che il sito abbia accettato l’accesso. Se l’esito è incerto, non ripetere l’invio.

Il servizio rilegge la stessa voce salvata e la sua versione. Un accesso temporaneo omonimo non la sostituisce. Il browser del bot verifica i valori nei campi e li sostituisce con segnaposto casuali prima del clic. Ripristina i valori solo nella richiesta POST verificata. I campi si svuotano prima del ridisegno. Dopo un 301, 302 o 303 il browser può mantenere la sessione con un GET HTTPS senza corpo. Un 307 o 308 resta bloccato perché può ripetere il POST. Il registro conserva l’uso anche se manca la risposta. Il bot assegnato usa letture testuali filtrate e non può catturare o allegare immagini dello schermo. Il sito autorizzato riceve le credenziali e deve essere fidato.

Per la prova senza rete, con Python 3, OpenSSL e Chromium di Playwright già disponibili, eseguire `node --test packages/testkit/secondfire-login.mjs`. La prova usa un sito HTTPS e un proxy locali. Controlla la sessione dopo il reindirizzamento e simula modifiche del modulo tra proposta e conferma.

## Computer personale

L'installazione di Secondfire per macOS, Linux e Windows include un interprete privato e il motore. La preparazione del pacchetto richiede Python aggiornato dalla versione 3.11 in poi e accesso ai file di rilascio. Il computer di chi usa l'app non deve scaricare componenti. Per tutte le piattaforme usare la configurazione di distribuzione di Secondfire. La finestra viene attivata solo da un dispositivo abilitato. Il programma autonomo di Freefall resta chiuso.

Anche per la finestra personale, il bot deve avere un computer privato isolato dalla sessione dell'utente. Scegliere un altro bot dedicato e aggiungere il dispositivo all'elenco della stessa installazione. L'identificatore deve corrispondere all'abbinamento attivo della persona, oppure essere `this-computer` per il computer che ospita la propria installazione. Esempio con valori inventati

```json
[
  {
    "spaceId": "space-1",
    "userId": "user-1",
    "botId": "bot-2",
    "deviceId": "device-1",
    "company": "Officina Sole",
    "site": "https://records.example.test"
  }
]
```

Il dispositivo può comparire in una sola assegnazione. Secondfire lo esclude dagli strumenti degli altri bot, anche se possono usare il terminale senza conferma. Con `this-computer` blocca anche gli strumenti eseguiti direttamente sullo stesso sistema. Usare un profilo isolato senza altri processi di automazione. Il consenso nella finestra non protegge da programmi esterni che controllano il sistema operativo.

La finestra **Secondfire Demo** è un documento locale del pacchetto. Il sito riservato indicato sopra viene servito solo in memoria, senza accesso alla rete. Le ditte disponibili sono Officina Luna (D14) e Officina Sole (D32). Non si sceglie una finestra del sistema. Non vengono lette le altre app, neppure per individuarle.

1. Abilitare l'accesso al proprio computer in Secondfire e usare una chat privata avviata dalla persona abbinata. `user_computer_list` indica il dispositivo e l'app. Per una guida senza clic usare `user_computer_observe` con `{"computerId":"device-1","app":"Secondfire Demo"}`.
2. Per aprire la scheda, `user_computer_act` accetta gli stessi campi più `"actions":[{"kind":"click","element":1}]`. Il bot dedicato non può usare il terminale o il vecchio controllo dello schermo al posto di questa richiesta.
3. Controllare sul computer il bot, il destinatario e la ditta prima di scegliere **Condividi una volta**. L'immagine del pulsante resta sul computer. Per agire serve anche **Conferma** nella finestra, entro un minuto. I permessi del computer del bot e le risposte dal telefono non valgono come consenso locale.
4. **Stop**, Esc, chiusura, perdita del fuoco, revoca o disconnessione interrompono la condivisione. Prima della conferma non parte alcun clic. Dopo il clic, se si perde il riscontro, controllare a mano. Un'altra apertura richiede un nuovo lavoro.

## Telefono e browser

Aprire **Computer** in Secondfire con la persona e il bot della prova. Il telefono usa il normale collegamento a Secondfire. Non si installano programmi sul telefono e non si apre una porta per Freefall.

1. Verificare che compaiano ditta, documento, sito e pulsante anche a schermo intero. Se manca un dato o la finestra è cambiata, scegliere **Stop**. L'azione in attesa non parte.
2. **Conferma** vale per il gesto mostrato. Freefall 0.4.0 chiede sempre conferma quando il nome del pulsante indica un accesso, una firma o un pagamento, per esempio «Accedi» o «Apri pagamento». La chiede anche quando il nome è in una lingua che i suoi elenchi di parole non leggono o quando il pulsante svuota un cestino. Quando Freefall richiede una conferma esplicita, le autorizzazioni temporanee e **Consenti sempre** non sono disponibili. Le azioni sul computer personale richiedono comunque il consenso locale.
3. Dopo la risposta, attendere la verifica di Secondfire. La conferma inviata non dimostra l'apertura della scheda. Se manca la risposta, controllare la chat. Se l'esito resta incerto, controllare il documento sul computer prima di avviare un nuovo lavoro.

## Prove ripetibili

### Computer del bot

Dalla radice del progetto, su una macchina di prova con Docker e supporto Linux x86-64, costruire l'immagine e avviarla senza rete. Attendere l'avvio di Xvfb e del bus di sessione. Questi comandi creano e poi eliminano soltanto il contenitore di prova.

```sh
docker build --platform linux/amd64 --build-arg BROWSER=chromium -t secondfire-freefall:test infra/sandboxes/computer
test_id=$(docker run --network none --platform linux/amd64 --shm-size=256m -d secondfire-freefall:test)
docker cp infra/sandboxes/computer/secondfire-freefall/tests "$test_id:/tmp/test"
docker exec "$test_id" python3 -I -B -S -c 'import sys, runpy; sys.path.insert(0,"/opt/secondfire-freefall"); runpy.run_path("/tmp/test/test_bridge.py",run_name="__main__")'
docker exec "$test_id" timeout 200 python3 -I -B /tmp/test/image.py
docker rm -f "$test_id"
```

Per lo Stop di Pilot con il supervisore vero, eseguire `pnpm sandbox:build` e poi `pnpm test:computer-replay`. La prova ferma una lista di clic e un tasto in attesa, poi verifica che le richieste successive della corsa non arrivino al computer, anche dopo un riavvio del supervisore. Controlla anche che la corsa ripresa non riaccenda il computer, che un comando o un'azione lanciati da Docker dopo la riaccensione non facciano niente, che un output mai letto non trattenga la riaccensione, che uno Stop senza risposta di Docker sia «fermato» se il computer si è spento, che uno Stop mai arrivato a Docker resti «non confermato» e che, dopo un riavvio dello stesso container, quello Stop lanciato tardi non tocchi il nuovo avvio. Alla fine riempie il limite di processi e fa fallire ogni lancio dello spegnimento: lo Stop resta «non confermato», l'arresto da fuori lo conclude e ripartono lo stesso container, i file in `/tmp`, la cartella personale e la rete. I file e il profilo del browser restano.

La gara fra Stop e lavoro nuovo nei due ordini, anche fuori elenco, la ripresa, il computer condiviso, gli esiti, Docker che torna a rispondere dopo «non confermato», lo Stop senza ID limitato ai bersagli di oggi e la cancellazione di chat o record del computer prima della prova si provano su PostgreSQL vero. In CI li esegue il job «Secondfire on PostgreSQL» con `pnpm test:integration --spec=secondfire-`.

Per Linux ARM64 sostituire `linux/amd64` con `linux/arm64` in entrambi i comandi Docker. La prova usa Chromium, X11, XInput2 e AT-SPI. Il server locale mostra un documento inventato. Lo stesso eseguibile selezionato dal supervisore deve essere presente in `/opt/secondfire-freefall/page-browser`. I messaggi alterati, le conferme incomplete e le risposte doppie devono fermare il motore. I test delle autorizzazioni PostgreSQL richiedono un database migrato e usa e getta.

```sh
pnpm exec vitest run packages/adapters/src/runs/tools/secondfire-freefall-gate.test.ts infra/sandboxes/supervisor/src/page-browser-route.test.ts packages/db/src/computers/secondfire-freefall-rules.test.ts
VERIFY_DATABASE=1 pnpm exec vitest run packages/db/src/computers/secondfire-freefall-rules.postgres.test.ts
```

### Telefono e browser

Le prove dei componenti verificano il messaggio per il computer condiviso anche quando lo schermo è in uso da un altro bot. Simulano una proposta valida, una scaduta, il doppio tocco, il rifiuto a schermo intero e la ricezione del risultato. Verificano anche il passaggio del controllo a un'altra persona o a un altro bot.

```sh
pnpm exec vitest run apps/mobile/lib/computers/computer-screen.test.tsx apps/web/src/pages/shell/computers/secondfire-proposal-ui.test.tsx apps/web/src/lib/locale/trial-it-copy.test.ts apps/api/src/computers/secondfire-pending-proposal.test.ts packages/adapters/src/runs/tools/secondfire-freefall-gate.test.ts
```

### Finestra personale

Per controllare il pacchetto sul sistema di destinazione, dalla directory `apps/desktop` impostare `SECONDFIRE_PILOT=1` ed eseguire `pnpm build`. Preparare la directory locale con `pnpm exec electron-builder --dir --config <profilo> --publish never`. Sostituire `<profilo>` con il percorso del file `electron-builder.mjs` di Secondfire che richiama `packageFreefall`.

In `resources/secondfire-freefall` (su Mac `Contents/Resources/secondfire-freefall`) verificare che siano presenti l'interprete, `vendor/freefall`, `bridge.py`, `target.js`, la pagina di prova, `Freefall-LICENSE.txt` e `THIRD-PARTY-NOTICES.txt`. La voce **Aiuto → Mostra le licenze di Freefall** mostra dove trovare gli avvisi.

In un profilo di prova con schermo attivo, dalla radice del progetto, preparare una directory vuota fuori dal repository. Scegliere la piattaforma e l'architettura effettive fra `darwin`, `linux`, `win32` e `arm64`, `x64`. Esempio per Linux x86-64 dopo l'installazione delle dipendenze del progetto

```sh
work=$(mktemp -d)
python3 -I -B apps/desktop/freefall/desktop.py "$work/runtime" linux-x64
apps/desktop/node_modules/.bin/esbuild apps/desktop/freefall/verify-window.mjs --bundle --platform=node --format=cjs --target=node24 --external:electron --outfile="$work/check.cjs"
apps/desktop/node_modules/.bin/electron "$work/check.cjs" "$work/runtime"
```

La prova usa eventi nativi diretti alla sola finestra di esempio. Verifica consenso, guida, conferma, Stop, Esc, chiusura, cambio ditta, disconnessione, revoca, secondo documento e risultato incerto. Non richiede permessi per controllare altre finestre. Eliminare la directory di prova dopo la verifica.
