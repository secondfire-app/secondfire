# Koala Team nuovo · Permessi

## Per chi decide

Nello Studio Acero, Nora gestisce i modelli dello spazio anche se nell’azienda è una semplice iscritta. Lia, amministratrice dell’azienda e membro dello spazio, può collegare Cedro. Ugo, titolare dell’azienda ma solo membro dello spazio, non può farlo. Ivo è ospite. Apre Sportello, ma la chat aziendale, i messaggi, i documenti e i tentativi di lavoro di Ufficio restano fuori dal suo accesso. Sia l’app sia il database hanno rifiutato il passaggio diretto da ospite ad amministratore.

| Prova con dati inventati                                               | Esito                                                                                                                                                                                                                        |
| ---------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Ada allega un volantino pubblico e un bilancio riservato.              | La chiamata a Cedro prende il livello Riservato. La regola di Lia la blocca prima che il modello riceva dati. Un documento senza scelta risulta Privato.                                                                     |
| Ada può leggere il bilancio e tenta di inviarlo.                       | L’invio è rifiutato. Anche un volantino pubblico resta bloccato se l’indirizzo è fuori dall’elenco approvato.                                                                                                                |
| Ada chiede di mandare il volantino al ricevitore finto.                | I dati restano fermi fino al sì. La scheda restituita dall’API offre «Solo questa volta», «Sempre per questa destinazione» e «Sempre per questo tipo di azione». Per gli appunti privati è disponibile solo la prima scelta. |
| Un lavoro pianificato tenta di leggere una fonte prima del turno.      | Il monitoraggio viene fermato. Il ricevitore non vede richieste e il modello non parte. Un altro lavoro pianificato riceve il rifiuto dello strumento prima dell’esecuzione.                                                 |
| Ada crea una chiave di lettura per Cedro e una di lavoro con scadenza. | La prima legge solo Cedro e non avvia lavori. La seconda può avviarli per Cedro. Il titolare trova l’avviso e gli usi sono nel Registro. Revoca e scadenza bloccano l’uso successivo.                                        |

Il giro porta il totale a **18 file dell’originale**, con **12 agganci nel codice** e 6 file di dipendenze o prova. Le tre unioni di novembre passano da **2, 4 e 8** a **4, 6 e 9 file in conflitto**. Nessun catalogo cambia. [Registro degli agganci](./agganci.md) · [Misura storica](./misura.md)

La prova gira in locale con dati inventati e un modello finto. Le regole, le schede e le chiavi si usano via API. Restano da collegare le schermate web, desktop e mobile e da estendere il collaudo alle pratiche complete. Il pilota continua a bloccare gli strumenti dell’agente e i monitoraggi con fonti. Installazioni approvate, computer assegnati e invii dagli strumenti con destinatari reali richiedono ancora lavoro. L’avviso chiavi è nel Registro e nell’elenco del titolare, con un segnale di aggiornamento. La prova non include un avviso via posta o una notifica sul telefono.

## Dettagli tecnici

- Base `1fda55a92`, pilota precedente `ad23f6ed1`, riferimento letto `f28c3ee2b`. Il gruppo usa tre migrazioni additive in `packages/koala-pilot/migrations`. Lo schema da zero ha applicato **389 migrazioni**. Il test esegue le richieste API e le query di barriera come membro di `rakazo_app`, senza `SUPERUSER` o `BYPASSRLS`. Il login amministrativo serve a creare il database e applicare le migrazioni.
- Le politiche restrittive affiancano quelle dell’originale su agenti, chat, messaggi, allegati, lavori, eventi e tentativi. L’ospite può entrare negli spazi a cui è iscritto, escluso lo spazio aziendale predefinito anche quando esiste una riga di iscrizione. Il rifiuto delle promozioni dirette vale anche nel database. I processi conservano il contesto di sistema esplicito già protetto dall’originale.
- Le concessioni nominative sono verificate per persona, agente e modello a ogni chiamata. Il titolare è riconosciuto dal ruolo nello spazio, anche composto. L’amministratore aziendale deve essere iscritto allo spazio. I collegamenti originali sono respinti prima delle sonde, del salvataggio credenziali o OAuth, della ripresa OAuth e del collegamento del modello del server. Il collaudo esercita le route di collegamento, due sonde, l’inizio OAuth e l’aggiornamento del modello del server. Il salvataggio OAuth ha una guardia propria dopo la quale passa anche dallo stesso controllo di persistenza.
- La classificazione parte da Privato per il testo. Include i documenti nei messaggi selezionati per il turno e gli artefatti creati nel lavoro. Controlla il livello prima del turno e al trasporto, registra il livello e l’esito e rifiuta i reindirizzamenti. I tre livelli possono essere bloccati per il modello locale dello spazio. Voci del Gateway per servizi reali, giurisdizione, tracciamento completo di fonti derivate e rete del computer restano fuori dalla prova.
- Per gli invii espliciti l’API accetta solo URL di ricezione locali dichiarati in `KOALA_PILOT_DELIVERY_URLS`. Ricontrolla destinazione, livello e documento prima di inviare. Le regole permanenti valgono solo per documenti pubblici e sono personali. Il richiedente usa lo stesso `requestId` per ritentare la richiesta. L’approvazione prende la richiesta una volta sola. Dopo un esito ambiguo la ricevuta resta incerta e il pilota non ripete l’uscita.
- Le chiavi conservano solo l’impronta, chiedono la conferma d’identità e sono legate a spazio, persona, agente, permesso e scadenza facoltativa. Il titolare abilita la creazione per i membri. La chiave viene rilasciata una volta. L’avvio usa il percorso ordinario della chat e ogni uso riconosciuto registra anche i rifiuti. Le chiavi generiche, MCP e l’API pubblica dell’originale sono disattivate quando il pilota è acceso. Il nuovo accesso per programmi usa HTTP con chiavi Bearer.

## Riproduzione

Preparare PostgreSQL 16 da zero con la procedura del pilota in `rapporto-prova.md`. Il test configura da sé il modello, il ricevitore locale e gli account. Usare Node 24 e un terminale senza credenziali di altri ambienti.

```sh
KOALA_PILOT_VERIFY=1 VERIFY_DATABASE=1 corepack pnpm exec vitest run \
  packages/koala-pilot/src packages/testkit/src/product/koala-pilot.postgres.test.ts
```

- **6 prove mirate superate**, tra cui l’integrazione sul login applicativo. **310 controlli di progetto superati**. Typecheck di API, adattatori e testkit riuscito. Lint senza errori, con 45 avvisi e 39 informazioni.
- Una sola serie completa con `corepack pnpm test --maxWorkers=4`. Vitest ha contato **35.777 prove superate, 2.037 saltate e 1 fallita**. Nella prova del proxy locale il modello ha risposto, ma il proxy di prova non ha visto il traffico. Isolando il file e togliendo `no_proxy` e `NO_PROXY` ereditate, sono passate tutte le 14 prove di trasporto. La serie integrale conserva l’esito originale.
