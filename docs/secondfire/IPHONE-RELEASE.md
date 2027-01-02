# Secondfire for iPhone on TestFlight

How the iPhone app is built, signed and sent to TestFlight from GitHub. The free Apple ID build in [PHONES.md](PHONES.md) is a different app and stays as it is: this one has its own identifier, `app.secondfire.ios`, its own data and its own sign-in.

## The path of a build

`.github/workflows/secondfire-ios-testflight.yml` starts only by hand, on `secondfire/linea-attiva`, with the full commit to build. It refuses a tag, another branch, a commit that is not the last one of the branch and a run started again. Nothing is ever repeated by itself.

```sh
commit=$(gh api repos/secondfire-app/secondfire/commits/secondfire%2Flinea-attiva --jq .sha)
gh workflow run secondfire-ios-testflight.yml --ref secondfire/linea-attiva -f commit="$commit" -f send=true
```

1. **Build without keys**, on a standard GitHub Mac. It installs from the lockfile without a cache, builds an unsigned app, checks it and keeps it for 14 days. Third-party build code runs only here. The summary shows the commit, version, build and the package's SHA-256. Without `send` the run ends here.
2. **Approval.** The run waits. Compare the summary with the version the owner agreed to.
3. **Sign and send**, on another clean Mac, in the `testflight` environment. It repeats the checks, compares the SHA-256, signs, reads the signatures back, asks Apple to check the app, sends it and removes the keychain and key files, also after an error. It installs nothing and never opens the app.

**Automation approves only after the owner has said yes to that version.** GitHub cannot enforce this: automation that uses the owner's login can technically start and approve a run. The approval is a deliberate stop, not a second person.

**Only internal testers.** The API key has the Developer role. [Apple's roles table](https://developer.apple.com/help/account/access/roles/) lets it upload and manage internal groups, not external ones, TestFlight review or the App Store.

**After an error**, look in App Store Connect before starting a new run. Cancelling does not withdraw a build Apple already received.

**Xcode** is fixed at 27.3, build 27C47, in `ios-testflight.py`. [Apple accepts it](https://developer.apple.com/help/app-store-connect/release-notes/) since 14 December 2026. [GitHub's Mac](https://github.com/actions/runner-images/blob/main/images/macos/xcode-27-arm64-Readme.md) still calls it a release candidate, but it has the build number of the final one. When GitHub removes it, the build stops: choose another version that both pages list and change the two values together.

**Numbers.** The version is `expo.version` in `apps/mobile/app.json`. The build is `<run number>.1`, so every new run increases it. Renaming the workflow file restarts the run number: raise the version in the same change.

### The entry on the default branch

GitHub shows **Run workflow** only for a file that is also on the default branch, `main`. This one is there, under the same path. It holds no logic, and the run uses the file of the branch chosen in **Use workflow from**. `main` cannot sign: the environment does not accept it.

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

## The environment and its keys

The keys exist only as secrets of the GitHub environment `testflight`, never of the repository or the organization. GitHub gives them to a job of `secondfire/linea-attiva` after the approval. Pull requests, forks, tags and every other branch cannot reach them.

**Protect the environment before adding a key.** A run with `send` creates it without protections if it is missing. The signing job then refuses to go on, but a key added to it would be open to every branch.

```sh
repo=repos/secondfire-app/secondfire
gh api -X PUT "$repo/environments/testflight" --input - <<JSON
{
  "reviewers": [{ "type": "User", "id": $(gh api user --jq .id) }],
  "prevent_self_review": false,
  "deployment_branch_policy": { "protected_branches": false, "custom_branch_policies": true }
}
JSON
gh api -X POST "$repo/environments/testflight/deployment-branch-policies" -f name=secondfire/linea-attiva -f type=branch
```

| Secret                        | Content                                                         |
| ----------------------------- | --------------------------------------------------------------- |
| `IOS_CERTIFICATE_KEY`         | Private key of the Apple Distribution certificate, PEM          |
| `IOS_CERTIFICATE`             | The certificate, `.cer` in base64                               |
| `IOS_PROFILE`                 | App Store Connect profile for `app.secondfire.ios`, in base64   |
| `APP_STORE_CONNECT_KEY`       | Team API key with the **Developer** role, the text of the `.p8` |
| `APP_STORE_CONNECT_KEY_ID`    | Its key id                                                      |
| `APP_STORE_CONNECT_ISSUER_ID` | The issuer id of the team                                       |

Make them on the Mac that holds the Apple login and pass each file straight to `gh secret set <name> --env testflight`. A key never goes through a chat, a shared file or the repository. Team keys apply to every app of the team, so keep the role at Developer.

**Turn everything off.** The first command deletes the keys from GitHub and fails the runs that wait. The second removes the manual start.

```sh
gh api -X DELETE repos/secondfire-app/secondfire/environments/testflight
gh workflow disable secondfire-ios-testflight.yml --repo secondfire-app/secondfire
```

If a key may have leaked, also revoke that API key in App Store Connect and that certificate in the developer account.

**Renewal.** Certificate and profile last about a year, and the log warns 30 days before. Each TestFlight build lasts at most 90 days.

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

**Register one identifier:** `app.secondfire.ios`, explicit, with **Push Notifications** only. Adding a capability later invalidates the profile: make a new profile with the same certificate and replace `IOS_PROFILE`.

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

- `node --test scripts/checks/secondfire-ios-build.test.mjs` signs and sends an invented app with invented keys and stand-ins for Apple's tools. It also checks that the workflow starts only by hand, that only the signing job can reach the keys and that actions are pinned.
- `.github/workflows/secondfire-ios-build-check.yml` is a targeted check: it builds the unsigned app and signs it with invented keys and Apple's real tools, only on pull requests that touch the listed build files, dependencies or native parts. Changes to app screens or shared packages do not start it, so a green pull request does not prove that the package builds. It has no secrets and sends nothing.
