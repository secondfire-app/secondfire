# Inventario dell’originale e del pilota Koala

Confronto fra Rakazo `b0c8b84ae5` e Koala, strada A. Il codice è quello del worktree di prova. Per la configurazione di riferimento valgono il [preset](../../apps/koala-pilot/deployment.sh), le [reti Compose](../../apps/koala-pilot/docker-compose.pilot.yml) e le scelte documentate in [Passaggio](./passaggio.md). L’installazione locale ha usato Docker Compose, PostgreSQL partito vuoto e Chromium. In API e worker DNS esterno, IPv4 e IPv6 erano bloccati, con database e modello finto raggiungibili. I controlli API hanno riportato analitica, affiliazione e messaggistica spente, nessuna integrazione e nessun provider di agenti ospitati, fatturazione o posta.

## Funzioni presenti

| Dove | Rakazo | Pilota Koala |
| --- | --- | --- |
| Accesso e profilo | Password, sessioni, profilo, lingua, tema, esportazione | Accesso con account predisposto. Il titolo e il tema iniziale sono Koala. **Aspetto** aggiunge la scelta del disegno. |
| **Organizzazione**, **Spazi**, persone | Aziende, spazi, ruoli, inviti, isolamento, preferenze per spazio | Conservati. Le concessioni di modello, i livelli e le pratiche aggiungono regole proprie. Un invito di spazio dà accesso allo spazio intero. Un invito di pratica ha un ambito più stretto. |
| **Bot**, chat, gruppi | Creazione, messaggi, citazioni, file, gruppi e chat private per membro | Conservati i percorsi originali. Modello e livelli decidono se un turno può partire. Johnny può seguire o prendere in carico i messaggi quando l’operatore lo configura. |
| **Routine** | Creazione manuale, orari, avvio manuale, cronologia | I turni di testo usano il modello concesso. Gli eventi esterni richiedono i collegamenti della tabella sotto. |
| File, **Pagine**, note, memoria del bot | Allegati, pagine e artefatti già prodotti, visibilità dello spazio. L’originale aggiunge memoria, note, chat e routine private per membro | Allegati e lettura conservati. La generazione che usa il computer o uno strumento richiede la configurazione descritta sotto. **Memoria** Koala cerca fonti ammesse nello spazio. |
| **Approvazioni**, **Cassaforte**, **Utilizzo** | Regole, dati di accesso salvati, resoconti d’uso | Le impostazioni restano. Lo strumento che userebbe una credenziale deve essere disponibile e autorizzato. **Livelli e approvazioni** aggiunge i controlli Koala. |
| Pagine Koala | — | **Modelli aziendali**, **Livelli e approvazioni**, **Progetti**, **Pratiche**, **Squadre**, **Memoria**, **Aspetto**, **Guida**, **Novità**, **Officina** quando Johnny è attivo. |

## Funzioni accese e spente dalla configurazione

