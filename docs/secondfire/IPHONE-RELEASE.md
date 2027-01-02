# Secondfire for iPhone on TestFlight

How the iPhone app for TestFlight is built here, without keys, and handed to the repository that signs it. The free Apple ID build in [PHONES.md](PHONES.md) is a different app and stays as it is: this one has its own identifier, `app.secondfire.ios`, its own data and its own sign-in.

**No Apple key may ever be added to this repository.** The keys, the code that uses them and the approval live in a separate public repository under the owner's account. No key goes there until no automation can act with that account: GitHub would take the automation's approval for the owner's. Automation works here with an access of its own.

## The path of a build

1. **Build, here.** `.github/workflows/secondfire-ios-testflight.yml` starts by hand on `secondfire/linea-attiva` and refuses a tag, another branch or a repeated run. On a standard GitHub Mac it installs from the lockfile without a cache, builds an unsigned app, checks it with `ios-testflight.py unsigned` and keeps it for 14 days. Its summary shows the run, the full ref, the full commit, the package's SHA-256, name, identifier, version, build and Xcode.
2. **Review.** Someone independent of the author checks that exact commit and its build chain, following `REVIEW.md` of the signing repository.
3. **Sign and send, there.** The owner enters the run, the commit and the SHA-256. The signing repository downloads the package of that run and refuses another repository, branch, workflow, commit, fingerprint, identifier or name on the iPhone, before the approval and again after it. It runs nothing from this repository or from the package.

**Any change to the package's name, its format, the workflow's path or the branch must also be made in `policy.json` of the signing repository.** Otherwise it refuses the build. It also refuses a run started again: start a new one.

**Xcode** is fixed at 27.3, build 27C47, in `ios-testflight.py`. [Apple accepts it](https://developer.apple.com/help/app-store-connect/release-notes/) since 14 December 2026. [GitHub's Mac](https://github.com/actions/runner-images/blob/main/images/macos/xcode-27-arm64-Readme.md) still calls it a release candidate, but it has the build number of the final one. When GitHub removes it, the build stops: choose another version that both pages list and change the two values together, here and in `policy.json` of the signing repository.

**Numbers.** The version is `expo.version` in `apps/mobile/app.json`. The build is `<run number>.1`, so every new run increases it. Renaming the workflow file restarts the run number: raise the version in the same change.

### The entry on the default branch

GitHub shows **Run workflow** only for a file that is also on the default branch, `main`. Put this one there, under the same path. It holds no logic, and the run uses the file of the branch chosen in **Use workflow from**.

```yaml
name: Secondfire iPhone TestFlight
on:
  workflow_dispatch:
permissions: {}
jobs:
  choose-branch:
    runs-on: ubuntu-latest
    steps:
      - run: |
          echo "::error::Choose the branch secondfire/linea-attiva under Use workflow from."
          exit 1
```

## First version

Today's app as one target: chat, voice messages, photos, files, calendar and dictation. No extension enters, because each needs another identifier and another profile.

| Part                                       | First version | What it needs later                                                                                                                                                           |
| ------------------------------------------ | ------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Push permission                            | Yes           | Delivery needs server work, see below.                                                                                                                                        |
| Share extension                            | No            | `app.secondfire.ios.expo-sharing-extension`, App Groups.                                                                                                                      |
| Widgets and live activities                | No            | `app.secondfire.ios.widgets`, App Groups.                                                                                                                                     |
| Notification with the bot's name and image | No            | `app.secondfire.ios.notifications`. Communication Notifications on it and on the app.                                                                                         |
| Watch app                                  | No            | `app.secondfire.ios.watchkitapp` and `app.secondfire.ios.watchkitapp.complications`, App Groups.                                                                              |
| Calls that ring on a locked phone          | No            | The `voip` background mode and an APNs key on the server.                                                                                                                     |
| Passkeys in the app                        | No            | Associated Domains on the app, `PASSKEY_APPLE_APP_IDS=<team>.app.secondfire.ios` and passkeys on. That publishes the team id in the site's `apple-app-site-association` file. |

App Groups use `group.app.secondfire.ios`, which the app itself also needs.

**Register one identifier:** `app.secondfire.ios`, explicit, with **Push Notifications** only. Adding a capability later invalidates the profile: make a new profile with the same certificate and replace the signing secret in the signing repository.

**Notifications.** The app is signed for production push, but messages do not arrive as notifications yet. Upstream sends message alerts through Expo's push service, which needs an Expo project and Apple's push key stored there. Without one, the app sends no token. Calls, live activities and the Mac already use the server's own `ApnsClient`. The proposed next change sends iPhone message alerts the same way, without a third party. It will need an APNs key kept only on the server. The site on the Home Screen can use [web push](web-push.md) meanwhile.

**Updates stay off.** The build has no feed, `EXUpdatesEnabled` is false and **Aggiorna** is hidden. New versions arrive through TestFlight. Turning over-the-air updates on needs a separate channel and a rehearsal that a bundle matches this build's native fingerprint.

**Sign-in and links.** No server change is needed. Password sign-in does not depend on the identifier, and browser sign-in returns inside the app that opened it. Both apps register the same link schemes, so while both are installed iOS may open the older one for pairing links and for connecting outside services. Use the site for those.

## Facts for the encryption and privacy questions

The account holder answers these. The TestFlight build removes the original project's ready-made encryption answer, so App Store Connect asks.

**Encryption in the app**

- HTTPS and secure WebSockets through iOS.
- Sign-in data in the iOS Keychain, through `expo-secure-store`.
- Apple's CryptoKit in `apps/mobile/modules/secondfire-notifications/ios/RakazoHomeBots.swift`, hashes in `expo-file-system`, and passkey calls to iOS in `react-native-passkeys`.
- `expo-updates` contains an RSA signature check that uses Apple's libraries. It is off in this build.
- `apps/mobile/package.json` lists no encryption library of its own. The AES and sealed-box code in `packages/core` runs on the server.

Sources: [Apple's overview of export compliance](https://developer.apple.com/help/app-store-connect/manage-app-information/overview-of-export-compliance/) and [Complying with encryption export regulations](https://developer.apple.com/documentation/security/complying-with-encryption-export-regulations).

**Data**

- Account, messages, files, photos and audio go to the configured Secondfire server, which passes them to the model and services its operator chose.
- iOS asks before the app uses camera, photos, microphone, speech recognition, calendars, reminders, the local network or Face ID. Speech recognition can use Apple's servers.
- The Sentry SDK is in the app and starts only if the server supplies an address. The preset supplies none. Product analytics are off.
- No advertising identifier and no tracking prompt.
- `https://secondfire.app/privacy` does not exist. Internal testing does not need it. External testing and the App Store need a privacy policy address.

## Tests

- `node --test scripts/checks/secondfire-ios-build.test.mjs` checks the script on invented apps, and that the workflow starts only by hand, can reach no key and uses pinned actions.
- `.github/workflows/secondfire-ios-build-check.yml` is a targeted check: it builds the unsigned app only on pull requests that touch the listed build files, dependencies or native parts. Changes to app screens or shared packages do not start it, so a green pull request does not prove that the package builds. It has no secrets.

The signing repository tests its own code with invented keys and packages.
