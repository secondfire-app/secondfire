# Giro 5 · Koala Team sui telefoni

## Per chi decide

Su Android si può installare il file `koala-team-arm64.apk`. Su iPhone si apre il progetto già preparato in Xcode, si sceglie il proprio **Personal Team** gratuito e si preme **Run** con il telefono collegato. Il profilo gratuito dura **7 giorni**. I passi brevi spiegano come rinnovarlo e come concedere fiducia allo sviluppatore su iPhone. Le app puntano a `https://test.koalamanager.com`. Restano da verificare la firma con l’Apple ID dell’owner e l’accesso sui due telefoni con l’account di prova.

I telefoni mostrano Koala Team nei titoli di accesso, iscrizione e recupero password e nei testi dei permessi. Web e desktop useranno **Accedi a Koala Team** con la prossima build del sito.

I percorsi e i passaggi sono in [Koala Team sui telefoni](./telefoni.md).

## Strumenti e spazio sul Mac nella prima build

| Voce | Versione | Spazio misurato |
| --- | --- | ---: |
| CocoaPods con Ruby e libyaml | CocoaPods 1.17.0, Ruby 4.0.10, libyaml 0.2.7 | 185 MiB |
| Android Build Tools | 37.0.0 | 192 MiB |
| Android NDK | 27.1.12297006 | 2,41 GiB |
| CMake | 3.22.1, richiesto dalla build | 94 MiB |
| Cache e risultati intermedi Android rimossi | Gradle 9.4.1 e dipendenze, output della build | 7,66 GiB |

`df -h` ha indicato 65 GiB liberi all’inizio. Il minimo osservato durante Android è stato 55 GiB. La pulizia ha riportato lo spazio libero a 62 GiB prima della preparazione iOS. Le operazioni pesanti sono state eseguite una alla volta.

## Android

APK release per ARM64 con firma Android Debug generata sul Mac. `apksigner` ha verificato la firma e `aapt` ha confermato `com.koalamanager.team`, versione `1.0.25` e ABI `arm64-v8a`. L’APK da 55 MiB è nella cartella `telefoni` degli artefatti, con il file `koala-team-arm64.apk.sha256`.

SHA-256 `d86f8ce192d5982bad1d0f171b7e9703167fb7047b6cbd926ae30a2ee18ab766`.

Il vecchio bundle conteneva i link originali di App Store e Google Play, un endpoint diagnostico dell’SDK Sentry e un indirizzo di supporto di ripiego. La scansione di Metro ha individuato anche un riferimento al repository dell’autore in un commento. Il filtro di compilazione rimuove questi riferimenti. Metro e la scansione delle voci decompresse dell’APK in ASCII e UTF-16 sono passati. Il bundle contiene l’URL di prova. Il manifest disattiva gli aggiornamenti Expo ed esclude `PACKAGE_USAGE_STATS`, `SYSTEM_ALERT_WINDOW` e il permesso del referrer di Google Play.

Sorgenti Android `6d78bbb786`. Per questa ricostruzione il controllo iniziale ha rilevato 60 GiB liberi. Il minimo misurato è stato 53 GiB. La pulizia ha rimosso 7,70 GiB di cache e intermedi.

## iPhone

Workspace `$HOME/orca/artifacts/koala-manager/koala-team-xcode/apps/mobile/ios/KoalaTeam.xcworkspace`. Sorgenti `6d78bbb786` e configurazione iOS locale per Personal Team. `pod install` ha installato 157 pod. Lo schema **Run** usa **Release** e il bundle `com.koalamanager.team.pilot`. L’app registra gli schemi URL `koalateam` e `com.koalamanager.team.pilot`. I permessi di firma del target sono vuoti.

La compilazione Release di Xcode 27.2 è riuscita per `generic/platform=iOS` senza firma. La scansione di `KoalaTeam.app` è passata. L’app compilata era ARM64, con nome Koala Team, iOS minimo 16.4, URL di prova nel bundle e aggiornamenti Expo disabilitati. Il controllo dei testi dei permessi ha verificato il plist inglese e le risorse italiane compilate.

Prima della compilazione iOS c’erano 58 GiB liberi. Sono stati rimossi 3,2 GiB di compilazione e circa 1,6 GiB di cache create durante il lavoro. La copia pronta per Xcode occupa circa 2,6 GiB. A pulizia fatta, `df -h` ha indicato 59 GiB liberi.

## Testi dell’accesso

Il titolo del modulo web usa il preset Koala già esistente. Electron mostra quel modulo web. La prova Vitest di questa correzione carica la configurazione di produzione Vite con entrambi i preset e controlla anche il titolo reso. Sono passati 68 test mirati di accesso web e mobile. Nella verifica precedente, Chromium aveva mostrato in italiano i titoli attesi in entrambi i temi, con la build di produzione locale e risposte simulate.

- **Web e desktop.** Accesso corretto. Iscrizione ordinaria e recupero password usano titoli generici. La creazione del primo account mostra ancora «Configura Rakazo» e il questionario dopo l’iscrizione contiene il nome originale. Anche alcune schermate degli inviti mostrano «Apri Rakazo». La configurazione nativa di Electron usa già il nome del preset.
- **iPhone e Android.** I titoli italiani sono «Accedi a Koala Team», «Registrati su Koala Team», «Reimposta la password di Koala Team» e «Benvenuto su Koala Team» quando si sceglie il metodo di accesso. I cataloghi includono gli equivalenti inglesi. La configurazione localizza i permessi di microfono, fotocamera, calendario, foto, dettatura e rete locale in italiano e inglese. Il questionario e l’errore di verifica del server personalizzato contengono ancora il nome originale.
