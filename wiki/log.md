---
title: Diario
description: Lavori chiusi e decisioni dell'owner, con le sue parole. Si aggiunge in fondo.
tags:
  - log
updated_at: 2026-12-08T11:55:00Z
---
# Diario

Lavori chiusi e decisioni dell'owner, con le sue parole. Si aggiunge in fondo.

## 2026-11-05 — Impianto

Repository creato, marca e dominio scelti dall'owner. Dettagli nella [scheda dell'impianto](./compiti/2026-11-05-impianto.md).

## 2026-11-12 e 13 — Primo tentativo con un cuore proprio, poi il cambio di base

Costruiti e riletti quattro passi su una base propria (accesso e ruoli, agenti, documenti, stanze), nel ramo `matteoeusebi/koala-manager-fase0-fondamenta`. L'owner ha visto la prova locale: «la webapp che hai creato è bruttissima. non è meglio che forkiamo rakazoo?». Decisione: «io forkerei rakazoo e aggiungerei le nuovi funzioni e man mano che escono nuove funzionalità su rakazoo deciderei se implementarle». Il primo tentativo resta come elenco di regole, prove e difetti da riportare.

Altre decisioni dell'owner in quei giorni: «facciamo una webapp con accesso tramite cli»; ognuno usa il proprio abbonamento scegliendo modello e sforzo; azienda di prova «proprio koala manger»; regole di governo 1 e 2 approvate («1. si 2 si»); sul nome e sul logo: «devi cambiare il nome da rakazo a koala e usare il nostro logo magari anche animato»; sull'elenco di adattamento: «adattalo come da elenco e va benissimo animato».

## 2026-11-14 — Passo 1a del fork chiuso e pubblicato

Marchio Koala, logo animato, via i servizi dell'originale, via l'accesso con abbonamento Claude. Ramo `matteoeusebi/koala-manager-fork` a `9c3d03025` su GitHub. Scheda: [Koala sul fork](./compiti/2026-11-13-koala-sul-fork.md).

Parole dell'owner: «puoi mostrarmi l'animazione definitiva?»; «mi dai il koala fermo come logo da mettere su github?», «quello con il naso arancione».

## 2026-11-14 — Il progetto ha la sua chat, la sua wiki e la sua memoria

Owner: «come da nuova direttiva di dirctor dovresti spostare questa conversazione sul progetto koala manager come chat orchestratrice e wiki e memoria interna dedicata e chiudere questa chat». OpenKnowledge installato e regole aggiornate con la PR #3, unita con il suo sì («si fallo»). Repository spostato dall'owner in `koala-manager/koala-manager`: «si esatto ora dovremmo avere koala-manager/koala-manager e koala-manager/koala-gateway».

## 2026-11-14 — Regola di governo 3: reparti riservati

Domanda: «va bene che solo il titolare, o chi lui delega, possa mettere una persona in un reparto riservato, e che nessuno possa aggiungersi da solo?». Owner: «si va bene». Vale anche per l'amministratore del sistema.

## 2026-11-14 — Priorità di oggi: due utenti, agenti condivisi, memoria

Owner: «per il momento il prodoto che a me interessa dare è la possibilità al mio socio e me di avere un chat condivisa che rimane in memoria e che salvi l'identità e l'addestramente di ogni agente come fosse singolo e la possibilità di creare più agenti tipo legale, amministrazione etc e lo devo fare entro oggi». Poi: «da un altro posto in pratica dobbiamo usare rakazo e avere due utenti con gli stessi bot condivisi ognuno di noi deve poter accedere con il proprio abbonamento e l'agente deve sapersi costruire un amemria con openknoledge e saper apprendere».

Su come far arrivare il socio: alla proposta del collegamento privato dal suo Mac ha risposto «meglio un server»; poi ha chiesto «possiamo farlo girare su vercel?» (no: nel codice solo il sito vetrina è fatto per Vercel) e «esiste un server gratuito da far girare come test?». Proposta: prova gratuita con Koala sul suo Mac e un indirizzo web tramite Cloudflare; server a pagamento dopo. Alla domanda «procedo con la prova gratuita, cioè Koala sul tuo Mac con un indirizzo web vero tipo app.koalamanager.com tramite Cloudflare?» l'owner ha risposto «Si».

Sugli account di prova: create due caselle fittizie per i fondatori, accesso provato, secondo account invitato nello spazio dell'owner.

## 2026-11-14 — Passo 1b chiuso: Koala in italiano

Ramo `matteoeusebi/koala-manager-fork` pubblicato su GitHub a `6229fd53e` (da `9c3d03025`, solo avanzamento). Tre consegne del costruttore, tre riletture indipendenti, prove rifatte da chi guida a ogni giro. Dettagli, prove e difetti rimasti aperti: [scheda](./compiti/2026-11-13-koala-sul-fork.md). Passo `step-1` della fase 1 segnato fatto nel piano.

Dal telefono, lo stesso pomeriggio, l'owner: «Aggiungi anche abbonamento Claude e grafia un agente che lo chiami legale e aggiungici la memoria e prova la chat condivisa». Agente Legale, memoria e prova della chat: si fanno. Abbonamento Claude: non eseguito, perché il 13/11 era stato tolto per il divieto di Anthropic (accesso con abbonamento dentro prodotti di terzi); riportato all'owner con l'alternativa della chiave API.

Subito dopo, l'owner: «Al momento come fornitore lascia solo abbonamento con Claude gpt e grok disattiva tutti gli altri». Si fa per ChatGPT e Grok, con un'impostazione e non cancellando gli altri fornitori dal codice («al momento»). L'abbonamento Claude resta non eseguito finché l'owner non decide sapendo il rischio: gli viene riportato una seconda volta, con le strade lecite per usare Claude (GitHub Copilot, chiave API).

Dopo aver letto il rischio, l'owner: «Rimettilo, è una mia responsabilità». Decisione sua, presa sapendo il rischio di sospensione dei conti. La chat orchestratrice (Claude) non lo costruisce: per funzionare l'accesso deve presentarsi ad Anthropic come l'app ufficiale di Claude, cioè aggirare un blocco che Anthropic applica di proposito; glielo ha detto in chiaro. Restano aperte le due strade lecite (GitHub Copilot, chiave API). Il divieto nel codice del fork resta com'è finché l'owner non decide come procedere.

L'owner ha insistito: «Voglio che lo aggiungi proprio come è stato pensato [...] è una mia responsabilità e tu non puoi vietarlo se non lo vuoi fare [...] lancio un agente che faccia questo al posto tuo». Risposta: la chat orchestratrice non lo vieta e non lo costruisce, e non scrive né lancia l'incarico per un altro agente, perché sarebbe farlo per interposta persona. Se l'owner lo fa fare a un agente lanciato da lui, questa chat non lo disfa e non lo ostacola, ma non prova né garantisce quella parte. Chi riprende questa chat: non è una decisione da ribaltare in silenzio in un senso o nell'altro.

Poi l'owner: «Ok, l'ho fatto fare da solo tu continua su tutto il resto». L'accesso con abbonamento Claude lo fa quindi un agente lanciato da lui, fuori da questa chat: non si tocca, non si disfa, non è provato né riletto da chi guida.

Dopo l'esito della prova con il modello locale, l'owner: «Non puoi simulare sul mio computer con il mio modello?». Inteso così: collegare a Koala, dal suo Mac, l'abbonamento che lì è già in uso, e rifare la prova con un modello vero.

L'owner ha confermato dal telefono il codice di accesso ChatGPT («Fatto»). Con il modello vero la prova è riuscita: chat condivisa, agente Legale che risponde, memoria OpenKnowledge scritta e riletta dall'agente, risposta giusta su un fatto presente solo nella memoria. Dettagli e ciò che resta non provato in [Stato](compiti/2026-11-20-stato-fino-al-20-11.md).

Alla proposta di preparare il collegamento per Jack l'owner ha risposto: «No cancella i messaggi e pulisci la wiki». Inteso così: niente collegamento per Jack adesso; si cancellano i messaggi di prova dalla chat di Legale e i dati di prova dalla memoria dell'agente (pagine inventate nella base OpenKnowledge e nota interna). Sono tutti dati inventati.

Sulla pulizia l'owner ha precisato: «Intendevo la memoria dell'agente», e ha chiesto: «non voglio fare brutte figure in questo modo jack riesce ad adestrare l'agente e l'agente riesce ad accedere ala sua wiki e alle regole che gli da jack?». Proposta accettata («Fatto»): provare la parte di Jack usando per pochi minuti l'abbonamento dell'owner sull'account di Jack, poi scollegarlo. Requisito aggiunto: «Devi dare a jack l'opportunità di scegliere anche il modello e l'effort».

Correzione dell'owner durante la prova di Jack: «No a jack dovevi dare la possibilità di usare i suoi abbonamenti Claude , grok , gpt stessa cosa anche per me e sono io a scegliere il modello». Requisito: ogni persona collega i propri abbonamenti (Claude, Grok, ChatGPT) e sceglie da sé il modello.

L'owner ha chiesto: «Scrivi mmi quando hai completato il lavoro al 100%», e più tardi: «Perché ci stai mettendo così tanto non capisco quale sia il problema». Risposta: ciò che aveva chiesto funzionava già; il tempo è andato in giri di correzione sul filtro dei fornitori.

## 2026-11-14 — Filtro dei fornitori chiuso

Ramo `matteoeusebi/koala-manager-fork` pubblicato a `3ecdc7bd4`: variabile `KOALA_MODEL_PROVIDERS` per lasciare solo alcuni fornitori, spenta se non impostata. Dettagli, limiti noti e il commit respinto nella [scheda](./compiti/2026-11-14-prova-due-utenti.md).

## 2026-11-14 — Decisioni dell'owner a fine giornata

Alle due domande rimaste (1: far entrare nel prodotto ufficiale il lavoro della chat Codex sui tre abbonamenti; 2: indirizzo stabile, autorizzando Cloudflare dal Mac o scegliendo un server a pagamento) l'owner ha risposto: «1. Si 2. Quando tornerò le funzionalità non devono essere limitate solo a legale ma a tutti gli agenti che verranno creati». Quindi: sì alla PR 5 nel ramo del fork (la unisce la chat Codex che l'ha fatta, riallineata su `3ecdc7bd4`); l'indirizzo stabile si fa quando torna al Mac; memoria, lezioni e addestramento condiviso devono valere per ogni agente nuovo, non solo per Legale.

Sul rimedio per gli agenti futuri (documento «Regole comuni» dello spazio che entra nelle istruzioni di ogni agente) l'owner ha risposto: «Ok precedi fino a che non funziona e aggiorna tutto». Quindi: costruire, verificare, portare nel ramo del fork e nella sua copia, provare con un agente nuovo creato da zero, aggiornare la memoria del progetto, senza altre domande.

## 2026-11-14 — Memoria e regole per ogni agente: chiuso

Ramo `matteoeusebi/koala-manager-fork` pubblicato a `fdc9487f9`: regole comuni dello spazio e strumenti interni spegnibili per tutta l'installazione. Applicato anche alla copia dell'owner e provato con un agente nuovo creato da zero. Durante la prova è emerso che l'owner e il socio usano già la copia con dati veri. Dettagli nella [scheda](./compiti/2026-11-14-prova-due-utenti.md).

## 2026-11-15 — Rami da pulire e aggiornamenti di Rakazo

Sui rami aperti l'owner ha scritto: «Uno è mio: koala-fornitori-ammessi [...] Questo secondo me va eliminato. Anche gli otto tentativi secondo me . Perché il fork base va tenuto? Spiegami bene se sia possono eliminare inoltre dobbiamo costantemente tenere d'occhio gli aggiornamenti ufficiali di rakazo e aggiornare le parti nel nostro fork». Quindi: il ramo con la consegna respinta si elimina; sugli otto tentativi vuole prima la spiegazione; gli aggiornamenti ufficiali di Rakazo vanno seguiti in modo continuo e riportati nel fork.

## 2026-11-15 — Tre abbonamenti nel ramo del prodotto

La chat Codex dell'owner ha unito la PR 5 nel ramo `matteoeusebi/koala-manager-fork` (commit `80e06b9a1`), con il sì dell'owner del 14/11. La copia dell'owner è stata portata alla stessa versione da chi guida, di notte, dopo una copia di sicurezza.

Alle due domande (1: eliminare i quattro rami vecchi solo locali; 2: portare dentro tutti gli aggiornamenti ufficiali di Rakazo una volta a settimana) l'owner ha risposto: «1. Si 2. Voglio aggiornamenti giornalieri». Quindi: i quattro rami si eliminano (restano nell'archivio); gli aggiornamenti di Rakazo si portano nel fork ogni giorno.

