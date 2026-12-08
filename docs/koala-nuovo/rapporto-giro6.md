# Giro 6 · Pacchetti dei telefoni e agganci

Il lavoro continua in `koala-nuovo/unione-2` dopo la [quinta unione](./misura.md#quinta-unione-reale) e il [collaudo della guida](./guida-prova.md#esito-del-collaudo-locale).

## Modifiche

- Android registra lo schema `koalateam` nel preset Koala. Il valore della configurazione Rakazo resta nel preset originale.
- Metro chiama il trasformatore del pilota prima di produrre il bundle. Il trasformatore rimuove le destinazioni note da stringhe, segmenti dei template e commenti. Il controllo finale continua a bloccare i bundle e i pacchetti che contengono host vietati.
- Lo scanner riconosce `u.expo.dev` senza schema e l’host base `ingest.sentry.io`, oltre ai sottodomini regionali e con etichette. Le email di altri domini e i link di documentazione di Sentry passano.
- Le quattro coppie di titoli Koala in inglese e in italiano vivono in `packages/koala-brand`. Le prove dei titoli e della scelta della modalità di accesso stanno accanto al codice. La prova della scelta del preset Vite ha un file dedicato.
- Tornano identici a Rakazo i due cataloghi en/it, `apps/mobile/babel.config.js`, `apps/mobile/lib/auth/sign-in.test.tsx` e `apps/web/src/pages/auth/Auth.test.tsx`.

## Conteggio

Il confronto con `rakazo-ufficiale/main` a `b0c8b84ae5` passa da **83 a 78 file originali modificati**, tutti elencati in [Agganci](./agganci.md). Gli agganci al comportamento o alla build passano **da 71 a 70**. Restano **8 file di supporto**. Le due prove e i due cataloghi originali escono dal conteggio. Nessun file dell’originale è eliminato.

## Verifiche

Passate **66 prove mirate su quattro file** con un solo worker. Coprono accesso web e mobile dell’originale, titoli Koala, iscrizione chiusa e configurazione Vite. I campioni dello scanner respingono i due host senza schema, un ingest regionale e una mail del dominio Rakazo. Passano un indirizzo Koala, la documentazione di Sentry e una frase che contiene una sequenza simile a un host. Il campione del trasformatore Metro conserva l’URL Koala e rimuove le destinazioni originali da stringhe e template.

## Pacchetti

### Android

Una build `assembleRelease`, con un solo worker, ha prodotto l’APK ARM64 di `b4950cad7`. La compilazione a cache fredda è durata 19 min 6 s. Lo scanner ha passato l’APK intero. `apksigner` conferma la firma debug. `aapt` riporta `com.koalamanager.team`, versione `1.0.25`, codice `10`, etichetta Koala Team e schema `koalateam`. I tre permessi Android esclusi sono assenti dal manifest. L’APK contiene i titoli inglesi e italiani, punta al server di prova e ha gli aggiornamenti Expo spenti.

L’APK e il file SHA-256 sono in `$HOME/orca/artifacts/koala-manager/separazione-modifiche/giro6/`. SHA-256 `4c16ff8bb767b2aa949330f191883f1c4cb19716145202a64686cf9a357775b9`.

### iOS

Il progetto `apps/mobile/ios/KoalaTeam.xcworkspace` è stato rigenerato nel worktree `koala-nuovo-guida`, con 157 Pods. Sono verificati gli schemi `koalateam` e `com.koalamanager.team.pilot`, i testi inglesi e italiani dei permessi e l’avvio in Release. Una compilazione Release per iPhoneOS con firma disattivata è passata. Lo scanner ha passato l’intera `KoalaTeam.app`, conservata nell’archivio del giro 6. Il binario è ARM64, il nome è Koala Team, il bundle è `com.koalamanager.team.pilot`, gli aggiornamenti Expo sono spenti e il bundle JavaScript contiene l’URL del server di prova.

La prova telefono usa email e password. Il ritorno SSO dell’originale porta ancora lo schema storico e richiederà un collaudo dedicato quando il pilota avrà un provider di identità. Il questionario e la frase del server personalizzato restano quelli originali. Nel progetto iOS il testo inglese di Face ID continua a usare il nome tecnico del prodotto. Firma Apple ID e prova su telefono fisico restano da fare.

Contenitori e database del collaudo sono spenti. Il worktree e il progetto Xcode restano sul Mac. I log di compilazione e scansione sono negli artefatti del giro 6.
