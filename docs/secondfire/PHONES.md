# Secondfire on phones

Build the app from the Secondfire checkout with the preset `apps/secondfire/deployment.sh` loaded: it sets the pilot flags and keeps web images off until the reader turns them on. Use a trial account already created on the server. Default the server origin to `https://secondfire.app` (or substitute another operator-configured origin when targeting a separate environment). The repository requires Node `^24.15.0 || >=26.0.0` and pnpm `12.18.0`. Before every build, check `df -h .` and leave at least 15 GB free. Run one build at a time.

## Tools on the Mac

| Tool    | Version on the Mac                                                                                                                   | Notes                                                                                                                      |
| ------- | ------------------------------------------------------------------------------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------- |
| iOS     | Xcode 27.2 (`27B52`), iPhone SDK 27.2 and CocoaPods 1.17.0.                                                                          | Homebrew installed CocoaPods, Ruby and libyaml.                                                                            |
| Android | Android Studio, Platform Tools 37.0.1, Android 17 platform API `37.0`, Build Tools `37.0.0`, NDK `27.1.12297006` and CMake `3.22.1`. | The `9.4.1` wrapper downloads Gradle and the dependencies. Gradle installed missing SDK components during the first build. |
| Java    | Temurin 25.0.2 is the default. The Homebrew JDK 17 is available and uses about 305 MB.                                               | Use the JDK 17 that is already present for Gradle.                                                                         |
| Node    | Node 24.22.3 and pnpm 12.18.0 are already available.                                                                                 | If the shell opens Node 22, select the right version with `nvm use 24.22.3`.                                               |

