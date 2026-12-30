# Secondfire for iPhone on TestFlight

How the signed iPhone app is built on GitHub and sent to TestFlight, what protects its keys, and what is still unproven. The free Apple ID build in [PHONES.md](PHONES.md) is a different app and stays as it is: this one has its own identifier, `app.secondfire.ios`, its own data and its own sign-in.

Nothing here is active. **Condition for activation: while the automation signs in to GitHub as the owner, do not add the keys.** GitHub would take the automation's approval for the owner's. The [order of activation](#order-of-activation) starts by separating the two and proves it before any key exists. Until then the workflow stops at its first job.

## The path of a build

`.github/workflows/secondfire-ios-testflight.yml` starts only by hand and has three jobs.

1. **Check branch and protections**, on Linux. `ios-testflight.py gate` refuses any other event, repository or branch, a run started again, debug logging, a branch whose rule is not the one in `ios-branch-ruleset.json`, and an environment that is missing, asks anyone but its one expected reviewer, lets administrators bypass it or accepts another branch. Two repository variables name the rule and the reviewer, so no personal identifier is in the code and the automation cannot change them.
2. **Build without keys**, on a standard GitHub Mac. It installs from the lockfile without a cache and builds an unsigned app. Third-party build code runs only here, where there is no secret.
3. **Sign and send to TestFlight**, on another clean Mac, inside the `secondfire-ios-testflight` environment. It waits for approval, repeats the first job's check, compares the SHA-256 of the build, signs, checks, uploads and removes the keychain and key files, also after an error. It installs nothing and never opens the app.

**The approval notice** is the summary of the run: full commit, version, build number, identifier, package id, package SHA-256 and Xcode build. Whoever verified the build sends the account holder the same values. A different value means no approval. The package cannot be replaced afterwards: its SHA-256 travels outside the package and is compared before signing. It proves which package is signed, not that every dependency was honest.

**No second attempt.** GitHub can run the signing job of an old run again without its first job. The repeated check refuses any attempt after the first, before a key is read. After an error, look in TestFlight, then start a new run.

**Xcode** is fixed at 27.3, build 27C47, in `ios-testflight.py`. [Apple accepts it](https://developer.apple.com/help/app-store-connect/release-notes/) since 14 December 2026. [GitHub's Mac](https://github.com/actions/runner-images/blob/main/images/macos/xcode-27-arm64-Readme.md) still calls it a release candidate, but it has the build number of the final one. When GitHub removes it, the build stops: choose another version that both pages list and change the two values together.

Every action is pinned to a commit. The words of Apple's tools never reach the log: it gets fixed sentences, exit codes and Apple's own error codes. If a job is killed or runs out of time, its cleanup may not run. The disposable Mac is then the barrier, so never move this job to a machine that is reused.

**Numbers.** The version is `expo.version` in `apps/mobile/app.json`. The build is `<run number>.1`, so every new run increases it. Renaming the workflow file restarts the run number: raise the version in the same change.

**Checks before upload.** Identifier, version, build number, Xcode build, one target without extensions, updates off, privacy manifest present, encryption question unanswered. For the keys: the private key matches the certificate, the certificate is Apple Distribution, the profile names that certificate, the same team and `app.secondfire.ios`, it is an App Store Connect profile, and neither has expired. Under 30 days it warns. After packaging, the script opens the IPA again and reads back signature, signer and permissions.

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

`apps/secondfire/ios-signing-setup.html` does the technical part. It is one offline page whose policy blocks every network request. It creates the key and the request, checks that Apple's files belong together, and saves the two secrets as text files:

- `SECONDFIRE_IOS_SIGNING`: private key, certificate and profile.
- `SECONDFIRE_APP_STORE_CONNECT`: issuer, key id and API key.

Store both **only in the environment**, never as repository secrets. Afterwards the local key files can be deleted: renewal makes new ones.

**Open it from a fixed commit, never from the branch.** Automation can merge into the branch, so a link to it could serve another page by the time the reader clicks. After the merge, compare the file with the reviewed one and give the reader this link, with the full commit in place of the placeholder:

```text
https://github.com/secondfire-app/secondfire/blob/<VERIFIED_COMMIT>/apps/secondfire/ios-signing-setup.html
```

**One download, network unplugged twice.** The reader saves the file once and opens the same copy both times: to make the key and the request, then to turn Apple's files into both texts in one visit. The page says whether the network is on, and is closed before the network returns. Once is not possible, because Apple needs the request before it makes the certificate. The texts are saved as files because pasting them into GitHub needs the network, and an open page would still hold the keys.

**What the page checks:** the key matches the certificate, the certificate says Apple Distribution, the profile contains that certificate, `app.secondfire.ios` and push, and neither has expired. It cannot tell whether Apple issued or revoked them.

**Renewal.** Certificate and profile last about a year. Repeat the page's first two steps and replace `SECONDFIRE_IOS_SIGNING`. Expiry stops new uploads. Each TestFlight build lasts at most 90 days.

**If a key leaks.** Revoke the API key in App Store Connect, revoke the certificate in the developer account, and delete both secrets. Then make new ones.

## Order of activation

Not applied by this change. Each step needs the one before it.

1. [Separate the automation's access](#separate-the-automations-access).
2. Merge this change and the small file for `main`.
3. [Protect the branch and the environment](#protections-to-apply), from the owner's own computer.
4. [Prove the separation](#prove-the-separation) with a rehearsal that has no keys.
5. Give the account holder the fixed link to the setup page. Only now make and add the keys.

## Separate the automation's access

The shortest free way is a [fine-grained token](https://docs.github.com/en/authentication/keeping-your-account-and-data-secure/managing-your-personal-access-tokens) for the automation. It belongs to the owner's account but has only the powers listed here. The owner keeps the browser login, on their own computer only.

Resource owner `secondfire-app`, only the repository `secondfire`, with an expiry date:

| Permission      | Level | Needed for                                                                     |
| --------------- | ----- | ------------------------------------------------------------------------------ |
| Metadata        | Read  | Always included.                                                               |
| Contents        | Write | Push branches, merge with squash.                                              |
| Pull requests   | Write | Open, change and comment on pull requests.                                     |
| Workflows       | Write | Push and merge changes to files in `.github/workflows`.                        |
| Actions         | Write | Read jobs and logs, run again, cancel. It can also start a workflow.           |
| Commit statuses | Read  | Read the combined status of a commit.                                          |
| Issues          | Write | Only if the automation also writes issues. Pull request comments work without. |

Leave out **Administration, Deployments, Environments, Secrets and Variables**, and every organization permission. The approval needs [Deployments: write](https://docs.github.com/en/rest/authentication/permissions-required-for-fine-grained-personal-access-tokens#repository-permissions-for-deployments), rules and environments need Administration, and secrets and variables have their own. With Actions the automation can start a TestFlight run, which still waits for the owner.

This link fills in the form. The repository must still be chosen by hand:

```text
https://github.com/settings/personal-access-tokens/new?name=Secondfire+automation&target_name=secondfire-app&expires_in=90&contents=write&pull_requests=write&workflows=write&actions=write&statuses=read
```

**What stops working**

- The Checks API, which [fine-grained tokens do not support](https://docs.github.com/en/authentication/keeping-your-account-and-data-secure/managing-your-personal-access-tokens#fine-grained-personal-access-tokens-limitations). `.agents/skills/pr-watch/pr-digest` calls `check-runs`, and `gh pr checks` may lose results. Read the jobs with `gh run list --commit` and `gh run view`, which use Actions. This repository is public, so `check-runs` also answers without a token, within a lower limit.
- GitHub Packages with this token.
- Settings, rules, environments, secrets, variables and approvals. That is the purpose.
- Issues and comments in repositories the owner does not belong to, such as the original project.
- Repositories of another owner: each needs its own token.
- A wiki is a Git repository, but GitHub's documentation does not say that Contents covers it. This repository's wiki is off. Try a wiki push with the new token before relying on it.

**Make the switch complete.** The old login still works wherever it was copied. After the new token works, the owner revokes **GitHub CLI** under **Settings → Applications → Authorized OAuth Apps**, deletes classic tokens, removes from the account any SSH key kept on the automation's machine, and signs out the browsers there. No repository or organization secret may hold a token of the owner: a workflow on any branch could read it.

**Undo.** Before the keys exist, sign in again with `gh auth login`. Once they exist, first delete the environment's two secrets.

## Protections to apply

Run these from the owner's own computer, never with the automation's access, before any secret exists.

**1. The branch.** Changes enter only through a squashed pull request with green checks. Nobody can push directly, force-push or delete it, administrators included. No review is required, so the existing automation still merges. The rule is in [`ios-branch-ruleset.json`](../../apps/secondfire/ios-branch-ruleset.json), and the workflow compares GitHub's with it. The id GitHub returns is kept in a variable.

```sh
id=$(gh api -X POST repos/secondfire-app/secondfire/rulesets --input apps/secondfire/ios-branch-ruleset.json --jq .id) &&
  gh variable set SECONDFIRE_IOS_RULESET --repo secondfire-app/secondfire --body "$id" && echo "Rule $id"
```

Undo, by the saved id. The first command must show `Protect secondfire/linea-attiva`:

```sh
id=$(gh variable get SECONDFIRE_IOS_RULESET --repo secondfire-app/secondfire)
gh api "repos/secondfire-app/secondfire/rulesets/$id" --jq .name
gh api -X DELETE "repos/secondfire-app/secondfire/rulesets/$id"
```

The list holds only jobs that run on every pull request: a job with a path filter would stay pending and block every other merge. A test keeps it so. All 14 reported success on pull requests 181, 183, 194 and 196, which touch no iPhone file. Renaming a listed job, or changing the file, stops merges or builds until the rule is updated too.

**2. The environment.** One reviewer, one branch.

```sh
reviewer=$(gh api user --jq .id)
gh variable set SECONDFIRE_IOS_REVIEWER --repo secondfire-app/secondfire --body "$reviewer"
gh api -X PUT repos/secondfire-app/secondfire/environments/secondfire-ios-testflight --input - <<JSON
{
  "reviewers": [{ "type": "User", "id": $reviewer }],
  "prevent_self_review": false,
  "deployment_branch_policy": { "protected_branches": false, "custom_branch_policies": true }
}
JSON
gh api -X POST repos/secondfire-app/secondfire/environments/secondfire-ios-testflight/deployment-branch-policies \
  -f name='secondfire/linea-attiva' -f type=branch
```

Then open **Settings → Environments → secondfire-ios-testflight**, untick **Allow administrators to bypass configured protection rules** and save. The documented API cannot set it, but it returns it, and the first job refuses to build until it is off. `prevent_self_review` stays off because the automation's token counts as the owner: with it on, nobody could approve.

Undo, which also deletes its secrets and fails the runs that wait:

```sh
gh api -X DELETE repos/secondfire-app/secondfire/environments/secondfire-ios-testflight
```

To stop a signature in progress, cancel the run, wait until it ends and look in App Store Connect. Cancelling does not withdraw a build Apple already received.

## Prove the separation

1. Start the workflow. Without keys it builds and waits for approval.
2. On the automation's machine, with its access: `python3 apps/secondfire/ios-testflight.py access --run <run id>`.
3. Continue only if it prints six times `Refused` and `This access cannot approve a build or change its protections.`

The command first refuses a login or a classic token. It then tries to answer the waiting approval and to change the branch rule, the environment, its secrets, the repository's secrets and its variables. Only GitHub's refusal of the token counts. If a request passed, it would reject the rehearsal or change nothing. Repeat it whenever the automation's access changes.

4. The owner approves the same run in the browser. The signing job must stop with `SECONDFIRE_IOS_SIGNING or SECONDFIRE_APP_STORE_CONNECT is missing`.
5. Run the signing job again from GitHub, approve it, and expect `This run was started again`.

**What this does not stop.** The automation can still merge code, including this workflow and its script, and the approved job runs the script of its commit. The approval covers one commit: before sending its values to the owner, compare `apps/secondfire/ios-*`, the workflow and its build action with the last approved commit. The gate cannot see who may bypass the branch rule, because GitHub shows that only to administrators. The file sets nobody.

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

- `node --test scripts/checks/secondfire-ios-signing.test.mjs` makes invented keys with the page, passes them to the Python script and checks refusals, workflow triggers, secrets, pinned actions, the approval notice, the access proof against an invented `gh`, and that the required checks run on every pull request.
- `node scripts/secondfire/ios-signing/check-page.mjs chromium` walks the page in a browser. GitHub repeats it in Firefox and WebKit.
- `.github/workflows/secondfire-ios-signing-check.yml` runs on pull requests that change this path. It has no secrets. It checks that the real gate refuses a pull request, builds the unsigned app with the new identifier, signs it with an invented certificate and checks refusals and cleanup. It also checks that `altool` still takes the options the upload uses. codesign needs the certificate's issuer: GitHub's Macs already hold Apple's G3 intermediate, and the rehearsal lists what it finds.

**Only the active rules can show** that GitHub returns the branch rule in the shape the gate compares, that the token is refused with the words the proof expects, that the automation can still merge with squash, push workflow files, read jobs and run them again, and that a repeated signing job stops.

**Only the real keys can show** that a Developer key may upload, that Apple accepts this certificate, profile and signature, how `altool` words its answers, what Apple says about the privacy manifest, and that the app installs beside the old one, signs in and receives a push token. If Apple refuses the Developer key, try **App Manager** before Admin.

## Reuse for the Mac

The gate, the environment pattern with a **separate** environment, the temporary keychain, the redaction, the setup page's request and checks, and the ruleset can be reused. A Developer key can also notarize. The Mac still needs a **Developer ID Application** certificate, the hardened runtime, secure timestamps, signing of the nested helpers, notarization and stapling. It needs no TestFlight profile.
