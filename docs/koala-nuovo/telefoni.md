# Koala Team sui telefoni

La prova usa `https://test.koalamanager.com` e un account di prova già creato sul server. L’app va costruita dal ramo Koala con `EXPO_PUBLIC_KOALA_PILOT=1`. Il repository richiede Node `^24.15.0 || >=26.0.0` e pnpm `12.18.0`. Prima di ogni build, controllare `df -h .` e lasciare almeno 15 GB liberi. Eseguire una build alla volta.

## Strumenti sul Mac

| Strumento | Presente | Da preparare prima della build |
| --- | --- | --- |
| iOS | Xcode 27.2 (`27B52`) e SDK per iPhone. Xcode occupa 3,9 GB. | CocoaPods manca. Prevedere circa 0,1–0,5 GB per CocoaPods e dipendenze, più 5–12 GB per Pods, cache e compilazione. |
| Android | Android Studio, Platform Tools (`adb`), piattaforma Android 17 API `37.0`, Build Tools `36.0.0`. | Build Tools `37.0.0`, NDK `27.1.12297006` e CMake, più download del wrapper Gradle `9.4.1` e dipendenze. Stimare 4–6 GB per gli strumenti mancanti e altri 5–10 GB per cache e compilazione. |
| Java | Temurin 25.0.2 è il predefinito. Il JDK 17 di Homebrew è disponibile e occupa circa 305 MB. | Per Gradle usare il JDK 17 già presente. |
| Node | Node 24.22.3 e pnpm 12.18.0 sono già disponibili. | Se la shell apre Node 22, selezionare la versione corretta con `nvm use 24.22.3`. |

