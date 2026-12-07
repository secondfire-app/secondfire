# Agganci all’originale

62 file dell’originale, di cui 53 per il comportamento e nove per dipendenze o prove. La correzione aggiunge 25 file al registro precedente e ripristina `run-model-turn.ts`. L’avviso Expo legge lo stato di Johnny direttamente. Le concessioni, il Gateway e l’avvio di Johnny vivono nel pacchetto del pilota.

| File | Righe | Perché | Se cambia nell’originale |
| --- | --- | --- | --- |
| `apps/api/package.json` | 29 | Dipendenza dai permessi Koala. | Rifare il collegamento se cambia il packaging API. |
| `apps/api/src/app.ts` | 88, 111, 256, 470, 775–776, 811, 870–871 | Registra Memoria e Officina. Monta le route Koala con sessione e motore con permessi. Spegne API pubblica e MCP generici nel pilota. | Riprovare la voce di menu, i punti d’ingresso e il motore delle risposte. |
| `apps/api/src/auth/request-session.ts` | 3, 76–82, 101–128 | Collega permessi, chiavi per programmi e regia alla sessione. Passa a Johnny il risveglio dei turni già usato dall’API. | Riprovare sessione ordinaria, regia, ospiti e avvio dei programmi. |
| `apps/api/src/bot-access/api-key-routes.ts` | 7, 88–89 | Ferma la creazione delle chiavi generiche quando l’installazione offre quelle per agente. | Verificare anche le nuove vie per creare o usare una chiave. |
| `apps/api/src/bots/agent-import.ts` | 64, 381 | Ferma l’importazione di testo che contiene una chiave prima di creare l’agente. Il nuovo aggancio serve perché l’originale consente di selezionare un testo segnalato. | Riprovare la selezione esplicita di ogni tipo di contenuto importato. |
| `apps/api/src/calls/voice.ts` | 47–51, 112, 133, 267, 274, 356, 470, 660 | Blocca voce personale, sintesi, dettatura e vocali in ingresso prima della risoluzione delle credenziali. | Riprovare richieste HTTP, vocali in ingresso e connessioni già salvate. |
| `apps/api/src/meetings/meeting-answers.ts` | 8, 44 | Rifiuta le richieste al modello del verbale prima della risoluzione del modello. | Riprovare le richieste su riunioni già salvate. |
| `apps/api/src/models/deployment-model-settings.ts` | 19, 172 | Rifiuta il collegamento del modello del server prima di leggere o sondare le credenziali. | Conservare il controllo prima di qualsiasi contatto con il fornitore. |
| `apps/api/src/models/model-credentials.ts` | 64, 152, 484 | Rifiuta la verifica e il salvataggio dei collegamenti originali, compreso l’import di una credenziale. | Verificare le nuove strade sia prima di sondare sia prima di salvare. |
| `apps/api/src/phone-calls/phone-call-routes.ts` | 4, 11 | Restituisce il rifiuto esplicito per le operazioni telefoniche. | Verificare il rifiuto anche con telefonia configurata. |
| `apps/api/src/routes/account.ts` | 62, 573, 690, 745 | Sospende catalogo della voce, scelta personale e notifiche delle chiamate. | Riprovare impostazioni e sottoscrizioni con una connessione salvata. |
| `apps/api/src/routes/bot-avatars.ts` | 2, 22–24, 29–30 | Rifiuta la creazione dell’agente per generare avatar. | Verificare la disponibilità e l’avvio dal client. |
| `apps/api/src/routes/bots.ts` | 465–466 | Passa l’identificativo dell’agente al validatore comune del modello. | Riprovare salvataggio del modello e dello sforzo. |
| `apps/api/src/routes/context.ts` | 67–68, 182–184, 403, 483, 531, 666 | Serve il catalogo locale con le concessioni e impedisce sonde dai cataloghi di ruolo e dalle impostazioni. Rifiuta le operazioni di chiamata tra bot e persona. | Riprovare cataloghi, impostazioni legacy, immagini e chiamate. |
| `apps/api/src/routes/models.ts` | 55–56, 126, 272, 352, 420, 434, 498, 528 | Rifiuta sonde, OAuth personali, modello predefinito originale e scelta delle connessioni media. | Riprovare sonde e salvataggi prima del contatto con un fornitore. |
| `apps/api/src/routes/shared.ts` | 27, 62, 73 | Tiene disponibile il selettore nei compositori e disattiva la voce nel profilo. | Riprovare il profilo e il compositore sui tre client. |
| `apps/api/src/threads/thread-image-admission.ts` | 24, 27, 64–78 | Controlla la capacità del modello concesso prima della conferma delle immagini, senza sonde ai fornitori originali. | Riprovare immagini con un modello visivo concesso e con un modello precedente. |
| `apps/api/src/threads/thread-send.ts` | 5–10, 12–18, 48, 50–58, 65–69, 72, 81–82, 100, 105–111, 118–119 | Salva i casi Johnny con l’invio e rifiuta i messaggi con il nonce della chiamata vocale. | Riprovare invii con file, citazioni, ripetizioni e nonce di chiamata. |
| `apps/api/src/threads/thread-target.ts` | 203, 217–230, 272–275, 563, 688–715, 775, 1034, 1261 | Riusa il salvataggio normale di file e citazioni per gli invii a Johnny senza turno. Conserva la stessa ricevuta al reinvio. | Riprovare il compositore diretto e di gruppo, la cronologia e il nonce. |
| `apps/mobile/app/bot-settings.tsx` | 107, 299–306 | Controlla la disponibilità della voce prima dell’anteprima del sistema. | Riprovare la scelta e l’anteprima della voce su Expo. |
| `apps/mobile/components/thread/thread-screen.tsx` | 27–28, 384–408, 702–710 | Legge `reviewEnabled` da `johnny/status` nelle chat Expo e aggiorna l’avviso italiano al segnale Johnny. | Riprovare cambio spazio, riconnessione e accensione della revisione. |
| `apps/mobile/ios-intents/RakazoIntents.swift` | 217–222 | Legge lo stato della voce prima di aprire il microfono per la scorciatoia iOS. | Riprovare il pulsante Azione con il pilota acceso e spento. |
| `apps/mobile/lib/calls/incoming-calls.ts` | 292–295, 297 | Controlla lo stato prima di rispondere, anche quando si usa il riconoscimento del dispositivo. | Riprovare su una chiamata già in arrivo. |
| `apps/mobile/lib/calls/voice-call-entry.test.ts` | 20, 31–41, 146 | Verifica che il rifiuto arrivi prima dell’uso del riconoscitore. | Conservare la prova senza servizi esterni. |
| `apps/mobile/lib/calls/voice-call-entry.ts` | 2, 26–27 | Verifica lo stato prima di attivare dettatura o voce del sistema. | Riprovare il rifiuto prima del permesso al microfono. |
| `apps/mobile/lib/thread/thread-voice.test.tsx` | 34, 44–45, 153, 174–179 | Adatta la prova della chiamata alla lettura dello stato. | Riprovare cambio di spazio e visualizzazione del rifiuto. |
| `apps/mobile/lib/voice/voice.test.ts` | 1291–1293, 1348–1350, 1474–1476, 1479, 1487–1489, 1500–1502, 1534–1536 | Verifica che la voce locale legga lo stato senza caricare il testo al server. | Riprovare riproduzione, pausa e code. |
| `apps/mobile/lib/voice/voice.ts` | 33–37, 344–346, 502, 521–525, 575–579 | Verifica lo stato prima di inviare testo alla voce del dispositivo. | Riprovare voce locale, coda delle risposte e interruzioni. |
| `apps/web/package.json` | 15 | Importa il pacchetto della Guida. | Rifare il collegamento se cambia il packaging web. |
| `apps/web/src/lib/calls/dictation.ts` | 16, 176–179, 258–267, 744–746 | Web ed Electron leggono lo stato prima di usare il riconoscitore del browser o del sistema. | Riprovare rifiuto e cambio di spazio prima dell’apertura del microfono. |
| `apps/web/src/lib/query/space-changes.ts` | 8 | Lascia che Johnny gestisca la sua rilettura sul segnale dedicato. | Riprovare il rientro e la riconnessione. |
| `apps/web/src/pages/NavLinkPage.tsx` | 11–12, 15, 18–27, 62–64 per Memoria. 13, 16, 34, 40, 44, 58–61 per Johnny | Carica le pagine nello spazio selezionato e usa i rispettivi segnali. | Riprovare accesso, cambio spazio, rientro e origine in Electron. |
| `apps/web/src/pages/Shell.tsx` | 732, 785 | Passa i collegamenti al menu e lo spazio attivo al compositore. | Conservare i collegamenti del bootstrap fino al menu. |
| `apps/web/src/pages/shell/composer/chat-composer-area.tsx` | 14, 22, 69, 90–105, 160 | Mostra stato, seguito e conferme di Johnny vicino al compositore. | Riprovare cambio chat, gruppo e invio sullo spazio selezionato. |
| `apps/web/src/pages/shell/composer/use-composer-actions.ts` | 642 | Aggiorna il turno del compositore solo quando l’invio ha avviato un turno. | Riprovare l’invio silenzioso e la riconciliazione dei messaggi. |
| `apps/web/src/pages/shell/sidebar/shell-sidebar.tsx` | 6, 311–319, 464–466 | Mostra Officina in cima alla barra quando attiva. Mantiene Memoria nel menu di Electron. | Riprovare il menu su web ed Electron. |
| `apps/web/src/styles.css` | 5 | Include i componenti della pagina nella scansione Tailwind. | Riprovare il pacchetto web e i due temi. |
| `apps/web/vite.config.ts` | 9, 60–68 | Serve la Guida come pagina separata in dev e preview. | Verificare ordine del middleware, URL e ripiego della SPA. |
| `packages/adapters/package.json` | 57 | Dipendenza dai controlli Koala. | Rifare il collegamento se cambia il packaging dell’esecutore. |
| `packages/adapters/src/cloud-agents/cloud-agent-factory.ts` | 3, 54 | Disattiva i collegamenti di installazione ad agenti remoti. | Riprovare la condizione con un collegamento dichiarato. |
| `packages/adapters/src/media/media-generation-factory.ts` | 2, 13 | Disattiva il fornitore di generazione immagini e video dell’installazione. | Riprovare con un fornitore di prova configurato. |
| `packages/adapters/src/media/media-sources.ts` | 11, 87, 166, 180 | Esclude connessioni personali, fornitore ospitato e ripresa dei video. | Riprovare con richieste nuove e lavori media già salvati. |
| `packages/adapters/src/meetings/meeting-provider.ts` | 2, 9 | Sospende i trasporti di riunioni e calendario per API e worker. | Riprovare con una configurazione di riunione valida. |
| `packages/adapters/src/memory/memory-provider-factory.ts` | 7, 49, 119–120, 131, 139, 228 | Nasconde l’offerta esterna e ferma il collegamento e la risoluzione di quelli salvati. | Stendere lo stesso controllo a nuove vie di collegamento prima di contattare il fornitore. |
| `packages/adapters/src/messaging/team-chat/team-chat-judge.ts` | 6, 130 | Restringe l’intervento automatico nelle chat esterne senza inviare il contesto al giudice. | Riprovare con regole attive e collegamento già salvato. |
| `packages/adapters/src/models/model-selection.ts` | 20, 822, 838–841 | Valida concessione e sforzo prima delle verifiche originali sui collegamenti. | Riprovare modifica e cancellazione di una scelta precedente. |
| `packages/adapters/src/phone-calls/telephony-provider.ts` | 2, 18 | Sospende il servizio telefonico per API e worker prima dell’uso del trasporto. | Riprovare avvio, recupero e callback con telefonia configurata. |
| `packages/adapters/src/runs/assembly/run-assembly-capabilities.ts` | 16, 126–137, 158, 188, 202, 211–212 | Sceglie il modello locale concesso e impedisce l’avvio con una riserva personale. | Riprovare chat, turni pianificati e passaggio alla riserva. |
| `packages/adapters/src/runs/assembly/run-assembly-records.ts` | 13, 103–105, 279–281, 359 | Esclude ripresa del modello del computer e letture delle connessioni precedenti dal turno pilota. | Riprovare la ripresa di un turno creato prima di attivare il pilota. |
| `packages/adapters/src/runs/assembly/run-model-fallbacks.ts` | 1, 4, 43–50 | Inserisce la riserva ammessa nell’elenco che il turno usa per il cambio di modello. | Riprovare il cambio di modello e la revoca della concessione. |
| `packages/adapters/src/runs/assembly/run-routines.ts` | 25, 202–208 | Ferma nel pilota i lavori che sondano fonti prima del turno. | Verificare che i nuovi tipi di monitoraggio passino dal controllo. |
| `packages/adapters/src/runs/assembly/run-runtime.ts` | 32–33, 258–263, 328–330, 407, 484–491 | Collega il runtime con permessi, disattiva agenti remoti MCP e salta il recupero dei consumi presso fornitori originali. | Riprovare servizi API e worker e recupero dei lavori salvati. |
| `packages/adapters/src/runs/tools/run-tools.ts` | 3, 246–247 | Rifiuta gli strumenti prima di prepararli o invocarli. | Verificare rifiuto e audit sia in chat sia dalla coda. |
| `packages/adapters/src/runs/turn/run-model.ts` | 15, 737 | Rifiuta le chiamate di sistema che usano il risolutore del modello personale o dell’installazione. | Riprovare riepiloghi e revisioni che precedono un turno. |
| `packages/adapters/src/runtime/pi/models/pi-local-provider.ts` | 5, 111–114, 118–121 | Verifica concessione e destinazione prima di ogni chiamata locale. | Riprovare trasporto, reindirizzamenti e chiamate senza contesto. |
| `packages/contracts/src/models/voice.ts` | 77 | Trasmette ai client il motivo del blocco vocale. | Verificare la lettura del campo facoltativo sui client. |
| `packages/contracts/src/spaces/space.ts` | 156 | Aggiunge il segnale di cambio stato di Johnny sul flusso delle notifiche. | Verificare il segnale sui client aggiornati e precedenti. |
| `packages/contracts/src/threads/thread-send.ts` | 111–126 | Ammette la ricevuta dell’invio destinato a una persona, priva di turno. | Riprovare il compositore con un modello, senza modello e sulle ripetizioni. |
| `packages/db/src/database/row-security.ts` | 156 | Dà alle righe dei tentativi il contesto applicativo richiesto dalla barriera Koala. | Riprovare query da lavoro attivo, da recupero e da una sessione ospite. |
| `packages/testkit/package.json` | 31 | Collega il pacchetto Koala alla prova di integrazione. | Aggiornare la dipendenza se si sposta il testkit. |
| `pnpm-lock.yaml` | 275–277, 433–437, 713–715, 1118–1120, 1531–1556, 1687–1689 | Registra i collegamenti locali e le dipendenze già presenti, compreso il server HTTP del Gateway. | Ricalcolare le voci workspace se cambia il lockfile. |
| `vitest.processes.json` | 26–27 | Isola le prove che avviano API, modello finto e ponte della regia. | Spostare la voce se cambia la struttura delle prove. |

Le prove nel testkit avviano l’API originale, l’emulatore e, per Johnny, un ponte locale. Le migrazioni usano il confezionamento già supportato da `RAKAZO_DB_PACKAGE_DIR`. Il codice del pilota vive in `packages/koala-pilot` e `apps/koala-pilot`.

Proposte per l’originale: montaggio di route autenticate per installazione, origine dichiarata per pagine locali e verifica dei permessi prima di un modello, di un attrezzo o di un monitoraggio. Nessuna proposta è stata inviata.
