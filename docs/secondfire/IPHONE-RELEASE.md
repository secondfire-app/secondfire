# Secondfire for iPhone on TestFlight

How the signed iPhone app is built on GitHub and sent to TestFlight, what protects its keys, and what is still unproven. The free Apple ID build in [PHONES.md](PHONES.md) is a different app and stays as it is: this one has its own identifier, `app.secondfire.ios`, its own data and its own sign-in.

Nothing here is active until the account holder has made the keys and the protections below are applied. Until then the workflow stops at its first job.

## The path of a build

`.github/workflows/secondfire-ios-testflight.yml` starts only by hand and has three jobs.

1. **Check branch and protections**, on Linux. `ios-testflight.py gate` refuses any other event, repository or branch, an unprotected branch, and an environment that is missing, asks for no approval, lets administrators bypass it or accepts another branch.
2. **Build without keys**, on a standard GitHub Mac. It installs from the lockfile without a cache and builds an unsigned app. Third-party build code runs only here, where there is no secret.
3. **Sign and send to TestFlight**, on another clean Mac, inside the `secondfire-ios-testflight` environment. It waits for approval, compares the SHA-256 of the build, signs, checks, uploads and removes the keychain and key files, also after an error. It installs nothing and never opens the app.

Every action is pinned to a commit. The tools' raw output never reaches the log: only error lines do, with names, teams, addresses and key parts hidden.

**Numbers.** The version is `expo.version` in `apps/mobile/app.json`. The build is `<run number>.<attempt>`, so a new run and a full re-run both increase it. Re-running only the signing job keeps the number of the build it signs, and Apple refuses a number it already has. Renaming the workflow file restarts the run number: raise the version in the same change.

**Checks before upload.** Identifier, version, build number, Xcode 26 or later, one target without extensions, updates off, privacy manifest present, encryption question unanswered. For the keys: the private key matches the certificate, the certificate is Apple Distribution, the profile names that certificate, the same team and `app.secondfire.ios`, it is an App Store Connect profile, and neither has expired. Under 30 days it warns. After packaging, the script opens the IPA again and reads back signature, signer and permissions.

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

**Register one identifier:** `app.secondfire.ios`, explicit, with **Push Notifications** only. Adding a capability later invalidates the profile: make a new profile with the same certificate and replace the signing secret.

**Notifications.** The app is signed for production push, but messages do not arrive as notifications yet. Upstream sends message alerts through Expo's push service, which needs an Expo project and Apple's push key stored there. Without one, the app sends no token. Calls, live activities and the Mac already use the server's own `ApnsClient`. The proposed next change sends iPhone message alerts the same way, without a third party. It will need an APNs key kept only on the server. The site on the Home Screen can use [web push](web-push.md) meanwhile.

**Updates stay off.** The build has no feed, `EXUpdatesEnabled` is false and **Aggiorna** is hidden. New versions arrive through TestFlight. Turning over-the-air updates on needs a separate channel and a rehearsal that a bundle matches this build's native fingerprint.

**Sign-in and links.** No server change is needed. Password sign-in does not depend on the identifier, and browser sign-in returns inside the app that opened it. Both apps register the same link schemes, so while both are installed iOS may open the older one for pairing links and for connecting outside services. Use the site for those.

## Certificate and profile

|                                | By hand                                                            | Automatic, with an API key                              |
| ------------------------------ | ------------------------------------------------------------------ | ------------------------------------------------------- |
| Steps for the account holder   | One identifier, one certificate, one profile, one key              | One identifier, one key                                 |
| Role of the key on GitHub      | **Developer**                                                      | **Admin** in practice                                   |
| What a stolen key could do     | Upload builds and use developer functions of every app in the team | Also manage users, certificates, profiles and every app |
| Private key of the certificate | Made and kept by the account holder                                | Held by Apple                                           |

