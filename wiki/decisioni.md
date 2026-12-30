---
title: Decisioni
description: "Ogni decisione dell'owner che riguarda Koala Manager: data, parole dell'owner, fonte, che cosa cambia, dove è applicata. La più recente in cima."
tags:
  - koala-manager
  - decisioni
updated_at: 2026-12-19T03:05:00Z
---
# Decisioni

## 2026-12-29 — Italian voices for phone calls

Phone calls to customers will use ElevenLabs voices, with two Italian voices to choose from. The integration is not in the development branch yet.

## 2026-12-28 — An optional new look

The redesign arrives as an option that each person can turn on and off. The current layout stays the default. The result must match the approved design, including portraits, icons, shading and motion (PRs 160 and 167).

## 2026-12-28 — Retire OpenAI read-aloud before shutdown

Remove OpenAI read-aloud ahead of the January 6, 2027 shutdown and remove retiring direct GPT-4o and GPT-4.1 models from the picker ahead of January 14, 2027. Existing users see a notice and choose another voice; text is never routed automatically to another provider. Dictation moves to GPT Transcribe while live and phone calls stay available (PR 147).

## 2026-12-28 — Complete internal rename to Secondfire

Replace remaining workspace references to the upstream name with Secondfire while preserving existing client installations (PR 143).

## 2026-12-28 — Returning to v0.44.1

Keep the previous callback write order valid during the first v0.46.0 rollout. Restore the new constraints after backfilling runs and before retiring tasks. After retirement, a rollback requires restoring a backup (PR 140).

## 26/12/2026 — Personal computer permissions

Choosing **Always allow** for a tool also lets routines use that tool while you are away. Revoke the permission to require another prompt. Actions that require fresh approval keep that requirement.

La scrive solo il curatore. Ogni citazione dell'owner sta qui una volta sola, copiata alla lettera, con la sua fonte datata; le altre pagine mettono un collegamento. Le parole dell'owner e le regole annotate il 29/11/2026 stanno qui sotto, in «Parole dell'owner» e «Regole annotate il 29/11/2026». Le cronache intere dal 20/11 al 29/11/2026 non sono consultabili: stavano fuori da git e dal 05/12/2026 le copie non esistono più. Restano consultabili le parole e le regole estratte qui sotto, il [diario](./log.md) e i rimandi che dicono che il testo non c'è più ([fino al 29/11](compiti/2026-11-29-stato-fino-al-29-11.md), [fino al 20/11](compiti/2026-11-20-stato-fino-al-20-11.md)). La pagina del 4/12 non è stata copiata: il [rimando](compiti/2026-12-04-stato-fino-al-04-12.md) dice solo che cosa copriva. Lo stato aggiornato è nella wiki locale (Open Knowledge).

## 25/12/2026 — La wiki la pubblica il bot, ogni notte

Open Knowledge è passato alla versione 1, che non salva e non invia più da sola le modifiche su GitHub. L'owner ha scelto «Pubblica tu ogni notte» (voce 682): dopo il controllo il bot fa un commit normale su `main` e lo invia, solo con file sotto `wiki/`. Supera la pubblicazione automatica decisa l'8/12. Tutto il resto passa sempre da una PR.

## 2026-12-26 — Upgrade rehearsals

Use a two-stage copy for large installations (PR 97). Keep the site available during the first pass. Stop writes for the final sync so the files and database agree. See [testing](./come-si-prova.md).

Prima, sempre con il suo sì, il passaggio era riuscito su una copia dei dati, in una macchina temporanea poi cancellata. Era riuscito anche il cambio delle etichette nella memoria di Arkbrain, su una copia senza rete (voce 522).

## 24/12/2026 — Messaggi e posta del Mac: una domanda per ogni chat

Fra tre strade l'owner ha scelto «Una volta per ogni chat» (voce 653, PR 85). La prima volta che un bot vuole leggere messaggi o posta del Mac chiede il permesso; il sì vale solo in quella chat e per quel bot. Gli invii chiedono ogni volta. È nel codice, non ancora installato.

## 24/12/2026 — Pilot: il modello lo sceglie chi lo usa

L'owner: «è l'utente a decidere quale modello usare». Secondfire è un programma open source che ognuno installa e a cui collega i propri abbonamenti; Pilot è solo la funzione che fa usare il computer in modo più veloce. Supera la scelta del 21/12 di un modello fisso.

Ha poi approvato il piano per finire Pilot, in sei parti, con «Sì, parti con le tre scelte consigliate» (voce 647). Un sì vale dieci minuti per i clic normali. Pilot chiede di nuovo quando riconosce un invio, un pagamento, una cancellazione o un accesso. Poiché qualche pulsante può sfuggirgli, all'inizio si usa solo con dati inventati. Per i clic normali supera la scelta del 21/12 di mostrare ogni clic prima. Il nuovo accesso ufficiale di ChatGPT è un lavoro separato. L'installazione si chiede a parte.

## 23/12/2026 — Ogni versione nuova comprende server, app per Mac e app per iPhone

L'owner: «devi sempre aggiornare le app non solo il server». Si preparano insieme e si chiede un sì solo che le nomina tutte; una versione non si dice installata finché ne manca una. Lo stesso giorno la v0.40.0 è andata sul server di prova, sul Mac e sull'iPhone (voci 222 e 610). A ogni installazione si tolgono le versioni vecchie: restano quella in uso e le due precedenti (voce 607).

## 23/12/2026 — Modelli nuovi sul server di prova

L'owner ha detto «Sì, installa adesso» (voce 571). Server ha installato `2cc33cd3f4`: catalogo dei modelli aggiornato, con Claude Opus 5.6 e Sonnet 5.6 (PR 65), e cinque avvisi di sicurezza corretti nelle dipendenze (PR 66). Il 22/12 aveva già scelto Claude 5.6 come partenza per chi collega Claude, e per due strumenti interni (voce 567, PR 53). Le scelte già salvate non cambiano.

## 22/12/2026 — Gmail: conferma per ogni invio e filtro delle email acceso

Con i permessi Gmail configurati, ogni invio chiede una conferma alla persona, una volta per ogni email (PR 60). Il contenuto letto o preparato con Gmail passa prima da un controllo di Google contro le istruzioni ingannevoli. L'owner ha detto «Sì, accendilo se la prova va bene»: la prova con email inventate è riuscita e il filtro è acceso sul server di prova (voce 578, PR 62 e 64). Poi ha confermato che la posta si legge come prima. La verifica dell'app da parte di Google aspetta: l'azienda che gestirà Secondfire non c'è ancora, quindi privacy e condizioni non si pubblicano.

## 22/12/2026 — Il vecchio indirizzo di prova è spento

L'owner ha scelto «Anche il vecchio indirizzo, subito» (voce 486). Si entra solo da secondfire.app. I dati della vecchia copia restano sul server finché non dice di cancellarli.

## 22/12/2026 — Dopo uno Stop di Pilot il computer del bot resta lo stesso

Fra computer nuovo e computer di prima l'owner ha scelto «No, tieni lo stesso computer e i file temporanei» (voce 562, PR 49). Pilot resta spento per tutti.

## 21/12/2026 — Secondfire Pilot: funzioni, modello e piano della tappa 1

Pilot è l'agente che usa il computer: diventa una funzione di ogni bot, accesa bot per bot dentro l'app Secondfire, senza un'app Freefall separata (voce 554). Dopo verrà un agente vocale di ingresso. L'owner ha scelto le funzioni una per una. Ha detto no a due: autorizzazione permanente per le azioni delicate e microfono sempre in ascolto. «Consenti sempre» per l'accesso salvato resta permesso, come eccezione voluta.

Superato il 24/12: il modello lo sceglie chi usa il bot. Allora la scelta era «Mistral 5 Nano, con Qwen4 di riserva». La scelta viene da 67 prove su tre schermate finte, quindi va ricontrollata con più schermate prima dell'uso vero. Al servizio esterno vanno solo dati inventati; per i dati veri serve un suo sì a parte. L'owner ha approvato il piano della tappa 1, in 14 PR (voce 562).

## 21/12/2026 — Freefall originale al 100%, controllato ogni notte

L'owner: «noi dobbiamo usare Freefall originale al 100%» e «controllare e adattare tutti gli aggiornamenti». Si usa il programma ufficiale così com'è, senza copie modificate; le nostre protezioni stanno solo intorno. Un controllo automatico cerca aggiornamenti ogni notte.

## 21/12/2026 — Freefall entra nei siti con l'accesso salvato, con una sola scheda

Fra tre strade l'owner ha scelto «Direttamente la 2»: Secondfire inserisce nome utente e password salvati nella Cassaforte e il modello non vede mai la password (voce 459, PR 37). La prova con un account inventato è riuscita, con quattro conferme. Poi ha scelto «Una sola scheda per il login» e, fra quattro versioni, «B Riepilogo» (PR 40).

## 21/12/2026 — Mexal resta un passo alla volta

Il modo continuo di Freefall è nel codice ed è spento (PR 39, 41, 43 e 44, voce 553). Per Mexal servono quattro condizioni che oggi mancano: un modello che gira sul nostro server, un utente davvero di sola lettura, l'elenco delle schermate permesse e un collegamento che mostra solo Mexal. L'owner: «Lo rimandiamo a Pilot e intanto Mexal resta un passo alla volta». Freefall ora vale solo per i bot scelti e il bot Mexal ne è fuori (PR 42).

## 21/12/2026 — Voce continua con ElevenLabs

L'owner ha chiesto anche la voce continua, con la chiave ElevenLabs di chi la usa (voce 550, PR 38). Per fermare il lavoro si riaggancia o si dice «ferma» o «basta». È installata sul server di prova; la prova dal vivo non è ancora riuscita né conclusa.

## 21/12/2026 — Installazioni e pulizie sul server di prova

Con il sì dell'owner, una installazione dopo l'altra: `7c1ecc0adb` (originale fino a v0.38.0), `52ff302194` (accesso salvato), `928f928f36` (scheda unica, voce continua, Freefall solo sui bot scelti) e `95e8ed6051` (modo continuo, spento). Prima, con «Sì, togli immagini e copie vecchie», Server ha tolto 6 immagini e 21 copie di sicurezza vecchie (voce 547): disco dal 90% all'85%.

## 20/12/2026 — Compatibilità in ogni PR e più versioni per ogni proposta grafica

Decisioni dell'owner. Ogni PR ha una sezione sulla compatibilità con le prove fatte: piattaforme (telefono, computer, Mac, Linux, Windows, browser) e agenti (Claude Code, Codex); se una voce non riguarda il lavoro lo si scrive. Ogni proposta grafica mostra all'owner 3 o 4 versioni affiancate, compresa quella di oggi; sceglie lui prima che si scriva codice.

## 20/12/2026 — Freefall: si usa il programma ufficiale, dappertutto

Dopo il confronto con il sito di Freefall (53 funzioni: 12 presenti, 32 in parte, 9 mancanti), l'owner ha detto «Usiamo il programma ufficiale» e poi «No installala dappertutto» (voce 459). Ordine: computer del bot, app per computer, telefono come telecomando; solo dati inventati e modalità senza costi. Dopo la rilettura di sicurezza Freefall gira solo su un computer dedicato a un bot. PR 34 unita e installata sul server di prova con il suo sì; prima ha detto sì a togliere tre versioni vecchie per fare spazio.

## 20/12/2026 — Migliorie di Freefall, logo morbido e sito nuovo sul server di prova

L'owner ha approvato le cinque migliorie di Freefall e ha detto «Sì, installale» (voce 459, PR 28-31). Per il logo ha detto «Sì, togli e installa» (voce 539, PR 32): logo nuovo su app e sito, le app per computer e telefono lo prendono alla versione dopo. Il sito nuovo in italiano e inglese, sul modello di un sito di prodotto di alto livello ma con testi, immagini e codice nostri, è stato riletto, unito (PR 33 e 35) e messo online da Server (voci 541 e 542).

## 19/12/2026 — «Consenti sempre» installato sul server di prova

L'owner ha detto «Sì, installalo» (voce 459). Dopo una copia di sicurezza, Server ha installato `c83f9c70b1` della linea attiva su secondfire.app e i controlli sono passati. Poi l'owner ha detto «Sì, toglile» alle immagini vecchie: Server ne ha tolte sei e ha tenuto la versione che gira e quella per tornare indietro.

## 19/12/2026 — App iPhone: solo il tasto «Aggiorna»

L'owner ha scelto solo il tasto (voce 523). L'app cerca l'aggiornamento quando si apre e nelle impostazioni c'è «Aggiorna»; gli aggiornamenti arrivano da secondfire.app. Con l'account Apple gratuito resta il limite dei 7 giorni.

## 19/12/2026 — Il progetto è pubblico su GitHub, la wiki resta pubblica senza dati privati

L'owner ha detto «Rendilo pubblico subito» e, sulla wiki, «Tolgo solo i dati privati dalla wiki, che resta pubblica» (voce 527). Un controllo di tutta la storia non ha trovato chiavi vere. Il controllo dei segreti di GitHub è acceso. Sono stati aggiunti la licenza Apache-2.0 e la nota del lavoro derivato. I dati tolti restano solo nella storia vecchia. Cambia per la wiki: niente indirizzi del server, email, percorsi del Mac o dati di accesso.

## 19/12/2026 — Il lavoro entra con le PR su `secondfire/linea-attiva`

Dal 19/12 ogni lavoro entra con una PR su `secondfire/linea-attiva`, riletta da un'altra famiglia di modelli e unita solo con i controlli verdi. Le regole per unire sono nel file condiviso delle PR. Il ramo locale `koala-nuovo/unione-2` è fermo dal 18/12.

## 19/12/2026 — Avatar nuovi approvati, non ancora sul server

L'owner ha detto «Sì, vanno bene» (voce 513). Dodici forme originali, due occhi semplici, colori vivi: rosa, smeraldo, viola, mandarino, grigio, azzurro, giallo, lime, orchidea, corallo, bianco, turchese. I bot già presenti tengono la tinta e la rendono solo più viva. Il codice è sul Mac, riletto da Claude. Non è sul server di prova: entra nella prossima installazione, dopo il controllo completo. Sul server resta l'avatar a fiamma del 16/12.

## 19/12/2026 — Ingresso completo su secondfire.app solo per l'account dell'owner

L'owner ha detto di installare subito la correzione del computer, insieme all'ingresso completo su secondfire.app solo per il suo account (voci 485 e 512). Server ha installato questo pezzo sopra la versione già sul server (`1b623ad249`), con una copia di sicurezza prima. Il vecchio ingresso non cambia. Iscrizione pubblica e cancellazione dell'account restano chiuse. Le altre organizzazioni restano distinte. Lo schermo del computer non si apre: si ferma all'ingresso perché mancano due percorsi. Se aggiungerli è una domanda ancora aperta. Il resto del candidato, compresa la v0.35.0, non è sul server.

## 18/12/2026 — Pulizia della cache Docker sul server di prova

L'owner ha detto «Sì, cache e immagini inutilizzate» (voce 464). Server ha tolto 27,19 GB di cache di costruzione Docker. Nessuna immagine in uso e nessun volume sono stati tolti. Disco al 73%, circa 39 GB liberi. I siti in servizio rispondono.

## 18/12/2026 — Ritiro della copia di prova dell'originale

L'owner ha detto sì a togliere la copia privata usata solo per provare l'originale, dopo un archivio locale verificato (voce 492). Il servizio di prova a parte e il suo tunnel sono spenti. Secondfire e gli altri siti sullo stesso server restano accesi. Il controllo notturno legge l'originale direttamente.

## 18/12/2026 — Freefall sui computer di Secondfire e sui dispositivi personali

- Decisione dell’owner, voce 459. Freefall è previsto per i computer di Secondfire e come funzione dell’app su computer e telefono. La prima prova riguarda un computer gestito da Secondfire, con accesso da iPhone.
- Il prototipo mostra l’anteprima di «Scorri giù» e consente di interromperla con «Stop». È disponibile nel solo laboratorio con dati inventati. La prova in Safari su iPhone fisico è ancora da fare. [Come si prova](./come-si-prova.md)

## 16/12/2026 — Invito del commercialista alla pratica anche con gli ospiti spenti

