# Koala Team nuovo · Giro 2

## Per chi decide

Koala Team si apre sul Mac dal suo pacchetto di prova. Il pacchetto pesa circa 157 MB e contiene nome, icona e identità Koala Team. Gli aggiornamenti automatici dai server di Rakazo sono disattivati. La prova ha usato un server sullo stesso Mac e un account inventato.

Guida, Novità, Aspetto, Modelli aziendali, Pratiche e Memoria si aprono nell’app. Un nuovo accesso dal web ritrova il tema scuro e la forma del naso dell’agente salvati sul computer.

È entrato un aggiornamento di Rakazo senza conflitti. Quando si sceglie di nuovo il modello già in uso da un agente, il collegamento al fornitore resta lo stesso. I canali di messaggistica rimangono spenti anche per il processo che lavora in sottofondo, con credenziali presenti.

Questo giro copre macOS su Apple Silicon. Per la consegna restano da scegliere l’indirizzo del server Koala e le credenziali Apple per la firma e la notarizzazione. Restano aperte le prove su telefoni reali.

## Pacchetto e collaudo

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

`rakazo-ufficiale/main` a `2c7c7d4628` è il secondo genitore di `32b426fded`. Git ha unito **15 file** con **zero conflitti**. Rispetto all’originale aggiornato, Koala modifica **68 file**, con **60 agganci al comportamento** e **8 file di supporto**. Il nuovo aggancio vive in `packages/adapters/src/server/server-foundation.ts`. Il preset del pacchetto e la prova di regressione sono file Koala. [Misura](./misura.md#terza-unione-reale) · [Agganci](./agganci.md)