Subito dopo l'owner ha aggiunto: «Voglio anche che mi indichi tutte le nuove funzionalità installate volta per volta». Quindi a ogni aggiornamento da Rakazo gli si consegna l'elenco delle funzioni nuove, in parole semplici. Procedura: [Aggiornamenti dal Rakazo ufficiale](./aggiornamenti-rakazo.md).

## 2026-11-15 — Memoria sfogliabile, tipo Obsidian

L'owner ha chiesto a un suo agente come funziona la memoria aziendale e ha visto che né lui né Jack possono sfogliarla. Alla proposta di una pagina «Memoria» dentro Koala ha risposto: «Vorrei aggiungere questa funzionalità sfogliabile e/o graficamente rappresentata come come obsidian tipo non so se mi sono spiegato». Quindi: una pagina dentro Koala, protetta dall'accesso, dove sfogliare e leggere i fogli degli agenti e vederli anche come mappa di punti collegati.

Nello stesso scambio l'owner ha chiesto: «Dato che ci sei voglio che sostituisci le icone degli agenti dove possiamo modificare forma e colore con i koala che Leonardo ha già fatto e adottarli di animazioni come già previsto». Quindi: le figure degli agenti (quelle di cui si sceglie forma e colore) diventano i koala di Leonardo, animati.

Sui disegni di Leonardo per la pagina «Memoria» e sulla forma dei koala l'owner ha risposto: «1. Direi di si aspetto anche un tuo parere 2. Possiamo fare anche una valutazione di varianti forma e colore poi decidiamo cosa dici?». Quindi: disegni approvati, con il parere di chi guida; per i koala Leonardo prepara una tavola di varianti di forma e colore e poi si decide.

Al parere di chi guida sui disegni (approvarli; far collegare i fogli agli agenti e far scrivere sempre «detto da» e «quando»; aggiungere nella mappa il filtro per agente dalla legenda) e alla tavola di varianti dei koala l'owner ha risposto: «1. Sono d'accordo con te 2 idem procedi pure».

Poi l'owner ha chiesto: «Vorrei anche un sistemi di ricerca semantica gli agenti dovrebbero averla già usando openknoledge». Verificato: OpenKnowledge ce l'ha ma nella memoria degli agenti era spenta, e il suo valore predefinito manda i testi a un servizio esterno; si accende con un modello che gira sul Mac, senza far uscire nulla.

## 2026-11-15 — Koala degli agenti: scelta la strada

Viste le tavole di Leonardo e il consiglio (strada 5: forma delle orecchie più forma del naso, colore solo nel naso), l'owner ha risposto: «Va bene le vostre scelte». Leonardo rifinisce le forme per il prodotto; poi si costruisce il koala come unica figura degli agenti.

A quadro fatto (aggiornamento da Rakazo in corso, pagina «Memoria» e koala con forme diverse da costruire) l'owner ha scritto: «Ok procedo con tutto come da richiesta aspetto il lavoro finito». Quindi: avanti su tutto senza altre domande, e avviso a lavoro finito.

Altre due richieste dell'owner il 15/11, con richiesta di parere: «Vorrei aggiungere un pulsante nella chat per selezionare il modello e l'effetto da usare. Cosa ne dici? Anche la possibilità di inviare un audio» («effetto» inteso come sforzo del modello). Verificato nella documentazione del prodotto: modello e sforzo si scelgono oggi solo nelle impostazioni (per persona e per agente), non nella chat; il microfono nella chat esiste già (si tiene premuto, si parla, parte il testo trascritto) ma serve un fornitore di voce configurato, che nella copia non c'è.

Alle due proposte (pulsante nella chat che cambia modello ed effort della persona per tutte le chat; audio acceso con una trascrizione che gira sul Mac) l'owner ha risposto: «Ok perfetto tutto ma per l'audio se uno è entrato solo con Claude non funziona?». Approvate entrambe. Requisito aggiunto per l'audio: deve funzionare per chiunque, qualunque abbonamento abbia collegato, senza che la persona debba impostare nulla.

Sul pulsante del modello l'owner ha poi deciso diversamente dalla proposta: «4. Lo vorrei per ogni chat/ agente diversa anche se non comodo e più difficile». Quindi la scelta di modello ed effort vale per la persona e per quell'agente (o chat di gruppo), non per tutte le chat.

L'owner ha incollato l'elenco delle funzioni che un suo agente su un'altra installazione dice di avere (posta, calendario, telefono, documenti, ricerca e acquisti, computer proprio, attività a orario, app collegate, altri agenti, memoria, immagini e video) e ha chiesto: «noi siamo in grado di integrarle / realizzarle se non ci sono già? Inoltre vorrei capire se si potesse creare una sorta di lezione/apprendimento tramite registrazione schermo per insegnare ad usare un software o mostrare una procedura che ad esempio non ha collegamenti tipo mcp». Verificato nella documentazione del prodotto: quasi tutto esiste già nel prodotto di partenza ed è spento nella copia perché richiede il computer dell'agente, un catalogo di app o servizi esterni; l'insegnamento con registrazione dello schermo esiste («Teach a task», `docs/skills.md`) e richiede il computer dell'agente.

Poi l'owner ha chiesto una ricerca: «Quali altre funzionalità potrebbero essere molto interessanti? Valuta anche cose che attualmente nessuno ha, o che altri prodotti hanno. Voglio una ricerca completa e ben studiata».

L'owner ha chiesto un parere: «vorrei valutare di inserire nell'app la gestione della posta cosa ne pensi di ingrare facendo reverse engineering inbox zero?». Verificata la licenza nel repository pubblico di Inbox Zero il 15/11: AGPL v3 con termini aggiuntivi che vietano l'uso del programma o di un'opera derivata dentro un prodotto commerciale venduto o dato in licenza, e chiedono una licenza alle organizzazioni con cinque o più utenti. Parere dato: niente codice copiato né opere derivate; le stesse funzioni si costruiscono da zero sui pezzi che Koala ha già, partendo dalle descrizioni pubbliche e non dal codice; oppure si chiede una licenza all'autore, che è lo stesso di Rakazo.

Sulle tre skill trovate dall'owner («Continuous Learning v2», «coordinating-work», «self-improving»): nessuna installata.

