# Giro 5 · Koala Team sui telefoni

## Per chi decide

Su Android si può installare il file `koala-team-arm64.apk`. Su iPhone si apre il progetto già preparato in Xcode, si sceglie il proprio **Personal Team** gratuito e si preme **Run** con il telefono collegato. Le app sono configurate per `https://test.koalamanager.com`. Restano da verificare la firma con l’Apple ID dell’owner e l’accesso sui due telefoni con l’account di prova.

La correzione del titolo **Accedi a Koala Team** è pronta nel ramo locale. Web e desktop la useranno con la prossima build del sito.

I percorsi e i passaggi sono in [Koala Team sui telefoni](./telefoni.md).

## Strumenti e spazio sul Mac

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

SHA-256 `36cea6831a3df926342d38ea1fb1113ba24f3bf0e2f9f59dfb242197b1b3c6b2`.

Il controllo ha letto le voci decompresse dell’APK in ASCII e UTF-16. Ha trovato l’URL di prova nel bundle e zero occorrenze degli indirizzi Rakazo, del repository dell’autore, del suo progetto Expo o degli host degli aggiornamenti Expo cercati. Il manifest disabilita gli aggiornamenti Expo. La prima build conteneva destinazioni originali nei moduli condivisi e nei cataloghi. Il filtro del bundle Koala le omette durante la compilazione.

Sorgenti Android `d8e8cc7e84`, a partire da `db7147f011`.

## iPhone

Workspace `$HOME/orca/artifacts/koala-manager/koala-team-xcode/apps/mobile/ios/KoalaTeam.xcworkspace`. Sorgenti `d8e8cc7e84` e configurazione iOS locale per Personal Team. `pod install` ha installato 157 pod. Lo schema **Run** usa **Release** e il bundle `com.koalamanager.team.pilot`. I permessi di firma del target sono vuoti.

La compilazione Release di Xcode 27.2 è riuscita per `generic/platform=iOS` senza firma. L’app compilata era ARM64, con nome Koala Team, iOS minimo 16.4, JavaScript incluso e URL di prova presente. Gli aggiornamenti Expo erano disabilitati.

Prima della compilazione iOS c’erano 58 GiB liberi. Il minimo osservato è stato 55 GiB. Sono stati rimossi 3,36 GiB di compilazione e circa 1,42 GiB di cache di CocoaPods e React Native. La copia pronta per Xcode occupa circa 2,6 GiB. A pulizia fatta, `df -h` ha indicato 60 GiB liberi.

## Testi dell’accesso

Il titolo del modulo web usa il preset Koala già esistente. Electron mostra quel modulo web. Una prova Vitest riproduceva il titolo originale con il preset attivo e ora verifica entrambi i prodotti. Sono passati 69 test mirati e il controllo tipi del web. In Chromium, con la build di produzione locale e risposte simulate, i temi chiaro e scuro hanno mostrato in italiano i titoli attesi per accesso, iscrizione, richiesta di recupero e nuova password.

- **Web e desktop.** Accesso corretto. Iscrizione ordinaria e recupero password usano titoli generici. La creazione del primo account mostra ancora «Configura Rakazo» e il questionario dopo l’iscrizione contiene il nome originale. Anche alcune schermate degli inviti mostrano «Apri Rakazo». La configurazione nativa di Electron usa già il nome del preset.
- **iPhone e Android.** L’accesso e l’iscrizione nativi contengono ancora «Accedi a Rakazo», «Registrati su Rakazo» e «Benvenuto su Rakazo». Il cambio di server può mostrare un errore che nomina Rakazo. I titoli di recupero password sono generici. I pacchetti dei telefoni appartengono alla build precedente alla correzione del modulo web.
