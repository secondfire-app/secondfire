# Koala Team nuovo · Giro 4

## Per chi decide

Quando le iscrizioni sono chiuse, chi apre Koala Team per la prima volta trova l’accesso. Chi ha già un account può entrare con le proprie credenziali.

La configurazione del candidato chiude le uscite verso Internet dell’API e del processo che esegue i lavori. Entrambi possono raggiungere il database e il modello di prova. Il sito continua a essere raggiungibile attraverso Caddy. Il bot Server trova nella [procedura di passaggio](./passaggio.md#chiusura-delle-uscite-sul-progetto-già-installato) come applicare la modifica e come tornare indietro.

L’owner può usare il proprio Apple ID gratuito per installare l’app sull’iPhone via cavo. La firma va rinnovata ogni sette giorni. Sul Mac mancano CocoaPods per iPhone e alcuni componenti di compilazione per Android. La [guida per i telefoni](./telefoni.md) indica cosa preparare e come collegare le app al server di prova. L’installazione fisica resta da fare. Questo giro non ha prodotto un APK.

## Modifiche

- L’API comunica lo stato delle iscrizioni attraverso le opzioni di accesso già usate dai client. Web e desktop usano il reindirizzamento esistente. L’app mobile mostra direttamente il modulo di accesso e omette il comando per iscriversi.
- Il preset Compose isola i bridge `app`, `control` e `data`. Solo Caddy sta anche sulla rete pubblica `edge`. Il modello locale risponde su `127.0.0.1` nel contenitore che lo usa. L’eventuale collegamento al Gateway avrà un collaudo dedicato prima dell’attivazione.
- Le istruzioni per la firma personale iOS generano un solo target, con email e password. Notifiche push, passkey ed estensioni restano fuori da quella build di prova.

## Verifiche sul Mac

- Immagine candidata costruita dal Dockerfile Koala in Colima. Avviati PostgreSQL 18, migrazioni, web, Caddy, API e worker. Applicate 401 migrazioni su database vuoto. Il login applicativo aveva `rolsuper=false` e `rolbypassrls=false`.
- In API e worker, il DNS interno ha risolto PostgreSQL e le porte di database e modello locale hanno risposto. La risoluzione di `example.com` ha restituito `ESERVFAIL`. Le connessioni dirette a indirizzi di prova IPv4 e IPv6 hanno restituito `ENETUNREACH`.
- Ripetuto lo scenario Studio Acero con ruoli, concessione del modello, pratica condivisa con un esterno, memoria, documento Riservato respinto e chiamata a Cedro consentita. I completamenti sono rimasti nei modelli finti in ascolto su loopback.
- Chromium ha aperto la prima pagina anonima in italiano, in chiaro e scuro. Togliendo `registrationOpen` dalla risposta, si vede «Crea il tuo account», come prima della correzione. Con la risposta reale si vede il modulo «Accedi a Rakazo» già presente. La richiesta diretta di iscrizione riceve `REGISTRATION_CLOSED`. Log e schermate sono negli artefatti `separazione-modifiche/2026-12-08-giro4`.
- Passate 85 prove mirate con un worker Vitest e il controllo tipi di API e mobile. Verificata la generazione del progetto iOS senza installare librerie native. Il progetto ha un solo target, un file di permessi di firma vuoto e l’indirizzo di prova per la compilazione. Firma, compilazione iOS completa e installazione sui telefoni restano da verificare.

La prova ha usato dati inventati e un proxy HTTP locale. HTTPS pubblico e Gateway restano da collaudare nella loro configurazione di destinazione. Rimossi contenitori, volumi, reti, immagini, cache di build e VM del giro. I commit sono locali e il server non è stato modificato.
