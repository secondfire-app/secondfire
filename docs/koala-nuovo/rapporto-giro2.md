# Koala Team nuovo · Giro 2

## Per chi decide

Koala Team si apre sul Mac dal suo pacchetto di prova da circa 142 MB. Al primo avvio usa `https://app.koalamanager.com`. Nel collaudo il Mac non ha risolto il dominio e l’app ha aperto la configurazione Koala Team. Gli aggiornamenti automatici e l’avvio su questo computer sono disattivati nel pacchetto provato.

Guida, Novità, Aspetto, Modelli aziendali, Pratiche e Memoria si aprono nell’app. Un nuovo accesso dal web ritrova il tema scuro e la forma del naso dell’agente salvati sul computer.

È entrato un aggiornamento di Rakazo senza conflitti. Quando si sceglie di nuovo il modello già in uso da un agente, il collegamento al fornitore resta lo stesso. I canali di messaggistica rimangono spenti anche per il processo che lavora in sottofondo, con credenziali presenti.

Questo giro copre macOS su Apple Silicon. Per la consegna restano da rendere raggiungibile il dominio scelto dall’owner e da predisporre le credenziali Apple per firma e notarizzazione. Restano aperte le prove su telefoni reali.

## Pacchetto corretto dopo la rilettura

- DMG `Koala Team-0.21.0-arm64.dmg`, **141.870.588 byte** (135,3 MiB), ricostruito una volta con **74 GiB** liberi. Il bundle montato in sola lettura ha identificativo `com.koalamanager.team`, schema `koala-team` e testi Koala Team per microfono e riconoscimento vocale in inglese e in italiano.
- Il preset lascia vuota la configurazione di pubblicazione, tiene spento l’aggiornamento anche su Linux e imposta `koala-team` come nome dell’eseguibile Linux. Nel DMG manca `app-update.yml`. Linux non è stato impacchettato né avviato.
- La verifica automatica cerca `rakazo.com`, `elie222` e `ghcr.io/elie222` nel JavaScript desktop prima di impacchettarlo e nei file dell’app dopo la copia, compreso l’archivio ASAR. Ha respinto il bundle precedente e ha trovato **zero occorrenze** nel bundle Koala compilato e nel DMG montato.
- Al primo avvio con una cartella di configurazione vuota e senza `RAKAZO_WEB_URL`, il log di Electron ha registrato la richiesta a `https://app.koalamanager.com/rpc/health`. Dopo l’errore DNS si è aperta la configurazione Koala. Con «Questo computer» l’app ha mostrato «Questo computer non è disponibile perché le immagini locali non sono configurate.» Il percorso si è fermato prima di creare la cartella dello stack o avviare Docker. Le schermate `giro2b-configurazione.png` e `giro2b-computer-locale.png` sono in `separazione-modifiche/schermate/`.
- Koala carica il renderer dal server collegato. Per confezionare una variante con Docker locale, impostare `KOALA_DESKTOP_STACK_DIR` allo stesso percorso assoluto durante compilazione e pacchettizzazione. La cartella deve contenere `docker-compose.images.yml` e `.env.images.example` compatibili con lo stack desktop, con `RAKAZO_IMAGE` e `RAKAZO_COMPUTER_IMAGE` configurate per Koala e con tutti i riferimenti alle proprie immagini. Questa variante richiede un collaudo con le immagini Koala. Il preset esclude il bundle server nativo.
- Passano **318 prove mirate** su 7 file con `--maxWorkers=1` e il controllo tipi desktop. L’app è stata chiusa, il DMG smontato e le build rimosse. Per questa prova non è servito avviare un server.

Dalla radice è stato caricato `apps/koala-pilot/deployment.sh` con Node 24, seguito da `pnpm --filter @rakazo/desktop build`. Da `apps/desktop`, il comando del pacchetto è stato `pnpm exec electron-builder --config ../koala-pilot/electron-builder.mjs --mac dmg --arm64 --publish never --config.mac.identity=-` con `CSC_IDENTITY_AUTO_DISCOVERY=false`. Per ripetere la scansione dopo aver montato il DMG, dalla radice eseguire `node apps/koala-pilot/check-desktop-package.mjs "<percorso del volume montato>"`.

## Collaudo applicativo prima della rilettura

- DMG `Koala Team-0.21.0-arm64.dmg`, **157.060.372 byte** (149,8 MiB). Spazio libero prima della build di **75 GiB**. Identificativo rilevato nel bundle `com.koalamanager.team`. L’icona del bundle mostra il koala.
- L’app è stata avviata dal DMG montato in sola lettura. `RAKAZO_WEB_URL` puntava all’indirizzo di prova sul Mac. La build usa il preset Koala, con firma ad hoc e notarizzazione disabilitata. Nel bundle manca `app-update.yml` e anche il controllo manuale degli aggiornamenti restituisce `unsupported`.
- PostgreSQL usa e getta ha applicato **400 migrazioni** e ha avviato il login applicativo. Verificati accesso dal modulo, apertura delle sei pagine e salvataggio di tema e avatar. Gli screenshot `giro2-*.png` sono in `separazione-modifiche/schermate/`, con Aspetto in chiaro e scuro. Novità e Pratiche mostrano dati inventati.
- Il punto comune di avvio della messaggistica ferma trasporti e installazioni per API, worker e cancellazione account quando `KOALA_PILOT=1`. Il comando amministrativo continua a rifiutare la configurazione. Il test copre le modalità con e senza ricezione, con credenziali inventate e i connettori per i collegamenti salvati disponibili. Il controllo di salute dell’API ha dato `messaging=false` con credenziali Linq di prova presenti.
- **187 prove mirate** su 8 file sono passate con `--maxWorkers=1`. Passano anche il controllo dei tipi di API, worker e adattatori e il lint dei file di codice modificati.
- App, server e PostgreSQL di prova sono stati chiusi. Il DMG e le cartelle di build sono stati rimossi. I commit sono locali.

La build ha caricato `apps/koala-pilot/deployment.sh` dalla radice con Node 24, poi ha compilato web ed Electron in sequenza. Da `apps/desktop`, il comando del pacchetto è stato `pnpm exec electron-builder --config ../koala-pilot/electron-builder.mjs --mac dmg --arm64 --publish never --config.mac.identity=-`, con `CSC_IDENTITY_AUTO_DISCOVERY=false`.

## Firma e notarizzazione da decidere

- Team Apple Developer dell’owner e certificato **Developer ID Application** con relativa chiave privata.
- Firma del bundle e degli eseguibili inclusi con Hardened Runtime, marca temporale sicura e autorizzazioni Electron verificate, compreso l’accesso audio.
- Credenziali del team per `notarytool`, invio al servizio Apple dopo autorizzazione, applicazione del ticket con `stapler` e verifica Gatekeeper su un Mac pulito. [Requisiti Apple per la notarizzazione](https://developer.apple.com/documentation/security/notarizing-macos-software-before-distribution)

## Agganci e unione

`rakazo-ufficiale/main` a `2c7c7d4628` è il secondo genitore di `32b426fded`. Git ha unito **15 file** con **zero conflitti**. Dopo la correzione, Koala modifica **78 file dell’originale**, con **70 agganci al comportamento** e **8 file di supporto**. I 10 file originali aggiunti al conteggio riguardano il desktop. Il preset, lo scanner e il file macOS di localizzazione dei permessi sono file Koala. [Misura](./misura.md#terza-unione-reale) · [Agganci](./agganci.md)
