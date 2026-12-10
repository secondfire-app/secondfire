# Koala Team on phones

The packages dated **8 December 2026** were built from commit `d5c12daf2a` on branch `koala-nuovo/unione-2`. That build is a past snapshot. The steps below are how to rebuild.

The trial uses `https://test.koalamanager.com` and a trial account already created on the server. Build the app from the Koala branch with `EXPO_PUBLIC_KOALA_PILOT=1`. The repository requires Node `^24.15.0 || >=26.0.0` and pnpm `12.18.0`. Before every build, check `df -h .` and leave at least 15 GB free. Run one build at a time.

## Tools on the Mac

| Tool | Version on the Mac | Notes |
| --- | --- | --- |
| iOS | Xcode 27.2 (`27B52`), iPhone SDK 27.2 and CocoaPods 1.17.0. | Homebrew installed CocoaPods, Ruby and libyaml. |
| Android | Android Studio, Platform Tools 37.0.1, Android 17 platform API `37.0`, Build Tools `37.0.0`, NDK `27.1.12297006` and CMake `3.22.1`. | The `9.4.1` wrapper downloads Gradle and the dependencies. Gradle installed missing SDK components during the first build. |
| Java | Temurin 25.0.2 is the default. The Homebrew JDK 17 is available and uses about 305 MB. | Use the JDK 17 that is already present for Gradle. |
| Node | Node 24.22.3 and pnpm 12.18.0 are already available. | If the shell opens Node 22, select the right version with `nvm use 24.22.3`. |