The estimates include temporary space and vary with the cache. In Android Studio, **Tools → SDK Manager → SDK Tools → Show Package Details** shows the real sizes before install. Select the versions above and the CMake version the Gradle sync asks for. React Native uses `3.30.5` when it compiles from source. A physical phone is enough. [Android SDK guide](https://developer.android.com/studio/projects/install-ndk)

## iPhone with the owner's free Apple ID

### Regenerate the project from source

A clean Expo prebuild creates the `ios/Secondfire` project, `Secondfire.xcworkspace` after CocoaPods, and `Secondfire.app` in the build output. Start from a fresh disposable working copy. A previous native project may still use the old paths. Preserve any manual signing changes before regenerating it. The display name does not change the bundle identifier, app group or keychain access group.

1. Prepare a disposable working copy of the branch, install the repository dependencies with `pnpm install --frozen-lockfile`, and make CocoaPods available (`brew install cocoapods` on this Mac). Open Xcode and finish the first launch. In **Xcode → Settings → Apple Accounts** add your Apple ID. Xcode shows the **Personal Team**. The profile lasts **7 days**. To renew it, repeat **Run** with the same account, app identifier and connected iPhone. [Personal profile limits](https://developer.apple.com/help/account/basics/about-your-developer-account/)
2. In the working copy, start from the root. Set `RAKAZO_IOS_BUNDLE_ID` to a unique personal identifier. The commands remove capabilities that need a different profile from the trial build, including push notifications, app groups, associated domains and Sign in with Apple. For this trial use email and password. The Share, Watch and widget extensions stay out of the build.

   ```sh
   . apps/secondfire/deployment.sh
   export RAKAZO_IOS_BUNDLE_ID=com.example.secondfire.prova
   export RAKAZO_UPDATES_URL=https://secondfire.app/api/mobile-updates/manifest
   export RAKAZO_UPDATES_CHANNEL=pilot
   SECONDFIRE_TRIAL_ORIGIN=https://secondfire.app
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
     apps/mobile/ios/Secondfire/Secondfire.entitlements
   printf 'export NODE_BINARY="%s"\n' "$(command -v node)" > apps/mobile/ios/.xcode.env.local
   grep '^export EXPO_PUBLIC_' apps/secondfire/deployment.sh >> apps/mobile/ios/.xcode.env.local
   printf '%s\n' "export EXPO_PUBLIC_API_URL=$SECONDFIRE_TRIAL_ORIGIN" \
     "export RAKAZO_IOS_BUNDLE_ID=$RAKAZO_IOS_BUNDLE_ID" \
     "export RAKAZO_UPDATES_URL=$RAKAZO_UPDATES_URL" \
     "export RAKAZO_UPDATES_CHANNEL=$RAKAZO_UPDATES_CHANNEL" \
     'export EXPO_OFFLINE=1' 'export EXPO_NO_TELEMETRY=1' \
     'export EXPO_NO_DOTENV=1' >> apps/mobile/ios/.xcode.env.local
   (cd apps/mobile/ios && pod install)
   open apps/mobile/ios/*.xcworkspace
   ```

   The address enters the JavaScript bundle from `.xcode.env.local` during the build. Leaving it out of `prebuild` avoids generating the passkey capability. The `PlistBuddy` command removes the entitlement Expo adds automatically for Sign in with Apple.
3. Connect the unlocked iPhone with a data cable. Confirm **Trust** and enter the phone passcode. In **Settings → Privacy & Security → Developer Mode** turn it on, restart and confirm. Xcode must have started pairing before that row appears. [Developer Mode](https://developer.apple.com/documentation/xcode/enabling-developer-mode-on-a-device)
4. In the Xcode workspace, select the app target. In **Signing & Capabilities** check **Automatically manage signing** and choose your **Personal Team**. Check that **Bundle Identifier** matches the one chosen in step 2. In the Xcode bar, select the physical iPhone. In **Product → Scheme → Edit Scheme → Run → Info** choose **Release** so JavaScript is included and the app runs without Metro. Press **Run** (`⌘R`) to sign, install and open the app. If iOS asks you to trust the developer, follow the prompt in **Settings → General → VPN & Device Management**. [Run on a physical device](https://developer.apple.com/documentation/xcode/running-your-app-on-simulated-or-physical-devices)
5. Open Secondfire. If a previous trial with the same identifier and a different selected server is already installed, use **Usa un server personalizzato** and enter the trial origin from the local deployment configuration. Sign in with the invented account and check the list at the bottom.

### Over-the-air JavaScript updates on iPhone

When built with `RAKAZO_UPDATES_URL=https://secondfire.app/api/mobile-updates/manifest`, the iOS app switches `runtimeVersion` to Expo's `fingerprint` policy (so native changes cannot receive incompatible JavaScript bundles), embeds the public code-signing certificate at `apps/mobile/certs/certificate.pem`, checks for signed updates automatically on launch and foreground return, and shows the **Aggiorna** button in **Impostazioni → Account** for all accounts when updates are enabled. The private signing key stays only on the Mac at `~/.secondfire/mobile-update-keys/private-key.pem` (`chmod 600`, outside the repository, never printed).

To prepare a signed release on the Mac and pass it to the Server bot for upload to `/srv/mobile-updates/` on `secondfire.app`:

```sh
node apps/mobile/scripts/publish-update.mjs --platform ios --channel pilot \
  --bundle-id "$RAKAZO_IOS_BUNDLE_ID"
```

The script reads `RAKAZO_IOS_BUNDLE_ID` from `--bundle-id`, the environment, or `apps/mobile/ios/.xcode.env.local`, computes the matching `fingerprint` runtime version, exports the iOS bundle with the preset's `EXPO_PUBLIC_*` values and `EXPO_PUBLIC_API_URL=https://secondfire.app`, runs `python3 apps/secondfire/check-mobile-package.py` on the bundle, populates `extra.expoClient` from `expo config --type public --json` (preserving `extra.passkeyRpIds` and `extra.iosAppGroup`), signs the manifest with the local private key, verifies it against `apps/mobile/certs/certificate.pem`, prunes staging releases beyond the newest 10, and writes `apps/mobile/.ota-staging/pilot/ios/<fingerprint>/`. Upload the new `<releaseId>/` directory first, then replace `current.json` atomically so partial uploads are never served.

To roll back to a previous OTA release, re-sign it with a new update ID:

```sh
node apps/mobile/scripts/publish-update.mjs --platform ios --channel pilot \
  --bundle-id "$RAKAZO_IOS_BUNDLE_ID" \
  --rollback-to <path-to-previous-release-dir>
```

To revert all iPhones on that runtime version back to the bundle installed with Xcode, publish a signed `rollBackToEmbedded` directive (if native code changed after that build was installed, pass `--runtime-version <fingerprint>` matching the installed build's runtime version):

```sh
node apps/mobile/scripts/publish-update.mjs --platform ios --channel pilot \
  --bundle-id "$RAKAZO_IOS_BUNDLE_ID" \
  --runtime-version <installed-build-fingerprint> \
  --rollback-to-embedded
```

The free Apple Personal Team profile still expires after 7 days; over-the-air updates deliver JavaScript and asset changes between Xcode runs and do not renew the iOS provisioning profile.

## Android with a local APK

### Regenerate the APK from source

1. In a clean copy of the branch, with the SDK tools ready and `pnpm install --frozen-lockfile` already done, run from the repository root. Reuse the local debug key so you can update the same install. `assembleRelease` includes the JavaScript bundle.

   ```sh
   export ANDROID_HOME="$HOME/Library/Android/sdk"
   export JAVA_HOME="$(brew --prefix openjdk@17)/libexec/openjdk.jdk/Contents/Home"
   export PATH="$JAVA_HOME/bin:$ANDROID_HOME/platform-tools:$PATH"
   . apps/secondfire/deployment.sh
   export EXPO_PUBLIC_API_URL=https://secondfire.app
   export EXPO_NO_DOTENV=1
   export EXPO_OFFLINE=1 EXPO_NO_TELEMETRY=1
   unset RAKAZO_EXPO_PROJECT_ID RAKAZO_EXPO_OWNER SENTRY_AUTH_TOKEN GOOGLE_SERVICES_JSON EAS_BUILD_PROFILE
   pnpm --filter @rakazo/mobile exec expo prebuild --platform android --no-install
   # Reuse the original signing identity. Stop on conflicts or a missing key; never regenerate it.
   LEGACY="$HOME/.android/koala-team-pilot-debug.keystore"
   KEYSTORE="$HOME/.android/secondfire-pilot-debug.keystore"
   if [ -f "$LEGACY" ]; then
     [ ! -e "$KEYSTORE" ] && [ ! -L "$KEYSTORE" ] || exit 1
     mv -n "$LEGACY" "$KEYSTORE" || exit 1
     [ ! -e "$LEGACY" ] || exit 1
   fi
   [ -f "$KEYSTORE" ] || exit 1
   cp "$KEYSTORE" apps/mobile/android/app/debug.keystore
   (cd apps/mobile/android && ./gradlew --no-daemon --no-parallel --max-workers=1 :app:assembleRelease \
     -PreactNativeArchitectures=arm64-v8a)
   APK=apps/mobile/android/app/build/outputs/apk/release/app-release.apk
   python3 apps/secondfire/check-mobile-package.py "$APK"
   "$ANDROID_HOME/build-tools/37.0.0/apksigner" verify --print-certs "$APK"
   ```

   The command selects an ARM64 phone. For a phone with a different architecture, change `reactNativeArchitectures` to match. [Local Expo build](https://docs.expo.dev/guides/local-app-production/) · [APK on a physical device](https://docs.expo.dev/build-reference/apk/)
2. Copy the APK into the phone's Download folder. Open it from Files, allow **Install unknown apps** for that source if asked, then install. Over a cable with USB debugging on, you can use `adb install -r "$APK"`. An older app with the same identifier and a different signature must be removed before you install the trial one. Removal deletes its local data. Switching from the previous `com.koalamanager.team` package to `app.secondfire.mobile` installs Secondfire side by side with the older app even with the same signing key; sign in to the new app, verify it works, then uninstall the old one.
3. Open Secondfire and sign in as on iPhone. Keep the signed APK, then delete the generated outputs in the working copy.

## Optional prebuilt artifacts

Use optional prebuilt artifacts provided by the operator if they match the candidate commit and the trial server in the local deployment configuration.

- If the operator provides a prepared iOS working copy, open `apps/mobile/ios/Secondfire.xcworkspace` inside it. Keep the sources and dependencies in that copy, then follow the signing and device steps above.
- If the operator provides `secondfire-arm64.apk` and its checksum, run `shasum -a 256 -c secondfire-arm64.apk.sha256` in the directory containing both files before installing the APK.

## Check the packages

Metro uses Python 3 to check the pilot Release bundles. Before you hand over the APK or try the iOS app, run the same check on the full package. Pass the APK path or the compiled `Secondfire.app` folder to `python3 apps/secondfire/check-mobile-package.py` from the repository root. The check rejects upstream destinations and flags previous product names in visible mobile text. It checks Metro JavaScript before Hermes compiles it, iOS display names and permission descriptions, localized strings, and Android resources including UTF-16. Keep the Metro check enabled. Packed bytecode alone cannot reliably separate labels from internal ids.

After a clean build, use the Release product path Xcode shows. This command assumes you assigned the build’s derived data directory to `DERIVED_DATA`.

## Release-cycle dependencies for signed packages on `secondfire.app`

Personal Team iOS builds omit Associated Domains and passkeys. For signed release builds targeting `https://secondfire.app`, verify these external prerequisites during the release cycle (never simulated locally):

1. **iOS Associated Domains & passkeys**: requires a paid Apple Developer Program Team ID, an App ID with `Associated Domains` (`webcredentials:secondfire.app`, `applinks:secondfire.app`) enabled, `PASSKEY_APPLE_APP_IDS=<TEAM_ID>.<BUNDLE_ID>` configured on the server, and Caddy serving `/.well-known/apple-app-site-association` on `https://secondfire.app`.
2. **Android App Links & passkeys**: requires the release signing keystore's SHA-256 certificate fingerprint in `PASSKEY_ANDROID_CERT_SHA256` on the server and Caddy serving `/.well-known/assetlinks.json` on `https://secondfire.app`.
3. **Passkey RP ID migration**: existing passkeys bound to an older RP ID cannot authenticate on `secondfire.app`; users must sign in with email/password on `https://secondfire.app` and register new passkeys once native passkey endpoints are enabled.
4. **Profile migration on physical devices**: test both a clean install (defaults to `https://secondfire.app`) and an upgrade over an existing profile pointing to another origin (confirming server switch clears the old Bearer token, requires fresh sign-in on `https://secondfire.app`, and leaves saved profiles for other organizations untouched).

```sh
python3 apps/secondfire/check-mobile-package.py "$DERIVED_DATA/Build/Products/Release-iphoneos/Secondfire.app"
```

Open the avatar picker and change Reduce Motion while it stays open. Motion should stop and resume without a relaunch.

## Owner trial

On both phones, check sign-in, space switch, roles, a shared practice with a reply, Appearance, dictation and local reading. Follow [the memory steps](PRODUCT-CHECK.md#10--memory) for base notes in the bot settings, guest filtering and the absence of the Secondfire **Memoria** panel. Test search, writing and Arkbrain when those features are enabled. Use invented data. Record the phone model, the system version, the commit and the result of each step.

For voice, follow point 5 of section 14 in the [product check](PRODUCT-CHECK.md#14--labs-integrations-and-personal-subscriptions). On iPhone, check dictation in a thread with a **Riservato** attachment. If local recognition is missing for the chosen language, check that the app shows the warning and does not send the audio to the vendor.