We chose by hand. [Apple's roles table](https://developer.apple.com/help/account/access/roles/) lets only the Account Holder, Admin, or an App Manager with extra access create distribution certificates and profiles, and [team keys apply to every app](https://developer.apple.com/documentation/appstoreconnectapi/creating-api-keys-for-app-store-connect-api). Reports on Apple's forums ([1](https://developer.apple.com/forums/thread/698117), [2](https://developer.apple.com/forums/thread/810658)) say automatic distribution signing with a key works only for Admin. A few more clicks once a year cost less than an Admin key next to a public repository.

`apps/secondfire/ios-signing-setup.html` does the technical part. It is one offline page whose policy blocks every network request. It creates the key and the request, checks that Apple's files belong together, and copies the two secrets:

- `SECONDFIRE_IOS_SIGNING`: private key, certificate and profile.
- `SECONDFIRE_APP_STORE_CONNECT`: issuer, key id and API key.

Store both **only in the environment**, never as repository secrets. Afterwards the local key files can be deleted: renewal makes new ones.

**Renewal.** Certificate and profile last about a year. Repeat the page's first two steps and replace `SECONDFIRE_IOS_SIGNING`. Expiry stops new uploads. Each TestFlight build lasts at most 90 days.

**If a key leaks.** Revoke the API key in App Store Connect, revoke the certificate in the developer account, and delete both secrets. Then make new ones.

## Protections to apply

Not applied by this change. Run them from an administrator's `gh`, in this order, before any secret exists.

**1. The branch.** Changes enter only through a squashed pull request with green checks. Nobody can push directly, force-push or delete it, administrators included. No review is required, so the existing automation still merges.

```sh
gh api -X POST repos/secondfire-app/secondfire/rulesets --input - <<'JSON'
{
  "name": "Protect secondfire/linea-attiva",
  "target": "branch",
  "enforcement": "active",
  "bypass_actors": [],
  "conditions": { "ref_name": { "include": ["refs/heads/secondfire/linea-attiva"], "exclude": [] } },
  "rules": [
    { "type": "deletion" },
    { "type": "non_fast_forward" },
    { "type": "pull_request", "parameters": {
      "allowed_merge_methods": ["squash"],
      "required_approving_review_count": 0,
      "dismiss_stale_reviews_on_push": false,
      "require_code_owner_review": false,
      "require_last_push_approval": false,
      "required_review_thread_resolution": false } },
    { "type": "required_status_checks", "parameters": {
      "strict_required_status_checks_policy": false,
      "do_not_enforce_on_create": true,
      "required_status_checks": [
        { "context": "Built API and worker start", "integration_id": 15368 },
        { "context": "Code rules", "integration_id": 15368 },
        { "context": "Compose env and database", "integration_id": 15368 },
        { "context": "Freefall navigation", "integration_id": 15368 },
        { "context": "Pilot in Chrome", "integration_id": 15368 },
        { "context": "Pilot in Chromium", "integration_id": 15368 },
        { "context": "Pilot's screen in every browser", "integration_id": 15368 },
        { "context": "Secondfire on PostgreSQL", "integration_id": 15368 },
        { "context": "Secondfire script tests", "integration_id": 15368 },
        { "context": "Unit tests (1/4)", "integration_id": 15368 },
        { "context": "Unit tests (2/4)", "integration_id": 15368 },
        { "context": "Unit tests (3/4)", "integration_id": 15368 },
        { "context": "Unit tests (4/4)", "integration_id": 15368 },
        { "context": "Workspace typecheck", "integration_id": 15368 }
      ] } }
  ]
}
JSON
```

Undo:

```sh
id=$(gh api repos/secondfire-app/secondfire/rulesets --jq '.[] | select(.name == "Protect secondfire/linea-attiva") | .id')
gh api -X DELETE "repos/secondfire-app/secondfire/rulesets/$id"
```

The list holds only jobs that run on every pull request. A job with a path filter would stay pending and block every other merge. Renaming a listed job blocks merges until the rule is updated too.

**2. The environment.** One reviewer, one branch.

```sh
gh api -X PUT repos/secondfire-app/secondfire/environments/secondfire-ios-testflight --input - <<JSON
{
  "reviewers": [{ "type": "User", "id": $(gh api user --jq .id) }],
  "prevent_self_review": false,
  "deployment_branch_policy": { "protected_branches": false, "custom_branch_policies": true }
}
JSON
gh api -X POST repos/secondfire-app/secondfire/environments/secondfire-ios-testflight/deployment-branch-policies \
  -f name='secondfire/linea-attiva' -f type=branch
```

Then open **Settings → Environments → secondfire-ios-testflight**, untick **Allow administrators to bypass configured protection rules** and save. The API cannot set it, and the first job refuses to build until it is off.

Undo, which also deletes its secrets:

```sh
gh api -X DELETE repos/secondfire-app/secondfire/environments/secondfire-ios-testflight
```

**What this does not stop.** The automation uses the owner's own GitHub account. GitHub cannot tell the two apart, so a program with that login could approve a run or change these rules. `prevent_self_review` stays off because the same person starts and approves. Real separation needs another account for the automation, or a fine-grained token without Administration, Environments, Secrets, Actions and Deployments write access.

**Imports from the original project** already arrive as squashed pull requests, and `UPSTREAM` records their base, so they keep working. They must now pass the listed checks and cannot be pushed directly. In an emergency set the ruleset's enforcement to `disabled`, then back to `active`.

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

- `node --test scripts/checks/secondfire-ios-signing.test.mjs` makes invented keys with the page, passes them to the Python script and checks refusals, workflow triggers, secrets and pinned actions.
- `node scripts/secondfire/ios-signing/check-page.mjs chromium` walks the page in a browser. GitHub repeats it in Firefox and WebKit.
- `.github/workflows/secondfire-ios-signing-check.yml` runs on pull requests that change this path. It has no secrets. It checks that the real gate refuses a pull request, builds the unsigned app with the new identifier, signs it with an invented certificate and checks refusals and cleanup. It also checks that `altool` still takes the options the upload uses. codesign needs the certificate's issuer: GitHub's Macs already hold Apple's G3 intermediate, and the rehearsal lists what it finds.

**Only the real keys can show** that a Developer key may upload, that Apple accepts this certificate, profile and signature, how `altool` words its answers, what Apple says about the privacy manifest, and that the app installs beside the old one, signs in and receives a push token. If Apple refuses the Developer key, try **App Manager** before Admin.

## Reuse for the Mac

The gate, the environment pattern with a **separate** environment, the temporary keychain, the redaction, the setup page's request and checks, and the ruleset can be reused. A Developer key can also notarize. The Mac still needs a **Developer ID Application** certificate, the hardened runtime, secure timestamps, signing of the nested helpers, notarization and stapling. It needs no TestFlight profile.
