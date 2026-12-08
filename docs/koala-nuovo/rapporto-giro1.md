# Koala Team nuovo · Giro 1

## Per chi decide

Koala Team si è aggiornato con 27 modifiche dell’app di partenza. Git le ha unite senza conflitti. I nuovi collegamenti ai canali di messaggistica restano spenti. La dettatura e la lettura fatte dal telefono o dal browser tornano disponibili. Le richieste ai servizi vocali esterni restano bloccate dal server.

Sul telefono, dalle impostazioni, si aprono Modelli aziendali, Livelli e approvazioni, Progetti, Pratiche, Squadre, Memoria e Aspetto. Una persona vede i modelli concessi e può cambiare il livello dei documenti che gestisce. In una pratica può leggere e rispondere. Chi può gestire gli inviti li prepara, condivide il link o lo revoca. La persona invitata può incollare il link in Pratiche e accettarlo con il suo account verificato.

Tema, orecchie, naso e pelo si salvano per persona. Le stesse scelte vengono lette da web, dal renderer condiviso con il computer e dall’app del telefono. Al primo accesso si parte dal tema di sistema e dagli avatar standard. Le vecchie scelte del browser erano legate al dispositivo e restano fuori dal trasferimento automatico.

Resta da provare il giro su iPhone e Android e con un pacchetto desktop Koala. Restano anche il collaudo con fornitori reali, il passaggio su dati inventati e le funzioni di condivisione avanzata già elencate nel rapporto del pilota. [Rapporto del pilota](./rapporto-finale.md)

## Cosa passa dal server

- Le pagine Expo usano le operazioni delle pagine web. L’API comunica chi può gestire lo spazio, cambiare il livello dei documenti, aprire la chat della pratica, gestire gli inviti e chiedere al modello della pratica. Il server ricontrolla ogni operazione.
- L’invio di file resta limitato alle destinazioni locali predisposte dall’operatore. I pannelli mostrano la richiesta solo per i documenti ammessi e l’approvazione solo se la richiesta è ancora valida. I file Riservati restano esclusi.
- La migrazione di Aspetto è additiva e applica una policy di riga per persona. L’API prende l’identità dalla sessione e per il disegno dell’agente verifica anche l’accesso nello spazio. Tema e disegno vengono scritti separatamente. La rilettura usa il segnale di preferenze già presente per l’account e recupera al ritorno in primo piano.
- I pannelli dello spazio rileggono a salvataggio, segnale e riconnessione. La pratica di uno spazio esterno si rilegge al ritorno in primo piano e quando si riapre la pagina, usando il permesso sulla singola conversazione.

## Verifiche

- Scenario unico e 53 prove mirate prima e dopo i cambi di Giro 1. Il secondo collaudo usa 400 migrazioni su PostgreSQL vuoto. Nel test prodotto il login applicativo senza bypass prova isolamento, inserimento vietato e aggiornamenti concorrenti di Aspetto. La lettura con il token del telefono ritrova le scelte salvate dalla sessione web.
- Sette prove con il sostituto del renderer nativo verificano nomi e comandi di modelli, livelli, progetti, squadre, pratiche, Memoria e Aspetto. Le 590 prove mirate aggiuntive comprendono la voce locale originale, il selettore del tema, la configurazione dei nuovi canali e i cambi a database e strumenti. Vitest usa un solo worker. Il controllo dei tipi del progetto è passato per mobile, API, web, tipi E2E web e testkit.
- Chromium verifica il tema e il disegno dopo il ricaricamento e ripete Guida, Novità, Memoria, Officina e la pratica con risposta citata. Le immagini con prefisso `giro1-finale-` negli artefatti `separazione-modifiche/schermate/` mostrano il web a 390 × 844 in chiaro e scuro e la finestra a 1280 × 900 in chiaro.
- Il giro usa dati inventati, senza dispositivi, simulatori, emulatori o fornitori reali. PostgreSQL e i server di prova sono stati fermati. Il ramo e i commit sono locali.

## File originali e agganci

Sono **67 file dell’originale** a partire da `325c723efb`. **59** sono agganci al comportamento, **8** collegano dipendenze o prove. Il ripristino della voce restituisce dieci file all’originale. I sei file originali aggiunti agli agganci coprono un blocco della messaggistica, la navigazione Expo e la sincronizzazione di Aspetto. [Agganci](./agganci.md) · [Misura](./misura.md#seconda-unione-reale) · [Rilettura di permessi, database e uscite](./rilettura-giro1.md)