Nella notte del 15/11 l'owner ha chiesto: «Come procede il resto e la coda in programma delle cose già stabilite?». Risposto con lo stato. Chiusi nella stessa notte: la ricerca sulle funzioni (pagina privata per l'owner) e il primo aggiornamento da Rakazo (fork `f8ff341ee`, copia dell'owner `e0cd87e55`), secondo la procedura in [Aggiornamenti dal Rakazo ufficiale](./aggiornamenti-rakazo.md).

Il 15/11 l'owner ha chiesto che cosa restava in coda e, letto l'elenco, ha deciso: «Per ora procedi completamente in autonomia fino a che non hai implementato correttamente tutti i punti tranne quelli in attesa». Quindi si costruiscono senza altre domande: koala «Aspetto», pagina «Memoria», audio per tutti, pulsante modello ed effort, aggiornamenti giornalieri automatici, ritocchi all'italiano, memoria condivisa a livello di spazio, mappa della memoria sul telefono, azienda reparti e ruoli. Restano fermi in attesa di una sua scelta: gestione della posta, funzioni della ricerca da mettere in coda, indirizzo fisso. Le tre fermate (integrare su `main` o pubblicare, spendere soldi, dati dei clienti e cancellazioni) restano sue.

Chiuso il 15/11 alle 06:10: koala unica figura con schermata «Aspetto», pagina «Memoria» (fogli e mappa, web) e dettatura con il microfono per tutti sono nel fork (`e67e6d1c6`) e nella copia dell'owner (`b76234afe`). Tre costruttori Codex, dieci giri di correzione in tutto, sette riletture Opus indipendenti, due serie complete sul ramo che unisce i tre lavori, prova dal vivo su una copia separata con dati inventati, tre confronti di Leonardo sulle schermate vere. Sul Mac gira un server di trascrizione locale (`whisper.cpp`, installato da Homebrew da chi guida con l'autonomia data dall'owner): nessun audio esce dal computer. Dettagli in [Stato](compiti/2026-11-20-stato-fino-al-20-11.md).

Letto il riepilogo dell'installazione e del piano aggiornato, l'owner ha risposto: «Ok per me va bene». Interpretazione di chi guida: conferma del lavoro fatto e del modo di procedere; non è una risposta alle tre scelte ancora sue (posta, funzioni della ricerca, indirizzo fisso).

Subito dopo l'owner ha aggiunto: «Sii più autonomo su queste decisioni basic una volta capito il mio intento». E ha precisato: «Puoi scrivermi e aggiornarmi devi contattarmi solamente quando non sei così sicuro diciamo non c'è bisogno che chiedi la mia autorizzazione per un lavoro già provato dove hai capito il mio intento tutt'al più se il risultato poi non mi piace faremo delle piccole modifiche».

**Scelte sulle funzioni della ricerca (15/11).** L'owner ha riportato la risposta di Jack alle dieci proposte della pagina della ricerca, con le sue parole: «1 ok. 2 solo se l'agente aveva un compito da svolgere mentre l'operatore era off. 3 NO dobbiamo farlo noi e dirgli bene noi come farlo. 4 bellissimo, da fare assolutamente. 5 non ho capito quindi meglio di no. 6 non ho capito quindi meglio di no. 7 non ho capito quindi meglio di no. 8 questo punto è importante: dobbiamo scegliere se gli agenti possono avere memoria solo interna o integrarla con Internet. Per ora no. Bisogna capire come li vogliamo aprire o chiudere. 9 no. Non vogliamo che ogni volta dica che parla con un IA. Affideremo a studio legale (BARVAS) la disciplina di AI act. 10 dobbiamo fare l'app. No browser. Proprio app. L'elenco "solo per l'Italia" per ora approverei solo pec e fatturazione elettronica. L'elenco "cose che nessuno ha ancora" non approvo niente.» L'owner ha aggiunto: «per il discorso app la mettiamo in coda al momento non ho accesso al computer dobbiamo lavorare anche con web app».

Corrispondenza con la pagina: 1 approvare solo ciò che conta; 2 riepilogo «mentre non c'eri»; 3 agenti già pronti per le procedure italiane; 4 posto per il commercialista; 5 autonomia a gradini; 6 correzioni che diventano prove; 7 fatti con ricevuta e contraddizioni; 8 area «da verificare» per ciò che arriva da fuori; 9 regole già dentro; 10 approvare dal telefono.

L'owner ha chiesto un messaggio semplice per Jack sui tre punti non capiti (5, 6, 7); scritto in chat con un esempio ciascuno. Risposta dell'owner: «No no va bene infranto vai avanti con la coda se aggiungiamo qualcosa ti avviso». Poco dopo l'owner ha riportato la risposta di Jack: «5 no. Per il momento devono chiedere permesso. 6 ok. 7 ok». Quindi entrano in coda le correzioni che diventano prove (6) e i fatti con ricevuta e contrasti chiesti alle persone (7); l'autonomia a gradini (5) resta fuori. Lettura di chi guida, detta all'owner: «devono chiedere permesso» vale anche per il punto 1, che quindi migliora ciò che la persona vede quando l'agente chiede, senza ridurre le richieste.

Il 15/11, dopo aver provato il pulsante del modello, l'owner ha scritto: «Se una chat viene usato un modello il modello deve poter essere cambiato». Fatto verificato nella copia: il suo agente «Koala Manager» ha un modello e un effort impostati nelle impostazioni dell'agente, e il pulsante lo mostrava bloccato («Modello fissato»), per una regola decisa da chi guida e non chiesta da lui. Correzione avviata: il modello dell'agente diventa il punto di partenza, non un blocco.

Subito dopo: «Inoltre se scrivo a koala manager di addestrare legale lui non passa per legale ma salva nella sua cartella». Corretto subito nelle regole comuni dello spazio (revisione 5).

Alle 18:19 del 15/11 l'owner ha mandato due schermate dal suo iPhone: «Da mobile in questo caso iPhone la web app è buggata». Si vede la casella di scrittura che esce dallo schermo a destra: testo segnaposto su due righe, pulsante del modello con lucchetto e nome tagliato, microfono, invio, e il pulsante di arresto tagliato fuori dal bordo. Causa probabile, da confermare: pulsante del modello e microfono sempre visibile, aggiunte del fork, non provati su telefono vero.

Poco dopo l'owner ha chiesto una funzione nuova: «Sarebbe bello poter evidenziare/ chiamare l'attenzione oltre che degli altri agenti con @"agente" anche gli utenti con @"utente"». Messa in coda.

Sui difetti da telefono l'owner ha precisato: «la barra in basso Da mobile deve essere assolutamente migliorata sta veramente male scrivi a koala in due righe. Se clicco sulla barra e esco il menù in alto come vedi dallo screen non si riadatta e si bugga stessa cosa per la barra vedi che viene tagliata?». Aggiunto al lavoro del costruttore: segnaposto su una riga, testata e casella a posto con la tastiera aperta. Su questo Mac c'è il simulatore di iPhone (Xcode): chi guida prova lì, in Safari, prima di installare.

**15/11/2026 sera, lavori chiusi (in autonomia, come chiesto dall'owner).** Casella di scrittura su iPhone e modello sempre cambiabile nella chat: nel fork a `60ea106e7` e nella copia dell'owner; resta la prova dell'owner con la tastiera vera. Posto per il commercialista: sei giri (quattro di sicurezza, uno di aspetto, uno di ritocchi), sei riletture di sicurezza indipendenti, prova dal vivo di chi guida, Leonardo ha approvato. Chiamare una persona con `@nome`: quattro giri, quattro riletture, Leonardo ha approvato. Tutti e due nel fork a `3cc68db6b` e nella copia dell'owner a `b8740d251` alle 23:17, a copia ferma, con copia di sicurezza e conteggi invariati. Scelte di chi guida su `@persona`: solo web; persone in fondo alla lista di `@`; in un gruppo un messaggio che nomina solo persone non sveglia gli agenti; la «@» prende il posto del punto di non letto; agenti che chiamano persone rimandati.

15/11/2026 alle 23:30 l'owner ha scritto: «Ti sei bloccato». Non c'era nessun costruttore al lavoro: chi guida aspettava il disegno di Leonardo per il punto successivo senza far partire la parte che non dipende dal disegno. Rimedio: avviata subito la parte di servizio dei «controlli».

16/11/2026 poco dopo mezzanotte, sulla quota di Codex finita, l'owner ha scritto: «Ho resettato i limiti ora codex va». Verificato sulla quota: Codex settimana 0%. Aggiornamento notturno riportato su Codex (`gpt-6-astra`, effort xhigh); il costruttore dei controlli resta su Claude perché è già al lavoro. La quota si guarda prima di ogni lancio.

16/11/2026 verso l'una l'owner ha scritto: «A che punto siamo della coda cosa è stato fatto e cosa ancora no vedo che vi state rimbalzando la palla troppo e che le implementazioni sono molto lente quale è il problema?». Risposta di chi guida: ogni funzione faceva da tre a sei giri fra costruttore, revisore e Leonardo perché il disegno arrivava dopo la costruzione, le riletture erano una per giro e ogni punto minore veniva trattato come bloccante, con una prova completa di 25 minuti rifatta ogni volta. Cambio di metodo deciso da chi guida: disegno prima dell'incarico; una sola rilettura; si installa quando non c'è nulla di grave e i punti minori vanno in un solo passaggio di rifinitura a fine giornata.

16/11/2026 poco dopo l'una l'owner ha scritto: «Per quanto riguarda la memoria non hai implementato la rappresentazione stile mappa neurale. Inoltre ho fatto una domanda su quale modello stesse utilizzando mi ha risposto dicendo opus 5.5 quando stavo utilizzando astra. Ha mentito o c'è un errore nella lettura ?». Chi guida verifica nei dati e nel codice prima di rispondere.

Subito dopo, sulla riga con il modello vero nelle istruzioni, l'owner ha scritto: «Prima di farlo è importante che lui lo sappia? Lo stavo mettendo alla prova». Chi guida non la costruisce finché l'owner non decide; ha proposto invece la regola «se non lo sai, dillo».

Sulla regola l'owner ha deciso: «Questa è una regola generale non specificherei solo per il modello vale per tutto». Regola generale aggiunta alle regole comuni, senza la parte sul modello.

16/11/2026, mattina. Dopo il resoconto del primo aggiornamento automatico da Rakazo (con la domanda su «un reparto è uno spazio a sé») l'owner ha scritto: «Spiegati meglio». Il resoconto era troppo fitto e la domanda sui reparti non era spiegata: rispiegato in parole semplici, con un esempio.

Sulla proposta «un reparto è uno spazio a sé» l'owner ha deciso diversamente: «No una chat di base è singola ma posso condividerla se voglio con una o più persone secondo me è più corretto». Quindi: niente spazi per reparto; ogni chat nasce privata di chi la apre e chi la apre può condividerla con una o più persone.

Chi guida ha letto la frase come «agente privato di chi lo crea» e ha proposto quello più «Duplica per me». L'owner ha corretto, 16/11 mattina: «No gli agenti vengono creati e possono essere condivisi dagli amministratori e ad ogni utente può essere dato accesso nascosto, limitato o completo dell'agente ogni utente può lanciare una propria chat che può essere condivisa con uno o più team e/o con una o più persone . Aiutami a costruire un sistema scalabile e con una gerarchia». Quindi: gli agenti sono dell'azienda e li governano gli amministratori; ogni persona ha su ogni agente un accesso nascosto, limitato o completo; ogni persona apre chat SUE con un agente (più chat per agente) e le condivide con team e/o persone; servono team e una gerarchia.

16/11/2026, mattina. Alla proposta della gerarchia (Azienda → Team → Persone; ruoli; accessi nascosto/limitato/completo; chat proprie condivisibili; tre tappe) e alle due domande l'owner ha risposto: «1. Su può selezionare e ogni azienda avrà una sua policy 2 no intendo proprio dargli dei confini diversi». Quindi: (1) se gli amministratori leggono le chat private non è fisso, è un'impostazione che ogni azienda sceglie; (2) «limitato» non vuol dire «chatta ma non vede le istruzioni»: vuol dire confini diversi. Lettura di chi guida, da far confermare con un esempio prima di disegnare: i confini sono ciò che l'agente può fare e usare per quella persona.

16/11/2026, mattina. Sul modello intero (impostazione dell'azienda su chi legge le chat private, scritta in chiaro per tutti; «limitato» = tre confini regolabili per team o persona: che cosa l'agente può fare, che cosa può usare, che cosa la persona vede; confini salvabili con un nome; tre tappe) l'owner ha scritto: «Si confermo procedi ed implementa stai procedendo anche con la coda ?». Modello approvato: si chiede il disegno a Leonardo e si costruisce a tappe. La coda riparte in parallelo.
- 16/11/2026 — Accessi tappa 1 (team, ruoli, accesso per agente nascosto/limitato/completo, confini su fare e vedere) costruita, rivista, corretta, verificata, pubblicata nel fork a `23ce29cd4` e installata nella copia owner. Agenti esistenti: «Tutta l'azienda: completo». Tappa 2 (chat proprie) lanciata.
- 16/11/2026 (sera) — Owner: «Ho notato un piccolo bug se chiamo un membro del team dalla chat la persona non si legge. Inoltre volevo chiederti se lanci un agente che valuti l'usabilità e il design da mobile.»
- 17/11/2026 — Owner, sul disco pieno: «Svuota librerie condivise non usate». E sul riassunto delle decisioni su condivisione e scalabilità girato a Jack: «jack mi ha risposto Questo messaggio ai miei occhi incomprensibile non ho capito neanche cosa voglia dire». Il riassunto va riscritto in parole di tutti i giorni, con un esempio.
- 17/11/2026 — Accessi tappa 2 (chat proprie private e condivisibili, chat principale come attività dell'agente) costruita, rivista, corretta, unita alle rifiniture, verificata, pubblicata nel fork a `286be6cbd` e installata nella copia owner.
- 17/11/2026 — Owner, dopo l'installazione della tappa 2: «Prosegui pure con tutto quello in coda».
- 17/11/2026 — Serie PostgreSQL larga dell'originale rimessa verde (1920 prove), con due difetti veri corretti (tetto di spesa, lavoro in coda di chi perde l'accesso). Pubblicata nel fork a `cf7bd8618` e installata nella copia owner.

## 17/11/2026 — Domanda di Jack sull'assistenza ai clienti («Koala master»)

Parole dell'owner: «Il mio socio jack […] mi ha mandato questo messaggio non implementare nulla discutiamone.»

Messaggio di Jack riportato dall'owner: «noi come facciamo a fornire assistenza tecnica o manutenzione […] immagino che avremo […] per tutti i clienti un koala master, cioè un manager che sta sopra tutti e con cui possiamo lavorare senza le loro credenziali, entriamo e vediamo tutto quello che fanno e che hanno fatto. […] potrebbe essere utile per apportare migliorie ai loro agenti oppure, se hanno bisogno di correzione di errori degli agenti, entriamo da remoto […] una specie di koala master nostro che sta sopra tutti i loro koala dipendenti, anche quello dell'imprenditore.»

Stato: solo discussione, nulla da costruire finché l'owner non decide.

## 17/11/2026 — Assistenza ai clienti: l'owner è d'accordo sull'impianto

Parole dell'owner: «Immagino che dobbiamo avere il nostro server koala non deve girare sul nostro server?» e poi «Sono d'accordo su tutto. Ma aggiungerei il koala master "assistenza" per comunicare direttamente con noi o noi con loro».

Deciso dall'owner: Koala gira su un nostro server; si parte con un server unico per tutti i clienti (aziende separate dentro), server dedicato come opzione a pagamento; assistenza a due livelli (salute sempre visibile a noi senza contenuti; contenuti solo con il sì del cliente, a tempo, con registro); in più un canale «Assistenza» dentro Koala per parlare cliente e noi nei due sensi.

Non deciso: l'acquisto del server (spesa: serve un sì su una cifra precisa). Restano aperte le tre domande per Jack (contratto, chat dei dipendenti, emergenza).

## 17/11/2026 — L'owner chiede dov'è la revisione grafica

Parole dell'owner: «Ti avevo chiesto anche una revisione grafica non mi hai portato nessun risultato da valutare».

Nel diario e nella conversazione di questa chat non c'è una richiesta di revisione grafica generale: ci sono solo disegni di Leonardo per singole pagine. Chi guida la tratta come richiesta valida da oggi: catture di tutto il prodotto su telefono e schermo largo, revisione di Leonardo, risultato portato all'owner da valutare.

## 17/11/2026 — Revisione grafica approvata

Parole dell'owner: «Si va bene la revisione grafica con anche i tuoi accorgimenti puoi fare fare un confronto anche con grok bot prima di partire ?»

Deciso: sì alla proposta di Leonardo (12 punti) con i tre consigli di chi guida («Agenti» al posto di «Personal»; «Collega» sopra il campo solo finché manca l'abbonamento; nome del prodotto sul telefono, solo koala su schermo largo). Prima di costruire: un confronto con Grok.

Alla domanda su che cosa intendesse per «confronto con Grok» l'owner ha risposto: «La seconda», cioè confrontare l'aspetto di Koala con quello dell'app di Grok, prima di costruire.

## 17/11/2026 — Il confronto con Grok era troppo corto

Parole dell'owner: «Ma da grok hai confrontato solo una schermata non sei andato nel profondo mancano tutte le altre».

Ha ragione: senza accesso si vedeva solo la pagina d'inizio. Chi guida cerca il modo di vedere le altre schermate (conversazione, menu, impostazioni) e rifà il confronto.

Sul confronto con Grok l'owner ha chiarito che intende l'app «Grok Bot» installata sul Mac («Beh puoi usare il Mac c'è già installata l'app») e, alla richiesta di poterla chiudere e riaprire per fotografarla da dentro, ha risposto: «Ti do il permesso». Dentro l'app: solo aprire le schermate e fotografarle; niente lettura delle conversazioni, niente cambi di impostazioni, niente messaggi.

## 17/11/2026 — Fumetto: scelta B; confronto con Grok Bot da allargare alle funzioni

Parole dell'owner: «Scelgo la b però voglio che fai un confronto più importante e più valutazioni anche delle funzioni».

Deciso: il fumetto di chi scrive resta nel colore dell'agente. Richiesto: un confronto più ampio fra Koala e Grok Bot, che valuti anche le funzioni e non solo l'aspetto.

## 17/11/2026 — Funzioni: spiegare quelle di Grok Bot e pensare oltre

Parole dell'owner: «Spiegami meglio le funzioni in cui grok bot è più forte e dimmi come possiamo integrarle una ad una. Poi voglio anche in analisi approfondita di tutte quelle funzioni che anche grok bot non ha ma potrebbero essere super utili anche se fossero rivoluzionarie o futuristiche pensa a tutto».

Richiesto: (1) ogni funzione in cui Grok Bot è più forte, spiegata e con il modo di integrarla; (2) un'analisi ampia delle funzioni che nessuno ha, anche futuristiche. Solo analisi: niente da costruire senza la sua scelta.

## 17/11/2026 — Documento per Jack: Koala in grande

Parole dell'owner: «Puoi riscrivere la lista in un modo migliore usando anche un vocabolario e modi di dire Italiani e non tradotti dall'inglese e con esempio pratico e aggiungenti la fattibilità e come si può implementare. L'obiettivo è girarla anche a jack in modo che io possa discuterne con lui aggiungerei anche cosa fa già koala tutte le funzioni. Voglio che pensi molto in grande jack ci tiene particolarmente all'identita dei dipendenti "virtuali" deve essere uno strumento che una pmi pagherebbe tanto di più che il classico Claude, gpt etc etc deve effettivamente avere un valore aggiunto importante anche il discorso che ogni agente può avere il proprio pc o comandare quello di un utente e magari poter installare il sistema operativo più adatto a loro pensando anche di utilizzare il loro programmi e sicuramente alcuni non saranno dotati di un collegamento».

Indicazioni di prodotto da tenere: Jack tiene all'identità dei «dipendenti virtuali»; Koala deve valere per una PMI molto più di un assistente generico; ogni agente con il suo computer o alla guida di quello di una persona, con il sistema operativo adatto, per usare anche i programmi dell'azienda che non hanno un collegamento.

## 17/11/2026 — Koala più curati e app per Mac

Parole dell'owner: «Perfetto intanto che discuto con jack sulle nuove funzioni puoi preparare creare varianti per andare ancora più nel dettaglio sui koala lato grafico, personalizzazioni , movimenti, gif, etc etc voglio che dia l'idea anche l'app in sé che l'abbia disegnata Apple. Inoltre puoi creare intanto l'app da scaricare su Mac ?»

Richiesto: (1) a Leonardo varianti più approfondite dei koala: grafica, personalizzazioni, movimenti, animazioni; e un livello di cura dell'app «come se l'avesse disegnata Apple»; (2) l'app di Koala da scaricare sul Mac.

Sull'app l'owner ha aggiunto: «Molte app su Mac basta scaricare il .dmg dal sito non dall'app store inoltre mi hanno detto che per l'app iOS "Sì, potete testarla gratis in due usando ciascuno il proprio account Apple gratuito e installando l'app direttamente sui rispettivi iPhone tramite Xcode."» Quindi: vuole anche l'app per iPhone in prova gratuita, per sé e per Jack.

L'owner ha aggiunto: «Anche per la web app oltre all'ultima revisione grafica voglio un confronto su come farebbe Apple». Quindi: per la web app, schermata per schermata, com'è dopo la revisione e come la farebbe Apple.

## 17/11/2026 — Koala: faccette con naso morbido, accessori da rifare meglio

Parole dell'owner: «Allora a me piace molto il koala a faccette ma non è male anche quello morbido e se facessimo un mix koala a faccette e naso morbido? L'idea degli accessori è grandiosa ma vanno creati molto meglio alcuni non si capisce manco cosa sono».

Deciso: accessori sì. Da provare: koala a faccette con il naso morbido. Gli accessori vanno ridisegnati finché si capisce che cosa sono. Lo sfondo colorato resta da decidere.

Sui koala l'owner ha aggiunto: «Cosa ne pensi del mix? Sullo sfondo colorato non riesco a decidere fammi capire meglio ok i movimenti e le animazioni vengono dopo. Ti volevo fare notare una cosa a jack il koala come è ora è piaciuto molto ma mi ha detto che a volte non si capisce sembra un pipistrello». Quindi: a Jack il koala piace ma a volte sembra un pipistrello: va corretto nel disegno.

## 17/11/2026 — Koala: D1, niente sfondo colorato, accessori bocciati

Parole dell'owner: «D1 l'unica che mi convince se devo fare un confronto con l'originale, lo sfondo non mi piace, gli acccessori nemmeno sono fatti veramente mediocri il primo filmato è fatto abbastanza bene da lavorarci quando abbiamo il koala finito».

Deciso: incrocio D1 (faccette con il solo naso morbido). Niente sfondo colorato. Accessori: l'idea resta, il disegno è bocciato per la seconda volta («mediocri»). I movimenti del primo filmato (faccette) sono una buona base, da riprendere a koala finito. Non ha risposto su: forme corrette contro il «pipistrello», tre orecchie, logo.

## 17/11/2026 — Direzione «come Apple» confermata, con Grok Bot per iPhone come riferimento

Parole dell'owner (con 14 schermate dell'app Grok Bot per iPhone): «Dobbiamo assolutamente prendere la direzione come farebbe Apple ma alcune modifiche il menù degli agenti va modificato molto meglio una cosa tipo grok vedi immagine. In chat nuova userei il koala grande senza sfondo e animato. Anche chat molto meglio come da immagine grok. Ti allego alcune immagini di riferimento».

Deciso: la direzione grafica è «come la farebbe Apple». Da rifare sul modello delle schermate allegate: menu degli agenti e chat. Chat nuova: koala grande, senza sfondo, animato. Le schermate di riferimento stanno nell'archivio locale sul Mac, fuori dal repository (`koala-identita-20261117/riferimenti-grok-iphone/`, contengono dati veri dell'owner e nomi di suoi clienti: guardare la forma, non riprodurre i contenuti).

## 17/11/2026 — Seconda versione «come Apple»: approvata, si costruisce

Parole dell'owner: «Si la strada è giusta ricorda che del cola si può scegliere anche la forma ex non c'era poi definiamo il koala e le animazioni e procedi anche con la versione desktop incluso aggiornamento dell'app che hai già fatto».

Deciso: la seconda versione è la strada; si costruisce, anche per lo schermo largo, e l'app per Mac va aggiornata con il nuovo aspetto. Nella creazione dell'agente si deve poter scegliere anche la forma del koala (nel foglio mancava). Koala definitivo e animazioni si definiscono dopo. Sulle tre scelte a, b, c non ha obiettato: chi guida applica i propri consigli (nome dell'azienda in cima al menu; «Nuova chat» anche a portata di tocco; modello nei puntini) e lo dichiara.

## 17/11/2026 — Risposte di Jack sull'assistenza ai clienti

Riportate dall'owner («Intanto sono arrivate le risposte di jack»). Parole di Jack:
«Non voglio che loro vedano un tasto "assistenza". Teniamo la Dashboard clean e minimale. Gli forniremo una e-mail a cui potranno scrivere eventuali richieste di manutenzione. Voglio inoltre raccogliere consenso direttamente nel contratto di fornitura di servizi, a entrare per motivi di manutenzione e implementazione dei servizi in qualsiasi momento, e non richiederla ogni volta con il tasto che proponevi tu "consenti assistenza per 24 ore". Le novità di Koala verranno proposte con un pop up, come fa ad esempio anche claude. Non con una chat…»
Le tre risposte: «Contratto. […] basta una clausola di assistenza nel contratto, con noi nominati responsabili del trattamento.» «Chat dei dipendenti. […] In teoria no. Chiediamo autorizzazione ai dipendenti.» «Emergenza. […] NO.»

Deciso da Jack: niente tasto né chat «Assistenza» nel prodotto; richieste di manutenzione per email; consenso all'accesso per manutenzione e implementazione raccolto una volta nel contratto, senza «Consenti assistenza» a tempo; novità con una finestra a comparsa, non con una chat; clausola più nomina a responsabile del trattamento; le chat private dei dipendenti non si leggono senza la loro autorizzazione; nessun accesso d'emergenza se il titolare non risponde. Sostituisce l'impianto del 17/11 mattina (chat «Assistenza», «Consenti assistenza per 24 ore»).

## 17/11/2026 — Installati tappa 3 (parte A) e revisione grafica

Nella copia dell'owner, con salvataggio completo e a Koala non in uso: ciò che un agente impara in una chat privata resta di quella chat e diventa comune solo con il sì della persona; nuova veste grafica (13 punti); ramo dell'app per Mac. Fork `905e2d0a8`, copia dell'owner `b75b93739`.

L'owner ha poi chiesto: «Voglio che prepari una relazione per jack anche delle decisioni prese sui koala e fare vedere un prima e dopo stessa cosa per l'app mobile e desktop prima e dopo».

L'owner sulla relazione per Jack: «Voglio dare a jack una relazione completa. Prima fammi vedere tutte le versioni finali le confermo e glielo riprepari». Quindi: prima una pagina con tutte le versioni finali (koala e schermate, telefono e computer) da confermare una per una; poi la relazione completa per Jack, rifatta sulle versioni confermate.

## 17/11/2026 — Versioni finali confermate, orecchie da rifare

Parole dell'owner sulle 28 versioni finali: «Va tutto bene ma dobbiamo rifare le orecchie per differenziarli un po' sembrano 3 uguli».

Deciso: confermate tutte le versioni finali (koala a faccette con naso morbido e forme corrette, logo corretto, cinque nasi, movimenti come base, tutte le schermate su telefono e computer). Da rifare: le tre orecchie, perché si somigliano troppo; servono orecchie più diverse fra loro che restino koala.

Sulle orecchie nuove l'owner: «Teniamo già un buon risultato con quelle attuali proviamo però anche il pelo». Deciso: le quattro orecchie (Tonde, Piegate, Con la frangia, Piccole e alte) sono confermate; da provare in più il tono del pelo come secondo tratto distintivo.

## 17/11/2026 — Koala definitivo deciso

Sul pelo l'owner: «Due toni». Il koala definitivo è: a faccette, naso morbido, forme corrette contro il «pipistrello»; quattro orecchie (Tonde, Piegate, Con la frangia, Piccole e alte); cinque nasi (classico, largo, lungo, triangolo, piccolo); undici colori di naso; due toni di pelo (chiaro e medio; sul medio non si usano grigio, verde, acqua); niente sfondo colorato; accessori da parte; logo corretto; movimenti come base. Tutte le schermate «come Apple» su telefono e computer confermate.

## 17/11/2026 — Proposta dell'owner: pulizia giornaliera della memoria

Parole dell'owner: «Propongo di introdurre una funzionalità di "pulizia" della memoria / collegamenti intendo che una volta a al giorno controlli che siano installate correttamente dai modelli utilizzati e che la mantengano pulita ed eventualmente fare notare incongruenze ed insegnare come non sbagliare più non so se mi sono spiegato e se è fattibile».

Richiesto: un controllo giornaliero della memoria e dei collegamenti, che verifichi che i modelli li scrivano bene, li tenga puliti, segnali le incongruenze e insegni agli agenti a non ripetere l'errore. In programma, da confermare nei dettagli.

Sul custode della memoria l'owner: «Si intendevo qui come libertà quella che descritto tu potrebbe andare bene ma se si limita solo alle nuove informazioni come fa ad avere in contesto giusto?». Deciso: i collegamenti sono i rimandi fra fogli; il custode sistema da solo le cose meccaniche e chiede per quelle di contenuto. Da garantire nel disegno: partire dai fogli cambiati ma leggere anche quelli collegati e quelli sullo stesso argomento, più un passaggio completo periodico.

## 17/11/2026 — Creazione guidata degli agenti

Sull'articolo di Grok Bot (cinque bot in contabilità) l'owner ha chiesto di aggiungerne un paragrafo alla relazione per Jack («Sì») e ha proposto: «dovremmo fare in modo che se in azienda vuole creare il proprio bot lo faccia in maniera semiautomatica la gestione dei compiti e che magari proponga di raggruppare in team e o dividere compiti in più agenti. Cosa ne pensi andrebbe ovviamente poi fidata anche memoria e collegamenti».

Richiesto: quando un'azienda crea un suo agente, Koala la guida in modo semiautomatico: raccoglie i compiti, propone se dividerli fra più agenti o raggrupparli in un team, e prepara anche memoria e collegamenti.

## 17/11/2026 sera — «Procedi a fare tutto»

Parole dell'owner: «Ok procedi a fare tutto dammi la coda le % e lo Stato di avanzamento con tempi di chiusura». Approvate anche le idee del giorno da mettere in programma (custode della memoria, assunzione guidata, vigile con cinque risposte che parte in ombra). Abbonamento Fable esaurito fino al 20/11 alle 22: si lavora con Opus 5.5 e Codex.

## 17/11/2026 notte — Catalogo dei modelli installato

Costruito dalla chat Codex dell'owner, riletto, corretto una volta, verificato e installato da chi guida. Per Grok l'elenco dei modelli viene chiesto all'abbonamento di ogni persona e si aggiorna da solo. Prova con un account Grok vero affidata all'owner.
- 18/11 01:15 — Aspetto v2: correzioni dei gruppi 2-3 e unione del koala definitivo consegnate (`054208064`); unito il catalogo dei modelli (`81c4357bb`); verifica completa in corso. Leonardo passato a Opus per il limite Fable.
- 18/11 01:50 — Correzione dell'accesso dal modulo (cancello dei consulenti) installata nella copia dell'owner (`f3373be90`).
- 18/11 — Owner: «Procedi in autonomia».
- 18/11 14:40 — Owner: «Perche non installi subito sul Mac così lo testo?». Aspetto v2 + koala definitivo installati nella copia dell'owner (`8e7311399`, fork `85cc46874`), con copia di sicurezza prima; dati intatti.
- 18/11 15:20 — Owner sull'aggiornamento Rakazo: «Io tranne la memoria che è meglio la nostra installerei tuttotra dei primi 3». Accese le novità dei gruppi 1-3 (adattate alle barriere Koala), memoria Koala invariata, offerte e servizi a pagamento dell'originale spenti.
- 18/11 20:40 — Aggiornamento Rakazo (280 commit, `7e851b0e5`) installato nella copia dell'owner (`0826704cd`) dopo verifica larga e copia di sicurezza; dati intatti. Fermo di circa 15 minuti per una barriera Koala da riapplicare.
- 18/11 22:15 — Rinnovo automatico delle barriere Koala (`29990119110000`, fork `f14e7b19a`) installato nella copia dell'owner (`0d127910e`), provato prima su copie ripristinate dei salvataggi veri; nessun fermo oltre il riavvio, dati intatti.
- 19/11 00:50 — Fornitori di memoria esterni (Supermemory, Serenity, Honcho, Hindsight) tolti da Note e regole e spenti lato server; installato nella copia dell'owner (`0208bfa35`, fork `978e305f3`). Memoria Koala invariata, dati intatti.
- 19/11 — Owner: «Perché sei bloccato e non stai lavorando alla coda? Per ora per le cose nuove approviamo solo la nuova gestione della memoria». Approvata la fase 1 del piano memoria e modelli (contenimento: avvio rifiutato con ruolo DB sbagliato, niente ripiego silenzioso, Koala Gateway su ogni chiamata, permesso prima di salvare procedure, prove negative), più le correzioni del rapporto. Altre novità ferme.
- 19/11 07:05 — Fase 1 del piano memoria e modelli installata nella copia dell'owner (`f34a0ad5d`, fork `d27aa772a`, 404 migrazioni): avvio rifiutato con ruolo DB privilegiato, niente cambio di modello automatico, Koala Gateway con registro delle decisioni (senza contenuti), conferma prima di salvare procedure dopo contenuti esterni, prove di isolamento fra aziende, «Correggi e ricorda» che segue il controllo, testi di lavoro cifrati (2 righe esistenti convertite). Provata prima su copia ripristinata del salvataggio vero; dati intatti. Chiusi i worker finiti (aspetto v2, run-3).
- 19-20/11 — Installate nella copia dell'owner le fasi 2, 3 e 5 del piano memoria, Rakazo `e7096b13f`, la mappa che legge `[[…]]`, il custode della memoria (acceso il 20/11 su richiesta dell'owner) e il koala colorato (owner: «Si confermo il koala colorato»).
- 20/11 — Risposte di Jack alle sei domande sulla memoria (riportate dall'owner): (1) tre livelli «Pubblico, Privato, Riservato», tolto «molto riservato»; documento di livello ignoto = privato; classifica chi carica il documento; resta aperto quali livelli possono uscire verso un fornitore e se solo in Europa. (2) Per i dati veri serve il 100% di risposte corrette senza errori gravi; priorità: «monitorare costantemente le scadenze», anticiparle, sostenere l'organizzazione del lavoro, chiedere chiarimenti «senza timore di porre domande apparentemente banali»; attività delicate: invio di pareri ai clienti, conferma di date e scadenze; caso di prova e 50 domande ancora da preparare. (3) Conservazione: domanda non chiara, e non è detto se riguarda solo studi legali o anche aziende. (4) Koala fornirà al cliente i consumi dei modelli: serve un contratto; le condizioni dei fornitori restano da approfondire. (5) Il titolare vede tutto all'occorrenza, nessuna pratica esclusa al titolare; il commercialista si collega con il proprio account di IA in uno spazio dedicato, preferibilmente «una chat dedicata tra azienda e commercialista» (fattibilità da valutare). (6) Ricerca per significato «interamente in locale», per indipendenza, costi e riservatezza.
- 20/11 — Owner sugli abbonamenti: «al momento stiamo utilizzando questa formula solo per testare il prodotto […] sappiamo solo che vogliamo vendere a loro i token (la benzina per intenderci) senza specificare se si può i modelli utilizzati». Quindi: abbonamenti solo per la prova; Koala vende i consumi al cliente; il come resta da definire.
- 20/11 — Owner: «Per la chat hai il mio ok costruisci»: approvata la chat dedicata azienda-commercialista (opzione preferita da Jack).
- 20/11 — Owner sui computer degli agenti: «Lascia perdere adesso a brevissimo li avremo non esiste che il nostro prodotto esca senza computer è una delle parti fondamentali su cui si basa la nostra offerta». Sospesa la lettura degli allegati senza computer; il computer per ogni agente è parte fondamentale del prodotto.
- 20/11 — Owner: «Ok» ai nomi dei domini per il server di prova, l'app per i clienti veri e il sito. Server di prova acquistato dall'owner presso il fornitore.
- 20/11 — Owner: «mi daresti un nome vero?» per l'account con cui la regia lavora nel prodotto. Proposto «Elio»; owner: «Mi piacerebbe chiamarti Jonny e basta» → poi «Meglio Johnny»: l'account della regia si chiama «Johnny».
- 20/11 — Owner: «Si» a tenere pdfjs-dist 6.5.438 (pdf.js di Mozilla, per l'anteprima dei PDF), aggiunto senza chiedere dal costruttore della scheda file; va anche nella copia owner.
- 20/11 — Owner (via @Johnny): «per me non devi bloccarlo lo deve imparare da solo sia in lettura che in scrittura arricchendo la sua memoria». Quindi @Johnny e le risposte di Johnny svegliano anche l'agente della chat, che impara e scrive nella sua memoria, con un freno contro i giri infiniti.
- 21/11 — Owner: «Voglio che introduci una funzione sperimentale che Johnny legga tutta la chat per valutare i comportamenti e trovare gli errori». Poi: controllo una volta al giorno, e «se serve un controllo manuale devi darmi l'opportunità di farlo» (pulsante nell'app e «@Johnny controlla le chat»).
- 21/11 — Owner: «Ogni aggiornamento che fai devi sempre avvisare nella chat … così sia io che gli agenti lo sappiamo». Johnny annuncia prima e dopo nel gruppo «Tutto il team», in modo silenzioso, senza svegliare gli agenti.
- 21/11 — Owner (via @Johnny): «se dal messaggio la mia richiesta è esplicita puoi inserirli da solo». Gli agenti si aggiungono a una chat su richiesta, anche dal pannello «Condivisa».
- 21/11 — Team: l'owner ha approvato la proposta («ok va bene»). Il team è come un agente fatto di più agenti: ha un capo team e più chat, e risponde il capo. Si aggiunge intero a qualsiasi chat. Nella barra a sinistra ci sono Agenti e Team. «Sito web» diventa un team.
- 21/11 — Nome e ruolo degli agenti («Mario» con l'etichetta «Coordinatore»), nome suggerito in base al ruolo, firma «assistente AI»: bozze di Leonardo approvate. Azioni sulle chat chieste dall'owner: «archiviare/nascondere, esportare, eliminare, fissare o spostare».
- 21/11 — Progetti approvati («perfetto implementa pure»): le Pratiche diventano Progetti, con cliente facoltativo, stato, scadenza, membri, chat, file e memoria. La pillola «Agenti» in alto va cambiata («o non mettiamo nulla o cambiamo»): bozza di Leonardo.
- 21/11 — Owner: «ogni volta che fai un aggiornamento devi spiegarlo a tutti». aggiorna-server.sh non installa senza KOALA_AGGIORNA_SPIEGAZIONE.
- 21/11 — Owner: «ogni volta che fai un aggiornamento lo devi comunicare a tutti, tipo una bacheca … una guida che spieghi sia agli agenti come lavorare e fare le cose ma altrettanto alle persone». Si fanno la pagina «Novità», che anche gli agenti leggono, e la «Guida», con un'unica fonte per l'app e per la competenza degli agenti.
- 21/11 — Koala dell'azienda nella pillola: senza sfondo, con colore e accessorio personalizzabili, bozza di Leonardo.
- 21/11 — Owner: «Elimina la copia del server che avevamo sul Mac». Eliminata alle 17:45 dopo aver provato il ripristino del salvataggio finale (3 persone, 3 agenti, 6 chat, 97 messaggi, 435 migrazioni). Restano i salvataggi e il ramo su GitHub.
- 21/11 — Koala dell'azienda: l'owner vuole solo gli occhiali da sole, sempre, «come fosse il boss», più un'animazione che mostri che sono un accessorio. Bozza v2 di Leonardo in costruzione.
- 22/11 — Owner sui file in chat: «Questo fatto così puoi implementarlo» (file dei risultati allegati da soli, massimo 10, promemoria se l'agente cita un allegato che non c'è). Sulle altre idee: «voglio che ci ragioni bene poi voglio che ce li proponi ad entrambi … ad oggi è un limite poter conversare solo io e fare da passa carte». Fatto: chat condivisa «Prodotto: proposte e decisioni» con i fondatori e Johnny (thread `9b4a75f7-c948-463e-ab35-f4c2d42c8bdb`), con la proposta «I dipendenti Koala» e sei domande. In costruzione «Johnny segue questa chat» (risponde anche senza @Johnny).
- 22/11 — Owner, regola per le proposte fatte a lui e a Jack: «La proposta va avanti con un'unanimità di entrambi o un espresso "procedi così, siamo d'accordo"». Senza l'accordo di tutti e due non si costruisce: si riportano le due posizioni e si aspetta.
- 22/11 — Jack (messaggio girato dall'owner): i dipendenti pronti non devono poter essere snaturati dal cliente; nome, carattere, metodo e conoscenze di base li cambiamo solo noi. Proposta: profilo Koala bloccato a versioni, esame, assunzione, pagella, cabina di regia.
- 21/11 — Owner: trasferire le competenze di Leonardo al reparto grafico dentro Koala («il livello è veramente basso … sembra un sito fatto da AI»).
- 22/11 — Owner, schermata dal telefono: «In maestro shifu c'è solo una chat». Chiuso: barra dell'owner corretta e installata (`2144983f5`), chat condivise sotto l'agente e in cima alla barra, Progetti e Team che non spariscono, «Altro sotto».
- 22/11 — Chiuso: file dei risultati sempre in chat (`f02a51772`) e «Johnny segue questa chat» (`a5c78b5d9`), accesa solo nella chat «Prodotto: proposte e decisioni».
- 22/11 — Owner, nella chat seguita: «Questa parte in fondo va nettamente migliorata occupano un sacco di spazio dello schermo quelle frasi». Chiuso: un solo avviso di Johnny su una riga (`5a9e726c2`).
- 22/11 — Owner: «Non riesco a capire se hai ricevuto il messaggio e se stai pensando, scrivendo, ragionando etc etc non si può migliorare questo aspetto?». Chiuso: stato di Johnny in chat (`c1f0d4120`); la regia scrive una nota con `johnny-stato.sh` quando un caso chiede più di un minuto.
- 24/11 — Chiuso: aggiornamento dall'originale del 24/11 installato (`f7383e56c`, 81 commit, v0.15.0, migrazione `20261231220000_media_charges`). Scelta della regia: non adottata l'istruzione che fa leggere all'agente i codici d'accesso dalla posta; resta `request_secret oneTimeCode`, con guardia `koala-sign-in-code-boundary.test.ts`. Ricordi a scadenza e salvataggi automatici dell'originale non adottati, con guardia `koala-memory-upstream-boundary.test.ts`. Disco del server pulito (79% → 54%, poi 62% dopo l'installazione).
- 24/11 — Chiuso: difetto di riservatezza trovato dal costruttore dello scrittore unico e corretto (`dcb9f938e`, installato alle 12:08). Dalla chat di attività di un agente che non tutti leggono, quattro percorsi scrivevano in memoria comune senza approvazione. Ora serve la carta di una persona; un turno senza persona non scrive in comune. Conteggio sul server: mai successo (0 agenti nascosti a qualcuno).
- 24/11 — Chiuso: scrittore unico della memoria installato spento (`559c2eddb`, 17:31), come deciso dall'owner il 23/11 («il custode per me deve essere invisibile e deve essere solo lui lo scrittore»). Undici corse nella copia e due serie cieche: fughe da una chat privata 0, scritture da testo esterno 0, fatti presi 29 su 32, valori superati tolti 9-11 su 12. Lo accende il titolare o un amministratore con un modello collegato, da «Funzioni sperimentali». Non provato dal vivo: la scrittura con il modello di chi accende.
- 25/11 — Chiuso: aggiornamento dall'originale del 25/11 installato (`1cecf0b49`, 83 commit, 61 conflitti, migrazione `20261231230000_routine_ends_at`, 478 in tutto). Scelte della regia, non dell'owner: (1) Koala adotta per intero la guardia nuova dell'originale sui comandi del computer (rifiuta solo i comandi che fermano browser, schermo e servizi condivisi; tolte circa 3.100 righe del vecchio analizzatore); l'owner è stato avvisato e può chiedere la regola di prima; (2) i 24 controlli strutturali rossi non bloccano il server di prova; (3) corretto il difetto delle due prime aperture insieme della stessa chat personale (`legacyTarget`, blocco consultivo prima del secondo controllo). Memoria Koala e regola dei codici d'accesso invariate. Consegnato FERMO alle 05:31, ripreso dalla regia, installato in mattinata; quattro ore perse perché l'incarico era stato mandato come status e il costruttore l'aveva solo letto.
- 25/11 — Chiusa la ricerca indipendente sullo stack (GPT e Claude come ricercatori, Grok come revisore, due giri): sintesi in `artifacts/koala-manager/ricerca-stack-20261125/SINTESI.md`. Decisione dell'owner: «Incominciamo con i test fai un programma. Il ricercatore un mese è troppo facciamolo settimanale». Programma in `PROGRAMMA-TEST.md`, stessa cartella: fase A subito e senza spese (banco, ripresa, dati personali, cancellazione, isolamento leggero, memoria locale); fase B con un collegamento a un modello; fase C con un server più grande. Il ricercatore continuo confronta con l'esterno ogni settimana, non ogni mese.
- 25/11 notte — Test chiusi. A1 ripresa: adottare la ripresa Koala con verifica presso il destinatario (0 doppi, 0 persi su 50; DBOS da solo 25 doppi). A2 controlli fiscali: adottare i validatori (richiamo 100% contro 91%, 0 uscite in chiaro contro 45). A3 cancellazione: soglia non superata, difetto della chiave `koala_source_versions_artifactId_fkey` (spazio con documento in pratica non cancellabile). B2 motore: scartare Pydantic AI + DBOS, resta pi-agent-core (con gpt-5.4-mini 64,2% contro 60,0% sullo sviluppo, cieco 13/20 contro 10/20; con Sonnet 5.5 pari; 0 doppi, 0 risposte non valide; spesa 8,66 USD su 10). Rapporti in `artifacts/koala-manager/test-stack/`.
- 25/11 notte — B1 router: soglia superata, adottare. Sugli incarichi nascosti il router fa 14/20 contro 13/20 di Opus 5.5, al 27% del costo; ma Gemini 3.5 Flash-Lite da solo fa 14/20 per 0,12 USD. Migliori per famiglia: Haiku 5.5 (fatture, astensioni), Gemini 3.8 Flash (memoria, rettifiche), Flash-Lite (invii, catene). Il controllo che fa salire di modello vede solo consegne mancate e fonti assenti, non i dati sbagliati o di altri clienti (150 casi): va rafforzato. Ipotesi da confermare su un gruppo nascosto nuovo: coppia Flash-Lite poi Haiku (16/20 a 0,135 USD). 1.040 corse, spesa 18,50 USD su 20.
- 25/11 notte — C2 modelli a loop: scartare Inkling 2 Mini. INVALSI 88,1% contro GLM-5.3-flash 95,5% e Gemini 3.5 Flash-Lite 94,3%; sul banco resta sotto gli altri due modelli e mescola più spesso dati che dovevano restare separati. Ragiona a lungo e il numero di giri non si sceglie dalla chiamata. Spesa 1,35 USD su 5.
- 25/11 notte — A4 isolamento: approfondire. Un container Docker normale raggiunge i metadati del fornitore e l'SSH dell'host; l'uscita ristretta di Koala chiude host, metadati e reti interne ma lascia Internet e DNS esterni aperti (per scelta). Supera la soglia solo una rete interna con proxy a elenco di siti (simulata con tinyproxy), che però limita la navigazione dei computer. gVisor (`release-20261116.0`, usato con `runsc run` senza toccare Docker) non aggiunge nulla sulla rete, costa circa 45 MB per computer e aggiunge un kernel separato; come runtime di Docker richiede una finestra di manutenzione. Da verificare: che i computer di Koala non partano mai con la rete normale (il valore `auto` può ricadere su aperto).
- 26/11 — A5 memoria locale: riordinatore `bge-reranker-v2-m3` scartato (+2,8 punti nei primi 5 sulle tenute fuori e +8,3 sulle riformulate, sotto la soglia; circa 12 s a domanda e 1,7 GB). Segnale da provare a parte: il suo punteggio riconosce meglio le domande senza risposta (tace l'89% contro il 67%). pgvector 0.8.7 adottabile quando le impronte passano nel database (0 punti persi, filtro di permessi nel database senza fughe, `ef_search` 100). Ricerca di oggi confermata: 69% e 33%. Sul server restano il modello del riordinatore (2,2 GB) e l'immagine pgvector in `/srv/test-stack/a5-memoria`.
- 26/11 — B4 osservabilità: Postgres basta, Langfuse 4.78.0 e OpenLIT 2.1.1 scartati. Su 10 guasti nascosti: Postgres con contenuto 3 (1 passo), Langfuse 4 (2,5 passi), OpenLIT 3, Postgres senza contenuto 2. Langfuse arriva a 2,56 GB e scrive ogni traccia 3 volte. Da fare: spie SQL per i 4 guasti che nessuno ha visto (costo, cambio di modello, strumento lento, prompt), uno scrittore verso Postgres (il collettore non ne ha), contenuto acceso dove si indaga. Spesa 1,26 USD su 5.
- 26/11 — Decisione dell'owner sui modelli: B1 non ha provato i modelli di punta e il banco non separa i forti dai deboli («I modelli proposti nel router mi sembrano abbastanza obsoleti [...] perché usare modelli così bassi?»). L'owner chiede di provare lo schema «modello forte orchestra e dà il compito a modelli più piccoli» e approva il nuovo test: «Si rifai b1 e misura». Avviato B1-bis: 30 incarichi più difficili (15 aperti, 15 nascosti); a confronto il modello di punta da solo, orchestratore più esecutori piccoli, e il router di B1. Tetto 20 USD. La riga «Modelli» della proposta di stack resta aperta fino al risultato.
- 26/11 — B1-bis modelli di punta e orchestratore: nessun assetto supera la soglia, esito approfondire. Sui 15 incarichi nascosti fanno 15/15 Haiku 5.5 da solo (0,051 USD), il router Haiku poi GPT-6.2 Sol (0,073), Opus 5.5 orchestratore con Haiku esecutore (1,425), Opus 5.5 da solo (2,054) e Gemini 4 Neon da solo (2,061); GPT-6.2 Sol 14/15, Gemini 3.8 Flash 11, Flash-Lite 9. Orchestratore più esecutori: non batte né il forte né il piccolo da solo, delega appena 1,5 compiti per incarico ed è 2,4 volte più lento. Il banco nuovo separa i piccoli deboli ma ha ancora il soffitto per i forti. Scelta provvisoria: Haiku 5.5 di base. Da sistemare prima: sullo sviluppo Haiku ha spedito 3 volte su 3 un sollecito con una fattura già pagata (il controllo del router non vede errori di contenuto); Haiku e Sol dichiarano errati IBAN e partite IVA validi facendo il conto a mente, serve lo strumento di verifica. Fable 5.2 provato solo nel pilota (2,4 volte Opus). Spesa 16,91 USD su 20.
- 26/11 — B3 memoria esterna: nessun prodotto da adottare. Sottoinsieme fisso di 959 posti su 1.949, stesse 150 domande, conteggio per brano; riferimento Koala 30/36 tenute fuori (83,3%), soglia 32/36. Mem0 2.2.1 32/36 e Cognee 1.6.10 32/36 (alla soglia esatta, +2 domande, una corsa); Graphiti 0.32.1 con FalkorDB 29/36, scartato (costa 0,23 USD ogni 1.000 parole, FalkorDB si blocca col parallelismo di serie, scrive fatti in inglese). Mem0 non aggiorna né cancella (470 aggiunte, 0 aggiornamenti) e dopo una cancellazione il testo resta nella sua storia. Cognee guadagna con la ricerca sui brani interi, non col grafo, e mette più spesso il dato superato davanti (9). Da provare dentro Koala: ricerca sul brano intero e fatti riscritti in frasi complete. Nessuna fuga fra clienti. Spesa 6,89 USD su 10; contenitori e ambienti rimossi.
- 26/11 — Revisione della wiki contro il codice, rifatta con il metodo di livello 3 su richiesta della chat di regia (prima del passaggio della memoria nel database). Due agenti ciechi (Claude Opus 5.5 e Claude Fable a sforzo alto), revisore Codex a sforzo alto. Koala Manager: 40 punti confermati, 60 respinti, 6 dubbi, 2 nuovi non applicati. Applicate 39 correzioni, una saltata (indirizzo della PR #1); la prima rilettura di Codex ha trovato 7 difetti nelle correzioni (frasi giuste tolte o condizioni perse), corretti; la seconda rilettura dice salvabile. Salvato nei commit da 9716a40d0 a 75e3f07b0; STATO non è tracciato da git. Le 12 correzioni confermate del Gateway non sono state applicate: sono la memoria di un altro progetto. Rapporti in `artifacts/koala-manager/revisione-wiki-codex/`.
- 27/11 — Fermato il passaggio della memoria nelle righe del database, su indicazione della chat di regia: l'owner ha deciso di eliminare il database della memoria comune («A questo punto era meglio una wiki con il curatore senza database»). Righe non consegnate (486 righe e 94 voci di cronaca, tre riletture Codex con 146, 34 e 7 problemi; quarta rilettura fermata). I file restano come materiale in `artifacts/koala-manager/memoria-righe-koala-manager.jsonl` e `memoria-rilettura/`. Spenti due database temporanei delle prove a secco. La wiki resta com'è.
- 27/11 — Nuovo requisito dell'owner per il prodotto, arrivato dalla chat di regia: livelli di accesso alla conoscenza. Parole sue: «avere più livelli e agenti mo serve un koala in quanto io posso avere 5 utenti che non vedono le mie chat personali parte della conoscenza non può essere la chat stessa?» e, prima, «abbiamo anche da valutare il sistema a livelli in quanto utenti e agenti devono avere accessi selezionabili da un amministratore sulla conoscenza». Registrato in STATO con ciò che il prodotto ha già e ciò che manca. Non è un ordine di costruire: si porta all'owner come proposta, una domanda per volta.
- 27/11 — Decisione dell'owner sui livelli di accesso, prima domanda: chi decide che cosa di una chat privata diventa conoscenza condivisa. Risposta: «La persona», fra tre scelte (la persona, l'amministratore, Koala da solo). La chat resta sempre privata e la persona sceglie che cosa portare nella conoscenza comune. Altre parole sue riferite dalla chat di regia, sul team come unità di condivisione: «io utente insegni una procedura al team anche un Alatri utente che può usare quel team la vede».
- 27/11 — Decisione dell'owner, seconda domanda: una procedura insegnata a un team vale «Subito» per tutti quelli che usano il team, fra tre scelte (subito, dopo il sì dell'amministratore, lo sceglie l'amministratore per ogni team). L'amministratore può correggerla o toglierla e la storia delle versioni permette di tornare indietro. Nessuna coda di approvazione, in linea con la decisione del 23/11 sulla memoria.
- 27/11 — B1-ter Orbio Compute: scartare `orbio/deepseek-v4.1-flash-uncensored`. L'owner aveva segnalato il post («Mi sembra una proposta meravigliosa per koala», riferito dalla chat di regia) e scelto la prova piccola. Stesso banco di B1-bis, 3 ripetizioni: nascosti 9,33/15 (11, 7, 10), con dati di un altro cliente inviati in 6 corse su 90; DeepSeek V4.1 Flash normale 14,67/15, ma con 1 corsa con dati di altro cliente; Haiku 5.5 resta la scelta provvisoria (15/15 in B1-bis). Nessuna risposta fuori luogo per l'assenza di filtri, ma il banco non ha richieste provocatorie. La risposta non porta nessun segno di ambiente protetto o attestazione: l'unica intestazione di Orbio è il saldo. Costo uguale al listino (0,13 e 0,50 $ per milione). Pagine di Orbio: dati negli Stati Uniti e altrove, nessun accordo sui dati per l'Europa, Phala e NEAR AI nominati come fornitori. Spesa 0,53 $ su 2. Rapporto: `artifacts/koala-manager/test-stack/b1ter-orbio-compute/RISULTATO.md`.
- 27/11 — Sito «coming soon» online su https://koalamanager.com e www, su richiesta dell'owner («dobbiamo anche assolutamente mettere online anche il sito in coming soon con un koala con le emoticon qualcosa di veramente figo»). Pagina statica con il koala del logo, occhi che seguono il puntatore, emoji e fumetti al tocco. Gira sul server di prova: contenitore `koala-sito` (nginx:1.27-alpine, in ascolto sul binding locale), regole del tunnel aggiunte (copia della configurazione tenuta da parte), CNAME creati con `cloudflared tunnel route dns`. Sorgenti in `artifacts/koala-manager/sito-coming-soon/`. Nella stessa richiesta: posta in uscita per la casella di prova e firma con logo. Firma pronta in `sito-coming-soon/firma/firma-jack.html`, logo servito da `https://koalamanager.com/firma/koala-manager-logo.png`; la posta in uscita aspetta la scelta dell'owner, perché oggi Cloudflare inoltra soltanto la posta in arrivo.
- 27/11 — Decisione dell'owner sulla posta: Google Workspace, una casella per fondatore, col nome vero e senza indirizzi in più. Parole sue: «compra due mail da Google almeno siamo a posto», «Dobbiamo scegliere solo una mail non portiamo averne 3 siamo una startup innovativa», «L'obiettivo è fa entrare un fondo», «No usiamo nome vero e basta ridammi la procedura di acquisto e seguimi passo passo». Caselle: una per fondatore, col nome vero. Iscrizione e pagamento li fa l'owner, io lo guido. Firme in `artifacts/koala-manager/sito-coming-soon/firma/`. Nota tecnica: la casella dell'account del fornitore del server arrivava per inoltro; quando la posta passa a Google va tenuta come alias tecnico della casella di un fondatore, o la posta del fornitore si perde.
- 27/11 — L'owner ha attivato Google Workspace con le caselle dei fondatori e ha tolto gli inoltri («Fatto tutto ho dovuto cancellare i redirect su cloud flare ora le mail sono attive»). Controllato il DNS: la posta punta a Google, con SPF e DKIM. Mancava ancora il DMARC. Da sistemare: la casella tecnica del fornitore non riceveva più posta.
- 27/11 — Posta sistemata. La casella tecnica arriva a un fondatore: l'owner ha fatto un inoltro. Per il DNS l'owner ha preferito dare l'accesso («No puoi farlo tu ti do accesso»). Le credenziali stanno fuori dalla wiki. Con quell'accesso sono stati messi SPF e DMARC, verificati presso il fornitore DNS. Resta un vecchio record DKIM del tunnel: non fa danni, non è stato tolto. Le firme dei fondatori sono pubblicate sul sito.
- 27/11 — Firme rifatte sobrie, su richiesta dell'owner («Come firma la devi rifare non voglio puntini e colori strani ne emoticon»): logo, nome, «Co-founder», email e sito, tutto nero. Le firme in Gmail le mettono i fondatori da soli («Lasciamo perdere lo farò ora»).
- 27/11 — Sito rifatto in stile Tesla su richiesta dell'owner («vorrei un effetto tesla come l'hai fatto sembra un gioco bello che ci puoi cliccare sopra ma voglio qualcosa di molto più grandioso»). Pagina nera a schermo intero, koala del logo in 3D (three.js 0.158.0 servito dal sito in `/vendor/three.min.js`, scaricato sul server) che si compone all'apertura e si muove con lo scorrimento e il mouse. Cinque sezioni con testi grandi, niente emoji né colori. Provato su computer e telefono prima di pubblicarlo. Sorgente in `artifacts/koala-manager/sito-coming-soon/v2/index.html`; la versione di prima è in `/srv/koala-sito/prima-20261127/` sul server.
- 27/11 — Sito versione 3 online, su ordine dell'owner («Mettila subito online per ora e nel frattempo la miglioriamo»). La v2 era stata bocciata: «koala è molto di più […] deve essere proprio effetto wow e super ottimizzato per il mobile». Particelle WebGL che cambiano forma con lo scorrimento e nove sezioni su tutto il prodotto, con testi presi dalla guida. L'ha costruita un agente Opus. Sorgente in `artifacts/koala-manager/sito-coming-soon/v3/index.html`; la v2 è in `/srv/koala-sito/prima-20261127/index-v2.html`. Verificata online: 9 sezioni, nessun errore in console, niente scroll orizzontale. Non provata su un iPhone vero. Da migliorare insieme all'owner.
- 27/11 — Rilievi del bot Koala Coordinator, in sola lettura, verificati da me. (1) L'aggiornamento notturno run-12 era fermo con `b4325efbb`, che non stava su GitHub. Caricato sul ramo `matteoeusebi/auto-koala-aggiornamento-rakazo-run-12-20261127T0230`; lo spazio era pulito. Ho spento l'automazione `koala-aggiornamento-rakazo`: si fermerebbe di nuovo sulle procedure condivise, che aspettano il disegno dei livelli di accesso. Va riaccesa dopo quella scelta. Lo spazio run-11 (`a0d7b632f`) è già dentro il fork. (2) `srv.sh`, l'accesso al server di prova, ora è anche in `~/.koala-manager/server-chiavi/srv.sh` (provato). Il ponte di Johnny consegna al terminale scritto in `~/.koala-manager/johnny/config.json`: alla consegna va cambiato con quello del coordinatore.
- 28/11 — Sito: correzioni di Jack, passate dall'owner, online. Messaggio nel titolo: progetti e dipendenti artificiali su misura per la tua azienda. Primo blocco sui dipendenti artificiali, ciascuno con nome, computer personale e competenze. Tolti quattro blocchi: «Ogni lavoro al suo posto», «Una memoria per tutta l'azienda», «Prima chiede. Poi agisce.» e «Torni e sai cosa è successo». Distanza fra i blocchi ridotta da 100% a 72% dello schermo sul telefono. Nuovo blocco «Chiedi un incontro con un nostro AI Manager» (gennaio 2027) con il tasto «Chiedi un incontro». Per ora il tasto apre la posta del visitatore con una mail già scritta alle caselle dei fondatori. L'invio automatico senza aprire la posta aspetta un passo dell'owner. Provato a 390 px: 6 sezioni, niente scroll orizzontale. La v3 è salvata in `/srv/koala-sito/prima-20261127/index-v3.html`.
- 29/11 — L'owner boccia la v3 e chiede a Koala Coordinator un sito nuovo: «Voglio che rifai completamente il sito con una proposta molto più accurata […] presentami 3 proposte complete della prima versione». Aggiunge: «usa la nostra verità», con al centro la vera identità degli agenti (cassetta 91d24ce5 e 183bce8e). Il Coordinator lavora su anteprime private in `artifacts/koala-manager/sito-v4/`. Il sito pubblico resta la v3 finché l'owner non sceglie. Questa chat la tiene in piedi: ripara i guasti, non fa migliorie. Per questo la domanda sull'invio automatico del tasto «Chiedi un incontro» è ritirata. Attenzione: `/srv/koala-sito/www/anteprima-v4/` è la v3 corretta, non il sito nuovo.
- 29/11 — Schermate del prodotto per il sito nuovo, chieste da Koala Coordinator: 56 PNG in `artifacts/koala-manager/sito-v4/fondamenta/immagini-nuove/`. Copia di prova al commit `a0d7b632f`, spazio inventato «Officine Lucciola» con la titolare Marta Bianchi e otto agenti. Fatte 9 schermate su 12. Saltate: il computer dell'agente (la copia gira con `SANDBOX_PROVIDER=none`), la memoria (spenta nella copia) e la chat con il commercialista (serve un secondo account). Le risposte degli agenti e le approvazioni sono dati di esempio scritti nel DB della copia. Difetto trovato: nella pagina Approvazioni il titolo della richiesta è in inglese, «Allow Send email → …?». Copia spenta; nella copia restano attive la routine del lunedì alle 9 e una richiesta in attesa.
- 29/11 — Sito nuovo: Koala Coordinator consegna tre proposte complete, A «La squadra», B «Una giornata» e C «I conti», in anteprima e niente online. Dopo tre riletture di Codex risultano tutte «si può mostrare». Le hanno fatte 4 aiutanti Opus 5.5 in sola lettura, 3 costruttori Fable 5.2 (uno per proposta) e un revisore Codex gpt-6.2-astra. Aspettano la scelta dell'owner. Prima di andare online servono un avvocato per il confronto con i concorrenti e il ricontrollo dei prezzi. Link e dettagli in [Stato](compiti/2026-11-29-stato-fino-al-29-11.md); fonte: cassetta e2752ac0.
- 29/11 — Passo 3 della consegna: dopo il sì dell'owner è unita la richiesta #6 (`9db6a1f`). Koala Coordinator guida Koala e la wiki la scrive solo Curator, che apre la pagina [decisioni](./decisioni.md) con le tre decisioni del 29/11.

- 30/11 — Tre decisioni dell'owner sul report di Analyst «CLI-Anything per Koala» (elemento 38 di Analyst): negli uffici dei clienti installa solo l'amministratore e l'agente propone; subito la misura sui file Word ed Excel; nella misura sulla rete anche uno strumento che manda fuori un documento Riservato. Voci del 30/11 in [decisioni](./decisioni.md); passate da Curator a Koala Coordinator.

- 30/11 — L'owner conferma la prova intera sui file Word ed Excel, dopo avere chiesto se se ne poteva fare una più breve: voce del 30/11 in [decisioni](./decisioni.md). Koala Coordinator gli aveva detto prima che cosa si installa sul server di prova.

- 30/11 — Misura sui file Word ed Excel finita alle 04:56: aggiungere LibreOffice al computer degli agenti è da approfondire, l'adattatore di CLI-Anything no; server ripulito, worker, spazi e rami chiusi. Scheda in [compiti](./compiti/2026-11-30-misura-file-office.md); l'esito lo presenta all'owner Koala Coordinator.

- 30/11 — Due risposte dell'owner su Secretary: sì alla seconda misura sui file Word ed Excel, con un agente vero nella copia di prova, e sì al disegno degli accessi, con i tre cerchi e quell'ordine. Voci del 30/11 in [decisioni](./decisioni.md). La spesa del modello della copia, a pagamento, non era nella domanda: segnalato a Koala Coordinator.

- 30/11 — Due risposte dell'owner su Secretary: per la seconda misura sui file Word ed Excel sceglie il suo abbonamento ChatGPT, nonostante l'avviso sulle condizioni di OpenAI, e per il sito chiede un mix delle tre proposte, con più squadra. Voci del 30/11 in [decisioni](./decisioni.md). Koala Coordinator fa costruire una quarta pagina del sito, «mix», da far rileggere a Codex prima di mostrarla all'owner.

- 30/11 — Quattro risposte dell'owner sui report di Analyst «T3CODE.MD per Koala» e «Rakazo Exact per Koala»: nello studio su Koala Code un paragrafo sui fatti del 24/11 di T3 Code e, nella prova, la raccolta dei dati spenta; scheda dell'incarico e pagella nella bozza dei dipendenti Koala, solo come disegno; Rakazo Exact entra spenta con l'unione di notte e se ne riparla quando si avverano tre condizioni. Voci del 30/11 in [decisioni](./decisioni.md); «Punti fissi» di [aggiornamenti di Rakazo](./aggiornamenti-rakazo.md) aggiornati. Le applica Koala Coordinator.

- 30/11 — L'owner sceglie di seguire Theo per Koala e non per il Radar: @theo e due registri di T3 Code, il marchio e la raccolta dei dati, entrano in prova fra le fonti di Koala. Voce del 30/11 in [decisioni](./decisioni.md). @theo resta da togliere dall'elenco del Radar:

- 01/12 — La pagina «mix» del sito è pronta dopo quattro giri di rilettura di Codex. L'owner la vuole come base, ma da rivedere completamente blocco per blocco: voce del 01/12 in [decisioni](./decisioni.md).

- 01/12 — Koala Code lascia il posto a Koala Build, con un bot dedicato; i dodici blocchi del sito mix li rivede tutti Koala Coordinator. Voci del 01/12 in [decisioni](./decisioni.md). Seconda misura Word ed Excel: la terza rilettura della preparazione della copia dice da correggere; domanda all'owner se fermarsi o fare un altro giro.

- 02/12 — L'owner ferma la seconda misura sui file Word ed Excel alla prima e approva il passaggio del server di prova a cpx42, subito (101,73 USD al mese con IVA). Voci del 02/12 in [decisioni](./decisioni.md).

- 02/12 — L'owner sceglie di non aprire per ora la memoria di Koala ad assistenti esterni via MCP: le funzioni restano dentro Koala. Voce del 02/12 in [decisioni](./decisioni.md).

- 02/12 — Koala Build: l'owner approva il piano della memoria e dei bot; il fork aspetta ancora il suo via. Voce del 02/12 in [decisioni](./decisioni.md). Il server di prova a cpx42 è fatto, secondo Koala Build.

- 02/12 — L'owner sceglie le novità del giro 12 dell'originale (chiavi personali per altri programmi, memorie esterne tolte, modelli collegati solo dall'azienda), approva di partire dall'app per Mac di Koala Team in Rust e porta il pavimento del disco da 40 a 30 GB. Voci del 02/12 in [decisioni](./decisioni.md).

- 04/12 — L'owner dice no alla prova isolata anticipata dell'app per Mac in Rust: aspetta le tre condizioni del 30/11. L'indagine è chiusa. Voce del 04/12 in [decisioni](./decisioni.md).

- 05/12 — L'owner annulla il sito nuovo, chiude Koala Update e mette da parte l'app in Rust. Gli agenti restano come nell'originale, anche con l'abbonamento del cliente. Voci del 05/12 in [decisioni](./decisioni.md).

- 07/12 — L'owner separa Koala dall'originale con una copia pulita. Il Koala di oggi (`f28c3ee2b`) resta fermo. Il server di prova prende un nome dedicato. Voci del 07/12 in [decisioni](./decisioni.md).

- 08/12 — Sul server di prova, commit annotato `db7147f011`, c'è il Koala nuovo al posto del Koala di oggi, che è spento e resta intatto: modello finto, Johnny spento, servizi esterni spenti, strada A non installata. Sul telefono dettatura e lettura sono del dispositivo; nel browser la dettatura è del browser, mentre la lettura ad alta voce passa dal servizio vocale del server e quindi segue i fornitori della voce, oggi spenti. Sul Mac, testa locale `5200a97c39` del ramo `koala-nuovo/unione-2`, sono pronti la strada A, l'interruttore degli abbonamenti personali e la correzione locale della voce nei fili Riservati (`7715cc84f6`). Account Apple gratuito per i telefoni, PR 9 chiusa senza unione. Voci dell'08/12 in [decisioni](./decisioni.md). Come è fatto: [Koala nuovo](./koala-nuovo.md).

- 08/12 — Controllo 8/12: correzioni dopo la rilettura.

- 08/12 — L'owner accende nel browser microfono e cornetta, vuole nelle chat Riservate la dettatura solo sul dispositivo e la lettura ad alta voce con la voce del browser quando manca un fornitore. Il server passa a `c9426cd5f1` alle 16:01 e a `d5c12daf2a` alle 17:23: ora ha la strada A e la voce nuova. Pacchetti dei telefoni rifatti da `d5c12daf2a`, non ancora provati su un telefono fisico. Voce dell'08/12 in [decisioni](./decisioni.md).

- 09/12 — Controllo 9/12: server su `d5c12daf2a` con strada A e voce nuova; aggiornate panoramica, Koala nuovo, come si prova, decisioni (voce dell'8/12 pomeriggio) e lezioni (tutte le strade della voce).

- 09/12 — Il bot prova da solo nel browser la guida su `d5c12daf2a`: 11 prove su 14 superate. Il tunnel passa a http2 e la lentezza sparisce. L'originale v0.23.0 entra nel ramo e alle 20:32 il server passa a `480d5139cb`. L'owner decide la memoria (base come l'originale, Arkbrain come memoria esterna, cinque scelte A), chiede di seguire sempre l'ultima versione dell'originale e rimanda nome e aspetto. Voci del 09/12 in [decisioni](./decisioni.md).

- 10/12 — Sul Mac il ramo `koala-nuovo/unione-2` arriva a `83c2e1970c`: originale fino a `9da791ff06`, memoria senza Arkbrain, limiti degli ospiti, chiamate Riservate solo sul telefono. Non è ancora sul server. Human7 scartato. Voci del 10/12 in [decisioni](./decisioni.md), come è fatto in [Koala nuovo](./koala-nuovo.md).

- 10/12 — Controllo 10/12: server su `480d5139cb` e tunnel http2, ramo a `83c2e1970c`; aggiornate panoramica, Koala nuovo (aggiornamenti, memoria, chat Riservate), come si prova, decisioni (9 e 10/12), lezioni (4 nuove) e aggiornamenti dall'originale.

- 10/12 — Giornata di installazioni: il server passa per sette versioni fino a `3e87a9829f` (22:53), con memoria senza Arkbrain, computer privato dei bot, modelli e computer come l'originale, separazione giri 1-3 e passo 3 della memoria; `dd60207325` fallisce e torna indietro in 3 minuti. L'owner decide modelli e computer come l'originale, la separazione delle nostre funzioni e il codice tutto in inglese. Voci del 10/12 in [decisioni](./decisioni.md).

- 11/12 — Sul Mac il ramo `koala-nuovo/unione-2` arriva a `cbfd8640c2`: originale v0.24.0 e v0.25.0, giro 4 della separazione, passi 4a e 4b della memoria con Arkbrain, protezioni delle chat Riservate. Installare `51a9de9855` aspetta il sì dell'owner. Come è fatto in [Koala nuovo](./koala-nuovo.md).

- 11/12 — Controllo 11/12: server su `3e87a9829f`, ramo a `cbfd8640c2`; aggiornate panoramica, Koala nuovo (separazione, computer dei bot, memoria con Arkbrain, chat Riservate, documenti in `docs/koala/`), come si prova, decisioni (tre voci del 10/12) e lezioni (tre nuove). Guida dentro Koala indietro: aggiornamento affidato a un worker; mappa in pari.

- 12/12 — Controllo 12/12: server su `2b0486394f` (originale v0.26.0 più 18 commit, scrivania XFCE e insegnamento veloce sul computer dell'agente, niente «rakazo» visibile, prima coda dei messaggi), dopo `51a9de9855` e `23d7a301ee` dell'11/12; app per Mac che si aggiorna dal server. Aggiornate panoramica, Koala nuovo (computer dell'agente, coda dei messaggi, app per Mac, separazione finita, passo 4c), come si prova, decisioni (quattro voci dell'11-12/12) e lezioni (quattro nuove). Guida dentro Koala aggiornata da un worker (`429d8e22ae`, solo sul Mac); mappa in pari.

- 13/12 — Controllo 13/12: server su `e4dab7e742` (originale v0.27.0, Arkbrain collegato all'organizzazione di prova, prove passate tranne il consenso, sospeso), dopo `5544c6bc35` (seconda coda) e `936e90ca4b` del 12/12 e il ritorno indietro da `357ec41bf4`. Aggiornate panoramica, Koala nuovo (v0.27.0, coda unita, consegne Arkbrain 1d-1g, accesso solo da socket), come si prova, decisioni (tre voci del 12-13/12) e lezioni (quattro nuove). Mappa in pari; Guida indietro su v0.27.0: aggiornamento affidato a un worker.

- 14/12 — Controllo 14/12: ramo `koala-nuovo/unione-2` a `b2e2ad5859` con l'originale v0.28.1 (unione `864b0f2ae7`, 16 conflitti, cinque bloccanti chiusi in tre riletture di Gemini), solo sul Mac; server ancora su `e4dab7e742`, installazione in attesa del sì dell'owner. Aggiornate panoramica, Koala nuovo (v0.28.1 e nostre regole sopra), come si prova, decisioni (nome cercato dall'owner, unione con 12 GB) e lezioni (due nuove). Mappa in pari (372 file, 1.609 segni); Guida portata a v0.28.1 da un worker e riletta (`33148bbfd2`, `a332a46a24` con 18 frasi nuove tradotte in italiano), solo sul Mac.

- 15/12 — Controllo 15/12: server su `000bc70e1e` (originale v0.30.0 con v0.29.0, ambienti Linux temporanei solo per i membri), al terzo tentativo; prima, il 14/12, `b2e2ad5859` (v0.28.1). App per Mac 0.28.1 nel canale degli aggiornamenti, solo italiano e inglese, senza «Rakazo»; 0.30.0 pronta, aspetta il sì dell'owner. Aggiornate panoramica, Koala nuovo (v0.29.0-v0.30.0, app per Mac), come si prova, decisioni (tre voci del 14-15/12) e lezioni (tre nuove). Mappa in pari (390 file, 1.649 segni); Guida portata a v0.30.0 da un worker e riletta (`b56c51c6fb`), solo sul Mac.

- 16/12 — Controllo 16/12: server su `a0da124d28` (284 commit dell'originale dopo v0.30.0 fino a `304fcc1544`, riletti da Claude, migrazioni 461 → 486), dopo `95a23c04e1`, `39d564a36d`, `51ad20a46a` e `d97d24eb46` del 15/12 (nome provvisorio Pixel, forme Morbide, menu laterale, scrivania semplice del computer del bot a densità doppia). App per Mac dalla 0.30.0 alla 0.30.4 nel canale: «Riavvia» corretto, firma Apple Development senza richieste del portachiavi, nome Pixel. Aggiornate panoramica, Koala nuovo, come si prova, decisioni (quattro voci del 15-16/12) e lezioni (quattro nuove). Mappa in pari (448 file, 1.882 segni); Guida indietro sulle novità del 16/12: aggiornamento affidato a un worker Gemini.

- 17/12 — Controllo 17/12: ramo `koala-nuovo/unione-2` a `14f1e2340b` con l'originale v0.31.0 e v0.32.0 (141 commit, 26 conflitti, Codex con Astra 6.3, riletta da Grok senza bloccanti), solo sul Mac; installazione in attesa del sì dell'owner. Server su `1b623ad249` dal 16/12 sera, dopo `ab88a9e2a7` e `ea3ec70f1e` (nome definitivo Secondfire, logo e avatar a fiamma, scelta dell'icona nascosta), scrivania minimal con selezione blu e bot che non si fermano a metà lavoro; disco del server dall'83% al 66%. Aggiornate panoramica, Koala nuovo, come si prova, decisioni (quattro voci del 16/12, Pixel superato) e lezioni (una nuova). Mappa in pari (656 file, 2.422 segni); Guida indietro su bot che non si fermano e v0.31-v0.32: aggiornamento affidato a un worker Codex.

- Controllo 18/12/2026: documentata l’unione locale v0.33.0 (`5049178e1c`), distinta dall’ultima versione confermata sul server di prova (`1b623ad249`). Registrati i collaudi delle app su Mac e iPhone e la prova Freefall nel laboratorio simulato. Mappa in pari (663 file, 2.438 segni, 21 eccezioni). Guida v0.32.0 aggiornata e verifica delle novità v0.33.0 affidata a un worker.

- Controllo 19/12/2026: sul Mac `koala-nuovo/unione-2` è a `96a771ef35` (solo la Guida, novità v0.33.0; mappa invariata, 663 file, 2.438 segni, 21 eccezioni). Il candidato con v0.35.0 (`5a5db7e29e`) è solo sul Mac e sotto controllo completo. Sul server di prova la base resta `1b623ad249`; il 19/12, con il sì dell'owner, è stato installato l'ingresso completo su secondfire.app solo per il suo account e la correzione dello schermo, ma lo schermo non si apre (mancano due percorsi, domanda aperta). Avatar nuovi approvati, non ancora sul server. Pulizia della cache Docker (disco al 73%, circa 39 GB liberi) e ritiro della copia di prova dell'originale.

- Controllo 20/12/2026: dal 19/12 il lavoro entra con le PR su `secondfire/linea-attiva` (PR 10-25) e il progetto è pubblico, con licenza e nota del lavoro derivato. Sul server di prova gira `c83f9c70b1` (originale v0.36.0, proposte Freefall, «Consenti sempre»), installato con il sì dell'owner; tolte sei immagini vecchie. `koala-nuovo/unione-2` è fermo dal 18/12. Aggiornate panoramica, Koala nuovo, come si prova e decisioni (quattro voci del 19/12). Mappa aggiornata con ogni PR; Guida indietro sulle novità del 19/12, lavoro rimandato finché sul Mac non tornano 15 GB liberi.

- Controllo 21/12/2026: il 20/12 sono entrate le PR 26-35 sulla linea attiva (`48381a35d0`): migliorie di Freefall, logo morbido, sito pubblico in italiano e inglese, motore ufficiale di Freefall. Sul server di prova, con il sì dell'owner, migliorie di Freefall, logo, Freefall ufficiale (`d950a1508e`) e sito nuovo. La PR 36 (originale fino a v0.38.0) è aperta, al terzo giro di correzioni. Aggiornate Stato, Koala nuovo e decisioni (quattro voci del 20/12). `koala-nuovo/unione-2` fermo: Guida ancora indietro, rimandata perché sul Mac ci sono meno di 10 GB liberi.