Il riferimento è il preset locale con reti isolate e modello finto. Le impostazioni e i dati coinvolti per ciascuna funzione sono in [Passaggio](./passaggio.md#accendere-le-funzioni-delloriginale).

| Funzione Rakazo | Stato nel preset |
| --- | --- |
| Modelli aziendali | **Accesa** per i modelli configurati e concessi alla persona e all’agente. |
| Modelli personali, cataloghi live, OAuth, chiavi e riserve su fornitori esterni | **Spenta dalla configurazione.** L’installazione ammette il fornitore locale e spegne il catalogo live. Il titolare può disattivare abbonamenti e chiavi personali per l’azienda. |
| Computer di spazio, di bot e privato del membro | **Spenta dalla configurazione.** `SANDBOX_PROVIDER=none`. |
| Agenti di codice ospitati | **Spenta dalla configurazione.** Nessun provider e nessun collegamento esterno configurato. |
| Messaggistica e giudice delle chat di gruppo | **Spenta dalla configurazione.** `MESSAGING_ENABLED=false` e nessun trasporto configurato. Le chat e i gruppi interni sono accesi. |
| Posta, reset, notifiche via email, indirizzo email bot e routine attivate da posta | **Spenta dalla configurazione.** Nessun relay o dominio in ingresso. I link d’invito restano copiabili. |
| Route email di marketing | **Spenta dalla configurazione.** `MARKETING_EMAIL_ROUTES_ENABLED=false`. |
| App, connettori, plugin, MCP uscente, ricerca Web e routine che sorvegliano fonti | **Spenta dalla configurazione.** Nessun collegamento e reti di API e worker senza uscita. Le routine pianificate e manuali sono accese. |
| Accesso bot, API pubblica e MCP in ingresso, OAuth MCP | **Spenta dalla configurazione.** `BOT_ACCESS_ENABLED=false`. |
| Memoria esterna | **Spenta nel preset.** Si abilita collegando il fornitore scelto e consentendo l’uscita verso quel servizio. I fili con allegati Riservati sono esclusi dalla conservazione e dal richiamo automatici. La memoria Koala è accesa. |
| Sintesi e trascrizione dai fornitori, riassunto vocale, telefonate | **Spenti nel preset.** Nessun fornitore vocale o di telefonia e soglia del riassunto assente. Sul telefono si usano di serie la lettura e la dettatura del dispositivo. Il preset accende il microfono del browser e la cornetta con `PHONE_CALLS_ENABLED=true`. Senza una voce pronta la cornetta apre **Voce** e **Leggi ad alta voce** usa una voce disponibile nel browser nella lingua dell’app. Nei fili con allegati Riservati, o di classificazione ignota, il microfono del compositore e delle chiamate al bot usa solo il riconoscimento del dispositivo su web, desktop e mobile. Se manca il supporto per la lingua, non registra. In quei fili la lettura del browser usa solo voci locali. Una build senza pilota segue i percorsi originali. Una build Koala collegata a un server senza pilota tratta il livello dei fili come ignoto. Con il pilota, il server verifica il filo per sintesi, riassunto, trascrizione, note vocali in ingresso e apertura della voce nelle telefonate. Rifiuta i fili con allegati Riservati e usa una frase propria per l’anteprima. Con il pilota acceso rifiuta anche le richieste vocali di Exact e Apple Watch che arrivano senza filo, anche quando il filo è senza allegati Riservati. Exact è alpha e la sua dettatura di sistema segue il riconoscitore originale. |
| Riunioni, calendario remoto, domande sul verbale, immagini, video e avatar con modello | **Spenta dalla configurazione.** Nessun trasporto di riunione o modello media configurato. Con il pilota acceso le domande sui verbali condivisi diventati Riservati vengono bloccate prima del modello. I disegni di Aspetto sono accesi. |
| Pagamenti, credito, riconciliazione, affiliazione e analitica | **Spenta dalla configurazione.** Servizi e accessi assenti. |
| SSO, SCIM, passkey su client nativi e push | **Spenta dalla configurazione.** Password di prova e nessun servizio esterno. I requisiti del pacchetto iOS sono in [Telefoni](./telefoni.md). |
| Stack desktop **Questo computer**, ingress, backup continuo e aggiornamenti | **Spenta dalla configurazione.** Il pacchetto dimostrativo usa il server collegato. Lo stack locale richiede un bundle e immagini configurati. |
| **Labs**, **Bacheca**, **Messaggi brevi**, **Connetti app** | **Accesa** per navigazione, bacheca, preferenza e catalogo delle integrazioni. I collegamenti richiedono la configurazione indicata sopra. |

Le regole Koala sui livelli, sulle concessioni e sugli accessi si applicano anche ai percorsi originali. I pacchetti di prova per telefono hanno le limitazioni di firma e distribuzione spiegate in [Telefoni](./telefoni.md).