Le stime includono spazio temporaneo e variano con la cache. In Android Studio, **Tools → SDK Manager → SDK Tools → Show Package Details** mostra le dimensioni effettive prima dell’installazione. Selezionare le versioni sopra e CMake richiesto dalla sincronizzazione Gradle. React Native usa `3.30.5` quando compila da sorgente. Basta il telefono fisico. [Guida SDK Android](https://developer.android.com/studio/projects/install-ndk)

## iPhone con l’Apple ID gratuito dell’owner

1. Preparare una copia di lavoro usa e getta del ramo, installare le dipendenze del repository con `pnpm install --frozen-lockfile` e rendere disponibile CocoaPods (`brew install cocoapods` su questo Mac). Aprire Xcode e completare l’avvio iniziale. In **Xcode → Settings → Apple Accounts** aggiungere il proprio Apple ID. Xcode mostra la squadra **Personal Team**. Il profilo dura **7 giorni**. Per rinnovarlo, ripetere **Run** con lo stesso account, identificatore app e iPhone collegato. [Limiti del profilo personale](https://developer.apple.com/help/account/basics/about-your-developer-account/)
2. Nella copia di lavoro, partire dalla radice. Impostare `RAKAZO_IOS_BUNDLE_ID` con un identificatore personale univoco. I comandi tolgono dalla build di prova le capability che richiedono un profilo diverso, incluse notifiche push, gruppi delle app, domini associati e Sign in with Apple. Per questa prova usare email e password. Le estensioni Condividi, Watch e widget restano fuori dalla build.

   ```sh
   export EXPO_PUBLIC_KOALA_PILOT=1
   export RAKAZO_IOS_BUNDLE_ID=com.example.koalateam.prova
   unset EXPO_PUBLIC_API_URL RAKAZO_PASSKEY_DEVELOPER_MODE RAKAZO_APPLE_TEAM_ID
   unset RAKAZO_EXPO_PROJECT_ID RAKAZO_EXPO_OWNER SENTRY_AUTH_TOKEN EAS_BUILD_PROFILE
   export EXPO_NO_DOTENV=1
   node --input-type=module <<'JS'
   import { readFileSync, writeFileSync } from "node:fs";
   const path = "apps/mobile/app.json";
   const app = JSON.parse(readFileSync(path, "utf8"));
   const { expo } = app;
   const omit = new Set([
     "./plugins/with-share-extension", "./plugins/with-agent-notifications",
     "./plugins/with-app-intents", "./plugins/with-apple-watch", "expo-apple-authentication",
   ]);
   expo.plugins = expo.plugins.flatMap((entry) => {
     const [name, options] = Array.isArray(entry) ? entry : [entry];
     if (omit.has(name)) return [];
     if (name === "expo-sharing") return [[name, { ...options, ios: { enabled: false } }]];
     if (name === "expo-notifications") return [[name, { ...options, enableRemoteNotifications: false }]];
     return [entry];
   });
   delete expo.ios.entitlements;
   delete expo.ios.icon;
   expo.ios.infoPlist.UIBackgroundModes = ["audio"];
   writeFileSync(path, `${JSON.stringify(app, null, 2)}\n`);
   JS
   pnpm --filter @rakazo/mobile exec expo prebuild --platform ios --no-install
   /usr/libexec/PlistBuddy -c 'Delete :com.apple.developer.applesignin' \
     apps/mobile/ios/KoalaTeam/KoalaTeam.entitlements
   printf 'export NODE_BINARY="%s"\n' "$(command -v node)" > apps/mobile/ios/.xcode.env.local
   printf '%s\n' 'export EXPO_PUBLIC_KOALA_PILOT=1' \
     'export EXPO_PUBLIC_API_URL=https://test.koalamanager.com' \
     'export EXPO_NO_DOTENV=1' >> apps/mobile/ios/.xcode.env.local
   (cd apps/mobile/ios && pod install)
   open apps/mobile/ios/*.xcworkspace
   ```

   L’indirizzo entra nel bundle JavaScript da `.xcode.env.local` durante la build. Lasciarlo fuori da `prebuild` evita di generare la capability per le passkey. Il comando `PlistBuddy` toglie il permesso che Expo aggiunge automaticamente per Sign in with Apple.
3. Collegare l’iPhone sbloccato con un cavo dati. Confermare **Autorizza** e inserire il codice del telefono. In **Impostazioni → Privacy e sicurezza → Modalità sviluppatore** attivarla, riavviare e confermare. Xcode deve aver iniziato l’abbinamento perché la voce compaia. [Modalità sviluppatore](https://developer.apple.com/documentation/xcode/enabling-developer-mode-on-a-device)
4. Nello workspace Xcode, selezionare il target dell’app. In **Signing & Capabilities** spuntare **Automatically manage signing** e scegliere il proprio **Personal Team**. Verificare che **Bundle Identifier** coincida con quello scelto al punto 2. Nella barra di Xcode selezionare l’iPhone fisico. In **Product → Scheme → Edit Scheme → Run → Info** scegliere **Release** per includere JavaScript e poter usare l’app senza Metro. Premere **Run** (`⌘R`) per firmare, installare e aprire l’app. Se iOS chiede fiducia per lo sviluppatore, seguire il prompt in **Impostazioni → Generali → VPN e gestione dispositivo**. [Avvio su dispositivo fisico](https://developer.apple.com/documentation/xcode/running-your-app-on-simulated-or-physical-devices)
5. Aprire Koala Team. Se era già installata una prova con lo stesso identificatore e un altro server selezionato, usare **Usa un server personalizzato** e indicare `https://test.koalamanager.com`. Accedere con l’account inventato e verificare la lista in fondo.

## Android con APK locale

1. Nella copia pulita del ramo, con gli strumenti SDK pronti e `pnpm install --frozen-lockfile` già eseguito, lanciare dalla radice del repository. Il template Expo firma `assembleRelease` con la chiave debug locale e include il bundle JavaScript.

   ```sh
   export ANDROID_HOME="$HOME/Library/Android/sdk"
   export JAVA_HOME="$(brew --prefix openjdk@17)/libexec/openjdk.jdk/Contents/Home"
   export PATH="$JAVA_HOME/bin:$ANDROID_HOME/platform-tools:$PATH"
   export EXPO_PUBLIC_KOALA_PILOT=1
   export EXPO_PUBLIC_API_URL=https://test.koalamanager.com
   export EXPO_NO_DOTENV=1
   unset RAKAZO_EXPO_PROJECT_ID RAKAZO_EXPO_OWNER SENTRY_AUTH_TOKEN GOOGLE_SERVICES_JSON
   pnpm --filter @rakazo/mobile exec expo prebuild --platform android --no-install
   (cd apps/mobile/android && ./gradlew --no-daemon --max-workers=1 :app:assembleRelease \
     -PreactNativeArchitectures=arm64-v8a)
   APK=apps/mobile/android/app/build/outputs/apk/release/app-release.apk
   "$ANDROID_HOME/build-tools/37.0.0/apksigner" verify --print-certs "$APK"
   ```

   Il comando seleziona un telefono ARM64. Per un telefono con architettura diversa, cambiare `reactNativeArchitectures` di conseguenza. [Build locale Expo](https://docs.expo.dev/guides/local-app-production/) · [APK su dispositivo fisico](https://docs.expo.dev/build-reference/apk/)
2. Copiare l’APK nella cartella Download del telefono. Aprirlo da File, autorizzare **Installa app sconosciute** per quella sorgente se richiesto, quindi installare. Via cavo con debug USB abilitato si può usare `adb install -r "$APK"`. Una vecchia app con lo stesso identificatore e un’altra firma va rimossa prima di installare quella di prova. La rimozione cancella i suoi dati locali.
3. Aprire Koala Team e accedere come su iPhone. Conservare l’APK firmato e poi eliminare gli output generati nella copia di lavoro.

## Prova dell’owner

Su entrambi i telefoni, verificare accesso, cambio spazio, ruoli, pratica condivisa con risposta, Memoria, Aspetto, dettatura e lettura locale. Usare dati inventati. Annotare modello del telefono, versione del sistema, commit e risultato di ogni passaggio. La firma iOS e l’installazione fisica restano da provare. Questo giro non ha generato un APK perché mancano componenti SDK obbligatori.