The estimates include temporary space and vary with the cache. In Android Studio, **Tools → SDK Manager → SDK Tools → Show Package Details** shows the real sizes before install. Select the versions above and the CMake version the Gradle sync asks for. React Native uses `3.30.5` when it compiles from source. A physical phone is enough. [Android SDK guide](https://developer.android.com/studio/projects/install-ndk)

## iPhone with the owner's free Apple ID

### Open the prepared copy on the Mac

The Xcode project is in `$HOME/orca/artifacts/koala-manager/koala-team-xcode`. Keep the project in that working copy, because Xcode also uses the sources and the dependencies, including the Swift patch for device-only dictation. The bundle is `com.koalamanager.team.pilot` and **Run** is already set to **Release**.

1. Open `apps/mobile/ios/KoalaTeam.xcworkspace` in the prepared copy.
2. In **Xcode → Settings → Apple Accounts** add your Apple ID. On the **KoalaTeam** target, open **Signing & Capabilities**, turn on **Automatically manage signing** and choose **Personal Team**.
3. Connect the unlocked iPhone with a data cable. Confirm **Trust** and enable **Developer Mode** if asked. Select the iPhone in the Xcode bar and press **Run** (`⌘R`).
4. If the iPhone asks you to trust the developer, open **Settings → General → VPN & Device Management**, choose your profile and trust it. A free profile lasts **7 days**. To renew it, connect the iPhone again and press **Run** with the same account and identifier.
5. Sign in with the trial email and password. The project includes the app code and points at `https://test.koalamanager.com`.

### Regenerate the project from source

1. Prepare a disposable working copy of the branch, install the repository dependencies with `pnpm install --frozen-lockfile`, and make CocoaPods available (`brew install cocoapods` on this Mac). Open Xcode and finish the first launch. In **Xcode → Settings → Apple Accounts** add your Apple ID. Xcode shows the **Personal Team**. The profile lasts **7 days**. To renew it, repeat **Run** with the same account, app identifier and connected iPhone. [Personal profile limits](https://developer.apple.com/help/account/basics/about-your-developer-account/)
2. In the working copy, start from the root. Set `RAKAZO_IOS_BUNDLE_ID` to a unique personal identifier. The commands remove capabilities that need a different profile from the trial build, including push notifications, app groups, associated domains and Sign in with Apple. For this trial use email and password. The Share, Watch and widget extensions stay out of the build.

   ```sh
   export EXPO_PUBLIC_KOALA_PILOT=1
   export RAKAZO_IOS_BUNDLE_ID=com.example.koalateam.prova
   unset EXPO_PUBLIC_API_URL RAKAZO_PASSKEY_DEVELOPER_MODE RAKAZO_APPLE_TEAM_ID
   unset RAKAZO_EXPO_PROJECT_ID RAKAZO_EXPO_OWNER SENTRY_AUTH_TOKEN EAS_BUILD_PROFILE
   export EXPO_NO_DOTENV=1
   export EXPO_OFFLINE=1 EXPO_NO_TELEMETRY=1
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
     "export RAKAZO_IOS_BUNDLE_ID=$RAKAZO_IOS_BUNDLE_ID" \
     'export EXPO_OFFLINE=1' 'export EXPO_NO_TELEMETRY=1' \
     'export EXPO_NO_DOTENV=1' >> apps/mobile/ios/.xcode.env.local
   (cd apps/mobile/ios && pod install)
   open apps/mobile/ios/*.xcworkspace
   ```

   The address enters the JavaScript bundle from `.xcode.env.local` during the build. Leaving it out of `prebuild` avoids generating the passkey capability. The `PlistBuddy` command removes the entitlement Expo adds automatically for Sign in with Apple.
3. Connect the unlocked iPhone with a data cable. Confirm **Trust** and enter the phone passcode. In **Settings → Privacy & Security → Developer Mode** turn it on, restart and confirm. Xcode must have started pairing before that row appears. [Developer Mode](https://developer.apple.com/documentation/xcode/enabling-developer-mode-on-a-device)
4. In the Xcode workspace, select the app target. In **Signing & Capabilities** check **Automatically manage signing** and choose your **Personal Team**. Check that **Bundle Identifier** matches the one chosen in step 2. In the Xcode bar, select the physical iPhone. In **Product → Scheme → Edit Scheme → Run → Info** choose **Release** so JavaScript is included and the app runs without Metro. Press **Run** (`⌘R`) to sign, install and open the app. If iOS asks you to trust the developer, follow the prompt in **Settings → General → VPN & Device Management**. [Run on a physical device](https://developer.apple.com/documentation/xcode/running-your-app-on-simulated-or-physical-devices)
5. Open Koala Team. If a previous trial with the same identifier and a different selected server is already installed, use **Usa un server personalizzato** and enter `https://test.koalamanager.com`. Sign in with the invented account and check the list at the bottom.

## Android with a local APK

The APK for ARM64 phones and its SHA-256 file are in `$HOME/orca/artifacts/koala-manager/separazione-modifiche/telefoni`. The file to install is `koala-team-arm64.apk`. A local check confirmed the name **Koala Team**, the package `com.koalamanager.team`, the scheme `koalateam`, the debug signature and the address `https://test.koalamanager.com` in the bundle. Expo updates are disabled.

```sh
cd "$HOME/orca/artifacts/koala-manager/separazione-modifiche/telefoni"
shasum -a 256 -c koala-team-arm64.apk.sha256
```

If you installed the APK from `c9426cd5f1`, uninstall it before you open the new APK. The debug signature changed, and uninstalling deletes the app's local data.

To regenerate the APK:

1. In a clean copy of the branch, with the SDK tools ready and `pnpm install --frozen-lockfile` already done, run from the repository root. Reuse the local debug key so you can update the same install. `assembleRelease` includes the JavaScript bundle.

   ```sh
   export ANDROID_HOME="$HOME/Library/Android/sdk"
   export JAVA_HOME="$(brew --prefix openjdk@17)/libexec/openjdk.jdk/Contents/Home"
   export PATH="$JAVA_HOME/bin:$ANDROID_HOME/platform-tools:$PATH"
   export EXPO_PUBLIC_KOALA_PILOT=1
   export EXPO_PUBLIC_API_URL=https://test.koalamanager.com
   export EXPO_NO_DOTENV=1
   export EXPO_OFFLINE=1 EXPO_NO_TELEMETRY=1
   unset RAKAZO_EXPO_PROJECT_ID RAKAZO_EXPO_OWNER SENTRY_AUTH_TOKEN GOOGLE_SERVICES_JSON EAS_BUILD_PROFILE
   pnpm --filter @rakazo/mobile exec expo prebuild --platform android --no-install
   KEYSTORE="$HOME/.android/koala-team-pilot-debug.keystore"
   if [ ! -f "$KEYSTORE" ]; then
     (umask 077 && mkdir -p "$HOME/.android" &&
       keytool -genkeypair -keystore "$KEYSTORE" \
         -storepass android -keypass android -alias androiddebugkey \
         -dname 'CN=Android Debug,O=Android,C=US' -keyalg RSA -keysize 2048 -validity 10000)
   fi
   cp "$KEYSTORE" apps/mobile/android/app/debug.keystore
   (cd apps/mobile/android && ./gradlew --no-daemon --no-parallel --max-workers=1 :app:assembleRelease \
     -PreactNativeArchitectures=arm64-v8a)
   APK=apps/mobile/android/app/build/outputs/apk/release/app-release.apk
   python3 apps/koala-pilot/check-mobile-package.py "$APK"
   "$ANDROID_HOME/build-tools/37.0.0/apksigner" verify --print-certs "$APK"
   ```

   The command selects an ARM64 phone. For a phone with a different architecture, change `reactNativeArchitectures` to match. [Local Expo build](https://docs.expo.dev/guides/local-app-production/) · [APK on a physical device](https://docs.expo.dev/build-reference/apk/)
2. Copy the APK into the phone's Download folder. Open it from Files, allow **Install unknown apps** for that source if asked, then install. Over a cable with USB debugging on, you can use `adb install -r "$APK"`. An older app with the same identifier and a different signature must be removed before you install the trial one. Removal deletes its local data.
3. Open Koala Team and sign in as on iPhone. Keep the signed APK, then delete the generated outputs in the working copy.

## Check the packages

Metro uses Python 3 to check the pilot Release bundles. Before you hand over the APK or try the iOS app, run the same check on the full package. Pass the file `koala-team-arm64.apk` or the compiled `KoalaTeam.app` folder to `python3 apps/koala-pilot/check-mobile-package.py` from the repository root. The check also looks at resources and binaries, including UTF-16 strings.

The scanner passed the APK and the unsigned ARM64 iOS Release build. Both bundles point at the trial server. An extra check of signature files and common private-key and token formats found no matches.

## Owner trial

On both phones, check sign-in, space switch, roles, a shared practice with a reply, Memory, Appearance, dictation and local reading. Use invented data. Record the phone model, the system version, the commit and the result of each step. iOS signing and install on physical phones were not done for that 8 December snapshot.

For voice, follow point 5 of section 14 in the [product check](PRODUCT-CHECK.md#14--labs-integrations-and-personal-subscriptions). On iPhone, check dictation in a thread with a **Riservato** attachment. If local recognition is missing for the chosen language, check that the app shows the warning and does not send the audio to the vendor.