- Parole dell'owner, voce 222 del bot, 16/12/2026, dopo la prova di Server con dati finti: «Sì, è un invito a parte». Prima, alla domanda se creare dati finti per la prova: «Sì, con dati finti».
- Fonte: voce 222 del bot.
- Cambia: con «Consenti nuovi ospiti» spento chi gestisce la chat della pratica può ancora preparare l'invito al commercialista, perché non è un ospite dell'organizzazione. Il codice fa già così: nessuna modifica. Resta da tradurre la pagina Criteri.
- Dove è applicata: [Koala nuovo](./koala-nuovo.md), [Come si prova](./come-si-prova.md).

## 16/12/2026 — Bot che non si fermano a metà lavoro sul server di prova

- Parole dell'owner, voce 402 del bot, 16/12/2026, alla domanda «Installo sul server di prova la modifica per i bot che non si fermano?»: «Sì, installa». Poi, sulla prova dal vivo: «La vedo io con Mexal».
- Fonte: voce 402 del bot.
- Cambia: il server passa a `1b623ad249`. Il bot continua finché il lavoro è finito, riparte da solo (al massimo tre volte) e quando risponde un altro bot, e mostra la riga di stato sopra la chat. La prova dal vivo la fa l'owner.
- Dove è applicata: [Koala nuovo](./koala-nuovo.md).

## 16/12/2026 — Nome definitivo Secondfire e nuova identità

- Decisione dell'owner del 16/12/2026, riferita dal bot: il nome definitivo del prodotto è Secondfire (l'AI in azienda è come scoprire il fuoco una seconda volta). Identità scelta sulla voce 399: logo B «Tagli netti» (fiamma a lati diritti con la S), avatar a fiamma in colori tenui, blu #4F5BD5 con simbolo bianco. Voce 400: Secondfire entra prima solo in ciò che vede l'utente; voce 401, alla scrivania minimal: «Prima selezione in blu, poi installa»; voce 400, alla correzione della scelta dell'icona: «Sì, installa».
- Fonte: voci 388, 399, 400 e 401 del bot.
- Cambia: Pixel è superato. Logo, avatar, editore Koala Manager e scrivania minimal sono sul server dal 16/12. La sostituzione di «koala» nel codice resta un giro a parte, dopo.
- Dove è applicata: [Koala nuovo](./koala-nuovo.md).

## 16/12/2026 — Pulizia del disco del server di prova

- Parole dell'owner, voce 222 del bot, 16/12/2026, con il disco all'83%: «Sì, solo la cache inutilizzata».
- Fonte: voce 222 del bot.
- Cambia: Server toglie solo la cache di compilazione Docker inutilizzata: il disco scende dall'83% al 66%.
- Dove è applicata: server di prova.

## 16/12/2026 — Unione dell'originale dopo v0.30.0 sul server di prova

- Parole dell'owner, voce 222 del bot, 16/12/2026, alla domanda «Posso far installare questa versione sul server di prova?»: «Sì, installa».
- Fonte: voce 222 del bot.
- Cambia: il server di prova passa a `a0da124d28` (284 commit dell'originale fino a `304fcc1544`), con il ritorno indietro a `d97d24eb46` pronto.
- Dove è applicata: [Koala nuovo](./koala-nuovo.md).

## 15/12/2026 — Computer del bot: scrivania semplice e immagine nitida

- Parole dell'owner, voce 385 del bot, 15/12/2026, dopo la prova a densità doppia: «nitido e fluido». Prima, sulla versione con la qualità alzata: «MI SEMBRA ancora sgranato».
- Fonte: voce 385 del bot.
- Cambia: lo schermo del computer del bot passa a 2560×1600 a densità doppia, con la scrivania semplificata; installato sul server con `d97d24eb46`.
- Dove è applicata: [Koala nuovo](./koala-nuovo.md), sezione Computer dei bot.

## 15/12/2026 — App per Mac: firma Apple Development gratuita

- Parole dell'owner, voce 222 del bot, 15/12/2026, alla domanda su come togliere la richiesta del portachiavi dopo ogni aggiornamento: «Prova gratuita con Apple Development». Poi, alla domanda se firmare e pubblicare sapendo che la firma contiene un suo dato personale: «Sì, firma e pubblica». Prima, in chat: «Ok, quando è riletta pubblica la 0.30.1».
- Fonte: voce 222 del bot e chat Home.
- Cambia: dalla 0.30.2 l'app per Mac è firmata con il certificato Apple Development gratuito dell'owner al posto del certificato nostro senza Team ID; niente Developer ID a pagamento per ora. La 0.30.1 corregge «Riavvia».
- Dove è applicata: [Koala nuovo](./koala-nuovo.md), sezione App per Mac.

## 15/12/2026 — Nome provvisorio Pixel e forme Morbide

- Decisione dell'owner del 15/12/2026, riferita dal bot: nome provvisorio del prodotto «Pixel» al posto di Koala Team, solo in ciò che vede l'utente; le forme pixel «Morbide» sostituiscono tutti gli avatar, il logo e l'icona. Poi, voce 384: le Morbide senza l'effetto sabbia, installate «Insieme al menu».
- Fonte: voci 381, 383 e 384 del bot.
- Cambia: identificativi, tabelle, cartella dei dati e chiave del portachiavi dell'app per Mac restano invariati. Il nome definitivo lo cerca l'owner.
- Dove è applicata: [Koala nuovo](./koala-nuovo.md).

## 15/12/2026 — v0.30.0 sul server di prova; ambienti Linux temporanei solo per i membri

- Parole dell'owner, voce 222 del bot, 15/12/2026, alla domanda «Installo la nuova versione (0.30.0) sul server di prova?»: «Sì, installa». Alla domanda «Gli ospiti possono creare ambienti Linux temporanei nello spazio?»: «No, solo i membri».
- Fonte: voce 222 del bot.
- Cambia: il server di prova passa all'originale v0.30.0 (`000bc70e1e`, installato al terzo tentativo). Gli ospiti non hanno lo strumento per creare ambienti Linux temporanei; nelle chat Riservate resta bloccato per tutti.
- Dove è applicata: commit `000bc70e1e` con una prova; [Koala nuovo](./koala-nuovo.md).

## 14/12/2026 — App per Mac 0.28.1: aggiornamento dal pulsante, senza prova a schermo

- Parole dell'owner, chat con il bot, 14/12/2026: «Sì, costruiscila Però voglio che si aggiorni cliccando il pulsante dell app attuale inoltre ricordami i cambiamenti e le modifiche». Poi, voce 222 del bot, con lo schermo del Mac bloccato: «Non ora, finisci senza la prova a schermo».
- Fonte: chat Home e voce 222 del bot.
- Cambia: la 0.28.1 è costruita con la stessa firma della 0.25.2, così l'app installata la riceve da «Verifica aggiornamenti…»; le sue parole valgono come sì a metterla nel canale del server (fatto il 14/12). Il clic su «Riavvia» non è provato. Ogni versione nuova va nel canale solo con un suo sì: la 0.30.0 lo aspetta.
- Dove è applicata: [Koala nuovo](./koala-nuovo.md), sezione App per Mac.

## 14/12/2026 — v0.28.1 sul server di prova

- Parole dell'owner, voce 222 del bot, 14/12/2026: «Sì, installa».
- Fonte: voce 222 del bot.
- Cambia: il server di prova passa da `e4dab7e742` a `b2e2ad5859` (originale v0.28.1), con copia di sicurezza e ritorno indietro pronti; fermo di 4 minuti.

## 14/12/2026 — Unione dell'originale v0.28.1 avviata con 12 GB liberi

- Parole dell'owner, voce 222 del bot, 14/12/2026: «Lancia lo stesso con 12 GB».
- Fonte: voce 222 del bot.
- Cambia: l'unione di v0.28.1 è partita sotto la soglia dei 15 GB liberi, con la regola nell'incarico di non costruire immagini Docker e di fermarsi sotto 6 GB. Vale per quel lavoro, non cambia la soglia. L'unione è finita sul Mac (`b2e2ad5859`, solo in locale); l'installazione sul server aspetta un altro sì. Vedi [Koala nuovo](./koala-nuovo.md).

## 13/12/2026 — Il nome del Koala nuovo lo cerca l'owner

- Parole dell'owner, voce 340 del bot, 13/12/2026: «Fermati, il nome lo cerco io».
- Fonte: voce 340 del bot (chiusa).
- Cambia: dopo tre rose scartate (Caposcena, Gorvenal, Scudiero; Koblo, Numbu, Delfo, Pinglo; Trireme Team, Husky Team, Imola Team, Cordata) non si fanno altre ricerche sui nomi senza una sua richiesta. Restano valide le richieste della voce sotto (internazionale, adatto a una mascotte) e il giro apposta per sostituire «koala» quando il nome è deciso.

## 13/12/2026 — Nome del Koala nuovo: internazionale, da braccio destro

- Richiesta dell'owner in chat, 13/12/2026 (riassunta, non alla lettera): il nome deve essere internazionale, nascere da quello che il prodotto è oggi (un braccio destro: aiutante, regista, chi lavora dietro le quinte), essere molto orecchiabile e adatto a una mascotte e ai suoi compagni. La prima rosa (Caposcena, Gorvenal, Scudiero) non lo ha convinto perché non era internazionale.
- Fonte: voci 329 e 340 del bot.
- Cambia: una seconda rosa con mascotte è pronta e aspetta la sua scelta. Decide lui; prima di decidere serve un avvocato per i nomi simili. Quando il nome è deciso, «koala» si sostituisce dappertutto in un giro apposta.

## 13/12/2026 — Koala con l'originale v0.27.0 e Arkbrain collegato sul server di prova

- Parole dell'owner, voce 332 del bot, 13/12/2026: «Sì, installa» (la versione con l'originale v0.27.0, le due correzioni e il collegamento ad Arkbrain).
- Fonte: voci 328 e 332 del bot, rapporti del bot Server del 12-13/12. Il sì a installare Arkbrain sul server di prova l'owner l'aveva dato con la voce 328.
- Cambia: sul server c'è `e4dab7e742`, collegato ad Arkbrain nell'organizzazione di prova. Resta una scelta dell'owner: la prova del consenso ora con un modello di prova (piccola spesa) o più avanti con i fornitori veri. Vedi [Koala nuovo](./koala-nuovo.md) e [Come si prova](./come-si-prova.md).

## 12/12/2026 — Consenso e archivio di Arkbrain sul server, password di prova cambiate

- Parole dell'owner, voce 328 del bot, 12/12/2026: «Si installa» (Koala `936e90ca4b` con consenso, archivio e pulizie di Arkbrain); «Sì, cambiale» (le password dei tre account di prova, dopo che un comando le aveva mostrate in un registro). Voce 315: «l'ho provata va» (la seconda versione della coda, provata sul suo account).
- Fonte: voci 315 e 328 del bot.
- Cambia: la seconda versione della coda (`5544c6bc35`) e poi `936e90ca4b` vanno sul server il 12/12; le password di Ada, Ivo ed Elena sono nuove e non stampate. Vedi [lezioni](./lezioni.md).

## 12/12/2026 — Coda dei messaggi come in Orca

- Parole dell'owner, voce 315 del bot, 12/12/2026: «Sì, insieme» (la prima versione della coda nell'installazione di quella notte); «Sì, come Orca» (una seconda versione che funziona come la coda di Orca).
- Fonte: voce 315 del bot.
- Cambia: un messaggio mandato mentre il bot sta ancora rispondendo resta in coda nella chat, e si può modificare o mandare subito. La prima versione è sul server con `2b0486394f`; la seconda tiene la coda sul server per ogni chat ed è in costruzione. Vedi [Koala nuovo](./koala-nuovo.md).

## 11/12/2026 — Computer dell'agente: scrivania Linux, insegnamento veloce, niente «rakazo»

- Parole dell'owner, voce 222 del bot, 11/12/2026: «Insieme a scrivania XFCE e insegnamento veloce, appena pronti» (installare l'originale v0.26.0 insieme alle due novità del computer). Voce 317: «Forse è meglio il nome definitivo» (per il nome dell'utente Linux del computer).
- Fonte: voci 222, 314, 316 e 317 del bot; in chat l'owner aveva chiesto una scrivania Linux completa e più bella, molto più veloce quando si insegna un'attività, e nessun «rakazo» in niente di ciò che l'utente vede, nemmeno nel computer dell'agente.
- Cambia: il computer dell'agente ha la scrivania XFCE in italiano e un insegnamento più veloce. Nei nomi visibili si usano nomi neutri, non legati al marchio: l'utente Linux è un'impostazione sola, oggi «agente», provvisorio fino al nome definitivo. Tutto sul server con `2b0486394f` il 12/12. Per Windows, che servirebbe soprattutto per il programma di fatturazione Mexal, la strada consigliata è la WebAPI di Mexal dal computer Linux; le condizioni le chiede l'owner al rivenditore.

## 11/12/2026 — App per Mac che si aggiorna da sola

- Parole dell'owner, voci 305 e 306 del bot, 11/12/2026: «Certificato nostro gratuito, per ora» (firma dell'app); «Sì, procedi» (download e aggiornamenti serviti dal server di prova).
- Fonte: voci 302, 305 e 306 del bot. In chat l'owner aveva chiesto l'app all'ultima versione, scaricabile dal nostro server, con aggiornamento automatico e il pulsante per controllare gli aggiornamenti che installa e riavvia.
- Cambia: l'app per Mac 0.25.2 è firmata con un certificato nostro gratuito e si aggiorna dal server di prova. L'account sviluppatore Apple resta da decidere. Vedi [Koala nuovo](./koala-nuovo.md).

## 11/12/2026 — Due installazioni, riavvio del server e pulizie

- Parole dell'owner, voci 222 e 305 del bot, 11/12/2026: «Sì, installa» per `51a9de9855`; sì per `23d7a301ee` con il riavvio del server; «Sì, toglile» per tre immagini vecchie del Koala nuovo sul server.
- Fonte: voci 222 e 305 del bot, rapporti del bot Server dell'11/12.
- Cambia: sul server arrivano il giro 4 e il giro 5 della separazione e i passi 4a-4c della memoria con Arkbrain (spento). Restano pronti i ritorni alle due versioni precedenti. Il 12/12 segue `2b0486394f` (decisione qui sopra).

## 10/12/2026 — Sette installazioni sul server di prova, fino a `3e87a9829f`

- Parole dell'owner, voci 222 e 278 del bot, 10/12/2026: «Sì, installa» per `83c2e1970c`, `045c62bf77`, `8c8b642845`, `774ac0493c`, `54fd587014` e `dd60207325`; dopo il fallimento di `dd60207325`, «Sì, stesso sì» per installare la correzione già riletta e provata sull'immagine vera senza chiederlo di nuovo.
- Fonte: voci 222 e 278 del bot, rapporti del bot Server del 10/12.
- Cambia: sul server c'è `3e87a9829f`. Ogni installazione resta un sì dell'owner, con copia di sicurezza prima e ritorno pronto. Il sì dato per una versione vale anche per la sua correzione solo quando l'owner lo dice, come qui.

## 10/12/2026 — Modelli e computer come l'originale, più il computer privato a scelta

- Parole dell'owner, in chat, voce 222 del bot, 10/12/2026: «sì, tutte e due come l originale. aggiungerei anche l opzione eventuale con l impostazione che lo dà a ogni bot o team». Rispondeva a due domande: aprire i modelli con uscita verso Internet come l'originale, e accendere i computer uno per spazio, condiviso dai bot.
- Fonte: voce 222 del bot. Prima il bot aveva proposto uscita solo verso i fornitori e un computer per bot; il controllo sull'originale ha mostrato che lì il programma esce liberamente e il computer è per spazio, e la domanda è stata corretta.
- Cambia: dal 10/12 pomeriggio sul server l'elenco dei fornitori è aperto, API e worker escono verso Internet, i computer di squadra girano in Docker con un tetto. In più è costruita la scelta «Computer dei bot nuovi» (squadra o privato, per azienda e spazio), sul server da `8c8b642845`. Vedi [Koala nuovo](./koala-nuovo.md).

## 10/12/2026 — Le nostre funzioni separate dall'originale; nel codice tutto in inglese

