# Koala Team · Strada A

## Per chi decide

Le funzioni di Rakazo sono disponibili nel codice. L’installazione di prova tiene spenti i collegamenti esterni e i servizi a pagamento. Quando si sceglie un fornitore, l’operatore può configurarlo senza rimuovere un blocco dal codice. Le impostazioni e i dati coinvolti sono in [Passaggio](./passaggio.md#accendere-le-funzioni-delloriginale).

Chi lavora in azienda può usare il proprio abbonamento o la propria chiave quando l’installazione ammette il fornitore. Il titolare può spegnere **Abbonamenti e chiavi personali** per tutta l’azienda da **Modelli aziendali**. L’interruttore parte acceso. Le concessioni aziendali continuano a valere per la persona e per l’agente.

Un documento Riservato resta nell’azienda. Con il pilota acceso, il server richiede il filo per sintesi, riassunto vocale e trascrizione di chat. Se contiene un allegato Riservato, blocca le richieste anche con un abbonamento personale o un fornitore aziendale concesso. Il controllo vale anche per le note vocali in ingresso e all’apertura della voce nelle telefonate. L’anteprima nelle impostazioni usa una frase del server. Il server verifica il filo indicato nella richiesta. Chi può leggere il documento può copiarne il testo in un altro filo, o inviare il testo copiato usando l’identificativo di un proprio filo senza allegati Riservati. I controlli sui modelli, gli strumenti e le letture dei file si applicano anche ai collegamenti personali. Un ospite resta nello spazio che gli è stato assegnato. La commercialista vede la pratica a cui è stata invitata e le sole fonti condivise in quella pratica.

## Modifiche

- Ripristinati i percorsi originali per cataloghi, collegamenti modello, computer, agenti ospitati, strumenti e monitoraggio, memoria esterna, voce, riunioni, media, messaggistica e credito.
- Gli interruttori di installazione governano anche messaggistica, route email di marketing e accesso bot. Il preset mantiene reti isolate, servizi senza credenziali esterne e computer spenti. L’inventario riporta lo stato di ciascuna funzione. [Inventario](./inventario-originale.md)
- Il controllo dei documenti precede la chiamata al modello e l’esecuzione dello strumento e il passaggio alla memoria esterna. Le letture dei file per i turni e la messaggistica usano un controllo comune. L’interruttore aziendale usa il ruolo del titolare e vale anche in un secondo spazio della stessa azienda.
- La Guida include Labs e Connetti app. I tre collegamenti al download, alla documentazione e alla configurazione del computer portano alla Guida di Koala. La conferma della chat privata ha testo italiano.

## Misura

Base Rakazo `b0c8b84ae5`. La prima correzione portava il conteggio da **78 a 75 file** e da **70 a 60 agganci**. La correzione vocale aveva portato il conteggio a **115 file** e **93 agganci**. Dopo la pulizia risultano **102 file**, di cui **84** con agganci al comportamento o alla build e **18** per dipendenze, configurazione o prove. Nessun file dell’originale è stato eliminato. [Elenco degli agganci](./agganci.md)

## Verifica

- 174 prove mirate superate con un worker. Coprono concessioni, interruttore aziendale, isolamento di ospite e commercialista, rifiuto del Riservato per un modello personale, MCP e memoria esterna, ripristino degli strumenti e riserva aziendale.
- Scenario insieme completato su database temporaneo con 423 migrazioni. In Chromium l’interruttore è stato spento e riacceso. Lo stato spento è stato verificato anche da un secondo spazio della stessa azienda. Guida e Modelli aziendali sono stati controllati in chiaro e scuro.
- Typecheck superato per API, adattatori, web, mobile e testkit. Il lint mirato non ha errori. `pnpm checks` ha superato 302 controlli e ha segnalato otto violazioni già presenti alla testa `5cc0dc18de`. Riguardano dimensioni di cartelle e file, import relativi, un export inutilizzato, salvataggi manuali, separatori nei testi, mock nativi e nomi dei fornitori.
- Android. `koala-team-arm64.apk`, firma debug, pacchetto `com.koalamanager.team`, schema `koalateam`, versione `1.0.25` e codice `10`. Lo scanner del pacchetto non ha trovato indirizzi dell’autore. Il file SHA-256 è nella cartella artefatti `strada-a` con l’APK.
- iOS. Workspace Xcode esistente ricompilato in Release per iPhone ARM64. `KoalaTeam.app` è senza firma e la scansione del pacchetto è pulita. Il bundle contiene la Guida aggiornata.
- Compose. Verificati in locale i valori del preset e le reti interne nel file YAML. Il Mac non dispone del comando Compose per avviare lo stack.

Le prove usano dati inventati e servizi finti. Il database del collaudo è un’istanza locale usa e getta con login applicativo e sicurezza di riga. Restano fuori la firma Apple, i telefoni fisici e le chiamate a servizi esterni veri.