- Come è registrato nella memoria del bot: ogni funzione nostra del Koala nuovo va tenuta il più possibile separata dai file dell'originale, con il codice in file e moduli nostri e nei file dell'originale solo agganci di poche righe, perché gli aggiornamenti dall'originale restino facili. Nel codice tutto è in inglese (documenti, mappa, nomi dei file, commenti, identificativi dei segni, istruzioni per i modelli); l'italiano resta solo nei testi che l'utente legge. Quando si decide il nome nuovo, «koala» va sostituito dappertutto in un giro apposta.
- Fonte: memoria del bot, 10/12/2026; voce 278 del bot («Separare le nostre personalizzazioni dall originale»). In questa verifica non ci sono le parole esatte dell'owner.
- Cambia: la separazione va avanti a giri (quattro fatti fra il 10 e l'11/12), misurati con il controllo della mappa `docs/koala/MAP.md`. I documenti di `docs/koala-nuovo/` sono tradotti in inglese in `docs/koala/` e i rapporti italiani sono spostati negli artefatti. Le due regole si scrivono in ogni incarico ai worker.

## 10/12/2026 — Human7 scartato; il nome resta da trovare

- Come è registrato nella memoria del bot: dopo la ricerca sui nomi con «Human» l'owner ha scartato Human7 («7 giorni su 7»). Per il Koala nuovo serve un altro nome; nome e aspetto si decidono più avanti.
- Fonte: memoria del bot Koala Team, 10/12/2026; voce 261 del bot, chiusa il 9/12. La rilettura di un'altra famiglia aveva trovato il marchio HUMAN protetto anche in UE, un marchio UE Human37 a una cifra di distanza e un possibile contrasto con l'articolo 50 dell'AI Act (chi parla con un bot deve sapere che non è una persona). In questa verifica non ci sono le parole dell'owner.
- Cambia: nessun nome nuovo. Già il 9/12 l'owner aveva fermato i quattro giri di nomi con «Ark» e con i numeri: «ancora niente stoppa la ricerca intanto faccio una ricerca da solo» (voce 242 del bot). I rapporti restano negli artefatti, cartella `nome-ark`.

## 10/12/2026 — Le prove nel browser le fa il bot, da solo

- Come è registrato: per le prove del Koala nuovo nel browser l'owner apre la pagina su Brave con Claude. Verifiche e prove le fa il bot in autonomia, senza guidarlo passo per passo.
- Fonte: memoria del bot, 10/12/2026. Il 9/12 il bot ha già eseguito così le prove 1-14 della guida sul server di prova (voce 222).
- Cambia: all'owner arriva l'esito delle prove, non la lista dei clic.

## 09/12/2026 — Memoria di Koala Team: base come l'originale, Arkbrain come memoria esterna

- Parole dell'owner, risposte alle cinque domande della voce 255 del bot, 9/12/2026: «Sì (A)» (Riservato leggibile solo se il modello e le sue riserve girano sul server dell'azienda); «Sì, nascondi (A)» (senza Arkbrain solo gli appunti dei bot, pagina Memoria nascosta); «Sì, restano (A)» (chi lascia l'azienda: fogli e regole che ha scritto restano senza il suo nome); «Sì (A)» (ospite: il bot risponde senza leggere né cambiare gli appunti dello spazio); «Sì, rispondono e avvisano (A)» (Arkbrain spento: i bot rispondono e avvisano, la memoria resta ferma).
- Prima, lo stesso giorno, come è registrato nella memoria del bot: la memoria di base funziona come nell'originale, con lo schema organizzazione, spazi, più utenti; Koala Team deve poter lavorare tutto con Arkbrain come memoria; i due prodotti restano separati e Koala parla con Arkbrain solo tramite il collegamento.
- Fonte: voce 255 del bot (chiusa il 9/12) e voce 260, che porta la costruzione. Il disegno sta negli artefatti, `memoria-arkbrain/2026-12-09-disegno-koala-con-arkbrain.md`. Sulla voce 262 di Arkbrain l'owner ha approvato il suo passo 1 con undici punti di contratto; chi esce lascia anche i ricordi delle chat condivise, senza autore.
- Cambia: un interruttore per azienda. Con Arkbrain acceso tutta la memoria (note dei bot, fogli, regole) va in Arkbrain; chat, allegati e pratiche restano in Koala. Il passo 2 (memoria senza Arkbrain) è sul server dal 10/12 (`83c2e1970c`). Il passo 3 è sul server, spento, da `3e87a9829f`; i passi 4a e 4b sono sul ramo dall'11/12 e il 4c è in costruzione. Vedi [Koala nuovo](./koala-nuovo.md).

## 09/12/2026 — Il Koala nuovo segue sempre l'ultima versione dell'originale

- Come è registrato nella memoria del bot: il Koala nuovo va tenuto all'ultima versione dell'originale. Gli aggiornamenti li unisce il bot con i worker sul ramo `koala-nuovo/unione-2`, senza aspettare un sì; le novità si raccontano all'owner in chat. L'installazione sul server resta un suo sì.
- Fonte: memoria del bot, 9/12/2026; automazione «Aggiornamento del Koala nuovo dall originale», ogni notte alle 00:30. Il 9/12 l'owner ha anche chiesto di anticipare l'unione della v0.23.0 (voce 222).
- Cambia: l'unione non è più una decisione per volta. Sostituisce, per il Koala nuovo, il registro di [aggiornamenti dal Rakazo ufficiale](./aggiornamenti-rakazo.md), che resta come storia.

## 09/12/2026 — Nome e aspetto dopo, adesso solo funzionalità

- Come è registrato: nome e aspetto del Koala nuovo si decidono più avanti; ora si lavora solo sulle funzionalità.
- Fonte: memoria del bot, 9/12/2026; voce 222 del bot. L'owner ha poi risposto «Sì, correggi» alla correzione dei soli difetti di funzionamento trovati nelle prove del 9/12.
- Cambia: i difetti che toccano nome e aspetto (riquadro e link verso l'originale, aspetto dei bot) restano fuori dalle correzioni.

## 09/12/2026 — Server di prova a `480d5139cb` e tunnel su http2

- Parole dell'owner, voce 222 del bot, 9/12/2026: «Sì, prova» (tunnel del Koala con il protocollo http2); «Sì, dopo le cinque correzioni» (installare sul server il Koala nuovo aggiornato).
- Fonte: voce 222 del bot, rapporti del bot Server del 9/12. Alle 17:22 il tunnel è passato da QUIC a http2: richieste ferme fino a 30 secondi sparite, mediana 0,2 secondi. Alle 20:32 il server è passato a `480d5139cb` (originale v0.23.0 e correzioni della prova a mano), migrazioni da 424 a 432, copia di sicurezza provata.
- Cambia: sul server c'è `480d5139cb`. Mail, Calendar e Collections, le app nuove dell'originale, sono spente dalla configurazione. Il ritorno indietro va a `d5c12daf2a` e chiede anche il ripristino del database.

## 08/12/2026 — Voce nel browser accesa, dettatura solo sul dispositivo nelle chat Riservate, lettura con la voce del browser

- Parole dell'owner, risposte alle domande della voce del bot «Guida per provare il Koala nuovo», 8/12/2026: «Sì, aggiorna» (server di prova alla versione nuova, con copia di sicurezza prima); «Sì, accendilo» (microfono per dettare nel browser, con la cornetta delle chiamate); «Sì, solo sul dispositivo» (dettatura nelle chat Riservate); «Sì, aggiungila» (lettura ad alta voce nel browser senza fornitore, pezzo nostro). Poi «Sì, aggiorna» per installare la voce nuova sul server.
- Fonte: voce 226 del bot, 8/12/2026. Applicata nei commit `8e0a9c5c05`, `12239336f7` e `d5c12daf2a` del ramo `koala-nuovo/unione-2`, scritti da Codex e riletti due volte da Claude. Sul server dall'8/12 alle 17:23, verificata dal bot Server.
- Cambia: nel browser compaiono microfono e cornetta (`PHONE_CALLS_ENABLED` acceso). Nelle chat Riservate, o non ancora classificate, dettatura e chiamata al bot usano solo il riconoscimento del dispositivo, su telefono, browser e app per computer. Senza fornitore, «Leggi ad alta voce» usa la voce del browser; nelle chat Riservate solo voci locali. Limite scritto nelle guide: con il microfono già aperto quando la chat diventa Riservata, la frase in corso può uscire.
- Tocca: 08/12/2026, «La voce del telefono resta accesa». La voce dei fornitori resta spenta.

## 08/12/2026 — Strada A: l'originale nel codice, le nostre regole sopra, il resto spento dalla configurazione

- Come è registrato nella memoria del bot: il Koala nuovo è l'originale all'ultima versione, con le funzioni accese nel codice, più le personalizzazioni nostre (livelli, modelli concessi, ospite, commercialista). Niente blocchi nel codice. Ogni funzione si accende o si spegne dalle impostazioni dell'installazione. Sul server restano spente finché l'owner non sceglie fornitori e costi.
- Fonte: memoria del bot Koala Team, 8/12/2026. Verificata in `docs/koala-nuovo/rapporto-strada-a.md` e in `apps/koala-pilot/deployment.sh` sul ramo `koala-nuovo/unione-2` (`da41288bcb`): il preset spegne messaggistica, computer, telefonate e gli altri collegamenti esterni, senza togliere i percorsi dal codice. In questa verifica non c'è il messaggio originale, quindi qui non c'è una citazione lettera per lettera.
- Cambia: si corregge il lavoro dei gruppi del 7/12, che aveva spento nel codice connessioni personali, computer, agenti ospitati, MCP, voce e telefonate. Sul server la scelta dei fornitori resta dell'owner.
- Tocca: 05/12/2026, «Funzione originale degli agenti, anche con l'abbonamento del cliente»; 02/12/2026, «modelli collegati solo dall'azienda». Il titolare può ancora spegnere abbonamenti e chiavi personali per tutta l'azienda. Applicata nel codice del ramo e, dall'8/12 sera, sul server di prova (`d5c12daf2a`, aggiornamento approvato dall'owner). Vedi [Koala nuovo](./koala-nuovo.md).

## 08/12/2026 — La voce del telefono resta accesa

- Come è registrato: dettatura e lettura ad alta voce dal telefono o dal browser restano accese, come nell'originale. È la funzione del dispositivo o del browser, non una garanzia che resti offline: su iPhone il riconoscimento vocale può passare da Apple. La voce che passa dai fornitori di modelli resta legata ai permessi dell'azienda.
- Fonte: memoria del bot, 8/12/2026, voce 220 chiusa lo stesso giorno. Verificata in `docs/koala-nuovo/rapporto-giro1.md` sul ramo `koala-nuovo/unione-2`: dettatura e lettura tornano disponibili; le richieste ai servizi vocali esterni restano bloccate dal server. In `inventario-originale.md` voce dei fornitori e telefonate sono spente nel preset.
- Cambia: non si spegne la voce del dispositivo. Non si accende, da sola, la voce a pagamento.

## 08/12/2026 — Il Koala nuovo va sul server di prova; per Apple basta l'account gratuito

- Come è registrato: il Koala nuovo si installa sul server di prova al posto del Koala di oggi, con database vuoto e una copia di sicurezza prima. Il Koala di oggi si spegne; volumi e immagini restano finché l'owner non dice di cancellarli. Per le prove sui telefoni si usa l'account Apple gratuito. Developer ID e notarizzazione riguardano l'app desktop e restano aperti.
- Fonte: memoria del bot, 8/12/2026. L'installazione è registrata nella nota del server di prova: indirizzo del server di prova, vecchio spento e intatto, commit annotato alle 09:00 `db7147f011`. I pacchetti telefono e i passi con l'account gratuito sono in `docs/koala-nuovo/telefoni.md` sul ramo `koala-nuovo/unione-2`.
- Cambia: il prodotto in prova sull'indirizzo di test è il Koala nuovo. La prova su un telefono fisico non risulta fatta.

## 08/12/2026 — La PR 9 è chiusa, senza unione

- Fonte: PR 9 del repository `koala-manager/koala-team`, titolo «Aggiorna 103 dipendenze di Koala Team», chiusa l'8/12/2026 alle 11:00:34 UTC, non unita. La voce 227 del bot, «serve ancora?», è chiusa lo stesso giorno nella memoria del bot. In questa verifica non ci sono le parole dell'owner. I numeri di voce del bot in queste schede (220, 227, 203 e, il 7/12, 205, 210, 215, 216, 218, 219, 221) restano solo in quella memoria: non hanno un altro riscontro. GitHub conferma la PR 9, chiusa senza unione.
- Cambia: l'aggiornamento delle dipendenze del Koala di oggi non entra. Il Koala di oggi resta il riferimento fermo `f28c3ee2b`.

## 07/12/2026 — Koala si separa dall'originale con una copia pulita

- Come è registrato: copia pulita dell'originale, database vuoto. Prima una prova piccola di 3–4 giri con aggiornamenti veri, che misura i conflitti, poi le funzioni a gruppi. Il Koala di oggi (fork `f28c3ee2b`) resta fermo come riferimento e non si unisce più. I dati dentro sono di prova: si può ripartire da zero.
- Fonte: memoria del bot, 7/12/2026. L'indagine sta in `artifacts/koala-manager/separazione-modifiche/`. I rami locali sono `koala-nuovo/pilota`, `koala-nuovo/unione-1` e `koala-nuovo/unione-2`. Il commit `f28c3ee2b` esiste ed è del 5/12/2026.
- Cambia: non si porta più l'originale dentro il fork di oggi. Il lavoro nuovo sta sui rami `koala-nuovo`.

## 07/12/2026 — Il server di prova si chiama sandbox-eu-01

- Come è registrato: il server di prova presso il fornitore si chiama `sandbox-eu-01` per tutti i prodotti, anche Weft. Un server solo finché non c'è un cliente vero. La produzione futura sta su un server a parte.
- Fonte: memoria del bot, 7/12/2026, voce 203 chiusa lo stesso giorno; nota del server di prova.
- Cambia: nei testi operativi si usa `sandbox-eu-01`. Alcuni riferimenti interni (tunnel, istantanea, commenti negli script) restano invariati.

## 07/12/2026 — I gruppi del Koala nuovo vanno avanti di fila; ogni installazione resta un sì

- Come è registrato: i gruppi (memoria, Johnny, modelli aziendali, aspetto e app) e poi i giri che mancano (telefono, app per computer, fornitori veri, prova generale) vanno avanti di fila, ognuno riletto da un'altra famiglia. L'owner si chiama solo per una sua decisione o se qualcosa va storto. Il passaggio al Koala nuovo e ogni installazione restano un suo sì.
- Fonte: memoria del bot, 7/12/2026. I gruppi risultano chiusi nel diario del bot lo stesso giorno (voci 205, 210, 215, 216, 218, 219, 221). L'installazione dell'8/12 è la voce a parte.
- Cambia: il lavoro non si ferma fra un gruppo e l'altro. Installare sul server non è compreso nel «vai avanti».

## 05/12/2026 — Il sito nuovo è annullato

- Come è registrato: l'owner ha annullato la voce del sito nuovo, senza commento, dopo aver visto la versione rivista blocco per blocco. Il sito non si riprende senza una sua richiesta.
- Fonte: memoria del bot, 5/12/2026. Voce 16 «Sito nuovo di Koala: tre proposte complete» annullata lo stesso giorno.
- Cambia: la revisione blocco per blocco del sito mix, ancora in corso nella pagina di stato del 4/12, è chiusa. Il sito pubblico resta quello già online.
- Tocca: 01/12/2026, revisione blocco per blocco della pagina «mix».

## 05/12/2026 — Koala Update è chiuso

- Come è registrato: l'owner ha chiuso Koala Update. Gli aggiornamenti dall'originale li gestisce il bot di Koala Team, con i worker. L'automazione che controlla se ci sono aggiornamenti parte sempre alle 24. Prima di integrare, il bot mostra all'owner le novità in chat.
- Fonte: memoria del bot, 5/12/2026.
- Cambia: l'automazione `koala-aggiornamento-rakazo` non è più il giro del prodotto. Non si installa più l'aggiornamento sul Koala di oggi. Il registro storico resta in [aggiornamenti](./aggiornamenti-rakazo.md).
- Tocca: 02/12/2026, «Gli aggiornamenti dall'originale ripartono».

## 05/12/2026 — Niente app in Rust per ora; gli agenti restano come nell'originale, anche con l'abbonamento del cliente

- Come è registrato: per ora niente Rust, l'indagine è messa da parte. Si tiene l'app standard, che segue l'originale. Un'app nuova si valuta solo dopo il giro 13. L'obiettivo resta un prodotto per Mac, Linux, Windows, iPhone, Android e web. Sull'accesso agli agenti l'owner vuole la funzione originale, con tutti gli agenti e non solo Claude, GPT e Grok. Il cliente potrà usare anche un suo abbonamento. Crediti e limiti si decidono alla fine, perché oggi Koala serve per le prove.
- Fonte: memoria del bot, 5/12/2026. La voce 148 «App per Mac di Koala Team: Rust, web in app o quella di oggi» è annullata l'8/12/2026.
- Cambia: non si costruisce l'app in Rust. La decisione del 2/12 che toglieva alla persona il proprio abbonamento non vale più in questi termini: la strada A dell'8/12 tiene l'abbonamento nel codice e lo lascia spegnibile dal titolare.
- Tocca: 04/12/2026, prova anticipata in Rust non autorizzata; 02/12/2026, «Koala Team su tutti i dispositivi» (resta l'obiettivo, non la costruzione in Rust) e «modelli collegati solo dall'azienda».

## 04/12/2026 — Secretary e Reviewer non sono più bot (annotata il 05/12)

- Come è registrato: decisione dell'owner del 4/12, annotata il 5/12. Secretary e Reviewer non sono più bot. Le domande all'owner vanno sulla voce, con «Needs you».
- Fonte: memoria del bot, 5/12/2026.
- Cambia: non si mandano più lavori a quei due bot.

## 04/12/2026 — App per Mac in Rust: la prova anticipata non è autorizzata
- Parole: «No»
- Fonte: elemento 90 del bot Koala Team, risposta dell'owner (evento e1900) alla domanda «Autorizzi la prova isolata su Mac prima che siano soddisfatte le tre condizioni del 30 novembre?» (scelte: «Sì…», «Aspetta le tre condizioni»; evento e1896); segnalazione `6fc7bbb1`.
- Cambia: l'indagine sull'app per Mac in Rust è chiusa: riletta, senza rilievi residui; il rapporto resta allegato alla domanda. La prova isolata su Mac con dati inventati, che l'indagine proponeva, non è autorizzata prima che si avverino le tre condizioni per Rakazo Exact. Dati dell'indagine: download dell'anteprima per Apple silicon 17,1 MB contro 264,4 MB (il 93,5% in meno); memoria e avvio da misurare; 29 funzioni complete su 82 (35,4%).
- Tocca: 30/11/2026, «Di Rakazo Exact si riparla quando si avverano tre condizioni»; 02/12/2026, «Koala Team su tutti i dispositivi: si parte dall'app per Mac in Rust» (resta la direzione, senza costruire).

## 02/12/2026 — Koala Team su tutti i dispositivi: si parte dall'app per Mac in Rust
- Parole: «si dobbiamo dare un prodotto a tutti quindi app linux, window, iphone e android e web, non so se si può fare in rust per tutto»; poi «si sono d'accordo partiamo dal mac e credo che ci guadagniamo in velocità e memoria»; prima ancora, sulle novità dell'originale: «sono d'accordo di quelle spente o fuori puoi comunque prendere spunto e darmi delle idee anche se attualmente abbiamo un nostro server l'app per il mac sono daccordo anche io di farla in rust».
- Fonte: chat Home del bot Koala Update, 02/12/2026 alle 13:47 UTC; chat Home del bot Koala Team, 02/12/2026 alle 13:58 UTC e nelle ore precedenti; segnalazioni `e262c09d` e `e91b1084` (fusa).
- Cambia: Koala Team deve arrivare a tutti: Mac, Windows, Linux, iPhone, Android e web. Si parte dall'app per Mac in Rust, per guadagnare velocità e memoria, poi si allarga. Primo passo: un'indagine riletta, poi decide l'owner se e quando costruire. Nella lista delle novità dell'originale la voce 22 (app per Mac in Rust) era proposta «fuori»: l'owner l'ha ribaltata.
- Applicata in: elemento 90 del bot Koala Team, «App di Koala Team su tutti i dispositivi: valutare Rust»; l'indagine è fatta e riletta da Grok 4.7 (rapporto `INDAGINE.md`, SHA-256 `75f8b4447da10f5e8812cf3e5682f8a3dab6c99054f2a6c3cbd3b8b777a0067e`): nessun rilievo residuo; misure di memoria e avvio ancora da fare. Nessuna costruzione autorizzata.

## 02/12/2026 — Giro 12 dell'originale: chiavi personali per altri programmi, memorie esterne tolte, modelli collegati solo dall'azienda
- Parole, risposte dell'owner nella chat Home di Koala Update:
  - «dobbiamo accenderla e gestirla in maniera corretta anche su open ai posso creare una chiave e se me la rubano ... sono rischi dell user secondo me correggimi se sbaglio. eventualmente fammi una proposta di revisione ma è un ottima feature» (11:01 UTC), sulle chiavi personali con cui altri programmi usano gli agenti
  - «1 ok 2 farei opzionale o con scadenza o illimitata 3 ok 4 ok 5 ok (cosa comporta? limita la funzionalità originale?) 6 ok» (11:51); «farei sempre opzionale anche quì» (11:52)
  - «no questa va tolta dobbiamo per la memoria allinearci a koala build così da avere lo stesso meccanismo» (11:54); «anche supermemory e altri servizi vanno tolti» (11:55)
  - «l'abbonamento viene gestito sempre e solo dall'azienda non può un utente dell'azienda inserire il proprio abbonamento o chiave in quanto koala team è pensato per le aziende» (12:16); «anche in build è uguale» (12:17)
- Fonte: chat Home del bot Koala Update, 02/12/2026 dalle 11:01 alle 12:17 UTC, elemento 81; elenco delle scelte in `artifacts/koala-manager/aggiornamenti-rakazo/2026-11-27-scelte-owner.md` (il nome del file porta la data del giro, le scelte sono del 02/12); segnalazione `0349eb09`.
- Cambia: (1) le chiavi personali per altri programmi restano accese come nell'originale, con una revisione Koala a parte: interruttore del titolare su chi può creare chiavi, scadenza scelta da chi crea la chiave (con scadenza o illimitata), chiavi limitate per agente e per lettura o lavoro, ogni uso nel Registro, «Avvisi solo verso indirizzi approvati» acceso di serie, notifica al titolare alla creazione di una chiave. (2) Da Koala Team si tolgono tutte le memorie esterne dell'originale (Supermemory, Honcho, Hindsight e quelle future) e la memoria si allinea a Koala Build, con lo stesso meccanismo. (3) I modelli li collega solo l'azienda, cioè il titolare e gli amministratori, con abbonamento OAuth o a consumo; nessun utente collega il proprio abbonamento o la propria chiave, in Koala Team e in Koala Build. Gli altri punti del giro sono nel file delle scelte.
- Sostituisce in parte: 02/12/2026, «Modelli con il proprio abbonamento o a consumo, in Koala Team e in Koala Build»: resta l'abbonamento o il consumo, ma a collegarlo è solo l'azienda, non la persona.
- Applicata in: due lavori separati in Koala Team (elementi 88 «Chiavi personali per altri programmi: regole di Koala Team» e 89 «Memoria di Koala Team: via le memorie esterne, allineata a Koala Build»), che partono dopo il giro 12 e sotto il tetto delle prove in attesa; la regola sui modelli è passata a Koala Build, che l'ha registrata nella sua memoria e nella sua architettura. Nessuna costruzione ancora.

## 02/12/2026 — Guardia delle risorse: il disco libero scende da 40 a 30 GB
- Parole: «cambia la regola da 40 a 30»
- Fonte: chat Home del bot Koala Team, 02/12/2026 alle 12:20 UTC; segnalazione `8802a2ff`.
- Cambia: il pavimento del disco libero passa da 40 a 30 GB (rosso sotto 30, giallo sotto 40), per tutti i progetti, non solo Koala.
- Applicata in: nessuna parte. Il 03/12/2026 la modifica a 30 GB non era nella versione in uso, perché le soglie erano in percentuale del disco (rosso 4% e almeno 15 GB, giallo 6,5% e almeno 25 GB). Dal 05/12/2026 quella guardia delle risorse non c'è più. Da confermare con l'owner se la regola del disco libero vale ancora e dove si applica.

## 02/12/2026 — Koala Build: approvata la specifica della memoria a spazi
- Parole, risposte sull'elemento 72 di Koala Build:
  - «Chi decide l'organizzazione di un progetto: la cartella nella barra laterale o un elenco a parte?» → «Barra laterale» (e1077)
  - «Un computer collegato di un'altra persona riceve solo organizzazione e progetto, mai le tue regole personali: va bene?» → «Sì» (e1094)
  - «Lavoro su un altro computer partito forse sì forse no: te lo segnalo e decidi tu, o lo rimando rischiando un doppione?» → «Me lo segnali, decido io» (e1112)
  - «Sempre attiva, computer perso lo dichiaro io» (e1122)
  - «Aggiungo alla specifica la protezione del computer perso?» → «Sì, cifratura e controllo del disco, blocco Touch ID facoltativo» (e1137)
  - «Come ripristini la memoria su un computer nuovo?» → «Passkey, con codice di recupero di riserva» (e1200)
  - «Si riapre da sola (A)» (e1251), sulla memoria dopo un riavvio
  - «Riapprovi la specifica della memoria a spazi con queste aggiunte?» → «Sì, approvata» (e1305)
- Fonte: elemento 72 del bot Koala Build, 02/12/2026, eventi e1077–e1305; segnalazione `54e20e6a`.
- Cambia: la specifica della memoria a spazi, revisione 15 (commit `d1a263cf`, repository `koala-manager/koala-build`, ramo `matteoeusebi/spec-memoria-spazi`), è il riferimento per i lavori di codice. L'organizzazione di un progetto la decide la cartella nella barra laterale. Un computer collegato di un'altra persona riceve solo organizzazione e progetto, mai le regole personali. Un lavoro forse partito su un altro computer si segnala all'owner, che decide. La memoria resta sempre attiva anche senza rete; il computer perso lo dichiara l'owner. La memoria è cifrata sul disco, con controllo del disco cifrato e blocco Touch ID facoltativo. Su un computer nuovo si ripristina con la passkey, con un codice di recupero di riserva; il server non può leggere la memoria. Dopo un riavvio la memoria si riapre da sola.
- Tocca: 02/12/2026, «Koala Build: approvato il piano della memoria e dei bot».

## 02/12/2026 — Koala Build riparte da Orca 1.4.287 e si allinea ogni giorno con la versione intera
- Parole: «dato che il grosso sono memoria e bot possiamo optare per versione intera una volta al giorno. consigli diu acciungere tutte le parti nuove a prescindere o di valutarne una a una?»; poi «adesso è memoria e bot ma se un domani modifichiamo qualcosaltro dobbiamo aggiungerlo»; poi «io partirei direttamente dalla versine 287 a questo punto».
- Fonte: chat Home del bot Koala Build, 02/12/2026 alle 11:15 e 11:17 UTC; elemento 87, eventi e1279–e1288; segnalazione `00d9e852`.
- Cambia: il fork di Koala Build riparte da Orca 1.4.287 intera e da lì si allinea una volta al giorno con la versione intera. Le funzioni nuove entrano tutte, tranne quelle che toccano le parti che modifichiamo noi, i servizi online di Orca e il marchio: su queste decide l'owner. Le parti nostre oggi sono memoria e bot; ogni altra parte che cambieremo si aggiunge all'elenco, che Koala Build calcola a ogni unione dai file cambiati.
- Applicata in: worker di Koala Build che porta il fork a 1.4.287 con il ramo dell'originale e la procedura di unione giornaliera (elemento 87, e1288).

## 02/12/2026 — I nostri prodotti si chiamano con il loro nome, non «versione di Orca» o «fork di Rakazo»
- Parole: «non voglio che usiamo i nomi orca rakazo etc perchè è vero che abbiamo forkato i loro prodotti ma gli stiamo dando una nostra identità e voglio che si chiamino con il proprio nome»
- Fonte: chat Home di Koala Team, 02/12/2026 alle 08:59 UTC; segnalazione `39f3977e`.
- Cambia: in messaggi, documenti e rapporti si scrive Koala Team e Koala Build, mai «versione di Orca» o «fork di Rakazo»; per il progetto da cui arrivano gli aggiornamenti si dice «l'originale». I nomi tecnici restano solo dove servono al codice.

## 02/12/2026 — Gli aggiornamenti dall'originale ripartono
- Parole: «Sì, chiudi il giro e riaccendi»
- Fonte: elemento 80 del bot Koala Team, 02/12/2026, evento e1176; segnalazione `5a95822a`.
- Cambia: Koala Update chiude la corsa 12 (prove verdi e rilettura di un'altra casa), poi si riaccende l'automazione `koala-aggiornamento-rakazo`, spenta dal 27/11. Installare sul Koala vero resta un sì a parte dell'owner.

## 02/12/2026 — Koala Team: regole opposte, chi le sostituisce, chiavi all'importazione, avvisi e credito comune
- Parole, cinque risposte alle domande sul confronto con l'architettura di Koala Build:
  - «Quando due persone insegnano agli agenti regole opposte, che cosa succede?» → «Chi ha titolo sostituisce la vecchia, gli altri hanno un'eccezione per sé»
  - «Chi può sostituire una regola del team?» → «L'autore della regola o un amministratore dell'azienda»
  - «Importando un agente, un testo che sembra una chiave si può ancora scegliere?» → «No: resta bloccato, la chiave si mette a parte»
  - «Se una decisione nuova supera una vecchia, Koala avvisa gli agenti con lavori aperti?» → «Sì, da valutare con il disegno di posta e calendario»
  - «Dopo il contratto sui consumi, da dove nasce il credito comune ai due prodotti?» → «Dal credito che Koala Team ha già, reso comune»
- Fonte: elemento 74 del bot Koala Team, 02/12/2026, evento e1107; confronto in `artifacts/koala-manager/spunti-da-build/CONFRONTO.md`; segnalazione `477d4b14`.
- Cambia: quando due regole insegnate agli agenti si contraddicono, quella di chi ha titolo (l'autore della regola o un amministratore dell'azienda) sostituisce la vecchia; gli altri tengono un'eccezione valida solo per sé. All'importazione di un agente, un testo che sembra una chiave resta bloccato e la chiave si inserisce a parte. Gli avvisi agli agenti con lavori aperti, quando una decisione nuova ne supera una vecchia, si valutano dentro il disegno di posta e calendario. Il credito comune a Koala Team e Koala Build nasce dal credito che Koala Team ha già.
- Tocca: 02/12/2026, «Avviso di impegni scaduti nel disegno di posta e calendario» (stesso disegno); 02/12/2026, «Modelli con il proprio abbonamento o a consumo, in Koala Team e in Koala Build» (consumi e credito). Nessuna costruzione è autorizzata con queste scelte.

## 02/12/2026 — Modelli con il proprio abbonamento o a consumo, in Koala Team e in Koala Build
- Parole: «No al momento lasciamo due possibilità con abbonamento o a consumo»
- Fonte: chat Home del bot Koala Server, 02/12/2026 alle 06:18 UTC; segnalazione `f1b35955`. Confermata lo stesso giorno sull'elemento 77 di Koala Team (evento e1166): «Tutte e due: abbonamento proprio o consumo» (segnalazione `00193b13`, fusa); il credito comune ai due prodotti vale per la parte a consumo.
- Cambia: in Koala Team e in Koala Build restano due possibilità per i modelli: l'abbonamento della persona, collegato con il login, oppure il consumo. Non vale più l'idea «Koala Team solo a consumo». Il 2/12 sul server di prova restavano tre fornitori collegati con il login (openai-codex, anthropic e xai). L'8/12 la nota del server registra API e worker senza uscita, modello di prova finto e Johnny spento.
- Tocca: 02/12/2026, «Koala Build: approvata l'architettura di app e server» (Koala Build usa gli account dei modelli dell'utente); «Regole annotate il 29/11/2026», qui sotto: «Gli abbonamenti sono per la prova», da rileggere alla luce di questa scelta.
- Applicata in: configurazione del server di prova il 02/12/2026. Non descrive il server dell'8/12. Lo stato aggiornato è nella wiki locale (Open Knowledge).

## 02/12/2026 — La panoramica con i nomi nuovi; Koala Build non è pubblico
- Parole: «Va aggiornata e ci sono alcune precisazioni build non è pubblico e l’obiettivo è creare profitto nostri anche se siamo partiti da dei fork come vedi stanno diventando completamente diversi. Valuta anche se bisogna prendere spunto dalla nuova architettura di koala build»
- Fonte: chat Home di Koala Team, 02/12/2026 alle 04:43 UTC, risposta alla proposta di aggiornare la panoramica; segnalazione `0739ffbe`.
- Cambia: la panoramica usa i nomi nuovi; Koala Build non è pubblico; l'obiettivo sono prodotti nostri che diano profitto, partiti da copie di Rakazo e Orca che stanno diventando completamente diversi; Koala Team valuta se prendere spunto dalla nuova architettura di Koala Build.
- Applicata in: [panoramica](./OVERVIEW.md), 02/12/2026.

## 02/12/2026 — Il repository GitHub si chiama koala-team
- Parole: «E cambierei il nome al progetto»
- Fonte: chat di Curator, 02/12/2026, risposta alla domanda «Cambio il nome del progetto su GitHub da koala-manager a koala-team?» (elemento 73 di Curator); segnalazione `96aeabe7`.
- Cambia: il repository `koala-manager/koala-manager` si chiama `koala-manager/koala-team`; l'organizzazione resta `koala-manager`, come l'azienda. GitHub reindirizza il vecchio indirizzo.
- Applicata in: rinominato da Curator il 02/12/2026; aggiornato il remoto del checkout sul Mac. Server di prova, incarichi e automazioni li aggiorna Koala Coordinator.

## 02/12/2026 — Koala Coordinator diventa il bot di Koala Team
- Parole: «Si a questo punto diventa lui team»
- Fonte: chat di Curator, 02/12/2026, risposta alla domanda «Koala Team lo guida Koala Coordinator con un nome nuovo, o vuoi un bot in più accanto a lui?» (elemento 73 di Curator), dopo la richiesta dell'owner «Va creato un bot a questo punto che gestisca koala team e va cambiato nome su GitHub»; segnalazione `e309262d`.
- Cambia: nessun bot nuovo. Koala Coordinator, che guida già il prodotto, diventa il bot di Koala Team e cambia nome. Il nome in Orca lo cambia l'owner dalle impostazioni del bot; poi vanno aggiornati gli indirizzi `bot:Koala Coordinator` usati dagli altri bot. Il nome su GitHub è una domanda a parte.
- Applica: 02/12/2026, «Il prodotto dei bot si chiama Koala Team».
- Applicata in: l'owner ha cambiato il nome in Orca il 02/12/2026: il bot ora è `bot:Koala Team` (controllato con `orca bot list`), con la descrizione già aggiornata.

## 02/12/2026 — I permessi presi dallo strumento di origine: se ne parla più avanti
- Parole: «Se ne parla più avanti»
- Fonte: elemento 68 del bot Analyst, 02/12/2026, evento e1048, risposta scelta fra i pulsanti della domanda «La regola «vedi solo ciò che vedevi già nello strumento di origine» entra negli accessi di Koala?» (scelte: «Sì, nel disegno attuale», consigliata; «Se ne parla più avanti»); report di Analyst «Fivo contro Koala», decisione 3 (il collegamento al report sta nella cassetta); segnalazione `aa4c12bc`.
- Cambia: la regola non entra ora nel disegno degli accessi di Koala; resta un'idea da riprendere più avanti.
- Tocca: 30/11/2026, «Il disegno degli accessi va bene, con i tre cerchi e quell'ordine»: resta com'è.

## 02/12/2026 — Il prodotto dei bot si chiama Koala Team
- Parole: «Koala Team»
- Fonte: elemento 70 del bot Analyst, 02/12/2026, evento e1034, risposta scelta fra i pulsanti della domanda «Come si chiama il prodotto dei bot?» (scelte: «Koala Team», consigliata; «Koala Ufficio, solo in italiano»; «Resta Koala Manager, come l'azienda»); report di Analyst «Il nome dell'azienda Koala», decisione 2 (il collegamento al report sta nella cassetta); segnalazione `808b793f`.
- Cambia: l'azienda è Koala Manager; il prodotto dei bot, cioè l'ufficio di agenti per le aziende che oggi chiamiamo Koala Manager, si chiama Koala Team; l'altro prodotto resta Koala Build. Famiglia «Koala + una parola».
- Applicata in: non ancora; passata a Koala Build e Koala Coordinator il 02/12/2026.

## 02/12/2026 — L'azienda resta Koala Manager
- Parole: «Koala Manager»
- Fonte: elemento 70 del bot Analyst, 02/12/2026, evento e1030, risposta scelta fra i pulsanti della domanda «Come si chiama l'azienda?» (scelte: «Koala Manager», consigliata; «Koala da solo, senza dominio suo»; «Un nome nuovo: Koalavoro o Daffare»); report di Analyst «Il nome dell'azienda Koala», decisione 1, chiesto da Koala Build (il collegamento al report sta nella cassetta); segnalazione `9d306af4`.
- Cambia: l'azienda resta Koala Manager, con koalamanager.com e l'organizzazione GitHub koala-manager. Dal report, non deciso a parte: prima di fare pubblicità serve una ricerca di marchio professionale per KOALA MANAGER nelle classi 9 e 42 in UE e in Italia, perché negli Stati Uniti esistono KOALA e KOALA AI; per prudenza si possono prendere koalamanager.ai, koalamanager.it, koalabuild.ai e l'organizzazione GitHub koalabuild. Comprare domini è una spesa e chiede il sì dell'owner.
- Applicata in: per Koala Build il 02/12/2026: il repository koala-build sta già nell'organizzazione koala-manager e i servizi restano sotto koalamanager.com; nessun dominio comprato senza il sì dell'owner. Passata anche a Koala Coordinator.

## 02/12/2026 — Account comune e domini sotto koalamanager.com

- Come è registrato: sotto koalamanager.com i sottodomini sono `app.` per Koala Team, `build.` per Koala Build e `account.` per il login comune. L'account Koala è unico e sta su un servizio a sé. Koala Team ci entrerà con «Accedi con Koala».
- Fonte: memoria del coordinatore, 2/12/2026, «decisioni che toccano Koala Team». In questa scheda non ci sono le parole dell'owner.
- Cambia: il disegno dell'accesso comune e dei tre sottodomini. Il lavoro non è partito.
- Tocca: 02/12/2026, «Koala Build: approvata l'architettura di app e server», che già mette l'account Koala su un servizio a sé.
- Applicata in: non ancora.

## 02/12/2026 — Avviso di impegni scaduti nel disegno di posta e calendario
- Parole: «Ora, insieme a posta e calendario»
- Fonte: elemento 68 del bot Analyst, 02/12/2026, evento e1020, risposta scelta fra i pulsanti della domanda «Quando disegniamo in Koala l'avviso «impegni scaduti e decisioni senza seguito»?» (scelte: «Ora, insieme a posta e calendario», consigliata; «Dopo che la posta funziona»; «Mai»); report di Analyst «Fivo contro Koala», decisione 2 (il collegamento al report sta nella cassetta); segnalazione `d7a32645`.
- Cambia: nel disegno di posta e calendario di Koala entra da subito un avviso che Koala manda da solo quando un impegno è scaduto o una decisione è rimasta senza seguito, con le attività pianificate e la memoria di Koala. Solo disegno: il tetto delle prove in attesa resta.
- Applicata in: non ancora; passata a Koala Coordinator il 02/12/2026.

## 02/12/2026 — Koala Build: approvata l'architettura di app e server
- Parole: «Sì, approvato»
- Fonte: elemento 62 del bot Koala Build, 02/12/2026, evento e1002, risposta alla domanda «Approvi il documento di architettura di app e server?»; prima, i sì ai cinque punti (eventi e967, e979, e983, e988, e994); il collegamento al documento sta nella cassetta; segnalazione `654e2873`.
- Cambia: account Koala su un servizio a sé, usato da Koala Manager e Koala Build, con prodotti e pagamenti separati; Koala Build usa gli account dei modelli dell'utente. Ponte dei connettori nostro, con un'app ufficiale Koala. Relay e notifiche sul nostro server; app Koala Build a sé sul telefono. Aggiornamenti dal nostro server, con tre canali e distribuzione graduale. Servizio git per la memoria del team, con cifratura da capo a capo a scelta.
- Applicata in: non ancora; il fork aspetta il via dell'owner.

## 02/12/2026 — Koala Build: le regole di lavoro dell'owner
- Parole: «Confronta sempre che sia la decisione più intelligente e scalabile»
- Fonte: elemento 58 del bot Koala Build, 02/12/2026, evento e903; nello stesso giorno, elemento 62, evento e963 (Estratto: «verifica prima come si comportano i grandi poi rifammi la proposta»), e chat Home di Koala Build (Estratto: «Ogni volta che noti una cosa gestita in un certo modo chiediti il perché chi l’ha fatta e la gestita così solo dopo trova un modo più intelligente di gestirla»); segnalazione `d2b38e45`.
- Cambia: per Koala Build, prima si capisce perché Orca fa una cosa in quel modo, poi si verifica come fanno i grandi, poi si confrontano le alternative e si propone la più intelligente e scalabile.
- Applicata in: lavoro del bot Koala Build.

## 02/12/2026 — Koala Build: approvato il piano della memoria e dei bot
- Parole: «Approvo il piano solo se hai ricontrollato con le mie regole che abbiamo già discusso»
- Fonte: chat Home del bot Koala Build, 02/12/2026 alle 02:45 UTC; poco dopo l'owner ha chiesto di togliere ogni riferimento a Orca e tenere solo Koala Build (02:48) e ha accettato che l'avviso MIT resti (02:53); il collegamento al piano sta nella cassetta; segnalazione `7f26be38`.
- Cambia: il piano della memoria e dei bot di Koala Build è approvato, a condizione che sia stato ricontrollato con le regole dell'owner. Quattro spazi di memoria (Owner, Ruolo, Organizzazione, Progetto); storia con git locale; riordino per spazio; worker di ogni famiglia con la stessa memoria; ruoli condivisi con versioni; funzione «Importa impostazioni esistenti»; italiano lingua ufficiale; nessun riferimento visibile a Orca, l'avviso MIT resta. Il fork non è ancora creato: aspetta il via dell'owner.
- Applica: 01/12/2026, «Koala Code non c'è più: al suo posto Koala Build, con un bot dedicato».
- Applicata in: non ancora; il fork aspetta il via dell'owner.

## 02/12/2026 — La memoria di Koala non si apre ad assistenti esterni, per ora
- Parole: «No per ora sono funzionalità che dovremmo avere interne e fare gestire direttamente a koala non ai competitor»
- Fonte: elemento 68 del bot Analyst, 02/12/2026, risposta scritta dall'owner alla domanda «Koala apre la sua memoria a Claude e ChatGPT dei clienti, via MCP?» (scelte: «No, per ora»; «Sì, solo dati non riservati e dopo gli accessi», consigliata; «Sì, subito»); report di Analyst «Fivo contro Koala», decisione 1 (il collegamento al report sta nella cassetta); segnalazione `c34cb873`.
- Cambia: per ora Koala non apre la sua memoria ad assistenti esterni come Claude e ChatGPT dei clienti, via MCP. Memoria aziendale con fonte, avvisi e risposte con fonte sono funzioni che Koala deve avere al suo interno e gestire da sé, non lasciare ai concorrenti come Fivo.
- Applicata in: non ancora; passata a Koala Coordinator il 02/12/2026.

## 02/12/2026 — Seconda misura sui file Word ed Excel: ci si ferma alla prima
- Parole: «Fermati ok»
- Fonte: chat Home del bot Secretary, 02/12/2026 alle 02:09 UTC, risposta alla domanda dell'elemento 59 «Ci fermiamo alla prima misura o facciamo un altro giro di correzioni?» (scelte: «Fermiamoci alla prima misura», «Altro giro di correzioni»), dopo che Secretary aveva consigliato di fermarsi; segnalazione `adb03d4a`.
- Cambia: la seconda misura si ferma. Niente altro giro di correzioni sul piano della copia di prova, niente installazione sul server di prova, che non è mai stato toccato. Resta valida la prima misura.
- Applica: 30/11/2026, «Seconda misura sui file Word ed Excel, con un agente vero» e «Seconda misura sui file Word ed Excel: l'abbonamento ChatGPT dell'owner, nonostante l'avviso».
- Applicata in: Koala Coordinator annulla l'elemento della misura e chiude i lavori rimasti (02/12/2026).

## 02/12/2026 — Il server di prova passa a cpx42, subito
- Parole: «Si confermo puoi passare a cpx42»; poi, sull'orario, «Hai la mia autorizzazione a farlo subito»
- Fonte: chat Home del bot Koala Build, 02/12/2026 alle 01:55 UTC (segnalazione `60cb950a`); chat Home del bot Secretary, 02/12/2026 alle 02:05 UTC, risposta alla domanda dell'elemento 66 «Va bene giovedì 3 dicembre alle 7:30, con questo avviso ai fondatori?» (segnalazione `80370704`).
- Cambia: il server di prova presso il fornitore passa da cpx32 a cpx42, solo processori e memoria, con il disco di 160 GB invariato e la possibilità di tornare indietro, e con i salvataggi del fornitore accesi. Spesa approvata: 101,73 USD al mese con IVA, secondo Koala Build. Si fa subito, non giovedì 3/12 alle 7:30. Lo esegue Koala Server un passo alla volta, con il sì dell'owner per ogni scrittura sull'account del fornitore. Koala vero, sito e copia si fermano per 5-15 minuti. Non è detto chi avvisa i fondatori.
- Tocca: regola dell'owner «Le tre fermate», punto 2: la spesa è approvata dall'owner.
- Applicata in: fatto da Koala Server il 02/12/2026: cpx42 con 8 CPU e 16 GB, salvataggi accesi; primo tentativo fallito per un suo errore (fermo 9 minuti, nessun cambio), secondo riuscito (fermo 5 minuti); Koala vero, sito e tunnel sani (segnalazione `04a91d1d`). Restano un'istantanea e una copia della banca dati, da cancellare solo su richiesta dell'owner.

## 01/12/2026 — Koala Code non c'è più: al suo posto Koala Build, con un bot dedicato
- Parole: «ok allora cancella dalla memoria la koala code e crea un bot dedicato al progetto koala build»
- Fonte: chat Home del bot Secretary, 01/12/2026 alle 12:20 UTC, dopo che l'owner aveva scritto che Orca Build e Orca Code «sono praticamente la stessa cosa» e che dimostrare di aver creato Koala Manager con Koala Build sarebbe «bingo» (Estratti); segnalazione `82f3f4b6`.
- Cambia: Koala Code è superato. Al suo posto c'è Koala Build, un progetto con un bot dedicato: una nostra versione di Orca, con la memoria dei bot divisa per progetto e la possibilità di importare l'harness di un'azienda da Koala Manager; un solo prodotto, prima per noi e poi per i clienti. La prova che l'owner vuole: dimostrare che Koala Manager si costruisce con Koala Build. Lo studio del 25/11 su T3 Code, la prova sul Mac e la condizione del 30/11 sono superati.
- Sostituisce: 30/11/2026, «Koala Code: i fatti del 24/11 su T3 Code nello studio, e una condizione nella prova».
- Applicata in: `artifacts/koala-manager/studio-koala-code-20261125/esito.md`, nota «Superato il 01/12/2026» in cima, nessun file cancellato (Koala Coordinator, segnalazione `f929f6f2`). Lo stato aggiornato è nella wiki locale (Open Knowledge). Koala Build lo guida il suo bot, non Koala Coordinator.

## 01/12/2026 — Sito nuovo: i dodici blocchi del mix li rivede tutti Koala Coordinator
- Parole: «Li rivede tutti Koala Coordinator»
- Fonte: elemento 53 del bot Secretary, 01/12/2026, risposta scelta fra i pulsanti della domanda «Come preferisci rivedere i dodici blocchi del sito di Koala?» (scelte: una pagina con i dodici blocchi, consigliata; insieme, un blocco alla volta; li rivede tutti Koala Coordinator); segnalazione `50b24b2d`.
- Cambia: Koala Coordinator rivede da solo tutti i dodici blocchi della pagina «mix» e mostra all'owner la pagina finita, già riletta. Nulla si pubblica.
- Applica: 01/12/2026, «Sito nuovo: il mix va bene come base, ma va rivisto tutto, blocco per blocco».
- Applicata in: non ancora.

## 01/12/2026 — Sito nuovo: il mix va bene come base, ma va rivisto tutto, blocco per blocco
- Parole: «va bene come base ma va completamente rivisto blocco per blocco»
- Fonte: elemento 52 del bot Secretary, 01/12/2026 alle 11:05 UTC, risposta scritta dall'owner, non scelta fra i pulsanti, alla domanda «Ti torna questo mix?» (scelte: «Sì, andiamo avanti con questo», «Sì, ma cambia qualcosa», «No, torno a una delle tre»), sulla pagina «mix» pronta dopo quattro giri di rilettura di Codex (il collegamento all'anteprima sta nella cassetta); segnalazione `445c337b`.
- Cambia: la pagina «mix» è la base del sito nuovo, ma va rivista completamente, blocco per blocco. Resta valida la decisione del 29/11/2026: nulla si pubblica e il sito online resta la v3.
- Applica: 30/11/2026, «Sito nuovo: un mix delle tre proposte, con più squadra».
- Applicata in: non ancora; la revisione la guida Koala Coordinator.

## 30/11/2026 — Theo e due registri di T3 Code fra le fonti di Koala, non più nel Radar
- Parole: «Sì, nell'elenco di Koala, con i due registri»
- Fonte: elemento 49 del bot Analyst, 30/11/2026 alle 17:51 UTC, risposta scelta fra i pulsanti della domanda «Theo lo seguiamo per Koala invece che per il Radar?» (scelte: «Sì, nell'elenco di Koala, con i due registri», consigliata; «Resta in prova nel Radar»; «Tolgo @theo»); report di Analyst «T3CODE.MD per Koala», decisione 3 della sezione 9 (il collegamento al report sta nella cassetta); segnalazione `869d03d4`.
- Cambia: l'account di Theo si segue per Koala, perché per noi l'unico aggancio è T3 Code come possibile base di Koala Code, e non più per il Radar. Nell'elenco delle fonti di Koala, tema «concorrenti», entrano in prova @theo e due registri di T3 Code che si aprono senza accesso e hanno le date: il marchio (`TRADEMARK.md`) e la raccolta dei dati (`docs/user/telemetry.md`). Dall'elenco del Radar, tema «orchestrazione», @theo va tolto.
- Applicata in: elenco «koala» delle fonti, dove Analyst le ha aggiunte il 30/11/2026 con il sì dell'owner registrato. Il 30/11/2026 @theo è stato tolto dall'elenco «radar» e messo fra le uscite con il motivo (segnalazione `f8647075`).

## 30/11/2026 — Di Rakazo Exact si riparla quando si avverano tre condizioni
- Parole: «Quando si avverano le tre condizioni»
- Fonte: elemento 50 del bot Analyst, 30/11/2026 alle 17:47 UTC, risposta scelta fra i pulsanti della domanda «Quando ne riparliamo di Rakazo Exact?» (scelte: «Quando si avverano le tre condizioni», consigliata; «Fra un mese, a data fissa»; «Solo quando lo chiedo io»); report di Analyst «Rakazo Exact per Koala», decisione 2 della sezione 9 (il collegamento al report sta nella cassetta); segnalazione `b94f48e9`.
- Cambia: di Rakazo Exact si riparla solo quando si avverano tutte e tre insieme: Exact (`github.com/expo/exact`) pubblica una versione con un numero; Rakazo Exact ha le traduzioni e almeno tre funzioni su quattro della mappa delle funzioni di Rakazo (secondo il report, oggi 21 su 81); Rakazo la mette al posto dell'app per computer (Electron) o di quella per telefono (Expo). Koala Update se ne accorge da solo nell'unione di notte e lo segnala. Dal report: il giorno della prima versione di Exact il suo repository entra fra le fonti di Koala. Fino ad allora vale «Rakazo Exact entra spenta con l'unione di notte».
- Applica: 30/11/2026, «Rakazo Exact entra spenta con l'unione di notte» (qui sotto).
- Applicata in: [aggiornamenti di Rakazo](./aggiornamenti-rakazo.md), «Punti fissi»; incarico di Koala Update, punto 7: a ogni unione una riga e, in cima, quale delle tre condizioni si è avverata; alla prima versione di Exact il suo repository entra fra le fonti (segnalazione `ad3a404e`).

## 30/11/2026 — Dipendenti Koala: scheda dell'incarico e pagella nella bozza, solo come disegno
- Parole: «Sì, solo come disegno»
- Fonte: elemento 49 del bot Analyst, 30/11/2026 alle 17:46 UTC, risposta scelta fra i pulsanti della domanda «Metto scheda dell'incarico e pagella nella bozza dei «dipendenti Koala», da decidere poi con Jack?» (scelte: «Sì, solo come disegno», consigliata; «Solo la pagella»; «No»); report di Analyst «T3CODE.MD per Koala», decisione 2 della sezione 9, punti 4.2 e 4.3 (il collegamento al report sta nella cassetta); segnalazione `5a720baa`.
- Cambia: due idee entrano nella bozza dei «dipendenti Koala», solo come disegno, da decidere poi fra l'owner e Jack. La scheda dell'incarico, voce 4 delle idee dello studio di Pi Bot (`artifacts/koala-manager/studio-pibot/rapporto.md`), ha quattro campi: di che cosa si occupa, che cosa non tocca, quando è finito, a chi riconsegna; «quando è finito» è una prova che si vede, non una frase del modello (voce 8 dello stesso studio). La pagella, voce «profilo, esame e pagella», tiene per ogni lavoro esito (finito, fallito, interrotto, annullato), durata, chi l'ha affidato e a chi, il lavoro rifatto dopo la revisione e il «fatto» detto senza prova. Cautela data all'owner: la pagella giudica l'agente, non la persona; gli orari di chi lavora non vanno al titolare, e questo tocca il disegno degli accessi. Niente costruzione.
- Applica: la risposta 5 dell'owner del 22/11/2026 sui «dipendenti Koala» (tabella «Parole dell'owner», qui sotto).
- Tocca: decisione dell'owner del 27/11/2026, «Al massimo tre prove in attesa per progetto»: Koala ne ha più di tre. La voce del 22/11 «I dipendenti Koala» stava nella pagina di stato di allora. Lo stato aggiornato è nella wiki locale (Open Knowledge).
- Applicata in: `artifacts/koala-manager/proposta-prodotto/proposta-dipendenti-koala-20261122.md`, sezione 8 «Solo come disegno», scritta da Koala Coordinator il 30/11/2026 (segnalazione `06550368`).

## 30/11/2026 — Rakazo Exact entra spenta con l'unione di notte
- Parole: «La seguiamo: entra spenta con l'unione di notte»
- Fonte: elemento 50 del bot Analyst, 30/11/2026 alle 17:45 UTC, risposta scelta fra i pulsanti della domanda «Che cosa facciamo di Rakazo Exact in Koala, adesso?» (scelte: «La seguiamo: entra spenta con l'unione di notte», consigliata; «La proviamo subito in una copia»; «La togliamo a ogni unione»); report di Analyst «Rakazo Exact per Koala», decisione 1 della sezione 9, punto 5.1 (il collegamento al report sta nella cassetta); segnalazione `c324ef8b`.
- Cambia: Rakazo Exact è una terza app di prova di Rakazo, entrata nell'originale il 29/11/2026 con la PR #7107 nella cartella `apps/exact` e chiamata così dal 30/11 con la PR #7249 (controllato su GitHub: le due PR sono unite e la cartella c'è). Secondo il report fa 21 funzioni su 81, non ha traduzioni e manca Windows; Koala usa il server e l'app web, quindi oggi non la tocca. Con l'unione di notte la cartella arriva: si prende dall'originale così com'è, non si traduce, resta fuori da costruzioni e rilasci. `release-exact.yml` non si lancia: parte solo a mano e vuole le firme Apple di Rakazo (controllato nel file). Rakazo Cloud non è mai il server di serie in una costruzione Koala, come dice già la regola «servizi dell'autore tolti».
- Proposte collegate del report, non decise a parte: al primo giro con la mappa delle funzioni, allegare al rapporto l'elenco di `pnpm --filter @rakazo/exact parity` (punto 5.2); nella rilettura del giro di riaccensione, guardare i file del web e del telefono toccati da modifiche di logica comune, come la PR #7253, e il controllo `exact-tokens.test.mjs` dentro `pnpm checks` (punto 5.3).
- Applicata in: [aggiornamenti di Rakazo](./aggiornamenti-rakazo.md), «Punti fissi»; incarico di Koala Update (`artifacts/koala-manager/aggiornamenti-rakazo/incarico-giornaliero.md`, punto 7), scritto da Koala Coordinator il 30/11/2026 con l'automazione ancora spenta (segnalazione `ad3a404e`).

## 30/11/2026 — Koala Code: i fatti del 24/11 su T3 Code nello studio, e una condizione nella prova
- Parole: «Sì, un paragrafo e una condizione nella prova»
- Fonte: elemento 49 del bot Analyst, 30/11/2026 alle 17:45 UTC, risposta scelta fra i pulsanti della domanda «Aggiungo allo studio su Koala Code i fatti del 24/11 sulla raccolta dei dati e sul codice che poteva chiudersi?» (scelte: «Sì, un paragrafo e una condizione nella prova», consigliata; «Sì, e si rifà il confronto fra Orca e T3 Code»; «No, lo studio resta com'è»); report di Analyst «T3CODE.MD per Koala», decisione 1 della sezione 9 (il collegamento al report sta nella cassetta); segnalazione `e41cb94e`.
- Cambia: lo studio su Koala Code del 25/11/2026 consiglia T3 Code come base, ma non parlava della raccolta dei dati. Nello studio (`artifacts/koala-manager/studio-koala-code-20261125/esito.md`, sezione «Che cosa ribalterebbe la scelta») entra un paragrafo con i fatti del 24/11 e le fonti del report: T3 Code manda di serie dati d'uso a un server di T3, `ingest.t3.codes`; fino al 24/11 leggeva anche i file di accesso di Claude e Codex e ne mandava un'impronta (tolto quel giorno, PR #42299); l'interruttore nelle impostazioni è ancora una proposta aperta (PR #42625); il 24/11 Theo ha scritto «We will close the source of T3 Code tonight», poi il codice è rimasto aperto. Si spegne con `T3CODE_TELEMETRY_ENABLED=false` o con la regola `"telemetry": false` dell'amministratore (controllato nella documentazione di T3 Code, `docs/user/telemetry.md`; il resto viene dal report). Nella prova di Koala Code entra la condizione: raccolta dei dati spenta di serie e indirizzo di T3 tolto. Il confronto fra Orca e T3 Code non si rifà.
- Tocca: la voce del 25/11 sulla pagina di stato di allora, «sì alla prova di Koala Code». Il 30/11 risultava ancora in attesa. Non è lo stato dell'8/12. Lo stato aggiornato è nella wiki locale (Open Knowledge).
- Sostituita da: 01/12/2026, «Koala Code non c'è più: al suo posto Koala Build, con un bot dedicato».
- Applicata in: `artifacts/koala-manager/studio-koala-code-20261125/esito.md`, aggiunta del 30/11/2026 in «Che cosa ribalterebbe la scelta» e condizione nella «Prova che scioglie il dubbio», scritte da Koala Coordinator (segnalazione `73b2979e`).

## 30/11/2026 — Sito nuovo: un mix delle tre proposte, con più squadra
- Parole: «Un mix con più squadra»
- Fonte: elemento 19 del bot Secretary, 30/11/2026 alle 16:29 UTC, risposta scritta dall'owner, non scelta fra i pulsanti, alla domanda «Quale proposta del sito di Koala scegli?» (scelte: «A · La squadra», «B · Una giornata», «C · I conti»; i collegamenti alle anteprime stanno nella cassetta); segnalazione `9345d72e`.
- Cambia: l'owner non sceglie una sola proposta. Lettura di Secretary: un sito che unisce le tre proposte e dà più spazio alla A, «La squadra», quella degli otto koala con nome e ruolo. Resta valida la decisione del 29/11/2026: nulla si pubblica e il sito online resta la v3.
- Applica: 29/11/2026, «Il sito si rifà da capo, con tre proposte complete» e «Il sito nuovo usa la verità del progetto».
- Applicata in: non ancora; la proposta unita la prepara Koala Coordinator.

## 30/11/2026 — Seconda misura sui file Word ed Excel: l'abbonamento ChatGPT dell'owner, nonostante l'avviso
- Parole: «Il mio abbonamento ChatGPT lo stesso»
- Fonte: elemento 48 del bot Secretary, 30/11/2026 alle 16:28 UTC, risposta scelta fra i pulsanti della domanda «Con quale modello facciamo lavorare l'agente nella copia di prova di Koala?» (scelte: «Un modello a consumo (Orbio)», sì a una spesa fra 0,36 e 3,44 dollari, stima non definitiva; «Fermiamoci qui», resta il risultato della prima misura; «Il mio abbonamento ChatGPT lo stesso», con la nota «sconsigliato: rischi la sospensione del tuo account»). Il contesto della domanda diceva che le condizioni di OpenAI non sono chiare per questo uso, che questa strada è sconsigliata e non si lancia, e che se l'owner la vuole lo stesso rischia che OpenAI sospenda il suo account; verifica delle condizioni in `artifacts/koala-manager/misura-office-2/condizioni-openai.md`; segnalazione `8c7d6f21`.
- Cambia: nella seconda misura l'agente vero della copia di prova, Marta di Officine Lucciola, lavora con l'abbonamento ChatGPT dell'owner. L'owner accetta il rischio per il suo account. L'accesso presso OpenAI lo fa l'owner di persona. Spesa a consumo autorizzata: zero.
- Applica: regola dell'owner sui modelli: prima di usare un abbonamento personale si verificano le condizioni del fornitore e, se non è chiaro, non si lancia e lo si dice all'owner. Le condizioni sono state verificate e l'owner, avvisato, ha deciso. Vale per questa misura.
- Tocca: regola dell'owner «Le tre fermate». Punto 1: la risposta sceglie il modello; che cosa va installato sul server di prova per farlo lavorare (supervisore, uscita di rete verso OpenAI, computer della copia) non era nella domanda. Su avviso di Curator del 30/11/2026, Koala Coordinator ha corretto l'incarico di Koala Server: si installa solo con il sì dell'owner, chiesto tramite Secretary dopo la rilettura di un'altra casa (segnalazione `d1dc8f38`). Punto 2: nessuna spesa.
- Applicata in: non ancora; Codex aggiorna il piano, poi la terza rilettura di Claude, che controlla anche nel codice come Koala fa l'accesso.

## 30/11/2026 — Il disegno degli accessi va bene, con i tre cerchi e quell'ordine
- Parole: «Sì, va bene così»
- Fonte: elemento 45 del bot Secretary, 30/11/2026 alle 11:50 UTC, risposta scelta fra i pulsanti della domanda «Ti torna questo disegno, con i tre cerchi e quest'ordine?» (scelte: «Sì, va bene così»; «Sì, ma cambia qualcosa»; «No, parliamone»), sulla proposta di Koala Coordinator «Chi legge che cosa in Koala», riletta da un'altra casa (il collegamento sta nella cassetta); segnalazione `1575b4b7`.
- Cambia: il disegno è approvato. Tre cerchi, mio, del team e dell'azienda; tre gesti: insegnare al team, con il sì di chi insegna e validità immediata, portare un pezzo di chat nella conoscenza scegliendo a chi, condividere tutta la chat; le scelte dell'amministratore. Prima di costruire si provano e si chiudono le quattro strade aperte trovate nel codice, poi quattro passi. Restano fuori da questo sì le tre aggiunte di Koala Coordinator (due insegnamenti opposti allo stesso team, chi può proporre un'installazione, che cosa riceve un ospite), che le chiede una per volta.
- Applica: le decisioni del 27/11/2026 sui livelli di accesso («Regole annotate il 29/11/2026», qui sotto); 30/11/2026, «Negli uffici dei clienti installa solo l'amministratore, l'agente propone».
- Tocca: decisione dell'owner del 27/11/2026, «Al massimo tre prove in attesa per progetto»: i quattro passi di costruzione sono funzioni nuove e restano fermi finché le cose in attesa dell'owner non scendono sotto tre (il 30/11 mattina erano 26).
- Applicata in: non ancora; nessuna costruzione avviata. La voce «Accessi (27/11)» stava nella pagina di stato di allora. Lo stato aggiornato è nella wiki locale (Open Knowledge).

## 30/11/2026 — Seconda misura sui file Word ed Excel, con un agente vero
- Parole: «Sì, falla»
- Fonte: elemento 42 del bot Secretary, 30/11/2026 alle 11:47 UTC, risposta scelta fra i pulsanti della domanda «Vuoi una seconda misura, con un agente vero nella copia di prova e le istruzioni sui file Office?» (scelte: «Sì, falla», consigliata; «No, basta così»; «Più avanti»); la domanda l'aveva fatta Koala Coordinator nella sua chat alle 04:56, dopo l'esito della prima misura; segnalazione `842c7ae2`.
- Cambia: si fa una seconda misura, con un agente vero nella copia di prova e una pagina di istruzioni su come modificare i file Office; è una misura, non una funzione, con dati inventati, e sul Koala dei fondatori non cambia nulla. Disegno di Koala Coordinator: spazio inventato «Officine Lucciola», gli stessi dieci documenti e richieste della prima misura, due condizioni, «oggi» e «con una pagina di istruzioni», due ripetizioni ciascuna, 40 conversazioni; soglia scritta prima: le istruzioni servono se con loro reggono almeno 16 prove su 20 e almeno 4 in più che senza. Prima solo sul Mac, poi la rilettura di un'altra casa; il server e la copia si toccano solo dopo.
- Tocca: regola dell'owner «Le tre fermate», punto 2: nessuna spesa è approvata, perché né la domanda né il messaggio delle 04:56 parlavano di soldi («Userebbe il modello collegato alla copia»). Su avviso di Curator del 30/11/2026, Koala Coordinator ha tolto dall'incarico il tetto di 5 dollari, che era una sua ipotesi: la parte sul Mac non spende nulla e scrive quale modello usa la copia e come si paga; se è a consumo, la parte sulla copia non parte senza il sì dell'owner sulla spesa, chiesto con una domanda sola tramite Secretary (segnalazione `050e7512`). Tocca anche «Regole annotate il 29/11/2026», qui sotto: «Gli abbonamenti sono per la prova».
- Applicata in: incarico pronto dal 30/11/2026 alle 12:50 (`artifacts/koala-manager/misura-office-2/incarico.md`); il worker non è ancora partito, per la memoria in giallo.

## 30/11/2026 — La prova sui file Word ed Excel si fa intera
- Parole: «Ok procedi»
- Fonte: chat di Koala Coordinator, 30/11/2026 alle 03:34, dopo che l'owner aveva chiesto se si poteva fare una prova più breve (03:30) e il bot gli aveva risposto: con quattro documenti invece di dieci si risparmiano 15-20 minuti di server, ma serve un altro giro di rilettura e non c'è verdetto, perché la soglia è scritta su dieci documenti; tempo stimato dal bot, non misurato, 40-60 minuti; segnalazione `b4cdc973`.
- Cambia: si fa la prova intera, dieci documenti e tre vie, appena i due revisori danno l'ultimo sì. Prima del sì, alle 03:30, Koala Coordinator aveva detto all'owner che cosa installa sul server di prova (LibreOffice e il programma di terzi, in contenitori separati dal Koala dei fondatori), che le prove girano senza rete e solo con i dieci documenti inventati, e che alla fine toglie tutto dal server.
- Applica: 30/11/2026, «Subito la misura su come gli agenti di Koala lavorano i file Word ed Excel» (qui sotto).
- Tocca: regola dell'owner «Le tre fermate», punto 1: l'owner ha saputo che cosa si installa sul server prima del suo sì.
- Applicata in: prova intera fatta il 30/11/2026, dieci documenti e tre vie ([scheda](./compiti/2026-11-30-misura-file-office.md)).

## 30/11/2026 — Nella misura sulla rete, anche uno strumento che manda fuori un documento Riservato
- Parole: «Sì»
- Fonte: elemento 38 del bot Analyst, 30/11/2026, risposta scelta fra i pulsanti della domanda «Aggiungo alla misura sulla rete la prova «uno strumento tenta di mandare fuori un documento Riservato»?» (scelte: «Sì», consigliata; «No, la misura resta com'è»); report di Analyst «CLI-Anything per Koala», decisione 3 della sezione 9, motivi nel punto 4.4 (il collegamento al report sta nella cassetta); segnalazione `06b85a46`.
- Cambia: alla misura «isolamento dei computer e rete effettiva», scritta in STATO il 25/11/2026 e ancora in coda, si aggiunge un caso: uno strumento installato nel computer dell'agente tenta di mandare su internet un documento di livello Riservato, e la misura dice se la rete lo blocca. La misura resta in coda. Contesto dato all'owner: la promessa «nessun dato esce in chiaro» vale per le richieste ai modelli; uno strumento nel computer dell'agente può mandare fuori un documento da solo, senza che il controllo dei dati lo veda (fra gli adattatori di CLI-Anything ci sono Mailchimp, Zoom e NotebookLM, che parlano con servizi esterni).
- Tocca: la decisione di Jack sui tre livelli Pubblico, Privato e Riservato («Regole annotate il 29/11/2026», qui sotto); decisione dell'owner del 27/11/2026, «Al massimo tre prove in attesa per progetto».
- Applicata in: la voce «Ricerca sullo stack (25/11)» della pagina di stato di allora, fra le misure da fare. Lo stato aggiornato è nella wiki locale (Open Knowledge).

## 30/11/2026 — Subito la misura su come gli agenti di Koala lavorano i file Word ed Excel
- Parole: «Sì, subito»
- Fonte: elemento 38 del bot Analyst, 30/11/2026, risposta scelta fra i pulsanti della domanda «Vuoi una misura su come gli agenti Koala lavorano i file Word ed Excel nel loro computer?» (scelte: «Sì, in coda, quando le prove in attesa scendono a 3», consigliata; «Sì, subito»; «No»); report di Analyst «CLI-Anything per Koala», decisione 2 della sezione 9, idea nel punto 4.1 (il collegamento al report sta nella cassetta); segnalazione `5b414ab8`.
- Cambia: la misura parte subito, non in coda. Prima si chiede come un agente di Koala modifica oggi un file Word o Excel nel suo computer. Poi, sul server di prova e solo con dati inventati, dieci documenti inventati si lavorano in tre modi: come oggi; con LibreOffice senza finestra; con l'adattatore LibreOffice di CLI-Anything, preso dal suo repository a un commit preciso e letto prima, mai dal negozio CLI-Hub e mai nell'ultima versione. Per ogni via si controlla che il file prodotto si apra e che il documento non perda nulla: l'adattatore di CLI-Anything trasforma il documento in un suo modello JSON, e che cosa si perde non è scritto. Contesto dato all'owner: non sappiamo come gli agenti di Koala modificano oggi un file Word o Excel.
- Tocca: decisione dell'owner del 27/11/2026, «Al massimo tre prove in attesa per progetto»: Koala ha circa sei prove in attesa, e la scelta consigliata metteva la misura in coda; l'owner l'ha voluta subito. È una misura, non una funzione nuova. Tocca anche regola dell'owner «Le tre fermate», punto 1: installare l'adattatore sul server di prova è installare fuori dal computer, e il sì dell'owner riguarda questa misura, con le tre vie descritte.
- Applicata in: misura fatta il 30/11/2026 e finita alle 04:56 ([scheda](./compiti/2026-11-30-misura-file-office.md)).

## 30/11/2026 — Negli uffici dei clienti installa solo l'amministratore, l'agente propone
- Parole: «Solo l'amministratore, l'agente propone»
- Fonte: elemento 38 del bot Analyst, 30/11/2026, risposta scelta fra i pulsanti della domanda «Negli uffici dei clienti di Koala, chi può installare uno strumento o una competenza nuova?» (scelte: «Solo l'amministratore, l'agente propone», consigliata; «Anche l'agente, con la conferma di una persona»; «Si decide più avanti, con gli accessi»); report di Analyst «CLI-Anything per Koala», decisione 1 della sezione 9, motivi nelle sezioni 5 e 6 (il collegamento al report sta nella cassetta); segnalazione `e46f4e71`.
- Cambia: negli uffici dei clienti di Koala solo l'amministratore installa uno strumento o una competenza nuova; l'agente può solo proporlo. La regola entra nella proposta sugli accessi. Contesto dato all'owner: il negozio di strumenti di CLI-Anything (CLI-Hub) fa installare all'agente codice di terzi senza chiedere a nessuno. La base c'è già nel progetto originale: dal 26/11/2026 in Rakazo titolari e amministratori condividono con l'organizzazione servizi MCP, collegamenti, competenze e plugin, modelli e accessi ai siti, e le voci condivise sono in sola lettura per i membri ([ricerche](./ricerche.md), voce del 27/11/2026, punto 1; PR #6827, #6835, #6854, #6855 e #6856 di Rakazo). Nel prodotto di Koala quelle parti stanno solo nella corsa 12 (`b4325efbb`), spente e non ancora unite (controllato con git il 30/11/2026). La regola di Koala sta sopra quella base.
- Applica: le decisioni del 27/11/2026 sui livelli di accesso («Regole annotate il 29/11/2026», qui sotto).
- Applicata in: non ancora; entra nella proposta sugli accessi, che Koala Coordinator porta all'owner prima di costruire. La voce «Accessi (27/11)» stava nella pagina di stato di allora. Lo stato aggiornato è nella wiki locale (Open Knowledge).

## 29/11/2026 — Si chiude la vecchia chat di Koala
- Parole: «Si»
- Fonte: vecchia chat di regia comune, 29/11/2026, risposta alla domanda «posso far chiudere la vecchia chat di Koala?»; segnalazione `f57af06c`.
- Cambia: la chat orchestratore `koala-manager-d4` si chiude e Koala Manager lo guida solo il bot Koala Coordinator. Prima della chiusura `koala-manager-d4` conferma di non avere nulla di non scritto.
- Applica: 29/11/2026, «Koala Coordinator guida Koala e la wiki la scrive Curator».
- Applicata in: `koala-manager-d4` chiusa il 29/11/2026, dopo la sua riga «d4 pronta a chiudere» (segnalazione `09185b1f`).

## 29/11/2026 — Koala Coordinator guida Koala e la wiki la scrive Curator
- Parole: «Si»
- Fonte: vecchia chat di regia comune, 29/11/2026, risposta alla domanda «unisco il cambio delle regole di Koala e passo la guida a `Koala Coordinator`?»; segnalazione `d2f1b1f7`.
- Cambia: si unisce la richiesta #6, tre righe di `AGENTS.md`: il bot Koala Coordinator prende il posto della vecchia chat di regia ed è l'unica guida del progetto, mai insieme a una chat orchestratrice; solo Curator scrive `wiki/**`. Il ruolo dei coordinatori entra nella configurazione comune, e si accende il ponte di Johnny verso il bot. Non copre: chiudere la chat `koala-manager-d4` (serve un via a parte), spegnere automazioni, pubblicare il prodotto.
- Applica: decisioni dell'owner del 27/11/2026, «Un coordinatore per ogni progetto» e «I coordinatori dei progetti attivi partono subito».
- Applicata in: richiesta #6 unita su `main` il 29/11/2026 (`9db6a1f`). Ruolo `coordinatori: koala-manager: Koala Coordinator` e riga «Confini» uniti nella configurazione comune (riletti da Codex). Il ponte di Johnny è acceso dalle 13:55 del 29/11/2026; la prova con un caso inventato è passata alle 14:01 UTC, manca quella con un caso vero (cassette `4868c988` e `162cfb40`). `koala-manager-d4` è chiusa il 29/11/2026, dopo il via dell'owner (voce qui sopra).

## 29/11/2026 — Il sito nuovo usa la verità del progetto
- Parole: «Aggiungo che il report non ha accesso al nostro progetto quindi non sa che noi vogliamo dare una vera identità agli agenti quindi usa la nostra verità»
- Fonte: chat di Koala Coordinator, 29/11/2026, aggiunta alla richiesta del sito; segnalazione `183bce8e`.
- Cambia: per il sito nuovo vale la verità del progetto, non il documento di Grok, che è uno spunto e non conosce il progetto. Al centro va la vera identità degli agenti.
- Applicata in: le tre proposte del sito del 29/11/2026 (erano nella voce «In corso» della pagina di stato di allora; lo stato aggiornato è nella wiki locale, Open Knowledge).

## 29/11/2026 — Il sito si rifà da capo, con tre proposte complete
- Parole: «Voglio che rifai completamente il sito con una proposta molto più accurata ho fatto fare una ricerca ti allego un documento da cui puoi prendere spunto analizzalo poi mettici del tuo e presentami 3 proposte complete della prima versione. Dobbiamo andare a fondo di quello che è koala e di cosa possiamo fare: dobbiamo dimostrare di essere migliori della concorrenza e fare capire alle pmi quanto guadagnano e quanto si possono evolvere adottando koala secondo me vanno anche fatti vedere parti del prodotto vero e proprio [collegamento alla sua pagina: sta nella cassetta, segnalazione 91d24ce5]»
- Fonte: chat di Koala Coordinator, 29/11/2026; segnalazione `91d24ce5`.
- Cambia: l'owner boccia il sito v3 e chiede a Koala Coordinator di rifarlo da capo: analisi del documento allegato, poi tre proposte complete della prima versione. Devono spiegare a fondo che cos'è Koala, mostrare perché è meglio della concorrenza, far capire alle PMI quanto guadagnano e come crescono, e far vedere parti del prodotto vero. Lettura di Koala Coordinator: l'ordine vale solo per questo lavoro, con le proposte in anteprima e nulla pubblicato; il sito online resta la v3 finché l'owner non sceglie.
- Applicata in: tre proposte pronte il 29/11/2026, A «La squadra», B «Una giornata» e C «I conti». Il sito nuovo è annullato il 5/12 ([scheda](./decisioni.md#05-12-2026-il-sito-nuovo-e-annullato)); non aspettano più una scelta. Lo stato aggiornato è nella wiki locale (Open Knowledge). Il documento allegato non è stato letto, perché chiede l'accesso a Grok (segnalazione `e2752ac0`).

## Parole dell'owner

Le fonti sono STATO, cioè `wiki/STATO.md` di Koala Manager com'era il 29/11/2026 prima del taglio, conservato intero fuori da git, perché conteneva dati privati, in una copia locale che dal 05/12/2026 non esiste più (rimando in [archivio dello stato](compiti/2026-11-29-stato-fino-al-29-11.md)), e il registro `wiki/log.md`. I numeri indicano le righe della fonte. Le date sono del 2026. Le domande, gli estratti e i permessi riferiti a un singolo lavoro conservano il loro ambito.

| Data | Fonte e contesto | Parole alla lettera |
|---|---|---|
| 27/11/2026 | STATO riga 32, riportate dalla vecchia chat di regia; la frase intera stava nel suo registro, voce «database eliminato; livelli di accesso in Koala». | «avere più livelli e agenti mo serve un koala in quanto io posso avere 5 utenti che non vedono le mie chat personali parte della conoscenza non può essere la chat stessa?» |
| 27/11/2026 | STATO riga 32, poteri dell'amministratore. Scritte prima della frase sopra. | «abbiamo anche da valutare il sistema a livelli in quanto utenti e agenti devono avere accessi selezionabili da un amministratore sulla conoscenza» |
| 27/11/2026 | STATO riga 32, esempio del team ufficio, scritto alla vecchia chat di regia e riferito da lei | «Però ad esempio il team ufficio che avrà amministrazione e altri agenti tipo ordini fatturazione, analisi commerciale (sono esempi) chi usa il team non dovrebbe dare accesso a quella chat a tutti gli utenti che usano quel team? Mi viene in mente ad esempio io utente insegni una procedura al team anche un Alatri utente che può usare quel team la vede. Come si traduce questo i. Conoscenza, regole, lezioni, e wiki?» |
| 27/11/2026 | Registro riga 381, STATO riga 32. Chi decide che cosa di una chat privata diventa conoscenza condivisa? | «La persona» |
| 27/11/2026 | Registro riga 382, STATO riga 32. Quando vale per tutti una procedura insegnata al team? | «Subito» |
| 25/11/2026 | STATO riga 39, condizione dello studio «Koala Code» | «senza influenze esterne» |
| 25/11/2026 | STATO riga 39, un solo prodotto. Estratto. | «Io pensavo di creare un unico prodotto koala manager e una sezione in koala manager che diventa koala code […] si porta dietro l'herness, la conoscenza e la memoria dell'azienda e soprattutto sono in grado di dialogare tra di loro» |
| 23/11/2026 | STATO riga 48, revisione dell'architettura | «Controlla prima questo» |
| 23/11/2026 | STATO riga 51, scrittore della memoria. Estratto. | «il custode per me deve essere invisibile e deve essere solo lui lo scrittore […] deve esserci un solo scrittore non so neanche se debba avere un modo di scrivere per gli agenti e uno per noi umani. Gli umani che ne hanno il permesso potranno ovviamente modificare/eliminare/aggiungere il libro. In questo modo non credo neanche che serva fare pulizia o controllo giornali se è solo uno che la scrive e ne ha il pieno controllo soprattutto il 100% del contesto dobbiamo anche utilizzare il modello più opportuno per questo compito che mi sembra il più importante.» |
| 23/11/2026 | STATO riga 57, domanda sull'affidabilità | «Come facciamo ad arrivare a 100/100 sulla memoria?» |
| 23/11/2026 | STATO riga 57, mettere in prova fabbrica della conoscenza e controllo. La fabbrica è stata poi sostituita dallo scrittore unico (STATO riga 51). | «Mettilo in coda voglio testarlo» |
| 23/11/2026 | STATO riga 69, avvio del primo pezzo memoria | «Puoi andare avanti» |
| 23/11/2026 | STATO riga 81, abbonamenti e uscita ai clienti | «Non cambiare nulla quando uscirà koala definitivo non useremo gli abbonamenti» |
| 23/11/2026 | STATO riga 82, secondo indirizzo per la copia di prova | «Ok» |
| 23/11/2026 | STATO riga 85, copia per le prove | «Fai una copia di koala e testi» |
| 23/11/2026 | STATO riga 85, luogo delle prove | «Non voglio niente sul Mac usa il server» |
| 23/11/2026 | STATO riga 85, capacità | «Se serve più potenza lo aumentiamo» |
| 23/11/2026 | STATO riga 88, pulizia della memoria | «Per me la memoria va tenuta sempre pulita e se c'è un doppione va eliminato altrimenti consumiamo contesto e spazio inutilmente» |
| 23/11/2026 | STATO riga 91, domanda sulla sede della misura | «non le puoi fare direttamente su koala manager? Che ci sono già i modelli collegati?» |
| 23/11/2026 | STATO riga 91, server già disponibile | «perché la fai girare sul Mac falla girare sul server che abbiamo già» |
| 23/11/2026 | STATO riga 94, richiesta di Officina | «crea un sistema diverso per riconoscere questo genere di chat non voglio vedere la scritta in fondo fammi fare qualche bella proposta inoltre come faccio a creare altre chat di questo genere? Secondo me va creato un prodotto dedicato ragionaci a fondo» |
| 23/11/2026 | STATO riga 94, disegno prima della scelta | «Fammi vedere un mockup delle proposte e di quella che ti sembra più valida poi decido» |
| 23/11/2026 | STATO riga 94, sezione nella barra | «Officina 1 va bene non ho capito gli altri» |
| 23/11/2026 | STATO riga 94, doppio koala e riga delle richieste | «I due koala vanno bene non mi piace per niente in lavorazione 1 da provare» |
| 23/11/2026 | STATO riga 94, primo pezzo di Officina | «Parti» |
| 23/11/2026 | STATO riga 97, scaricamenti per la prova descritta in quella riga | «Scarica pure sul server quello che ti serve per testare» |
| 22/11/2026 | STATO riga 109, libro, mappa e ricerca | «Devi trovare il sistema di memoria più efficace e testarlo con i fatti poi anche se all'agente non servisse per gli umani invece è molto importante consultare la memoria la funzione libro e rete neurologica funziona molto bene ci deve essere anche ricerca semantica e ricerca tramite un agente come domanda ad es. "Sappiamo quanto ci costano le materie prime?" Lui ti trova la fonte dove ne abbiamo parlato quindi anche se non mi ricordo la parola esatta trova il ricordo comunque» |
| 22/11/2026 | STATO riga 116, telefono | «Gli spazi sono da rivedere totalmente inoltre se sto scrivendo e scrollo la chat in Grok bot giustamente si rimpicciolisce la chat. Se tengo premuto un messaggio sparisce lo sfondo e rimane solo il modal. Non so se mi sono spiegato. vorrei migliorare tutti questi dettagli in tutte le parti dell'app» |
| 22/11/2026 | STATO riga 116, tastiera e difetto D | «1 si 2 difetto di koala» |
| 22/11/2026 | STATO riga 117, conversazioni e voce | «anche gli agenti dovrebbero poter usare le emoticon e simulare una conversazione come chatti su whatsapp. È possibile introdurre una chat vocale pseudo realistica come quella su chat gpt e poter selezionare voce, sesso e altri dettagli?» |
| 22/11/2026 | STATO riga 120, sei risposte dell'owner nella chat prodotto | «1. No 2. Non lo bloccherei a meno che sia un agente con dei vincoli tipo legale 3 non ho capito la domanda 4 no 5 tempo e errori 6 si» |
| 22/11/2026 | STATO riga 123, risposta a un messaggio. Estratto. | «dobbiamo assolutamente migliorare il modo di rispondere ai messaggi […] trascinando la nuvoletta del messaggio verso dx fare un rispondi […] se tengo premuto è molto scomodo tende a selezionare il testo vorrei introdurre un menu come questo sii pure critico» |
| 21/11/2026 | STATO riga 198, intervento concluso sul Mac | «Elimina la copia del server che avevamo sul Mac» |
| 21/11/2026 | STATO riga 200, Johnny revisore | «Johnny legga tutta la chat per valutare i comportamenti e trovare gli errori» |
| 20/11/2026 | STATO riga 143, chat con il commercialista | «Per la chat hai il mio ok costruisci» |
| 20/11/2026 | STATO riga 156, condizione per l'uscita del prodotto | «non esiste che il nostro prodotto esca senza computer» |
| 20/11/2026 | STATO riga 163, proposta iniziale per il server di prova | «per partire potremmo prendere solo un cx43 e fare i test» |
| 20/11/2026 | STATO riga 183, correzione su Johnny | «chi te l'ha chiesto?» |
| 20/11/2026 | STATO riga 222, sì limitato ai due punti di quella proposta | «Esatto implementa 1 e 2» |
| 20/11/2026 | STATO riga 272, espressione usata per la vendita dei consumi | «la benzina» |

## Regole annotate il 29/11/2026

Sono la fotografia del 29/11, non il server dell'8/12. L'8/12 la nota del server registra API e worker isolati, modello di prova finto e Johnny spento. Lo stato aggiornato è nella wiki locale (Open Knowledge). La prima colonna indica le righe della pagina di stato del 29/11/2026, prima del taglio: quella copia non esiste più. Le condizioni di una prova valgono per quella prova. Le decisioni di Jack portano il suo nome.

| Fonte STATO | Testo della regola |
|---|---|
| 30 | `koala-copia-owner` è un ramo di copia: non si tocca senza un ordine dell'owner. |
| 30, 31 | Il sito v3 resta online con sole correzioni di guasti, senza migliorie. Il sito v4 è di Koala Coordinator. |
| 31 | Prima di andare online, il sito nuovo richiede la rilettura di un avvocato sul confronto con i concorrenti (pubblicità comparativa) e il ricontrollo dei prezzi. |
| 31 | Le anteprime del sito sono condivise con chiunque abbia il link: lo ha scelto l'owner dalla pagina. |
| 30 | In coda, solo disegno o misura: posta e calendario con bozze e mai invii, livelli di accesso, ricetta delle domande di MeMo per Koala Research. |
| 271 | Il tetto delle prove in attesa è 3. Il 29/11 erano 6, nel conto di Secretary, quindi nessuna funzione nuova. |
| 32 | La persona sceglie cosa portare dalla propria chat privata nella conoscenza condivisa. |
| 32 | Una procedura insegnata al team vale subito per chi usa il team. L'amministratore può correggere o togliere la voce. La storia permette il ritorno indietro. Nessuna coda di approvazione. |
| 32, 136–141 | Distinguere chi può leggere una conoscenza da dove può essere inviato un documento. Sono due permessi diversi. |
| 37, 85, 91 | Situazione annotata il 29/11, non sull'installazione dell'8/12. Le prove si facevano nella copia sul server con dati inventati, separata dal prodotto e dai collegamenti personali. Allora l'owner collegava il proprio modello. |
| 37, 85, 167 | Conti, maggiore capacità, accessi esterni e spese richiedono il sì riferito a quello scopo. |
| 37 | La ricerca continuativa è settimanale. I costi si ricalcolano dai listini prima della prova autorizzata. |
| 42 | L'eccezione per i 24 controlli strutturali riguarda il server di prova e quei difetti già presenti. La regia verifica il candidato finale. |
| 42, 44 | Conservare le protezioni sui comandi che fermano servizi condivisi e il passaggio protetto dei codici di accesso con intervento della persona. |
| 44, 51 | Uno scrittore invisibile per spazio. Gli agenti leggono e segnalano. Le persone autorizzate possono modificare, aggiungere ed eliminare. |
| 44, 45, 51 | Il pubblico della chat limita dove scrivere: conta chi può aprire la chat d'origine, non chi vede l'agente. Il testo esterno senza conferma resta fuori dall'indice. Un turno senza persona in una chat ristretta non scrive nella memoria comune; la scrittura comune chiede conferma, e dopo il no non si scrive niente. |
| 44, 51, 88 | Le modifiche umane hanno precedenza. Conservare storia e ritorno indietro fuori dal testo passato al modello. |
| 44, 45 | Scrittore, pulizia e risposta scritta sono sperimentali. L'interruttore parte spento. Lo scrittore usa il collegamento di chi lo accende. |
| 44 | Pulire la cache di costruzione del server dopo ogni due installazioni: ognuna aggiunge circa 10 GB. Nella pulizia del 24/11 sono rimaste le ultime quattro versioni e nessun volume è stato toccato. |
| 57, 60 | Per installare la risposta automatica valgono le soglie sulle 40 domande cieche nuove: fonte giusta in almeno 21 su 28, «non ne abbiamo parlato» in almeno 10 su 12, tace per errore al massimo 3 su 28, nessuna risposta oltre 90 secondi; se non passa, si installa solo la ricerca unica con l'elenco delle fonti. Per il controllo scritto sono richiesti almeno 11 casi senza risposta su 12 e zero dati del vicino. |
| 63 | Per la prima pulizia dei dati veri si presentano prima i soli conteggi all'owner, e serve il suo permesso: dati dei clienti e cancellazioni non recuperabili sono fermate dell'owner (regole dell'owner). |
| 78 | `koala-misura-agente` è già dentro il fork (controllato con git il 29/11/2026): resta da trovare l'esito del controllo completo dei tipi, che andava fatto prima di unirlo. |
| 81, 272 | Gli abbonamenti sono per la prova. Per l'uscita ai clienti: nessun metodo ad abbonamento in `KOALA_MODEL_PROVIDERS` e una via a pagamento per i modelli, da decidere con Jack. Superata dalla decisione del 02/12/2026, «Modelli con il proprio abbonamento o a consumo, in Koala Team e in Koala Build»: restano tutte e due le possibilità. |
| 81 | Nella copia resta sospeso il collegamento dell'abbonamento Claude in attesa della decisione sul suo uso. |
| 88 | Doppioni e fatti superati escono dalla memoria attiva. La storia resta recuperabile. Sostituisce «la memoria non perde niente». |
| 94 | Il primo pezzo di Officina ha sezione in cima, doppio koala e tasto per creare il tavolo. La riga fissa dentro la chat è stata bocciata. |
| 97 | L'owner vuole essere avvisato in chat a ogni linea guida di Koala toccata, anche se conservata: regola, che cosa cambia per le persone, proposta; se la regola deve cambiare, la scelta è sua. |
| 117, 120, 130 | Per «I dipendenti Koala» si costruisce dopo l'accordo dei fondatori. La voce a consumo richiede una decisione di spesa. |
| 32, 48, 139–141, 232 | Decisione di Jack. Tre livelli, Pubblico, Privato e Riservato, al posto di C0-C3; sconosciuto uguale a Privato; sceglie chi carica. Il livello della chiamata è il massimo fra i dati inviati. Il testo della chat vale Privato. I livelli decidono verso quali fornitori di modelli può andare un dato, non chi lo vede. |
| 32, 44, 144–147, 234–235 | Il commercialista usa il proprio account e i propri modelli nella pratica dedicata. L'agente vede solo la pratica; il titolare vede tutto; la revoca chiude subito l'accesso. Le chat private sono un'altra cosa: una chat è privata finché non la si condivide, e la leggono la persona e, secondo le regole dello spazio, il titolare o il titolare e gli amministratori. |
| 156, 161 | Il prodotto esce con i computer degli agenti. Per i dati veri valgono macchine europee proprie oppure il servizio esterno con accordo firmato, se Jack lo decide. |
| 198 | La copia operativa Mac è stata eliminata. La procedura ordinaria di prova e installazione riguarda il server. |
| 199–200 | Johnny normalmente risponde attraverso un caso. La lettura dell'intera chat è sperimentale, con interruttore, avviso visibile e registro delle letture. |
| 206 | Chi guida Koala confronta le schermate finali con i disegni di Leonardo prima di chiedere all'owner la prova. |
| 207 | REGOLE NUOVE dell'owner (21/11): ogni aggiornamento si annuncia e si spiega a tutti (bacheca più «Tutto il team»); il numero di costruttori segue le risorse del Mac; le app dell'owner si possono chiudere se la memoria è stretta (mai Orca). |
| 209 | Niente passaggi silenziosi a un altro modello. |
| 212–214 | Il 29/11, in prova, Johnny usava i modelli del proprietario dell'agente, cioè il suo collegamento; il permesso di continuare a usarlo era in attesa. L'8/12 Johnny sul server è spento. Lo stato aggiornato è nella wiki locale (Open Knowledge). L'insegnamento ha una traccia. Con contenuti esterni o dati dei clienti serve conferma. Una risposta di Johnny non attiva un richiamo ricorsivo. |
| 233 | Jack, 20/11: «per usare dati veri servono il 100% di risposte giuste e zero errori gravi;» |
| 236 | Jack, 20/11: «ricerca per significato solo in locale;» |
| 237, 272 | Decisione di Jack. Koala fornisce i consumi al cliente con contratto. Prezzo, formula commerciale e spesa restano da definire. |
| 239–241, 208 | Chi guida, 20/11: «ricerca web Parallel di Vercel scartata;» e «esposizione a Fireworks/OpenRouter nulla.» La candidatura di Private Inference alla riga 240 è superata dalla riga 208: «Vercel Private Inference tolto dai candidati per l'inferenza protetta.» |
| 263 | La fase 4 aspetta destinazioni ammesse per livello e decisione sui server europei. |
| 264 | La fase 6 parte solo se la giustifica una misura su casi veri autorizzati. |
