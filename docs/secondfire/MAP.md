# Map of Secondfire

Secondfire uses Rakazo as its base. The APIs mount Secondfire features from `packages/secondfire`. `packages/secondfire-brand` holds shared assets, drawings and copy. `apps/secondfire` holds web pages, the preset and package checks. Electron hosts the same web renderer. Expo reuses the contracts and the shared logic and keeps the native Koala components in the files listed below.

The commit in [UPSTREAM](UPSTREAM) is the last Rakazo base already merged. [ORIGINALE](ORIGINALE) links to the same file. Paths in this map start at the Git root. The references `wiki/decisioni.md` and `wiki/aggiornamenti-rakazo.md` live in the separate Koala Manager wiki.

How to install, what the preset leaves on, how to prepare a disposable database, how to walk the product, and how to build the phone packages are in [CUTOVER.md](CUTOVER.md), [PRESET.md](PRESET.md), [LOCAL-DATABASE.md](LOCAL-DATABASE.md), [PRODUCT-CHECK.md](PRODUCT-CHECK.md) and [PHONES.md](PHONES.md).

## Add a feature

1. Give it a short, stable identifier. Add a section headed ``## `identifier` — Name`` and state the outcome for the user, the project files, the hooks, activation, migrations, the test command and the decisions.
2. Put new code in Secondfire files and reuse the upstream extension points. Keep shared what web, Electron and Expo all need.
3. In upstream files leave only short hooks. Put `SECONDFIRE: <identifier>` next to each hook, in that file's comment syntax. In TypeScript you can also use a trailing `// SECONDFIRE: <identifier>` comment. Record formats that cannot carry a marker in the exceptions table, with the path, the feature and the reason.
4. Update the map in the same commit. Under `### Secondfire files` use one Markdown bullet per path, with the path in backticks. The check verifies these paths in Git.
5. After the commit run `pnpm secondfire:check-map` and the tests of the features you touched. The check reads only `HEAD`.

The v0.49.0 integration through `9baaaf1ea7` keeps the existing Pilot boot, callback and web push keys in `packages/db/src/database/advisory-locks.ts` and uses the shared lost-disk decision under a row lock during restart. Pipedream and DigitalOcean check the selected account before calling a tool. The contract is split into three groups to keep type declaration generation within the compiler limit. The import uses shared row locks, transactions and pagination. The avatar controls moved to `apps/mobile/components/bots/bot-avatar-modal.tsx`. Both supervisor upload routes resolve the workspace home in `infra/sandboxes/supervisor/src/binary-file-write.ts`. The transcription language field is selected through `packages/adapters/src/voice/voice-http.ts`. Mandatory cards stay whole until the complete card check. With the Secondfire preset even a scoped batch offers only a single decision if its arguments are cut. Truncated approval details retain the warning about reversing marks. Test the approval, voice, supervisor and guest suites. The bot skill scope migration defaults to all visible skills.

## Merge an upstream version

1. Start on a clean local integration branch with workspace dependencies available. Read the raw commit in `UPSTREAM` and resolve the incoming revision to a full commit ID. Compare the raw commits too. Use **the same version** of the normalizer and the pinned Biome for both inputs. Never merge a raw incoming tree into a renamed checkout.
2. Run the preview below. The first output line is a tree ID. Exit 1 means the remaining paths have conflicts. Other failures stop the integration. No ref, index or checkout moves during the preview.

```sh
old=$(cat docs/secondfire/UPSTREAM)
new=$(git rev-parse --verify "$incoming^{commit}")
base=$(node scripts/secondfire/name/normalize.mjs --tree "$old")
next=$(node scripts/secondfire/name/normalize.mjs --tree "$new")
git merge-tree --write-tree --name-only --no-messages --merge-base="$base" HEAD "$next"
```

3. For an authorized integration use a disposable worktree. Give both sides the normalized base as their common ancestor. Make temporary commits with `git commit-tree` for the base, then the current product tree and incoming tree, each with the base commit as its only parent. Check out the temporary product commit there. Run `git merge --no-ff --no-commit` with the temporary incoming commit. Resolve conflicts at the new extension points using `SECONDFIRE:` and the feature sections. Keep the upstream catalogs. Regenerate the lockfile when needed. Never publish the temporary history.
4. Review the remaining names and update the reviewed list as described under `original-name`. Write the **raw** incoming hash into `docs/secondfire/UPSTREAM`. Stage the map, the resolution and the new reference together. Transfer the resulting tree from `git write-tree` to the clean integration branch with `git read-tree -m -u HEAD "$resolved"`. Commit there. Future imports always use the recorded base explicitly, including after a squash.
5. Run `node --test scripts/checks/secondfire-translation-overrides.test.mjs` to find overrides that need review. Remove overrides that now match upstream. For each changed or new overlap you keep, record the upstream translation in `packages/i18n/secondfire/upstream-translations.json`. Remove records for pairs that no longer overlap.
6. Run `pnpm secondfire:check-map` after the commit. The check normalizes the recorded tree before comparing hooks. Nightly automation needs both raw commits, workspace dependencies and enough space for temporary source files. Report the result, line counts and unresolved conflicts. Installation requires separate owner approval.

The check compares the commit with upstream using a diff without context. Each text block must have a marker inside it or within three lines of its edges, except the exceptions in the table. For a block that only deletes lines, the distance is measured from the lines that now sit beside the removed point. Three lines also cover a marker placed before a multi-line expression.

The count skips lines that contain only a marker and includes code lines that have a marker at the end. For each line it uses the previous marker in the block, or the first marker of the block. If the marker is outside the block, it applies the same rule to markers within three lines. Exceptions use the feature named in the table. Git does not give a line count for binaries, and the split across features is an estimate by position.

The December 2026 integrations move the base from `786438628641ba954340ba7cb51dde51c71861a2` to `8276a2bec3639fce5529d7765c9a44223507d3dc`, ten commits after v0.33.0, then to `9cbc236b3266eff1929d32649a21ee6414c94e38`, the v0.35.0 tag, then to `807ad20ccd8549deb29df46a781b4bebc5f15669`, 62 commits after v0.35.0 on main, then to `0b4a29963467d5b8e20ee2cddcadd93013de9a08`, 17 commits after v0.36.0 on main, then to `bfa31c520199bfcf2710c256c0c466c31e5753b1`, 140 commits after v0.38.0 on main, then to `a5dc969b830e3d12cd52984c033cea19dd295067`, 50 commits after v0.39.0 on main, then to `0b9bd798cafa4cbb0518eb6912a9866a6a88e71b`, 54 commits after v0.39.0 on main, then to `970c41328162602f72729acc6d7e53fae9ce72d2`, 310 commits after v0.40.0 on main, then to `2c5de938497ca522fbfbd3ccbfb531e0e117304c`, 157 commits later on main, which includes v0.41.0, and then to `5418a3699a07f7b81b922ad346dd4a614f0b2abe`, 121 commits later on main, which includes v0.42.0. The next integration ends at `bc27b42d7e90795f964dedb69f84bbfe762c6af0`, 95 commits later including v0.43.0. Installation and service activation remain separate.

In v0.43 the live screen hook in `packages/adapters/src/calls/live-screen.ts` checks the same computer boundary as the action gate. The account capability also hides disabled lists and their preferences in the web and mobile shell. The pins service in `apps/api/src/content/sidebar-pins.ts` checks the same membership before returning a list title. The collections route in `apps/api/src/routes/collections.ts` checks workspace access. The hooks in `packages/db/src/artifacts/migrate-boards-to-collections.ts` and `packages/db/src/artifacts/collections.ts` write and preserve the private copy receipts required by the deferred drop. The database rehearsal also attempts a premature drop and requires the original ticket and comment to survive. The browser rechecks download targets after scrolling. The Pilot read hooks in `running-helpers.ts`, `run-tools-memory.ts`, `run-tools-pages.ts`, `run-tool-request.ts` and `run-model-turn.ts` also record stopped helper requests, listed page titles, recalled text, code history, saved page reads, connector errors and new meeting transcripts after the general taint flag was retired. The Compose image copies the Secondfire workspace package before the combined server and web build. The generated preset enables its theme. The browser tool describes scrolling as a distance in pixels. The cache regression fixture in `packages/db/src/threads/history-message-cache.postgres.test.ts` creates a real space membership. The single-turn hook in `run-assembly-records.ts` reads the waiting count with the thread to avoid a second query in chats without open cards. The iOS fingerprint excludes the Android Gradle performance plugin. `apps/mobile/lib/api/mobile-types.ts` and `apps/mobile/lib/inbox/use-inbox.ts` carry the list capability to the inbox. The web app and call route fixtures provide the same capability through bootstrap.

The v0.50.0 integration stops at `d9c14e555196e9c8c02916c956d3f0ad065bd60d`, 125 commits after `9baaaf1ea790acefe703437e3687fbf68f1d1d82`. The release tag is inside this range. Browser egress leases moved into `packages/core/src/node/browser-egress.ts` and stay under the desktop runtime root. Screen release stays in `infra/sandboxes/supervisor/src/screens.ts`. Routine skill lookup uses the same per-bot scope as chats. A DeepSeek tool call recovered from text enters the ordinary tool stream, so the existing confirmation still applies. The default theme remains the Secondfire palette, with the new look on or off. A chosen preset or custom theme keeps its own colors while the new look is on, and the frame and browser bar follow that theme. Preset and custom themes apply only after an explicit choice. On-device dictation may download a speech pack from huggingface.co. The audio stays on the device. In a reserved chat the availability check and the listening session use the same proven on-device engine and language. OpenAI read-aloud stays behind the existing local-voice gate. Italian for the new theme names, offline dictation, account deletion, phone queue and the new computer-time credit sentences is in `packages/i18n/secondfire/messages.json`. The same catalog translates the model-switch notice, the trial-card notice, the included-AI line, the provider refusal, and the short retry sentence. Attachment upload failures and offline speech download failures use stable codes translated there. The person never sees an engine name or a file name.

The v0.48.0 integration stops at `9c8f817fc8ec633483e61d67d308bcfbfa60c243`, 99 commits after v0.47.0. The release tag is inside this range. Two upstream migrations run on top of 0.47.0. `20270329000000_drop_billing_entry_service_kind` waits, marked by us, because 0.44.1 still relies on the trigger it removes. See [update and return](update-and-return.md).

During tool work upstream recalls saved notes that did not fit the prompt. The local word match stays on. Asking a hosted decision model sends notes and tool results to it and costs money, so with the Pilot build it waits for `SECONDFIRE_LIVE_MEMORY_MODEL=1` (`pilotLiveMemoryModelAllowed` in `packages/secondfire/src/runtime.ts`). Reserved chats skip this recall. Dismissing a Dashboard card uses the same visibility as the list and stays off with the Dashboard. In a live call every verified answer is read in full, also when the model had said something by itself (see [call-answer](#call-answer--one-answer-per-call-request)). A reply to a Telegram Business contact asks every time with the Pilot build, like an email, also without the computer lab. With `PUSH_PREVIEWS_ENABLED=false` browser alerts lose the bot's name too, and every channel says “New message” in the recipient's language. The Secondfire checks run every Vitest project except the files that start processes, and a check fails when one is left out. The website shows the enterprise, services and contact links only for the upstream project.

The server image builds the server and the web app in separate stages. Each one copies the Secondfire packages it needs, and `server-dockerfile.mjs` applies the preset to both. The authorization, journey and page suites are split into smaller files, and our expectations moved with them.

The v0.47.0 integration stops at `abf49b8452edcaccd9ed24425b7d77cebe2227b9`, 139 commits after the previous base. The first update from the active v0.44.1 line applies 18 migrations and waits on six, including the computer allowance and Pilot cleanup. See [update and return](update-and-return.md). No earlier migration changes. The upstream checks keep their converted lists. Limits and exclusions specific to this tree live in `scripts/secondfire/checks`. The ChatGPT installation test checks that an explicit choice cannot be replaced by the suggested model.

The phone callback and block checks follow the request into `phone-call-request.ts`. The Mac approval fixtures use a private device source and Pilot offers each simulated local tool. Neither path bypasses the per-run tool list. The ChatGPT catalog rejects unavailable saved choices. Kimi login and execution use the same profile. Live Hindsight suggestions require an explicit choice even with session memory enabled. The site reads prices only from a configured endpoint. The Mac package includes the menu helper. Verify the catalog, Hindsight, executor approvals, Freefall gate, desktop mini-chat and update tests before release.

The v0.46.0 integration stops at `13f1b53a8489243accc96b2ad638c20457b0b483`, 70 commits after v0.44.1. The release tag is inside this range. Installation remains separate. The first bot is private, named Secondfire and has no primary assignment. The owner chooses a primary bot and separately enables proactive suggestions. The first-bot event reports a primary only when the bot actually has that role. The Dashboard lab follows the server. Account standing rules still cover eligible owner routines. Command classification, file targets, browser actions and personal draft review retain their upstream checks.

Run instructions and the public task id now live on the run. The ownership check in `secondfire-freefall-rules.ts`, Johnny wakeups, single-turn sends, restricted replies and their fixtures follow that move. The run keeps its thread policy. The wakeup tests complete each retried or reclaimed run before another turn on that thread. The parallel Pilot login fixtures give each cloned run a distinct task ID. Deploy with the deferred migration runner and leave the AI decision, routine trigger and task bridges in place through the rollback window. Rehearse Space transfer before retiring them. Run `pnpm test:integration --spec=secret-cleanup.postgres --spec=secondfire-freefall-rules.postgres --spec=secondfire-row-security.postgres --spec=secondfire-single-turn-send.postgres`.

The server can also disable Dashboard through the workspace app list. The API checks the same setting for the list, preferences and the catalog. The update planner checks the deferred markers for AI decisions, routine triggers, the callback rule and task retirement. The [return check](update-and-return.md) must stay open for the active 0.44.1 line. The large update rehearsal returns with new writes intact. The database rehearsal compares fresh and upgraded schemas with the original task migration sequence. Credit email fixtures read the configured trial and plan terms.

The previous ChatGPT sign-in choice keeps GPT Live 1.1 in `chatgpt-live.ts`. New standalone connections default to 1.2. The regression test uses the local voice server. Desktop permission messages use `apps/secondfire/assets/it.lproj/InfoPlist.strings`. Downloads use the Secondfire name in the account archive and the first bot's name in chat and bot exports.

The sidebar pin lock in `packages/db/src/pages/sidebar-pins.ts` limits list access for guests. Voice settings respect model grants. App-only voice connections cannot acquire a phone line. The starred avatar keeps its activity badges. The Mac app only prunes earlier release images in its managed runtime and leaves custom repositories alone. Blood uses the Secondfire server and pairing scheme. Exact names the paired device for Secondfire. The Italian overlay covers room permissions, approval cards, model testing and call settings. Check the first bot, voice selection, Mac runtime and standing rules with the matching Vitest suites.

The v0.44.1 integration ends at `27a382632a5106e9ffc29ecc48de02120e6d4907`, 53 commits including v0.44.0 and v0.44.1. The experimental Mac client remains separate from the shipped apps. The server preset still controls optional services.

The chat-link prompt and the notice for an unverified SMS or RCS use `productName` in `messaging-owner-commands.ts`. The offline Slack scenario in `packages/testkit/src/evals/runner.ts` confirms the code in the chat before sending work. The group invitation journey uses a verified transport. The inbound unit suite separately checks that an unverified answer changes no membership.

Metro canonicalizes the mobile build flag so the installed scheme also works with older build profiles. Database fixtures in `byok-plan.postgres.test.ts`, `group-restore.postgres.test.ts` and `space-members.postgres.test.ts` start the store trial with an unused owner, verify automatic default membership and expect the Team Computer permission check before a takeover conflict.

The v0.44.1 integration also keeps the connection-specific model lookup in `run-model.ts` for both ChatGPT sign-ins. The teaching route checks control rights before dispatch. The recording transaction rechecks the same lease under lock using `holdsComputerControl`. The protected RPC list in `authorization.test.ts` includes Pilot history, browser notification settings and opening an alert. The secret cleanup inventory includes the web push subscription encrypted locally by the push token store.

The v0.44 command gate uses the upstream command classifier, site rules and away mode. It keeps Secondfire's per-action checks for Pilot, Mac reads, Gmail and interrupted actions. When `saveStandingApprovals` stores a command prefix it also records the originating owner, bot and space. The account resolver matches the command first. Pilot accepts a tool-wide grant from that same origin. Otherwise it checks each matching command in the chain against the origin. Test with `secondfire-freefall-rules.postgres.test.ts` and `secondfire-freefall-gate.test.ts`. The owner routine case in `packages/adapters/src/runs/executor/executor-readonly-approval.test.ts` checks a standing command rule in Ask mode. `packages/adapters/src/routines/routine-watch-lease.ts` resolves renamed home paths under the new lease. The mobile audio module reports meeting levels alongside turn interruption. The signed desktop build inherits the upstream archive and inspector checks, with the test override restricted to unsigned builds. The iPhone uses only the Secondfire update server and public certificate. The mobile sign-in, MCP and meeting calendar callbacks use the installed scheme in `apps/mobile/lib/auth/sso.ts`, `apps/mobile/lib/integrations/mcp-oauth.ts`, `apps/mobile/app/meeting-calendar.tsx`, `apps/api/src/meetings/calendar/calendar-routes.ts` and the browser MCP callback. Run the mobile SSO, app configuration, browser auth and MCP return tests with Vitest.

## Features

- Access and data: [MCP refusals](#mcp-refusal--mcp-refusals), [Gmail permissions](#gmail-scopes--gmail-permissions), [Gmail confirmation](#gmail-send--one-confirmation-per-gmail-send), [Gmail screening](#gmail-screen--gmail-safety-screening), [guests](#guests--guests-and-internal-members), [data-levels](#data-levels--data-levels-and-approvals), [mac-reads](#mac-reads--one-question-before-reading-messages-and-mail), [program-keys](#program-keys--keys-for-other-programs), [web-alias-access](#web-alias-access--restricted-web-alias-access), [change-email](#change-email--account-email-change), [reversing-marks](#reversing-marks--invisible-characters-that-reverse-text), [approval-recipients](#approval-recipients--every-recipient-on-the-phones-dashboard), [business-files](#business-files--telegram-business-files).
- Agents and work: [model-grants](#model-grants--company-models-and-usage), [model-backup](#model-backup--backup-only-when-the-selector-is-off), [blocked-trial](#blocked-trial--hold-ineligible-trials-for-review), [model-catalog](#model-catalog--saved-models-and-provider-metadata), [image-models](#image-models--current-openai-image-models), [auto-models](#auto-models--automatic-subscription-model-updates), [chatgpt-app-access](#chatgpt-app-access--chatgpt-plans-through-openais-access-for-apps), [claude-5-6](#claude-5-6--claude-opus-56-and-sonnet-56-defaults), [bot-computer-defaults](#bot-computer-defaults--private-or-team-computer), [practices](#practices--practices-and-invites), [projects](#projects--projects-and-documents), [teams](#teams--teams-and-roles), [memory](#memory--notes-and-memory), [johnny](#johnny--johnny-and-the-workshop), [work-continuity](#work-continuity--open-work-keeps-going), [single-turn-chat](#single-turn-chat--single-active-turn-per-private-chat), [interrupted-actions](#interrupted-actions--no-second-send-after-a-crash).
- Interface: [website](#website--secondfire-website), [agent-desktop](#agent-desktop--linux-agent-desktop), [daytona-endpoint](#daytona-endpoint--daytona-key-address), [command-lab](#command-lab--computer-command-preview), [local-voice](#local-voice--voice-and-dictation), [own-window-watch](#own-window-watch--watch-a-shared-mac-window), [brand](#brand--brand-and-appearance), [look](#look--new-look-and-home), [flames](#flames--secondfire-avatars), [translations](#translations--italian), [guide-news](#guide-news--guide-and-news), [pages](#pages--opening-panels), [chat-send-queue](#chat-send-queue--queued-chat-messages), [group-mentions](#group-mentions--people-picked-in-a-group), [work-files](#work-files--work-attachments), [upload-quota](#upload-quota--chunked-upload-limits), [space-inbox-scope](#space-inbox-scope--organization-scoped-inbox-filter), [ask-card-full-text](#ask-card-full-text--unclipped-question-card-text), [routine-menu](#routine-menu--steady-trigger-menu).
- Upkeep: [install](#install--install-and-services), [transfer](#transfer--moving-spaces-between-installs), [distribution](#distribution--phone-and-computer-packages), [tests](#tests--product-tests), [nightly-database](#nightly-database--every-database-suite-at-night), [map](#map--map-and-check), [exceptions](#exceptions).

## `mcp-refusal` — MCP refusals

The connector card and bot show the HTTP status instead of a rejected tool list. For a known Google Workspace MCP origin, a 403 explains what to check in the OAuth client project and links to the API library using the shared service map in `secondfire-refusal.ts`. Only a reported reason identifies a disabled service or missing scope. No diagnostic tool is called.

**Activation and migrations.** Automatic on HTTP failure. No migration.

**Test.** `pnpm exec vitest run packages/adapters/src/mcp/mcp-connector.test.ts -t "keeps rejected lists"`

### Secondfire files

- `packages/adapters/src/mcp/secondfire-refusal.ts`
- `packages/adapters/src/mcp/secondfire-refusal.test-support.ts`

### Upstream hooks

- `packages/adapters/src/mcp/mcp-connector.ts` handles failures before health, logs, audit and tool output.
- `packages/adapters/src/mcp/sessions/mcp-sessions.ts` handles failures before the SDK status is lost during connection setup.
- `packages/adapters/src/mcp/mcp-connector.test.ts` shares the offline connector fixture.

## `gmail-scopes` — Gmail permissions

Configured OAuth clients keep their requested scope through discovery and challenges. Google grants reporting extra permissions require reconnection. The comparison treats the short and full Google names for email and profile as equivalent. The Gmail policy also covers a hostname with a trailing dot. The server keeps stored credentials untouched and refuses to use them. Only the Gmail MCP origin limits both the model catalog and direct calls to reading threads, drafting and sending, according to the configured scope.

**Activation and migrations.** Set an OAuth client scope. No migration is needed. Clients without a scope retain server defaults.

**Test.** `pnpm exec vitest run packages/adapters/src/mcp/secondfire-gmail.test.ts`

### Secondfire files

- `packages/adapters/src/mcp/secondfire-gmail.ts`
- `packages/adapters/src/mcp/secondfire-gmail.test.ts`

### Upstream hooks

- `packages/adapters/src/mcp/oauth/mcp-oauth-provider.ts` limits redirects and checks stored, new and renewed grants.
- `packages/adapters/src/mcp/oauth/mcp-oauth-material.ts` reports reconnect when a grant exceeds the configured scope.
- `packages/adapters/src/mcp/oauth/mcp-oauth.ts` localizes the refusal using the account locale.
- `packages/adapters/src/mcp/sessions/mcp-sessions.ts` passes the client scope and actor.
- `packages/adapters/src/mcp/mcp-transport.ts` enforces the same policy for listings and calls.

## `gmail-send` — One confirmation per Gmail send

Only a personal connection owned by the run user can send. Replies show the supplied conversation and message IDs. The owner sees the complete To, Cc, Bcc, subject, plain text, HTML source and attachment names before sending. The standard approval card uses plain text on web, desktop and mobile. Its two choices allow this send once or deny it. A private routine pauses for the owner and expires under the existing approval policy. Other unattended contexts cannot send and receive guidance to save a draft. Google can still ask its own separate question.

**Activation and migrations.** Always active for `send_message` at the Gmail MCP origin, including its trailing-dot spelling and static-credential installs. No schema migration. A previous approval without a Gmail review marker cannot authorize a send.

**Decisions.** The server compares the complete arguments, including attachment data, before replay and binds the approved effect to the connection revision. A changed message retires the unused approval. Each transport consumes the in-process approval once, synchronously so session setup captures the current headers and cancellation state. A draft reference or an automatic signature would hide final content, so the owner must review those in Gmail.

**Test.** `pnpm exec vitest run packages/adapters/src/runs/executor/executor-readonly-approval.test.ts -t "Gmail send confirmation"`

### Secondfire files

- `packages/adapters/src/mcp/secondfire-gmail-send.ts`
- `packages/adapters/src/runs/executor/secondfire-gmail-send.test-support.ts`

### Upstream hooks

- `packages/adapters/src/integrations/mcp-tool-metadata.ts` marks Gmail sends during discovery.
- `packages/adapters/src/mcp/mcp-tool-permissions.ts` removes the standing approval setting.
- `packages/adapters/src/runs/tools/run-tool-request.ts` checks for edits before replay.
- `packages/adapters/src/runs/tools/run-tool-gate.ts` requires a human decision in every mode.
- `packages/adapters/src/approvals/approval-ask.ts` uses the full, read-only review.
- `packages/adapters/src/mcp/mcp-connector.ts` checks the server revision before dispatch.
- `packages/adapters/src/mcp/mcp-transport.ts` and `packages/adapters/src/mcp/remote-mcp.ts` require a single-use approval at dispatch.
- `packages/adapters/src/runs/executor/executor-readonly-approval.test.ts` shares its run fixture with Gmail tests.
- `packages/core/src/runs/action-approval.ts` — Keeps the flag that asks for a confirmation even in Never ask. Upstream removed it with its last use.

## `gmail-screen` — Gmail safety screening

Outgoing arguments, incoming results and thrown Gmail server errors for the official Gmail MCP origin (`https://gmailmcp.googleapis.com`, including trailing dot) are screened with Google Cloud Model Armor (`sanitizeUserPrompt` and `sanitizeModelResponse`) over the regional `modelarmor.<location>.rep.googleapis.com` endpoint derived from the template resource name. Authentication supports both keyless Workload Identity Federation (closed-schema credentials file, RS256/ES256 short-lived JWT with 30 s clock-skew `iat` exchanged at fixed `sts.googleapis.com/v1/token` with `https://www.googleapis.com/auth/cloud-platform`, then `iamcredentials.googleapis.com/...:generateAccessToken` with `https://www.googleapis.com/auth/cloud-platform`, redirects rejected, token never reused past expiry, single 401 refresh retry, plus a local keypair/JWKS generator CLI) and Google service account JSON keys. Screening fails closed on network errors, timeouts, a 90-second total screening deadline (aborting in-flight calls), quota limits, rejected credentials, `EXECUTION_SKIPPED`, missing `pi_and_jailbreak` results, partial invocations, unrecognized states, or oversized payloads (withheld before HTML analysis with a distinct "too large" message that does not invite retries). For large multi-chunk payloads (`>= 16,000`-char chunks), concurrency caps at 2; if a large chunk returns `EXECUTION_SKIPPED`, sibling chunks are not aborted and the skipped chunk retries once solo and, if still skipped, splits into two overlapping halves within existing chunk, call, and deadline caps before failing closed. When screening is active, only non-overridably hidden HTML subtrees (`display:none`, `hidden`, `opacity:0`, zero-size boxes with `overflow:hidden|clip`, comments) are stripped from results returned to the model and screened in a dedicated separate call (keeping benign newsletter preheaders passing and never hiding visible child overrides such as MJML `font-size:0`, `visibility`, or color, which stay intact and are still screened), non-text MCP parts (`image`, `audio`, binary `resource` blobs, `resource_link`) and unreadable binary Base64 payloads are stripped with a neutral notice, and kept `text` and text `resource` blocks are screened in full including `uri`, `mimeType`, `_meta`, `annotations`, field names, and extra properties. Decoding runs linearly up to 6 passes (NFKC, Unicode tags, invisible chars, variation selectors, HTML with 5,000-attribute cap, quoted-printable including `=20`/`=09`, URL `%XX` with HTML-tag-only quote boundaries on long single lines, and Base64 including separator splitting on `=`/`/` and leading-prefix decoding on trailing tails). Multi-message searches, threads, and event batches isolate individual suspicious, oversized, or unscreenable items via binary-search group splitting while dropping derived `snippet`, keeping only safe outer metadata, and re-screening kept items together. Outgoing write arguments are screened before dispatch without altering confirmed send arguments; failed response screening after writes or unlisted tools never retries automatically. MCP client metadata identifies the client as `Secondfire`, and bare `"The user declined"` responses from Google Gmail elicitation become localized messages without auto-approving.

**Activation and migrations.** Set `SECONDFIRE_GMAIL_MODEL_ARMOR_TEMPLATE` and `SECONDFIRE_GMAIL_MODEL_ARMOR_CREDENTIALS_FILE` on API and worker ([setup guide](../secondfire-gmail-screen.md)). Unset leaves existing behavior unchanged; partial, invalid, unknown-field, or world-accessible (`o+rwx`) credential files fail at startup without printing secrets. No schema migration.

**Test.** `pnpm exec vitest run packages/adapters/src/mcp/secondfire-mail-screen.test.ts`

### Secondfire files

- `docs/secondfire-gmail-screen.md`
- `scripts/secondfire-gmail-screen-keygen.mjs`
- `packages/adapters/src/mcp/secondfire-mail-screen.ts`
- `packages/adapters/src/mcp/secondfire-mail-screen-decode.ts`
- `packages/adapters/src/mcp/secondfire-mail-screen-html.ts`
- `packages/adapters/src/mcp/secondfire-mail-screen-text.ts`
- `packages/adapters/src/mcp/secondfire-mail-screen.test.ts`
- `packages/adapters/src/mcp/secondfire-linear-growth.test-support.ts`
- `packages/adapters/src/mcp/secondfire-linear-growth.test.ts`
- `packages/adapters/src/mcp/secondfire-model-armor.ts`
- `packages/adapters/src/triggers/secondfire-app-trigger-screen.ts` screens all routine events with a Google or Gmail prefix in the app or event name. Refusals use a fixed log label without event content. An outage returns 503 before moving the cursor.
- `apps/api/src/triggers/secondfire-mail-screen-outage.test.ts`

### Upstream hooks

- `packages/adapters/src/mcp/mcp-request-mode.ts` sets the default MCP client name to `Secondfire`.
- `packages/adapters/src/mcp/mcp-transport.ts` screens Gmail outgoing arguments, incoming results and elicitation errors on `McpSession`.
- `packages/adapters/src/mcp/remote-mcp.ts` screens Gmail outgoing arguments, incoming results and elicitation errors on `callRemoteMcpTool`.
- `packages/adapters/src/integrations/installed-connectors.ts` passes the user actor for localized Gmail screening messages.
- `packages/adapters/src/mcp/events/event-client.ts` screens Gmail MCP event poll arguments and event batches.
- `packages/adapters/src/triggers/app-triggers.ts` screens Google events before routine delivery, including Calendar and Drive through Composio and Pipedream.
- `packages/adapters/src/index.ts` exports startup config validation for API and worker.
- `apps/api/src/env.ts` and `apps/worker/src/index.ts` validate Model Armor configuration at startup.
- `.env.example`, `infra/compose/.env.images.example`, `infra/compose/docker-compose.yml`, `infra/compose/docker-compose.prod.yml`, `infra/compose/docker-compose.images.yml`, `infra/compose/docker-compose.standalone.yml`, and the pilot Compose overlay declare and forward the installation variables.

## `freefall-engine` — Official Freefall sessions

The official engine proposes opening a document in an enrolled test application. Secondfire keeps the existing computer proposals, exact-site grants and Stop. It checks company, operator, bot, screen, page, element and outcome before accepting a result. The phone never connects to the engine.

**Activation.** Follow [the isolated test guide](../secondfire-freefall.md). Install the computer image and supervisor together. Set `SECONDFIRE_PILOT=1`, `SECONDFIRE_COMPUTER_LAB=1` and matching `SECONDFIRE_FREEFALL_TARGETS` on API and worker. Choose **Private per bot** and assign exactly one bot, operator and company. Team or per-member computers cannot run Freefall. The tools and scheduled command or file watches of other bots cannot use the reserved home or paired device. Unrelated computers keep their usual behavior outside enrolled sites.

**Decisions and migrations.** No new tables. Company-scoped grants extend the existing site key in storage only. A plain site permission cannot authorize a company action. An interrupted or uncertain gesture ends the run's managed actions. Official v0.6.0 runs unmodified in Demo over a private WebSocket pair, with a fresh owner proof, no listener, no voice and no frame history. Both session clients reject model escalation and native tool batches before starting the engine. For an accessibility update the bridge passes one earlier text exchange to the selected model as context. Only the current request can be a safety check.

**Hooks.** The computer image stages the locked engine and binds the installed browser helper at `/opt/secondfire-freefall/page-browser`. The supervisor registers an authenticated, lease-checked route that forwards the request on stdin to the page helper. The tool dispatcher checks computer ownership before reads or writes and passes a trusted plan to the standard approval gate. The original pause and standing grant transaction stay in place. The status reader and answer transaction check the same proposal against its stored plan. A managed click never falls through to the ordinary browser executor. The desktop packager includes a private interpreter and the same engine. The device transport binds the window to the active pairing or local consent. An enrolled personal computer exposes only the bundled offline document. Sharing and each click require consent in that window. In desktop builds the screen-control refusal uses the embedded product name. Only macOS bundles must include the native Mac speech helper. `packages/testkit/src/product/authorization.test.ts` covers the Pilot calls without a session.

**Phone and web.** Computer status and thread snapshots use the stored effect for this operator, bot and computer. The card shows the full proposal and accepts one reply through the existing chat API, including in the full-screen view. A shared computer shows a localized explanation instead of the pending action. Only a verified server result can report success. The private WebSocket and image never reach the phone.

**Local Pilot bench.** The packaged planner tests include zero-risk decisions on synthetic system controls, permission prompts, payment dialogs and password paste. The offline fixtures use Officina Luna, Contabilità (bot-1) and Commerciale (bot-2). Run `pnpm exec vitest run packages/adapters/src/runs/tools/secondfire-freefall-gate.test.ts` for the two bots, vault assignment, single approval and Stop. The same file checks the Pilot choice: off at first, rechecked before an approved action, and Commerciale kept off the computer of Contabilità. With the pinned Python dependencies and Playwright Chromium available, run `node packages/testkit/secondfire-login.mjs local` for HTTPS login and canvas gestures, then `node packages/testkit/secondfire-navigation.mjs` for the same office document, with a scripted loopback model. The login fixture waits up to five seconds for Chromium to publish its debugging port. The browser test kills the planner after Vendite and checks that Magazzino stays out of view. Sections named for a purchase, such as Acquisti, stop the route because Freefall always asks there. It does not press the user’s Stop button. The full route reaches a read-only fake inbox. These are separate checks without a live database or phone. No migration or product activation.

**Pilot per bot.** Pilot is off for every bot until its owner or a space owner turns it on with `pilot.set`, and `pilot.get` reads it. The choice belongs to one bot in one space and covers every person who works with that bot. Two questions stay apart. «Can it be turned on?» needs an installation that offers Pilot (`SECONDFIRE_PILOT=1` and `SECONDFIRE_COMPUTER_LAB=1`), a manager of the bot and a private Docker computer; no list. «Is it under Pilot's rules?» (`underPilot`) has one answer per run, decided as it starts and never changed: its row in `secondfire_pilot_runs`. `beginPilotRun` writes it before any tool, with an empty computer and start, when Pilot is on and whoever asked is not a guest, or when the run helps one that has it (`startsWithPilot`), even where the installation stopped offering Pilot. Only that row says a run is Pilot's (`beganWithPilot`), never what Pilot is now: once Pilot is off for it, its person became a guest or its consent cannot be read, a Pilot run calls no model and opens no computer, and never goes on as a normal run. A listed bot that starts its computer with Pilot off also leaves a row, marked `listed`, only so that Stop reaches it. A run without the row cannot use the bot's computer while Pilot is on, not even to look (`pilotClosedTo`): `pilotRefusal` turns its tools away and `openForRun` every other way to the computer, before and after a slow start; the rest of its answer works as usual. The same rules hold for the bots in `SECONDFIRE_FREEFALL_TARGETS` or `SECONDFIRE_FREEFALL_BOTS`, kept for trials with a fixed site; a bot nobody turned on keeps its normal tools. On a shared bot what counts is the bot's own computer (`isBotOwnComputer`), whichever member started the run; a guest's run is never a Pilot run. A guest cannot turn Pilot on, nor can anyone for a guest's bot; a member who becomes a guest loses it in the same transaction (`removeGuestPilot`, which marks first what waits to begin with Pilot), and `stopGuestPilot` then stops that work, queued runs included. Turning off always works: it stops the bot's Pilot runs, whoever started them, their helpers, and whatever waits to begin as one, never a normal run, in the transaction that removes the choice, then turns the computer off as Stop does and answers with the outcome (`switchPilot`). A chat's send queue pauses, as after Stop, for everyone in the chat. Before every computer action the tool dispatcher checks that the run's person, space and bot match the action, that the installation offers Pilot and the bot is active, that the person still belongs to the space and that the saved choice is on, so turning off takes effect on the next step. Each time Pilot is turned on it gets a new activation, and every confirmation card records the activation it was asked under. The worker records it while it runs for the space; row security accepts it only for an action of that bot and person, proposed during the bot's current activation. An approved action, including the paired computer window, runs only under that same activation, so turning Pilot off and on again or removing the bot from the list voids pending confirmations. An answer to such a card cannot save a temporary or standing permission either. A transaction lock keeps the activation an answer checked until it commits, and turning Pilot on or off waits for it. Every path takes the bot row before that lock, and an answer takes the bot row without waiting, so removing the bot at the same time cannot deadlock; Stop always works and eligible standing rules survive a switch. The paired computer window, each gesture of a started screen session and scheduled checks of a listed bot read the same choice; a guest's scheduled checks reach the computer only while Pilot is off. No other bot can use the private computer of a listed bot, and a listed bot uses no other bot's private computer. The switch is in the bot's settings on web, desktop and phone, with one notice naming who receives the screen (`pilotReceivers`): the providers of the stored main model and of the model for screen work, for everyone whose tasks use the bot (`pilotAskers`: its owner, whoever asks, the authors of its routines, on pause or not, and whoever had a task held), then their backups. It is read again each time, so a provider stays named until a manager accepts it or nobody uses it any more; a colleague reads only their own. A choice still pending on the same panel is stored first. `pilot.set` takes the keys of the receivers shown and refuses when the stored models reach anyone else; the accepted keys live after the activation's id in its `activation` column. While Pilot is on, `holdForReceivers` ends a run before its model sees anything when a main or computer model would reach someone nobody accepted, or when Pilot no longer holds for the run. That is not a fault: it never counts toward pausing a routine, which notifies once and goes on at its next time after the yes. `toldBackups` leaves out such a backup. While the run works, `onlyAcceptedModels` asks again before every model call, with the rule the model bridge uses (`modelSession`) and the address the call really goes to: a backup whose connection was pointed elsewhere is passed over, and when no accepted model is left the run ends as one held at the start. Runs that are not Pilot's get no check. The installation's own custom server counts by its address too. The text-only reviewer of automatic approvals and the chat summary use their own models and receive no image, so they are not part of this. The chat and the settings show a notice that a manager can accept. Migration `20270312000000_secondfire_pilot_run_begins` only lets the app update a run's row; it adds no object. Migration `20270302000000_secondfire_pilot_bots` adds two tables. In the first, keyed by space and bot, a row means on; archiving hides it, deleting the bot or removing the person who turned it on deletes it. The second links each confirmation to its activation and goes with the confirmation. The previous release never reads it, and existing installations start with Pilot off. The ledger connector still follows the lists alone. Run the bench above with `-t "Pilot choice per bot"` and `VERIFY_DATABASE=1 pnpm exec vitest run packages/db/src/computers/secondfire-freefall-rules.postgres.test.ts` on a disposable migrated database.

**Pilot approvals.** The [mandatory confirmations](mandatory-confirmations.md) of [command-lab](#command-lab--computer-command-preview) require fresh approval whether the lab and Pilot are on or off, so turning Pilot on or off never changes them. Both settings and old cards reject permanent answers for them. For Pilot bots a plain button or desktop input cannot prove it only reads data, so only verified document or section clicks and desktop scrolling remain eligible for reusable gestures. A short permission covers just the displayed document or section, computer, company, user, bot, space, activation and unfinished run for at most ten minutes. Older site-wide short permissions cannot match the new key. The server checks again before dispatch. Existing vault policies and private owner rule bindings stay unchanged. No migration. Run the local Pilot bench and the PostgreSQL suite above.

**Pilot Stop.** Stop turns off the bot's computer, the same container with its files, and follows the Stop rule A–F in [docs/secondfire-freefall.md](../secondfire-freefall.md#regola-dello-stop). A listed bot changes only a private Docker computer of its own; on a team computer it can always read the page and files, with Pilot on or off (not in a run that began with Pilot, once Pilot is off for it), and its changing tools are refused with the private-computer message before the Pilot check; Pilot cannot be turned on without a private computer. `pilotComputer` (`pilot-stop.ts`) first reads the run's record in `secondfire_pilot_runs`: a run born Pilot keeps its start even off the list, and when that start no longer runs it fails with a clear error and never starts the computer again. Otherwise it records run, computer and start in one transaction under an advisory lock per computer; the Stop transaction takes the same lock and writes the start it burns in `secondfire_pilot_burned_starts`: the mark outlives chat, run, bot and computer-record deletion and goes only with the space, and only its `proved_at`, the computer's proof that the start ended, settles a Stop as stopped. `provisionComputer` is wrapped by `admitPilotWork` (`pilot-admission.ts`) on Secondfire installations, so every start of a computer (runs, manual wake, taught skills, routine checks, restart, recovery, update) first turns off burned starts without proof, then starts the computer, then is let on under the same lock only if no Stop burned a start meanwhile; otherwise it goes round again, or is refused while a shutdown stays unconfirmed. The first start after a Pilot Stop sends `x-rakazo-pilot-keep` (`keptStart`): the supervisor starts that exact container as it is, never replacing it for a changed setting, joining the bot's network again first when a usual stop gave it back, and refuses when it is gone (`pilotKeep`); a container no longer on that start is refused untouched with the start it is on, and admission asks again for that start when a later Stop burned it, or starts the usual way when it started outside admission. A Stop after a request wins over it: a request without a run, counting burned starts from its arrival, ends with a clear refusal when the count changes, and a run retries only while it is not stopped. Each start has its own request signal, so a late request of an earlier start never ends a later one's. The manual wake (`computer.boot`) skips its quick reuse of a computer the database calls running when `pilotStopTouched` finds a start burned without proof or since the computer last started. A Stop without an id asks again only this chat's unconfirmed requests for the bots it stops now (a group's members read again under the chat's lock that removal takes), the person's own runs when it stops only those, and its helper or routine run; with nothing to ask it reaches no computer. Every request of the run carries the start in `x-rakazo-pilot-boot`; the supervisor answers 409 when that start no longer runs. Each Pilot command runs behind a guard (`pilot-work.ts`) that reads the start's identity inside the computer (kernel boot id and PID 1's start time) and exits 125 on any other start, so a command Docker launches late never acts on a later start; Pilot actions and observations skip the computer's HTTP control service (hook in `computer-control.ts`). Stop's 12 s limit runs from its arrival, the bot's lock included, and the reads of POST /computers under that lock (`dockerRead`) give up after 15 s; a resumed Pilot start's setup runs behind the guard (`pilotSetup`). Stop runs the shutdown behind the same guard instead of Docker's stop, never waits on Docker's answer, and answers stopped once Docker shows that start no longer runs, or no longer knows that full container id; for a computer no longer the bot's alone it only checks (`check`). The start's requests end and their streams close as Stop launches the shutdown, since Docker reports a start ended only once no command output waits for a reader, and again once Docker proves a start ended. `pilotStartCheck` gives POST /computers the one read that decides resume or replace: it refuses a start asked with a start that ended, and a Pilot request never replaces the computer. Every Docker call on these paths has a time limit. With Pilot off, a run born Pilot is still stopped as one, and any other Stop writes nothing, calls no computer and returns no Pilot outcome. Every request gets an explicit outcome; the same id gives the same outcome or a later one (`unconfirmed` may become `stopped`, never back), kept as long as the id even when the run is deleted. A device command counts as stopped only once it completed with a known result. Web, desktop and phone show the outcome (`packages/i18n/src/secondfire/pilot.ts`); on the phone a bar with Stop appears while Pilot works in the chat. Web and phone name each Stop with a `stopId`. When its answer is lost they keep the id in memory (`secondfire-lost-stop.ts`) and, once the server answers again, `pilot.stopped` tells how it ended and stops nothing new. «One action had already started» stays until the person closes it. The notes Pilot writes in a chat or a message use the language of the person who pressed Stop. `pilot.chat` says whether Pilot works there, which computers never confirmed a Stop, and which bots wait for a new receiver to be accepted; a bot with private conversations offers no restart, since everyone there uses a computer of their own; clients read it again on the space change `runs`, sent when a Pilot run starts and when a Stop settles. **Restart computer** after a Pilot Stop (`restartPilotComputer`) asks the supervisor for `freefall_stop` with `force`: Docker turns off only that start from outside, under the bot's lock, without disconnecting the network, so a computer full of processes stops too; the same container then starts again. Only when Docker no longer knows it does a new computer start from the personal folder, and the answer carries `temporaryFilesLost`. When the desktop app closes, the worker's `stopRunningComputers` also takes a computer Pilot stopped, whose row still says running: it only marks it suspended, never starts it and never proves the Stop, so the next worker settles the Stop first and starts the same container. A Stop sent as a message says «Stopped» only after this outcome. Install the supervisor, API and worker together. Run `pnpm exec vitest run infra/sandboxes/supervisor/src/freefall/stop-gate.test.ts packages/adapters/src/runs/tools/freefall/pilot-admission.test.ts packages/adapters/src/runs/tools/secondfire-freefall-gate.test.ts`; `pnpm test:integration --spec=secondfire-` runs `secondfire-pilot-stop.postgres.test.ts` and the other Secondfire PostgreSQL suites (CI job «Secondfire on PostgreSQL»); `pnpm test:computer-replay` runs `secondfire-stop.docker.test.ts` on the built image with the real supervisor.

**Navigation pilot.** [Setup, limits and release checks](../secondfire-freefall-updates.md). Per-bot navigation enrollment uses the official Capturer and planner on a dedicated worker with the bot's own vision model. The dispatcher restricts the bot to the enrolled menu and exact document, rejects other tools before connector resolution and passes each vetted element through the existing effect gate. Snapshots expose only allowed entries. The computer image ships the navigation client. The Secondfire server image also includes the private worker runtime tested by the Freefall navigation job. The managed browser verifies the same page and scrolls to the reviewed document section. A pause drops the remainder. Continuous mode is off by default. No migration. Run `python3 -B infra/sandboxes/computer/secondfire-freefall/check_release.py` and `node --test packages/testkit/secondfire-navigation.mjs`.

**Model bridge.** [Rules and limits](../secondfire-freefall-updates.md#model-bridge). Freefall calls the model driving the bot's turn through a loopback address with a one-session token, so it never sees a key or a login. `guardedPilotRuntime` lends the turn as `pilotTurn()`: each extra call passes the same grant, chat rule, data level and `beforeModelCall` as the turn's own calls and reports to the same `onUsage`. The hook in `pi-telemetry.ts` keeps prompts and images out of traces. A call without a complete valid answer ends the session, because Freefall would otherwise answer its own safety check. So does a crowd of connections without the token, since dropping one could drop Freefall's. A question asked before the first plan only guesses its press: Freefall may drop it, its yes is never kept, and the model is asked again when that press comes. A yes ends with its plan. `planner.ts` passes on a click only after the model's own yes to it. `lent-model.ts` refuses external command-line programs and text-only models before any approval. `freefallModel` opens a session only for a run that began with Pilot, never for a guest, and only towards a service accepted as a receiver of the screen (`modelSession`, the same rule as the conversation's calls), read again as each session opens; every call, safety checks included, asks `pilotSession` again. Stop ends the call in progress and the session through the run's own signal and never waits for the model. Local models take the same road, and `continuous.py` refuses a session without the token. Models added by [auto-models](#auto-models--automatic-subscription-model-updates) do too, on the person's own connection only. No migration. Run `pnpm exec vitest run packages/adapters/src/runs/tools/freefall/model-bridge.test.ts packages/adapters/src/runs/tools/freefall/planner.test.ts packages/secondfire/src/runtime.test.ts` and, with the pinned Python dependencies, `tests/test_continuous.py`. With `SECONDFIRE_FREEFALL_WORKER` set to the packaged worker, `planner.test.ts` also runs the real engine, as the Freefall navigation job does. What Freefall's model says never leaves the session: the report has the ending, the steps, the last page and, for a question, fixed fields of ours.

**Pilot final reports.** A supervisor advertising `long-report` can return 48,000 UTF-16 units from a single approved document. On Freefall 0.6.0 the computer accepts an interactive document even while images load. It checks the document again, masks the latest text before shortening it, and retries only the read when the page moves. A ticking clock does not invalidate the document. Earlier callers still get at most 12,000 units. The hook in `packages/adapters/src/runtime/pi/tools/pi-runtime-tool-result.ts` keeps the start and end in the model preview after the filtered result has been offered for recovery. A gap is explicit. No change to Freefall, activation, approvals or storage. Run `python3 -B infra/sandboxes/computer/secondfire-freefall/tests/test_pilot_report.py` with the local Chromium path in `SECONDFIRE_PILOT_CHROMIUM` and `pnpm exec vitest run packages/adapters/src/runtime/pi/secondfire-pilot-preview.test.ts`.

**Pilot work.** [What it does, limits and what it does not recognize](../secondfire-freefall-updates.md#pilot-work). `pilot_work` lets Pilot do a whole job by itself in a browser of its own, on a second computer made for the job. It is offered (`pilotWorkOffered`) only in a run that began with Pilot, in the private chat of the person who asked, on a private Docker computer; bots listed for one site keep the steps set for them. The first call only proposes a card. The yes writes one row in `pilot_work`, in the transaction of the answer, tied to run, person, bot, computer, computer start and Pilot activation. It lasts ten minutes and one job, no other path reads it, and `pilotWorkGrant` reads it again before and after each gesture. Freefall proposes, `pilotVerdict` decides from what is really under the gesture: it goes on alone, asks for that one gesture, or leaves it to the person. Before each gesture `pilot.js` reads the element in Chromium's own tree, from a script world the page cannot reach, and seals window, address, element, names and position. The act carries that seal and is refused inside the page's own event when anything differs. After a yes the picture around the control must match too (`pin`). The permission lists the sites a person said yes to (`sites`): `PilotPage` refuses any other before a picture or a word of it is read, and only a card for that site adds one, up to `PILOT_SITES_MAX`; a yes to one gesture never does. From before the first page (`first_page`, op `start`) to the end of the job one process on the computer, `pilot_hold.py`, holds the browser's connection, and each step asks it through a socket of its own folder. `pilot_guard.py` stands beside it with the same connection: when the holder dies or is silent, it closes the pages, ends Chromium's network process and only then lets go. `Gate` has one rule for all tabs, those already open included: no form and no changing request leaves Chromium without a yes to it and to the site it goes to (`covered`), also between two gestures. The first one that a card can show whole stays in hand (`pilot_hand.Hand`); the others are refused and told. What left although nobody could hold it (`slipped`), or half a gesture, ends the job as uncertain; a tab that cannot be watched ends it before anything is pressed. A tab goes to an address with a question mark only from the pressed link. A step waits until every page on its way (`coming`) has arrived, because the one before it can send as it goes away; past `ARRIVE_S` it stops the loading and the outcome is uncertain (`lost`). Every document says by itself when it is over (`LEAVING`), with a request to an address inside the browser that only the gate sees, and whoever listens after it hears nothing; workers must be free again or over (`WORKER_S`). `rakazo-browser` starts Chromium without pages kept for Back and without `fetchLater`; a browser that has the second is `Unwatched`. It empties the browser's cache first, because Chromium restores a page kept for Back without asking about its requests. What a page says on a connection it keeps open passes no request, so `pilot_lines.Lines` stops the page at the call that would send or open one (a breakpoint on the function itself, in every world a script runs in), judges it and ends the call before it begins. How a function that begins again stands still differs from one Chrome to the next, so the CI job «Pilot in …» runs every `test_pilot*.py` on Chrome stable, which the bot's computer has, and on the newer Chromium of Playwright. Only a yes to a card that told of it (`line`) opens the page again (`PilotPage.reopen`), which must have the same control and words (`likeness`), and lets it talk. What Chromium says of its connections is the net under it: whatever left unseen makes the outcome uncertain. A page that opens while Pilot works may not even greet its server. `Gate.finish` ends the job: it closes every page where something was stopped, and lets go only then. `endPilotJob` (`pilot-end.ts`) asks for it at the end of the run, after a no and at an expired card, and the holder does it by itself when a person touches the screen or its time is over. Meanwhile the hook in `run-tools-computer.ts` tells the bot's other tools that Pilot is working. `front_window` (`input_guard.py`) checks that the window in front belongs to the managed browser's process, which the browser names itself, and has no dialog over it. On a computer that just came up the browser may be there before the window manager, which then puts no window in front: `bring_in_front` asks for the browser's at `start` and `open`, only while none is and no other program has one there. Right before the first page is opened (`lone` in `pilot_page.py`) the browser's window must be in front and the only one; one that comes meanwhile, or an answer of the screen that is not sure, ends the job before anything is opened. A gesture whose answer is lost is uncertain: it is never repeated and closes the work of that run. `run-tool-gate.ts` has no hook: every card is an ordinary effect, used once. Migration `20270313000000_pilot_work` adds one table that the previous release never reads, without the brand in its names so that the database rename can still be rolled back. Run `VERIFY_DATABASE=1 pnpm exec vitest run packages/adapters/src/runs/tools/freefall/secondfire-pilot-work.postgres.test.ts packages/core/src/computers/secondfire-pilot-gesture.test.ts` on a disposable migrated database and, with `SECONDFIRE_PILOT_CHROMIUM` set to a Chromium (`test_pilot_gate.py` holds every way we know to send something), `python3 -B -m unittest discover -s infra/sandboxes/computer/secondfire-freefall/tests -p 'test_pilot*.py'` (`test_pilot_window.py` also needs Xvfb, fluxbox and python3-xlib). `pnpm secondfire:measure-pilot` compares Pilot with the ordinary tools on 18 invented jobs. `secondfire-pilot.docker.test.ts` (CI job «Docker computer replay») runs whole jobs on the built computer image, also with a holder that dies and a Stop while a request waits, with the real supervisor and Freefall.

The outgoing document's signal marks the end of its script listeners. It does not order the browser's network events. A browser-wide request can arrive without a document identity. An iframe navigation alone is not evidence of a write to classify. The local navigation tests print the event order on failure with anonymous correlation numbers and without page content, addresses or raw browser identifiers. If Chromium reports a failed write before its interception, the gate still refuses it. A Fetch or XHR write to a known site counts as held when Pilot has no approval and the browser identifies it as coming from the old document of a replaced frame in the active tab. It cannot produce a confirmation card for a request that has already ended. If the local test browser disappears between discovery and the profile check, the harness closes that attempt and starts a fresh browser. Each attempt gets up to 20 seconds within a 60-second retry window, before any test steps run.

**Pilot's own computer.** [What it promises](../secondfire-freefall-updates.md#a-computer-of-its-own). The bot's commands must not reach the browser that Pilot works in, so each job has a container of its own. After the yes `startPilotBrowser` (`pilot-browser.ts`) sends `freefall_computer` to the bot's computer; the supervisor (`pilot-computer.ts`) answers with the id and the start of a new container from the same image, on a network of its own, with no folder of the bot or the server. There is no fallback: `full`, `yours` (this person has another job on), `off` and `closed` (its yes holds no more, or the keys are changing) end the job. Each start has a name that the server gives it (`start`). `keepPilotBrowser` first writes the job and that name on the run's row, in one transaction with the keyed job that turns this start off, so a start whose answer is lost, or whose server ended, is found again (`dropPilotBrowser`), then the computer, while the permission exists, and from then on `pilotRef` addresses every request of the job, its end included, to that container and to that start of it. `ownScreen` and `pilotWorkGrant` go on checking the bot's own computer, which is the one a Stop burns. The supervisor runs `freefall_pilot` only there (`isPilotComputer`), and the permission names the start with `inOwnBrowser`, so a server and a job of a version where Pilot worked in the bot's own browser never go on with this one. Its labels name Pilot, the installation, the bot's container with its start, the job, its person and this very start, which gives the computer and the network their names: the same job can ask again also when Docker never answered for the first network. The 45 seconds of a start count from the request (`startPilotBrowser`), and what a start leaves goes afterwards. Its network carries the first two of these labels (`pilotNetworkLabels`). Every removal finds by them, reads them again on Docker's own id right before (`isOurs`) and removes by that id, never by a name; `tidy` removes what no job has, networks included, until Docker did it. A closing that names no start, from an earlier version, reaches only a computer without that label (`keyOf`), never the next one of the same job. A start that ended before it arrived is remembered (`over`), so it turns nothing on; a supervisor that restarted knows nothing of it, and there the closing of that start, which the server keeps for ten minutes, turns the computer off, and what Docker was asked for and did not answer yet is waited for (`late`), for a minute at most (`ASKED_MS`), before Docker is asked what is there and anything is called gone. An answer of Docker's that was lost says nothing of what it still creates: `turnOff` in `pilot-browser.ts` keeps the closing of a start nobody heard of for ten minutes (`MAY_COME_MS`), and `sweepPilotBrowsers` has `tidy` look again every ten (`LOOK_MS`). `freefall_stop` with `check` calls Pilot's own gone only once Docker does not know it. So Stop (`stop-gate.ts`) removes it before it answers. It looks for one only when the server says that a job was beside that start (`BurnedStart.beside`, header `x-secondfire-pilot-beside`) or this supervisor turned one on there (`pilotMayBeBeside`): the Stop of any other bot asks Docker nothing more. No other route reaches it: `isRakazoContainer` (`identity.ts`) refuses it. It goes off with the job, with the bot's computer, with the supervisor's process (`tie`), when a supervisor starts (`sweepPilotBrowsers`) and after 35 minutes on its own; Docker then removes it. On the server `closePilotBrowser` is the one way to turn it off: it names the container, and the keyed job `pilot.turn-off` (`packages/adapter-kit/src/secondfire-pilot-closing.ts`), one for each start, written before the start and again at each attempt, asks until it is gone. `pilot.close-browser` is its name in earlier versions: it is read in both ways they wrote it, and never written. On the supervisor a time limit for each container (`limits`) stays until Docker says so. [All the ways to see it and to turn it off](../secondfire-freefall-updates.md#who-can-see-it-and-who-can-turn-it-off) are listed there. `SECONDFIRE_PILOT_COMPUTERS` limits how many are on for each installation; a wrong value is logged and counts as two, and one person has at most all but one. Only the supervisor that holds the lock on `pilot-supervisor.lock` in the data folder (`holdPilot`) does anything about them: `engine.ts` asks for it before every start, step, end and Stop with one beside, and another one answers 409 `pilot_elsewhere`. During the job `screenUrl` and `preview` give the person whose job it is Pilot's screen to look at (`secondfire-pilot-screen.ts`), by the one rule `screenFor`, and `screen-proxy.ts` asks at every request whether a link still shows the browser that person should see, for the same sign-in (`pilotLinkHolds`). The web server (`apps/web/server/secondfire-pilot-screen.ts`) says what each request on such a link is for and sends the cookie in `SCREEN_VISITOR_HEADER` only for its page; `askedToUpdate` answers an app that shows no key, `staysHere` drops a redirect of the computer, and Caddy keeps both headers out of its log. The API (`openPilotScreen`) opens the page for the browser of the sign-in, or for the app that shows the key of the link in `SCREEN_KEY_HEADER`, and gives it a ticket; the connection of the page, whose sandbox sends no cookie, takes the ticket and works once. Tickets that work once are rows of `verification`, hashed; of the key only the hash is kept, in the sealed link. The app keeps it in memory by the address it opens (`secondfire-screen-key.ts`), and a window that loads its page again by itself counts as one that dropped, since iOS and Android may then leave the header out. A screen that drops is loaded again from the same link, and every load gets a new ticket: `apps/web/e2e/computers/secondfire-pilot-screen.spec.ts` tries it in Chromium, Firefox and WebKit (`playwright.secondfire-screen.config.ts`, **Pilot's screen in every browser** on GitHub). A link to a bot with Pilot is sealed for a purpose of its own (`sealedFor`), so an earlier server refuses it. `pilotBrowserOn` reads Pilot together with the lease that every look at a screen needs, so a bot with Pilot off costs no more trips to the database, for the link, the picture or the check of every second. Migration `20270317010000_secondfire_pilot_browser` adds one nullable column that the previous release never reads, with an index for Stop that is empty while Pilot is off. Run `VERIFY_DATABASE=1 pnpm exec vitest run apps/api/src/computers/secondfire-pilot-screen.postgres.test.ts` on a disposable migrated database and `pnpm exec vitest run infra/sandboxes/supervisor/src/freefall`; the whole of it runs in **Docker computer replay**.

**Pilot sign-in, sends and history.** [What they promise and what they do not](../secondfire-freefall-updates.md#a-saved-login). A password field makes `enterLogin` look for the one vault login chosen for this bot, space and exact origin (`siteLogin`); its values go from the vault to the computer in one command (`login`), where `pilot_send.Login` puts random marks in the page and the real words only in the one request already stopped by the gate. What came of it is one of `tried`, `refused` and `unknown`, decided by `loginCame` in `pilot-session.ts` alone, kept with the step (`pilot_work.steps`, `login.came`) and told in the report as `logins`. `refused` is an answer from 400 to 499 to that request, also when the rest is in doubt. An explicit engine question about a login always takes a one-time card (reason `engine`). A standing yes for a login is a row of its own (`pilot_logins`), pinned to the credential and its last change; `secondfire-standing.ts` writes it only from a card that offered it. A press that sends a form carries a `draft`: the card shows it whole, its seal is compared before the press and `pilot_draft.Draft` compares the request as it leaves, value by value: only what the card showed (`fields`) or told of (`unseen`) may go. Anything else is `differs`: that very request stays in hand in the browser and a second card shows it (`hand`, `adds`). Its yes is the operation `send`, which looks at the page again, lets out that request and presses nothing. It waits ten minutes at most (`WAITS_S`), and `void` tells why one did not leave. The step holds its name, never its content. Chromium sends a request again by itself when it went out on a connection that was there before, and no tool tells. So that browser reaches the internet only through `pilot_passage.py`, a process beside it that the launcher starts with it (`SECONDFIRE_PILOT_BROWSER`, set only on Pilot's own computer). `Gate.clear_way` tells it `SEND` right before a request goes, and `Gate.answer` tells it `KNOWN` once its end is known: in between, a site whose connection breaks is shut, for the connections it has and for new ones (`Passage.shut`). It lets nothing through once the process that holds the browser is gone without a word. It also looks names up itself and connects only to public addresses (`public`). `passage_of`, before the first page, reads from the browser that is open that it was started with this way out and no other (`ONLY_WAY`). `Gate.once` stops the very same request a second time, which makes the outcome uncertain (`again`). The image says that it does so with its label `secondfire.pilot.fresh`: without it the supervisor starts no computer of Pilot, and without `fresh` in `PILOT_KNOWS` the server uses none. Each action writes a row in `pilot_history` before it starts; a row still `started` when its run is over is told as uncertain. Migration `20270315000000_pilot_history_and_logins` adds these two tables and nothing else, with space row security, and the previous release never reads them.

**Sign-in cleanup.** `packages/adapters/src/secrets/secret-cleanup.postgres.test.ts` counts `pilot_sign_ins.ciphertext` and `pilot_person_sign_ins.ciphertext` as local ciphertext. Only the app-encrypted store may collect, read or write it, including a write with an already prepared list. The vault data key or the app key seals it locally. Removing a person, bot, space or saved login deletes the linked rows by cascade. The PostgreSQL job in `.github/workflows/secondfire-checks.yml` runs this inventory and `packages/adapters/src/runs/tools/freefall/secondfire-pilot-work.postgres.test.ts` on each proposal to check both constraints.

**Pilot's kept sign-ins and files.** [What is kept, when and for how long](../secondfire-freefall-updates.md#staying-signed-in). The browser of a job starts empty. A saved login with a yes for good can leave how its site knows it to the next job (`pilot-sign-ins.ts`): `claimSignIn` ties it to the job that signed in, `end` asks the computer for it by site (`keep`), and `start` gives it back (`signIn`) for the site of the first page alone, where `first_page` puts it once the hold is on. `pilot_kept.py` takes only host-only, https, script-hidden cookies, and `hidden` covers in all a step tells every such value of the job, which the gate hears in each answer (`gate.secrets`). `styled` asks Chromium itself (`DOMSnapshot`) what it draws as text: when any sign of such a value may come from a style, whatever stands beside it, `coverable` in `pilot_page.py` gives no picture (`freefall_no_page`), as nothing could cover it. `ruled` in `pilot_kept.py` gives each cookie its `SameSite`, or `Lax`, as it is taken and again as it is put back: what an earlier version kept may have none. It keeps nothing of a browser whose process is not proven gone, and `leave_none` in `pilot_end.py` lets go only of one where no page or worker is left. The tab that stays (`own`) opens before the others close, so the end never empties a tab of its own. In `pilot_sign_ins` there is one row for each login and bot, sealed with the vault's key and tied to `vault_credential_bots`, the login's last change, Pilot's activation, the yes and the job. `held` in `secondfire-pilot-sign-ins.ts` locks Pilot for the bot first, as turning it off does, then the job, the login and the yes, so each change comes before or after a read or a write, never between, and no two of them wait for each other. The yes takes the row along (`ON DELETE CASCADE`), any change of the login does by the trigger `pilot_end_sign_ins`, and `handPilotSignIn` asks again after unsealing. It writes in `pilot_work.handed` which yes the browser goes by (`pilot_logins.grant_id`, new with every yes), and `pilotWorkGrant` ends the job at its next step once that yes, its login or its link to the bot is gone, or the organization allows no such yes. `pilot_work.turn` is the order of two jobs. Nothing but `pilot-sign-ins.ts` reads the table, no Prisma model names it, and a space transfer skips it. `apps/api/src/cli/content-encryption.ts` begins every key change with `beginPilotKeyChange`: a connection of its own keeps a second command out, and one transaction, under the lock `pilot_key_changes`, refuses while a job is open (`PILOT_JOB_OPEN`, as for `pilotAtWork`: from the yes on, also while the run is queued), writes the command in `pilot_key_change` and deletes what is kept. Its `end` takes the command off again, with those in `ENDS`; when it broke off the name stays, and Pilot stays closed. `pilotKeysStay` reads that row under the same lock, shared: `propose` asks it before a card, `answerPilotWork` in the transaction that begins the job, `keepPilotBrowser` right before a computer is asked for, together with the ten minutes of the job, and `going` before anything that is kept is written or taken. So no job goes on across a change, and nothing has to hold the keys during a gesture. The table has always one row, so whoever cannot read it takes the keys for changing. Migration `20270326000000_pilot_key_change` adds it; the previous release does not read it: end its jobs before you change keys. A login that no card asked about leaves only while its yes still stands right before (`stands` in `pilotPage`). A yes is known by `grant_id`, never by its time. A refusal ends the standing yes and the row, in one transaction (`settlePilotSignIn`); a password field after any other ends what was kept and counts a doubt, never for what an earlier job kept. Nothing says that a login got in. A login by a card goes by that card alone; `savePilotLogin` names a yes by the card where it was said, so the login of that card goes by it too. `settlePilotLogin` in `secondfire-pilot-logins.ts` alone decides what becomes of the yes: a refusal ends it, and so does a doubt in two jobs in a row. The count is `doubted_by` in the row of the yes, and `clearPilotDoubt` begins it again at the sure end of a job where nothing spoke against its login, and only when it is still the doubt that this job had found (`doubt` in its step, from `pilotLoginTurn`): a late end leaves the doubt of a job that went after it. By one yes one login leaves at a time: `pilotLoginTurn` writes the job in `trying` right before the request (`stands`), `endPilotAttempt` takes it off with all that came of the login in one transaction, except for a job that found a doubt, which `endPilotWork` frees with its own end, and whoever finds the name of a job that is over counts a doubt for it. `asks_again` in `pilot_page.py` tells a page that still asks for a password once it stays so (`wrong`): a doubt too. The history tells the end by `yesEnded`, a field beside words that the version before knows (`login`, `skipped`), and reads `always`, the word an earlier one writes, as the same; `pilotHistory` leaves out a line with a word that the contract does not have. The trigger `pilot_new_yes` gives a row the name of its yes as `id`, so what the version before writes late, on the `id` it had looked up, never lands on a newer yes, and clears both columns whenever the yes is given again, whichever version writes it. `freefallRules.remove` answers `NOT_FOUND` when nothing went, and does nothing while Freefall is off. `thisYes` is the one place that ends a yes by its name. Migrations `20270322000000_pilot_login_doubt` and `20270323000000_pilot_login_attempt` add the columns, `20270324000000_pilot_one_name_for_a_yes` the trigger, and the deferred `20270325000000_pilot_login_without_proof` takes away `proof`, which nothing uses any more. Files: `end` with `files` closes the browser, proves that its process is gone and names the downloads; the supervisor (`pilot-files.ts`) counts them again and passes them to `Downloads/Pilot` of the bot's computer, on the very start the job belongs to. A supervisor tells what it knows (`PILOT_KNOWS`) with each computer, and the server sends a new field only to one that knows it; `end` ignores a field it does not know. Migration `20270319000000_pilot_sign_ins` adds one table that the previous release never reads, `20270319120000_pilot_sign_in_order` the columns of that order and the trigger; it empties the table with `TRUNCATE`, because a `DELETE` of an owner under forced row security would leave the rows. An end that is not sure says why in fixed words (`DOUBTS` in `pilot_end.py`, `PILOT_DOUBTS` in the contract), which only the log gets (`pilot.end_unsure`). What an earlier version left there is not read.

**The person's turn in Pilot's browser.** [What it promises](../secondfire-freefall-updates.md#the-person-signs-in). When a job ends because its own site asks to sign in, `personTurn` (`pilot-turn.ts`) ends that computer with all it held and starts another for the same job. `pausePilotWork` stops the clock of the job, `openForPerson` opens the page in an empty browser, which gets no kept sign-in because nothing holds what it sends, and the plan of the card carries `signIn`. Opening it starts no holder, so nothing of Pilot stays attached to it. `pilotBrowserOn` tells the open turn (`turn`) with the lease: only then does `pilotScreenLink` give an interactive link, on the computer of Pilot, and `pilotPictured`, `assertNoPilotTurn` and the previews refuse. `answerPilotTurn` answers the card from the window. `takeBack` ends the person's keyboard and mouse. Then `afterPerson` ends that computer (`closePersonBrowser`), and only when it is gone turns on an empty one for the same job. `end` with `theirs` answers with the cookies a browser would send to the job's exact address and that can be kept out of texts and pictures (`pilot_kept.passes`), and `start` puts them in the new one (`hand`) once the hold is on. They are in the memory of the worker for that moment, in no row and no log; `take` never keeps one that names of a company share. A browser that a person had is marked in `secondfire_pilot_runs.browser` (`person`) from before it starts until it is confirmed gone, and as long as it is, `theirs` of `pilotBrowserOn` leaves only the person's own interactive link: no picture, no view and no recording. `closePersonBrowser` writes `closed` on the card only once it is gone, and so does the job when it was the one to turn it off. `pilot.leave` for the site of an open turn (`leaveSite` in `pilot-end.ts`) queues that closing in its own transaction with the `card` still to be answered, then does it all at once: `answerLeft` gives the screen back and answers the card with a no, and the browser is closed. `closePilotBrowserLater` does the same from the queue when the server ended before, or when either failed, until the card has its answer. Each way to end the turn ends the very hold on the screen that the person had (`freeScreen`), never the one of now: whichever comes first of `leavePilotSite` and `answerPilotWork` writes its `lease` in `secondfire_pilot_runs.browser` (`endPilotHold`), the other one leaves it as it is, and the closing and a Stop (`pilotTurnScreens`) read it there. When the page leads to another site after the person, the job ends (`led`). The supervisor ends the turn by itself after `PILOT_TURN_MS` and twenty seconds (`beginPilotTurn`); one that does not know how (`person` in `PILOT_KNOWS`) is not asked for a turn. When the end of a job is lost, its last action goes to `unknown`, never to `done` (`lastInDoubt`). A second request in the same job is `still` (`pilotTurnTaken`), and a login that worked asks nobody (`again`). A no, an expired card and an attempt that was cut off end in `settlePilotWork`, which keeps nothing. What the site gave is kept in `pilot_person_sign_ins` by person, bot and site, under the same rules as a saved login's: `going` locks Pilot for the bot and then the job, and `handPilotPersonSignIn` asks again after unsealing. `leavePilotSite` takes the job first as well, ends one whose browser was given that (`PILOT_HANDED`), and marks every other one on that site `left`, so that a turn that is not over yet keeps nothing. One site has one sign-in: `keepPilotPersonSignIn` and `keepPilotSignIn` delete the other kind as they write theirs, never before, and what is written is no job's any more. A site that asks for a password loses what this job was given (`asksAgain`) before a saved login is used there, so nothing of a one-time login takes its place. `leavePilotSite` deletes the row, and a job that has none writes nothing. `pilot.signIns` lists the sites and `pilot.leave` takes one away. Migration `20270321000000_pilot_person_sign_ins` adds that table and a column with a default to `pilot_history`; the previous release reads neither. The words of card and window are in `packages/i18n/src/secondfire/pilot-turn.ts`, for web and phone. Every request to Pilot's browser names the start of Pilot's own computer, the hand-back included. A Stop in the person's turn also gives the bot its screen back (`endHeldTurns` in `pilot-stop.ts`), or the next job would find it in the person's hands.

**Screen navigation.** [Set up a read-only account and a list of tab titles](../secondfire-freefall-updates.md#remote-desktop-on-a-canvas). The optional `screen` enrollment requires an interactive run and the pinned vault login first. An isolated world ties the resulting canvas to this run. One separate approval starts the official planner for a single destination. Stop discards queued input. The browser checks the exact origin, title, screen revision, focus, deadline and allowed gestures before dispatch. Screen assignments also require a fixed application viewport and a reviewed native pixel digest per title. Only the cropped application reaches the worker. A mismatch ends the approval and requests a fresh step. Rebuild the worker, supervisor and browser together. Older title-only settings are rejected. Account permissions enforce read-only access. No migration. Run `node packages/testkit/secondfire-login.mjs local` with the pinned worker dependencies.

**Saved login.** One ten-minute, one-use approval covers opening the page if needed, filling both fields and pressing the named button. The owner's pending response reads the visible username from the explicitly assigned item in the active vault. Stored messages and effects carry a placeholder and an account fingerprint instead of the username. Missing and unassigned logins use separate messages in the shared language catalog. For a closed site, an isolated Chromium context uses the browser's user agent and proxy. Read only the bounded initial HTML response, before redirects or scripts, without session cookies. Bind the form to the browser and run independently of unrelated tab changes. Recheck the screen, assignment, item version and form before input. A changed form requires fresh consent. Disconnect the recorder before clicking with one-use markers. CDP substitutes credentials only in the matching paused same-origin POST. Allow 301, 302 and 303 only when the next request is the linked bodyless HTTPS GET. Block 307 and 308. Audit uncertain dispatches and never retry them. No grant or run-only item applies. Enrolled remote bots use redacted text snapshots instead of screen captures. No migration. Run `node --test packages/testkit/secondfire-login.mjs` with Python 3, OpenSSL and the workspace Playwright Chromium installed. The test starts a temporary local HTTPS site and proxy. The `SECONDFIRE: freefall-engine` hook in `.github/workflows/playwright.yml` reuses Chromium in the first web shard. `packages/testkit/secondfire-login.py` drives the host's request gate.

**Local window.** The offline page names the company and document headings before the isolated panel fills them with the selected example. The main process checks both values again before accepting the result.

**Attribution.** Both packages ship the upstream MIT license and a collection of the actual wheel and runtime notices. The desktop Help menu reveals the local file. The offline protocol suite checks those notices against the installed files.

**Interruption.** Each bot capture and dispatch checks the current run's screen lease and bot assignment. An XInput2 guard checks for activity on the bot display during the operation. The X11 idle counter covers the interval between preview and execution. Missing display information or any interruption blocks dispatch.

**Shared boundaries.** The supervisor passes managed commands and saved logins over stdin. The approval pause keeps the original transaction and redaction rules. Standing permissions are resolved from the stored effect and saved only after the answer wins the claim. The device list offers an enrolled bot only its assigned offline window. The desktop build runs the staging script from the product packaging profile.

**Tests.** `pnpm exec vitest run packages/adapters/src/runs/tools/secondfire-freefall-gate.test.ts infra/sandboxes/supervisor/src/page-browser-route.test.ts packages/db/src/computers/secondfire-freefall-rules.test.ts`. The guide also covers the migrated database, offline Xvfb image and the isolated Electron window. Run `pnpm exec vitest run apps/desktop/src/main/freefall/access.test.ts apps/desktop/src/main/this-computer/host-computer.test.ts` for personal device checks and `pnpm exec vitest run apps/mobile/lib/computers/computer-screen.test.tsx apps/web/src/pages/shell/computers/secondfire-proposal-ui.test.tsx apps/web/src/lib/locale/trial-it-copy.test.ts` for cards, localized messages and results.

### Secondfire files

- `apps/mobile/components/computers/secondfire-login-summary.tsx`
- `apps/web/src/pages/shell/computers/secondfire-login-summary.tsx`
- `apps/desktop/freefall/desktop.py` — Stage the private interpreter for desktop and server builds. The Linux x64 build tool has a manylinux-only wheel tag.
- `apps/desktop/freefall/panel.js`
- `apps/desktop/freefall/record.html`
- `apps/desktop/freefall/verify-window.mjs`
- `apps/desktop/src/main/freefall/access.test.ts`
- `apps/desktop/src/main/freefall/access.ts`
- `apps/desktop/src/main/freefall/notices.ts`
- `apps/desktop/src/main/freefall/protocol.ts`
- `apps/desktop/src/main/freefall/window.ts`
- `apps/desktop/src/main/locales/secondfire-freefall.ts`
- `apps/mobile/lib/computers/secondfire-engine-cases.ts`
- `docs/secondfire-freefall.md`
- `docs/secondfire-freefall-notices.md`
- `docs/secondfire-freefall-updates.md`
- `infra/sandboxes/computer/secondfire-freefall/bridge.py`
- `infra/sandboxes/computer/secondfire-freefall/check_release.py`
- `infra/sandboxes/computer/secondfire-freefall/continuous.py`
- `infra/sandboxes/computer/secondfire-freefall/worker.Dockerfile`
- `infra/sandboxes/computer/secondfire-freefall/screen.js`
- `packages/adapters/src/runs/tools/freefall/planner.ts`
- `packages/adapters/src/runs/tools/freefall/planner.test.ts`
- `packages/adapters/src/runs/tools/freefall/model-bridge.ts`
- `packages/adapters/src/runs/tools/freefall/model-bridge.test.ts`
- `packages/adapters/src/runs/tools/freefall/model-call.ts`
- `packages/adapters/src/runs/tools/freefall/model-check.ts`
- `packages/adapters/src/runs/tools/freefall/lent-model.ts`
- `packages/adapters/src/runtime/pi/models/secondfire-retired-credential.test.ts`
- `packages/adapters/src/runs/tools/freefall/screen.ts`
- `packages/testkit/secondfire-pilot.mjs`
- `apps/api/src/computers/secondfire-pilot-routes.ts`
- `apps/api/src/computers/secondfire-pilot-turn.ts` — The person is done, or skips, from the window, or leaves the site during their turn.
- `packages/adapters/src/runs/tools/freefall/pilot-choice.ts`
- `packages/adapters/src/runs/tools/freefall/pilot-admission.ts`
- `apps/api/src/computers/secondfire-pilot-wake.postgres.test.ts`
- `packages/adapters/src/runs/tools/freefall/pilot-admission.test.ts`
- `packages/adapters/src/runs/tools/freefall/pilot-stop.ts`
- `packages/adapters/src/runs/tools/freefall/pilot-turn.ts` — Lends Pilot's browser to the person when only they can sign in, and takes it back.
- `packages/adapters/src/runs/tools/freefall/secondfire-pilot-stop.postgres.test.ts`
- `packages/contracts/src/computers/secondfire-pilot.ts`
- `packages/db/prisma/migrations/20270302000000_secondfire_pilot_bots/migration.sql` — Tenant reads by space, writes only through the system role.
- `packages/db/prisma/migrations/20270305000000_secondfire_pilot_stops/migration.sql` — Additive. Each Pilot run's computer start, each Pilot Stop request by chat, each computer's outcome, and each burned start by computer with the computer's proof that it ended.
- `packages/db/src/computers/secondfire-pilot-choice.ts`
- `packages/db/src/computers/secondfire-pilot-guest.ts` — Takes Pilot from the bots of a member who becomes a guest.
- `packages/testkit/secondfire-screen.mjs`
- `infra/sandboxes/computer/secondfire-freefall/navigation.js`
- `infra/sandboxes/computer/secondfire-freefall/tests/test_continuous.py`
- `infra/sandboxes/computer/secondfire-freefall/pilot.js` — Reads and seals what is under a gesture, and lets only that gesture through.
- `infra/sandboxes/computer/secondfire-freefall/pilot_client.py` — The line to the browser, the names of sites, and what can end a step early.
- `infra/sandboxes/computer/secondfire-freefall/pilot_draft.js` — Reads in the page what a press would send: what a person sees, what the page hides and the form as the browser would send it.
- `infra/sandboxes/computer/secondfire-freefall/pilot_draft.py` — Reads the request that leaves, against the draft a person said yes to. The rule is closed: what was not shown or told stops it.
- `infra/sandboxes/computer/secondfire-freefall/pilot_end.py` — How a step ends and how the job does: which pages are closed, and whether that is sure.
- `infra/sandboxes/computer/secondfire-freefall/pilot_gate.py` — Holds what the pages send, from the first page of a job to its end.
- `infra/sandboxes/computer/secondfire-freefall/pilot_guard.py` — Closes everything when what holds the browser dies or is silent.
- `infra/sandboxes/computer/secondfire-freefall/pilot_hand.py` — The one request that waits in the browser for a yes, and what must still be true when the yes comes.
- `infra/sandboxes/computer/secondfire-freefall/pilot_hold.py` — The process that holds the browser for a whole job, and the socket each step asks it through.
- `infra/sandboxes/computer/secondfire-freefall/pilot_kept.py` — What outlives the browser of a job: cookies of the saved logins, and downloads.
- `infra/sandboxes/computer/secondfire-freefall/pilot_lines.py` — Stops what a page would say on WebSocket, WebRTC and WebTransport, and tells what could not be stopped.
- `infra/sandboxes/computer/secondfire-freefall/pilot_opened.py` — Whether a click did nothing but open the page of its link, so that what was stopped is only of that page.
- `infra/sandboxes/computer/secondfire-freefall/pilot_own.py` — Whether a stopped request carries something of the job, or cannot be read. Then its page is closed, whoever it was for.
- `infra/sandboxes/computer/secondfire-freefall/pilot_page.py` — One look, check or gesture of Pilot on the managed page.
- `infra/sandboxes/computer/secondfire-freefall/pilot_send.py` — The saved login in the one request that signs in, and whether the open browser has only one way out.
- `infra/sandboxes/computer/secondfire-freefall/pilot_passage.py` — The one way out of Pilot's browser: a request goes out once, and to no private address.
- `infra/sandboxes/computer/secondfire-freefall/pilot_work.py` — Drives the unchanged Freefall for one job.
- `infra/sandboxes/computer/secondfire-freefall/tests/pilot_lab.py`
- `infra/sandboxes/computer/secondfire-freefall/tests/pilot_event_order.py`
- `infra/sandboxes/computer/secondfire-freefall/tests/test_pilot_document.py`
- `infra/sandboxes/computer/secondfire-freefall/tests/browser_guard.py` — Ends a test's browser and its profile with whoever started it.
- `infra/sandboxes/computer/secondfire-freefall/tests/test_pilot_lab.py`
- `infra/sandboxes/computer/secondfire-freefall/tests/pilot_facts.json` — What the reader must find under each hostile control, for the browser test and the core test alike.
- `infra/sandboxes/computer/secondfire-freefall/tests/test_pilot.py`
- `infra/sandboxes/computer/secondfire-freefall/tests/test_pilot_hostile.py`
- `infra/sandboxes/computer/secondfire-freefall/tests/test_pilot_gate.py`
- `infra/sandboxes/computer/secondfire-freefall/tests/test_pilot_slow.py` — Pages that answer late, or never.
- `infra/sandboxes/computer/secondfire-freefall/tests/test_pilot_window.py`
- `infra/sandboxes/computer/secondfire-freefall/tests/test_pilot_login.py`
- `infra/sandboxes/computer/secondfire-freefall/tests/test_pilot_kept.py`
- `infra/sandboxes/computer/secondfire-freefall/tests/test_pilot_report.py`
- `infra/sandboxes/computer/secondfire-freefall/tests/test_pilot_back.py` — What is left in the browser after the person had it.
- `infra/sandboxes/computer/secondfire-freefall/tests/test_pilot_first.py` — What the first page of a job may do as it opens.
- `infra/sandboxes/computer/secondfire-freefall/tests/test_pilot_closing.py` — Tabs a page wrote into are gone before a job calls its pages closed, and tabs that have nothing to do with it stay.
- `infra/sandboxes/computer/secondfire-freefall/tests/test_pilot_draft.py` — The rule on invented requests, without a browser.
- `infra/sandboxes/computer/secondfire-freefall/tests/test_pilot_hand.py` — A request that waits: it leaves once and as it was shown, or never.
- `infra/sandboxes/computer/secondfire-freefall/tests/test_pilot_hold.py` — The real process and its guard, ended in every way.
- `infra/sandboxes/computer/secondfire-freefall/tests/hold_here.py` — Starts that process on this machine for its test.
- `infra/sandboxes/computer/secondfire-freefall/tests/test_pilot_send.py`
- `infra/sandboxes/computer/secondfire-freefall/tests/test_pilot_lines.py`
- `infra/sandboxes/computer/secondfire-freefall/tests/test_pilot_once.py`
- `infra/sandboxes/computer/secondfire-freefall/tests/test_pilot_passage.py`
- `infra/sandboxes/computer/secondfire-freefall/tests/test_pilot_way.py`
- `infra/sandboxes/computer/secondfire-freefall/tests/test_pilot_opened.py`
- `infra/sandboxes/computer/secondfire-freefall/tests/test_pilot_own.py`
- `infra/sandboxes/computer/secondfire-freefall/tests/test_pilot_outcome.py` — Every mix of what can go well, wrong or unknown in one step, without a browser.
- `infra/sandboxes/computer/secondfire-freefall/input_guard.py`
- `infra/sandboxes/computer/secondfire-freefall/install.sh`
- `infra/sandboxes/computer/secondfire-freefall/login.js`
- `infra/sandboxes/computer/secondfire-freefall/page_host.py`
- `infra/sandboxes/computer/secondfire-freefall/stage.py`
- `infra/sandboxes/computer/secondfire-freefall/target.js`
- `infra/sandboxes/computer/secondfire-freefall/tests/image.py`
- `infra/sandboxes/computer/secondfire-freefall/tests/record.html`
- `infra/sandboxes/computer/secondfire-freefall/tests/test_bridge.py`
- `infra/sandboxes/supervisor/src/freefall/secondfire-engine-cases.ts`
- `infra/sandboxes/supervisor/src/freefall/engine.ts`
- `infra/sandboxes/supervisor/src/freefall/image.ts`
- `infra/sandboxes/supervisor/src/freefall/stop-gate.ts`
- `infra/sandboxes/supervisor/src/freefall/stop-gate.test.ts`
- `infra/sandboxes/supervisor/src/freefall/pilot-work.ts`
- `infra/sandboxes/supervisor/src/freefall/pilot-computer.ts` — Turns Pilot's own computer on for a job, and off whatever happens. Only its empty SQLite lock uses an in-memory journal. The file stays exclusively locked across processes without a sidecar that changes when the supervisor restarts.
- `infra/sandboxes/supervisor/src/freefall/pilot-computer.test.ts`
- `infra/sandboxes/supervisor/src/freefall/pilot-files.ts` — Passes the downloads of a job to the bot's computer.
- `infra/sandboxes/supervisor/src/freefall/pilot-files.test.ts`
- `apps/api/src/messaging/secondfire-pilot-stop-reply.ts`
- `packages/testkit/src/computers/secondfire-stop.docker.test.ts`
- `packages/adapters/src/runs/tools/freefall/approval.ts`
- `packages/adapters/src/runs/tools/freefall/card.ts` — Check organization policy once when building the approval card and send a private notification for computer proposals.
- `packages/adapters/src/runs/tools/freefall/computer-access.ts`
- `packages/adapters/src/runs/tools/freefall/login.ts`
- `packages/adapters/src/runs/tools/freefall/navigation.ts`
- `packages/adapters/src/runs/tools/freefall/navigation.prompt.ts`
- `packages/testkit/secondfire-navigation.mjs`
- `packages/adapters/src/runs/tools/freefall/personal.ts`
- `packages/adapters/src/runs/tools/freefall/secondfire-engine.prompt.ts`
- `packages/adapters/src/runs/tools/freefall/secondfire-engine.ts`
- `packages/adapters/src/runs/tools/freefall/status.ts`
- `packages/chat-ui/src/pilot/secondfire-engine-card.ts`
- `packages/contracts/src/computers/secondfire-engine.ts`
- `packages/db/src/computers/secondfire-freefall-access.ts`
- `packages/db/src/threads/approval/secondfire-standing.ts`
- `packages/testkit/secondfire-login.mjs`
- `packages/testkit/secondfire-login.py`
- `packages/db/prisma/migrations/20270322000000_pilot_login_doubt/migration.sql` — Additive. When a yes for good ends by a count.
- `packages/db/prisma/migrations/20270323000000_pilot_login_attempt/migration.sql` — Additive. One login at a time by a yes for good.
- `packages/db/prisma/migrations/20270324000000_pilot_one_name_for_a_yes/migration.sql` — Trigger, a key that follows, and rows renamed. Two versions name a yes for good alike.
- `apps/api/src/cli/content-encryption.ts` — Refuses to change keys while Pilot works, keeps Pilot closed until the change is finished, and lets one change run at a time.
- `docs/content-encryption.md` — Says what a key change does to the kept sign-ins of Pilot, and when it is refused.
- `apps/api/src/cli/secondfire-content-encryption.postgres.test.ts`
- `apps/api/src/computers/secondfire-pilot-screen.ts` — Who sees Pilot's browser, and for how long.
- `apps/api/src/computers/secondfire-pilot-screen.postgres.test.ts`
- `apps/web/server/secondfire-pilot-screen.ts` — What the web server adds for Pilot's own screen: who asks, for what, and the ticket of the page.
- `apps/web/server/secondfire-screen-visitor.test.ts` — Uses the shared deferred promise to hold responses until access is checked again.
- `apps/mobile/lib/computers/secondfire-screen-key.ts` — The key that the app shows with a link to a screen.
- `apps/mobile/lib/computers/secondfire-screen-key.test.ts`
- `packages/i18n/src/secondfire/screen-update.ts` — What a page of the web server says to an app that is too old, or on Android. Plain words, since that server loads no catalog.
- `packages/core/src/node/secondfire-pilot-screen.ts` — What a link to the screen of a bot with Pilot is bound to.
- `packages/core/src/node/secondfire-pilot-screen.test.ts`
- `packages/db/prisma/migrations/20270317010000_secondfire_pilot_browser/migration.sql` — Which computer a job has.
- `packages/db/prisma/migrations/20270319000000_pilot_sign_ins/migration.sql` — Additive.
- `packages/db/prisma/migrations/20270319120000_pilot_sign_in_order/migration.sql` — Additive. A no or a changed login ends what was kept at once.
- `packages/db/prisma/migrations/20270321000000_pilot_person_sign_ins/migration.sql` — Additive.
- `apps/api/src/computers/secondfire-pilot-restart.ts` — Restart after a Pilot Stop: the same container, or a new computer only when that one is gone.
- `packages/adapters/src/runs/tools/freefall/pilot-work.ts` — From the call to the card, and from a yes to the work it allows.
- `packages/adapters/src/runs/tools/freefall/pilot-session.ts` — One Freefall session and each of its gestures.
- `packages/adapter-kit/src/secondfire-pilot-closing.ts` — The job in the database that turns one computer off until it is gone.
- `packages/adapters/src/runs/tools/freefall/pilot-browser.ts` — Turns that computer on for a job, and off again: the one way the server does it.
- `packages/adapters/src/runs/tools/freefall/pilot-browser.test.ts`
- `packages/adapters/src/runs/tools/freefall/pilot-sign-ins.ts` — Seals and opens how a site knows a saved login, for one bot and person.
- `packages/adapters/src/runs/tools/freefall/pilot-end.ts` — The end of a job: what the computer closed, and what the history and the card say of it.
- `packages/adapters/src/runs/tools/freefall/pilot-work.prompt.ts`
- `packages/adapters/src/runs/tools/freefall/saved-results/pilot-preview.ts`
- `packages/adapters/src/runs/tools/freefall/saved-results/pilot-result.ts` — Gives back a saved result of Pilot only when it surely holds no word of Freefall's model: the mark of new results, or a message of the system. Anything else becomes a fixed sentence.
- `packages/adapters/src/runs/tools/freefall/saved-results/without-said.ts` — Takes the words out of a result kept as an object, for the replay of an approved call.
- `packages/adapters/src/runs/tools/freefall/saved-results/system-results.ts` — The system's own messages that can stand for a result of Pilot, compared whole.
- `packages/adapters/src/runtime/pi/secondfire-pilot-words.test.ts`
- `packages/adapters/src/runtime/pi/secondfire-pilot-preview.test.ts`
- `packages/adapters/src/runs/tools/freefall/pilot-work.tool-definition.ts`
- `packages/adapters/src/runs/tools/freefall/secondfire-pilot-work.postgres.test.ts`
- `packages/contracts/src/computers/secondfire-pilot-card.test.ts`
- `packages/contracts/src/computers/secondfire-pilot-page.ts` — What server and computer say to each other, and the lines of a card.
- `packages/contracts/src/computers/secondfire-visible.ts` — Writes out what a card would not show as it is.
- `packages/core/src/computers/secondfire-pilot-gesture.ts` — Our own word on a gesture: alone, ask, or never, and whether a name says anything. Reuses the closed list of harmless names.
- `packages/core/src/computers/secondfire-pilot-gesture.test.ts`
- `packages/db/prisma/migrations/20270313000000_pilot_work/migration.sql` — The ten-minute permission of one job.
- `packages/db/src/computers/secondfire-pilot-work.ts` — Gives, reads and ends that permission.
- `packages/db/prisma/migrations/20270315000000_pilot_history_and_logins/migration.sql` — The history of a job and the standing yes for a login.
- `packages/db/src/computers/secondfire-pilot-history.ts` — Writes and reads that history.
- `packages/db/src/computers/secondfire-pilot-logins.ts` — Gives, checks, lists and removes that standing yes.
- `packages/db/src/computers/secondfire-pilot-sign-ins.ts`
- `packages/core/src/computers/secondfire-pilot-runs.ts` — Under which message a job's history goes, for web and phone.
- `packages/core/src/computers/secondfire-pilot-runs.test.ts`
- `packages/i18n/src/secondfire/pilot-send.ts` — The card before a send.
- `packages/i18n/src/secondfire/pilot-history.ts` — The lines of the history.
- `packages/i18n/src/secondfire/pilot-turn.ts` — What the card, the window and the list of sites say when the person signs in.
- `apps/web/src/pages/shell/computers/secondfire-card-summary.tsx`
- `apps/web/src/pages/shell/computers/secondfire-pilot-history.tsx`
- `apps/web/src/pages/shell/computers/secondfire-pilot-unsent.tsx` — Why the request of an answered or expired card did not leave.
- `apps/mobile/components/computers/secondfire-card-summary.tsx`
- `apps/mobile/components/computers/secondfire-pilot-unsent.tsx`
- `apps/mobile/components/thread/secondfire-pilot-history.tsx`
- `packages/i18n/src/secondfire/pilot-card.ts` — The cards of a Pilot job in the person's language.
- `packages/testkit/src/cli/measure-pilot.ts` — The measure as one command.
- `packages/testkit/src/pilot/jobs.ts`
- `packages/testkit/src/pilot/measure.ts` — Sends the jobs to an installation, checks each result and writes the report.
- `packages/testkit/src/pilot/site.py` — The invented site.
- `packages/testkit/src/pilot/mail.py` — Invented mail with a sign-in.
- `packages/testkit/src/pilot/hand.ts` — A person's keyboard and mouse on a computer's screen.
- `packages/testkit/src/pilot/inside.ts` — The programs that the real-computer tests run in a computer.
- `packages/testkit/src/pilot/real-computer.ts` — The invented mail and the supervisor for the tests on the real computer.
- `packages/testkit/src/pilot/stand-in.ts` — A local installation whose model plays a part.
- `packages/testkit/src/pilot/stand-in-env.ts`
- `packages/testkit/src/computers/secondfire-pilot.docker.test.ts` — Whole Pilot jobs on the built computer image.
- `packages/testkit/src/pilot/stand_in_page.py`
- `packages/adapters/src/runs/tools/freefall/pilot-switch.ts` — Turns Pilot on, or off with the bot's Pilot work stopped.
- `packages/adapters/src/runs/tools/freefall/pilot-receivers.ts` — Who receives the screen, and what waits until someone accepts them.
- `packages/adapters/src/runs/tools/freefall/pilot-models.ts` — Keeps every model call of a Pilot run to the services somebody accepted.
- `packages/adapters/src/runs/tools/freefall/secondfire-pilot-receivers.postgres.test.ts`
- `packages/adapters/src/runs/tools/freefall/secondfire-pilot-bridge.postgres.test.ts` — A direct chat reaches the main model and takes no backup while the picker is on, including when that choice was never stored.
- `packages/adapters/src/runs/tools/freefall/secondfire-pilot-runs.postgres.test.ts` — Who starts a run, against when Pilot is turned on.
- `packages/adapters/src/runs/tools/freefall/pilot-stop-note.ts` — What Stop did, in the language of the person who pressed it.
- `packages/core/src/computers/secondfire-lost-stop.ts` — Keeps the id of a Stop whose answer was lost.
- `packages/core/src/computers/secondfire-lost-stop.test.ts`
- `packages/db/prisma/migrations/20270312000000_secondfire_pilot_run_begins/migration.sql` — Lets the app update a Pilot run's row; adds no object.
- `packages/i18n/src/secondfire/pilot.ts` — The words web and phone share for the switch, the notice, the Stop outcome and the restart.
- `packages/i18n/src/secondfire/pilot-error.ts` — Words why Pilot refused.
- `apps/web/src/components/computers/secondfire-pilot.tsx`
- `apps/web/src/pages/shell/bots/secondfire-pilot-setting.tsx`
- `apps/web/src/pages/shell/bots/secondfire-pilot-setting.test.tsx` — Verify the chat reads again on reconnect before reporting a lost Stop result.
- `apps/web/src/pages/shell/bots/secondfire-pilot-sites.tsx`
- `apps/web/src/pages/shell/bots/secondfire-pilot-sites.test.tsx`
- `apps/web/src/components/computers/secondfire-pilot-turn-card.tsx`
- `apps/web/src/components/computers/secondfire-pilot-turn-card.test.tsx`
- `apps/web/src/lib/query/secondfire-pilot-reads.ts`
- `apps/web/src/lib/query/secondfire-pilot-reads.test.ts`
- `apps/mobile/components/settings/secondfire-pilot-setting.tsx`
- `apps/mobile/components/settings/secondfire-pilot-sites-row.tsx`
- `apps/mobile/app/secondfire-pilot-sites.tsx`
- `apps/mobile/components/cards/secondfire-pilot-turn-card.tsx`
- `apps/mobile/components/computers/secondfire-pilot-turn.tsx`
- `apps/mobile/components/thread/secondfire-pilot-bar.tsx`
- `apps/mobile/components/thread/secondfire-pilot-bar.test.tsx`
- `apps/mobile/lib/computers/secondfire-pilot-chat.ts`
- `apps/mobile/lib/computers/secondfire-pilot-chat.test.tsx`
- `apps/mobile/lib/computers/secondfire-pilot-sites.test.tsx`
- `apps/mobile/lib/computers/secondfire-pilot-turn-cases.ts` — The person's turn in the window of the phone.
- `apps/mobile/lib/computers/secondfire-pilot-started.ts` — The «already started» notice, kept until closed.
- `apps/mobile/lib/bots/secondfire-pending-model.ts` — The model picked on the settings screen and not saved yet.
- `apps/mobile/lib/bots/secondfire-pending-model.test.ts`

### Upstream hooks

- `packages/adapters/src/runs/lifecycle/thread-stop.ts` — Stops a bot's Pilot work in one chat, for turning Pilot off.
- `packages/adapters/src/computers/computer-idle.ts` — Keeps the computer on while a Pilot job has its browser.
- `packages/adapters/src/runs/lifecycle/run-attempt.ts` — Marks a Pilot run as it starts.
- `packages/adapters/src/runs/lifecycle/run-lifecycle.ts` — Leaves the start of a run that would begin with Pilot unwritten when it is claimed, until its mark is.
- `packages/adapters/src/routines/routine-failure-pause.ts` and `packages/adapters/src/runs/lifecycle/run-lifecycle.ts` — A routine waiting for consent is not failing: it is never paused for it and notifies once.
- `packages/adapters/src/runs/assembly/run-assembly-capabilities.ts` — Opens the computer only to a run that may use it, and offers `pilot_work`.
- `packages/adapters/src/runs/tools/run-tools.ts` and `packages/adapters/src/runs/tools/run-tool-selection.ts` — Route `pilot_work` and offer it only where Pilot may work alone.
- `packages/adapters/src/tools/builtin.tool-definition.ts`, `packages/adapters/src/tools/builtin-tool-bridge.ts`, `packages/contracts/src/bots/builtin-tools.ts`, `packages/adapters/src/runtime/context/context-pruning.ts`, `packages/adapters/src/runtime/pi/tools/pi-runtime-computer-mode.ts`, `packages/adapters/src/runtime/pi/tools/pi-runtime-tool-order.ts` and `packages/adapters/src/runtime/pi/tools/tool-activity.ts` — Add `pilot_work` to the lists of computer tools.
- `packages/core/src/avatars/logo-avatar-activity.ts`, `packages/core/src/calls/speech-text.ts` and `packages/i18n/src/chat/working-label.ts` — Say what the bot is doing during `pilot_work`.
- `packages/adapter-kit/src/web.ts` — Adds the Pilot page command.
- `packages/adapters/src/runs/assembly/run-assembly.ts` and `packages/adapters/src/runs/assembly/run-model-fallbacks.ts` — Hold a run, or leave out a backup, that would send the screen to someone nobody accepted.
- `packages/core/src/runs/run-error.ts` and `packages/i18n/src/run-error.ts` — Word the held run.
- `packages/db/src/spaces/organization-members.ts` and `apps/api/src/routes/organizations.ts` — Take Pilot from a member who becomes a guest.
- `packages/i18n/src/meeting.ts` — Shares its list of names.
- `packages/adapters/src/runs/turn/run-model-turn.ts` — Reads whether the run is under Pilot's rules before offering its tools, and keeps its model calls to accepted services.
- `packages/adapters/src/runs/lifecycle/run-fail.ts` — Ends a run held midway without telling a routine's person twice.
- `packages/adapters/src/model-credits/routing.ts` — Exports the connection behind an offering, to name who receives the screen.
- `apps/api/src/routes/computer.ts` and `packages/contracts/src/computers/computers-rpc.ts` — Send **Restart computer** through the Pilot restart and declare `temporaryFilesLost`.
- `apps/web/src/pages/shell/bots/bot-panel.tsx` and `apps/mobile/app/bot-settings.tsx` — Mount the Pilot switch.
- `apps/web/src/pages/shell/composer/chat-composer-area.tsx`, `apps/mobile/components/thread/thread-composer-dock.tsx` and `apps/mobile/components/thread/thread-screen.tsx` — Mount the unconfirmed Stop notice above the composer, with the phone's Stop bar.
- `apps/web/src/pages/shell/composer/use-composer-actions.ts` and `apps/web/src/components/computers/ComputerRestartButton.tsx` — Send Stop with its id and show the outcome, and a restart that lost temporary files.
- `apps/web/src/lib/query/space-changes.ts` — Reads Pilot again on the `runs` signal, after a read in flight.
- `apps/mobile/lib/voice/bot-settings-voice.test.tsx` — Stubs the live signals the Pilot setting listens to.
- `packages/i18n/src/user-error.ts` — Words the Pilot refusals.

## `command-lab` — Computer command preview

The two mobile Stop tests in `apps/mobile/lib/computers/computer-screen.test.tsx` use `setForeground` on the same React root so teardown disposes the status poll and heartbeat. Run `pnpm exec vitest run apps/mobile/lib/computers/computer-screen.test.tsx`.

**Shell review.** Outside Pilot as well, the classifier checks side effects and saved rules before a command runs. Literal file checks stay read-only. In Ask mode, saved command rules also cover literal input. Protected files and variable input paths still require confirmation. Run `pnpm exec vitest run packages/core/src/runs/approval/ packages/adapters/src/runs/executor/executor-readonly-approval.test.ts`.

**Routine commands.** Only a routine trigger with a routine ID can skip the default shell question for a consequential command. The registered, planned and opened computers must agree on the assigned non-native sandbox, either the bot’s own or the same Space’s Team Computer. Dispatch reuses that reference. An explicit away Ask, stricter away mode, external trigger, check-in, chat, personal computer or uncertain destination retains the upstream gate. Explicit rules, blocked commands, Pilot, Gmail and Mac reads keep their checks. Run the two approval suites named above, including `routine shell destination`, and the PostgreSQL rule suite.

Signed-in viewers on desktop (web/Electron) and mobile can preview one bounded scroll command on a running remote Secondfire team or private computer, confirm it, or cancel it immediately with Stop. When Freefall is active, every mutating bot action on its computer — including `desktop` bot computers, while the user's own paired machine (`user_computer_*`) stays excluded and `sandbox` runs on disposable machines — (`computer_act`, `open_path`, `launch_app`, `shell`, `browser_navigate`, `browser_act`, `write_file`, `render_plot` when writing a file, and `schedule_create`/`schedule_update` with `watch.kind: "command"`) pauses as a full-disclosure plain-Italian proposal with Confirm and Stop in both chat ("Waiting for you" / "Aspetta te") and the Computer panel (even while the bot is working); read-only computer tools (`computer_observe`, `browser_snapshot`, `list_files`, `read_file`, and `render_plot` help/catalog calls) stay free. Proposals show the full action (commands, file contents, typed text with visible line breaks, desktop click coordinates, quoted page element labels) without silent truncation, and actions too large to display completely are refused instead of proposed. Confirm executes only that action, Stop cancels it without executing and blocks self-retries, and unanswered proposals expire after 10 minutes. Stop discards the proposal (and aborts an in-flight confirmation) for the current computer session across frame renewals, and resets on close, takeover, or bot/computer switch. On the simulated provider, the ordinary Take control flow still serves the local LUNA7 fixture. The [lab guide](COMMAND-LAB.md) covers setup, Safari on iPhone, a comparison with manual control and offline checks.

**Activation.** Set `SECONDFIRE_PILOT=1` and `SECONDFIRE_COMPUTER_LAB=1` on API and worker. Select each space and bot in [the same JSON settings](../secondfire-freefall.md) on both services. `SECONDFIRE_FREEFALL_BOTS` enables proposals. Existing `SECONDFIRE_FREEFALL_TARGETS` assignments also opt in and keep their exclusive computer checks. Empty lists disable computer proposals. These switches do not decide the confirmations below, which are on in every Secondfire installation (`SECONDFIRE_PILOT=1`), also with the lab and Pilot off: every bot asks fresh consent before `send_email`, `send_mac_message`, `paid_request`, `secret_request`, `forget_secret`, `delete_email`, `delete_shared_memory`, `forget_memory`, `skill_delete` and `remove_mcp_server` (`freefallOnceOnly`), in chats, group chats and routines. The same holds for sending mail, deleting mail and paying through a connected app the product knows, alone or inside a group of actions (`mandatoryActions`), and for everything else such an app does, except its listed reads and a short list of small changes; [what the server recognizes and what it does not](mandatory-confirmations.md). The card shows everything the yes covers or the server refuses the request (`completeCard`), with the connected account, the attachments and, for an email named only by its code, the email itself. It keeps a fingerprint of each action, and every connector awaits `AdapterContext.confirmCall` right before a remote call leaves, so `confirmedCall` can compare it with what is about to leave. A connector that uploads files awaits it also before the first byte. A group leaves one action at a time, the next only after a sure success, and a draft on a waiting card cannot be changed by a connected tool. A yes after the deadline is refused. A saved permanent permission for them is ignored. An unattended run's card says what it waits for and that the action is refused at the deadline. Bot computer proposals cover every available computer kind (including `desktop` bot computers), excluding unavailable providers (`none`) and the user's own paired machine (`user_computer_*`). The manual scroll preview bar requires a remote screen. The fake LUNA7 fixture still requires `SANDBOX_PROVIDER=fake`, `AGENT_RUNTIME=scripted`, and `NODE_ENV=development` or `test`.

**Standing permissions.** The tool gate and answer transaction recheck current ownership, non-guest membership, private chat visibility and the source of the request. Scheduled and manual runs must still belong to the same owner, bot and space. Appended watch data disables standing permissions. An exact account tool rule can satisfy an eligible proposal only when a private owner approval bound its ID to this bot and space and the organization permits permanent approvals. Older rules and settings edits without an origin need confirmation. Browser grants still require the site and any assigned company. Run `pnpm exec vitest run secondfire-freefall secondfire-ledger` and the database suite below.

**Delicate buttons.** `isDelicateName` allows a reusable permission only for a name made entirely of listed words, in Italian and English: look, open a record or a list, search, sort, filter, change page. Any other word, language, sign, invisible character, cut name or name over 80 characters is delicate. A code or a customer is accepted only when it is the record of the verified plan. For a delicate name `freefallSingleUseInput` makes the click single use: the card offers neither **Always allow** nor ten minutes, the answer transaction rejects both on an older card, and permissions already saved do not press it. Outside the managed pages, where nothing compares the visible text with the accessible name, every click stays single use. The effect records the name each clicked button had at the yes (`freefallNames`), empty when the card showed none. The server compares it with the page before the click, and the page helper compares it again before the focus and before the press. If a name changed or was never shown, that button is not clicked and the bot must ask again; that card shows the name the helper found, even for a button that a long page does not list. Both sides strip the same space around a name: `infra/sandboxes/computer/secondfire-control-names.json` is the table both test suites read. The saved login is unchanged. Right before a managed click the server reads the page again and stops if the button no longer has the name it judged. Freefall is not modified. No migration.

**Migrations.** `20270131020000_secondfire_freefall_allow_rules` and `20270131030000_secondfire_freefall_sites`. A run remembers web reads, non-web reads and pending redirect confirmations through approval pauses. Browser rules store exact HTTP(S) origins per user, bot, space and action. The existing key supports old writers, while restrictive RLS hides browser grants from workers that cannot check sites. Existing browser grants without a site confer no permission. Run `VERIFY_DATABASE=1 pnpm exec vitest run packages/db/src/computers/secondfire-freefall-rules.postgres.test.ts` on a disposable migrated database.

**Tests.** `SECONDFIRE_COMPUTER_LAB=0 pnpm exec vitest run apps/api/src/computers/secondfire-command-preview.test.ts apps/api/src/computers/secondfire-command-lab.test.ts apps/api/src/computers/secondfire-pending-proposal.test.ts apps/api/src/computers/screen-proxy.test.ts packages/core/src/computers/secondfire-freefall.test.ts packages/core/src/computers/secondfire-delicate-names.test.ts packages/core/src/computers/secondfire-mandatory-actions.test.ts packages/adapters/src/runs/tools/freefall/mandatory-actions.test.ts packages/adapters/src/runs/tools/freefall/confirmed packages/adapters/src/integrations/secondfire-confirm-call.test.ts packages/adapters/src/runs/executor/executor-readonly-approval.test.ts packages/db/src/computers/secondfire-freefall-rules.test.ts packages/chat-ui/src/secondfire-computer-proposal.test.ts packages/adapters/src/providers/computer/fake/fake-screen.test.ts packages/adapters/src/runs/tools/secondfire-freefall-gate.test.ts packages/adapters/src/runs/tools/secondfire-freefall-content.test.ts packages/adapters/src/runtime/pi/secondfire-freefall-replay.test.ts apps/web/src/pages/shell/computers/computer-overlay.test.tsx apps/web/src/pages/shell/computers/secondfire-proposal-ui.test.tsx apps/web/src/components/settings/SecondfireFreefallRules.test.tsx apps/mobile/lib/computers/computer-screen.test.tsx apps/mobile/lib/cards/secondfire-ask-proposal.test.ts`.

**Decision.** Reuse the Space-scoped status, private-member computer isolation, control checks, atomic control claim (checking `maintenanceId: null` and `controlHolder: "none"`), sealed screen URL, provider-neutral `sandbox.act` path, and the existing tool approval effect/pause/expiry machinery (`ExternalEffect`, `pauseRunForInput`, `answerRunInput`, `approval.expire`). Confirmation of the manual test command runs bounded single-tick scroll steps (`scroll_down`) with a 30 s per-step deadline while renewing and verifying its short `cmd_` claim (aborting the step and stopping if the claim is lost or the deadline expires). Real-bot proposals without a matching permission require confirmation in every approval mode, schedule a 10-minute `approval.expire` job even on interactive user runs, remember browser element labels from snapshot results so cards never show raw ref IDs, and expose `pendingProposal` on `ComputerStatus` so desktop and mobile Computer panels answer the same approval effect via `threads.answer`. Stop cancels immediately in the UI and prevents remaining steps from starting while letting any in-flight tick settle under the claim before `finally` releases it, and appends a `computer.command.confirmed` audit event with the real outcome (`completed`, `stopped`, `cancelled`, or `failed`) and `completedSteps`. Web and mobile share the pure state machines in `@secondfire/chat-ui/command-preview`.

### Secondfire files

- `docs/secondfire-ledger.md`
- `packages/adapters/src/integrations/secondfire-ledger.ts`
- `packages/adapters/src/integrations/secondfire-ledger.tool-definition.ts`
- `packages/adapters/src/integrations/secondfire-ledger.test.ts`

- `packages/core/src/runs/approval/secondfire-shell-policy.ts`
- `packages/core/src/runs/approval/secondfire-shell-compat.ts`
- `packages/core/src/runs/approval/secondfire-shell-policy.test.ts`
- `packages/adapters/src/runs/executor/secondfire-shell-policy.test-support.ts`
- `docs/secondfire/COMMAND-LAB.md`
- `packages/core/src/computers/secondfire-command-lease.ts`
- `packages/core/src/computers/secondfire-freefall.prompt.ts`
- `packages/core/src/computers/secondfire-freefall.ts`
- `packages/core/src/computers/secondfire-freefall.test.ts`
- `packages/core/src/computers/secondfire-delicate-names.ts` — The closed list of harmless button names. No dependency on Freefall, so other Pilot work can reuse it. It does not tell a known danger from an unknown word.
- `packages/core/src/computers/secondfire-delicate-names.test.ts`
- `docs/secondfire/mandatory-confirmations.md` — Which actions always ask, and which integrations the server cannot recognize.
- `packages/core/src/computers/secondfire-app-operations.ts` — The known mail and payment apps, and their operations that send, delete or pay.
- `packages/core/src/computers/secondfire-mandatory-actions.ts` — Compares an operation with the lists, whatever its word order or prefix, and judges the other apps by name.
- `packages/core/src/computers/secondfire-mandatory-actions.test.ts`
- `packages/adapters/src/runs/tools/freefall/mandatory-actions.ts` — The confirmations one call or group needs, and the line an unattended card carries.
- `packages/adapters/src/runs/tools/freefall/mandatory-actions.test.ts`
- `packages/adapters/src/runs/tools/freefall/app-reads.ts` — What the known apps let a bot read without a mandatory confirmation.
- `packages/adapters/src/runs/tools/freefall/app-changes.ts` — The few small changes that pass, each with its reference and the only parameters it may carry.
- `packages/adapters/src/runs/tools/freefall/account.ts` — The connected account an action uses, by the name its owner knows.
- `packages/adapters/src/runs/tools/freefall/outgoing-mail.ts` — Reads an email that is sent by its code alone, with its attachments, and picks the way a refused send should take.
- `packages/adapters/src/runs/tools/freefall/confirmed/attachments.ts` — The files an action would send: names, sizes and, for computer files, the bytes.
- `packages/adapters/src/runs/tools/freefall/confirmed/action-fingerprint.ts` — Everything that decides what one action does, with its fingerprint.
- `packages/adapters/src/runs/tools/freefall/confirmed/held-drafts.ts` — Keeps the draft of a waiting card as the card shows it.
- `packages/adapters/src/runs/tools/freefall/confirmed/confirmed-call.ts` — Runs a gated call: checks the fingerprint right before each action leaves, one action of a group at a time.
- `packages/adapters/src/runs/tools/freefall/confirmed/fingerprint.ts` — The one fingerprint of an action, for its card, for the call that leaves and for an email corrected in Home (`mailFingerprint`).
- `packages/adapters/src/runs/tools/freefall/confirmed/group-outcome.ts` and `group-outcome.test.ts` in the same folder — The one place that decides whether an action of a group succeeded, with the answer of each tool that runs groups.
- `packages/adapters/src/runs/tools/freefall/confirmed/group-progress.ts` — Saves how far a group got before each action leaves, and settles one cut short. Hooked in `packages/adapters/src/runs/tools/run-tool-gate.ts`.
- `packages/adapters/src/providers/integration/composio/secondfire-checked-files.ts` — Reads every file of a call, has it checked, and gives the upload those same bytes.
- `packages/adapters/src/runs/tools/freefall/confirmed/confirmed-call.test.ts` — Draft, account, attachment or bytes change at every moment, and only what the card showed leaves.
- `packages/adapters/src/runs/tools/freefall/confirmed/mail-apps.test-support.ts` — A fake Gmail and Outlook with the public schemas, each with its source.
- `packages/adapters/src/integrations/secondfire-connected-source.ts` — The one reference of a connected account, server or installed source.
- `packages/adapters/src/integrations/secondfire-confirm-call.test.ts` — Every connector asks right before the call leaves, with the account it uses.
- `packages/adapters/src/providers/integration/composio/secondfire-used-account.ts` — The account a call of Composio's shared session uses.
- `packages/adapters/src/runs/tools/freefall/app-operations.ts` — Decides one app operation: everything a known app does asks, except the two lists above.
- `packages/adapters/src/runs/tools/freefall/app-operations.test.ts` — Invented names ask, everyday uses do not, and sends, deletions and payments are named in several spellings.
- `packages/adapters/src/runs/tools/freefall/groups.ts` — The actions inside a group, and the groups nobody can be asked about.
- `packages/adapters/src/runs/tools/freefall/complete-card.ts` — The card of a mandatory confirmation with everything the yes covers, or the refusal.
- `packages/adapters/src/runs/tools/freefall/mandatory-actions.prompt.ts` — What the bot reads when its request is refused, or what was approved changed.
- `packages/contracts/src/threads/secondfire-gate.ts` — The mark that tells a new card from an older version's, with its deadline, the fingerprint of each action and the drafts it holds.
- `packages/adapters/src/runs/executor/secondfire-mandatory-actions.test-support.ts` — Renamed connector, groups, incomplete cards, old permissions, Never ask, chat, group chat and routine through the executor.
- `packages/contracts/src/computers/secondfire-computer-proposal.ts`
- `packages/db/src/computers/secondfire-freefall-temporary.ts` — Ten-minute grants apply to a verified document or section in one unfinished run and Pilot activation. Approvals shows remaining time and revocation. Clients synthesize the extra button from a server capability to preserve legacy choices.
- `packages/secondfire/migrations/20270131040000_secondfire_freefall_temporary/migration.sql` — Additive tenant-scoped grants with forced row security.
- `packages/db/prisma/migrations/20270301000200_secondfire_freefall_rule_origins/migration.sql` — Account approval origins use tenant row security and cascade on revocation. No backfill.
- `packages/adapters/src/runs/tools/secondfire-routine-shell.ts`
- `packages/db/src/computers/secondfire-freefall-rules.ts`
- `packages/db/src/computers/secondfire-freefall-rules.test.ts`
- `packages/db/src/computers/secondfire-freefall-rules.postgres.test.ts`
- `packages/i18n/src/secondfire-freefall-actions.ts`
- `packages/secondfire/migrations/20270131020000_secondfire_freefall_allow_rules/migration.sql`
- `packages/chat-ui/src/secondfire-command-preview-entry.ts`
- `packages/chat-ui/src/secondfire-computer-proposal.ts`
- `packages/chat-ui/src/secondfire-computer-proposal.test.ts`
- `packages/chat-ui/src/secondfire-command-preview.ts` — The command preview's states, shared by web and phone.
- `packages/chat-ui/src/secondfire-computer-proposal-state.ts` — The proposal answers, the scroll test and the current standing approvals that web and phone both show, so their screens keep only layout.
- `packages/adapters/src/providers/computer/fake/secondfire-command-lab.ts`
- `packages/adapters/src/runs/tools/secondfire-freefall-speed.ts` — Deduct only an explicit final wait from default settling. Record gate and execution durations with fixed categories only.
- `packages/adapters/src/runs/tools/secondfire-freefall-speed.prompt.ts` — Group independent reads and predictable gestures, reusing current observations.
- `packages/adapters/src/runs/tools/secondfire-freefall-content.ts`
- `packages/adapters/src/runs/tools/secondfire-freefall-content.test.ts`
- `packages/adapters/src/runs/tools/secondfire-freefall-history.ts`
- `packages/adapters/src/runs/tools/secondfire-freefall-source.ts`
- `packages/adapters/src/runtime/acp/secondfire-freefall-acp.ts`
- `packages/adapters/src/runtime/acp/secondfire-freefall-acp.test.ts`
- `packages/adapters/src/runtime/pi/secondfire-freefall-replay.ts`
- `packages/adapters/src/runtime/pi/secondfire-freefall-replay.test.ts`
- `infra/sandboxes/computer/test_secondfire_freefall.py` — Run `python3 -B -m unittest test_secondfire_freefall` from its directory.
- `packages/secondfire/migrations/20270131030000_secondfire_freefall_sites/migration.sql`
- `packages/adapters/src/runs/lifecycle/secondfire-proposal-notice.ts` — Route a generic notification to the committed proposal without sending the bot identity or any action details.
- `packages/adapters/src/runs/lifecycle/secondfire-proposal-notice.test.ts`
- `apps/web/src/lib/platform/secondfire-proposal-notice.ts` — Target the same message in an active thread and a browser alert.
- `apps/web/src/lib/platform/secondfire-proposal-notice.test.ts`
- `packages/adapters/src/runs/tools/secondfire-freefall-card.ts`
- `packages/adapters/src/runs/tools/secondfire-freefall-gate.ts`
- `packages/adapters/src/runs/tools/secondfire-freefall-gate.test.ts` — Exercise approval replay and reject scoped clicks on changed, loading or unreadable pages.
- `apps/api/src/computers/secondfire-command-preview.ts`
- `apps/api/src/computers/secondfire-command-preview.test.ts`
- `apps/api/src/computers/secondfire-command-lab.test.ts`
- `apps/api/src/computers/secondfire-freefall-rules.ts`
- `apps/api/src/computers/secondfire-pending-proposal.ts`
- `apps/api/src/computers/secondfire-pending-proposal.test.ts`
- `apps/web/src/components/settings/SecondfireFreefallRules.tsx`
- `apps/web/src/components/settings/SecondfireFreefallRules.test.tsx`
- `apps/web/src/pages/shell/computers/secondfire-command-lab.tsx`
- `apps/web/src/pages/shell/computers/secondfire-command-lab.test-cases.ts`
- `apps/web/src/pages/shell/computers/secondfire-proposal-panel.tsx`
- `apps/web/src/pages/shell/computers/secondfire-proposal-ui.test.tsx`
- `apps/mobile/components/cards/secondfire-ask-proposal-badge.tsx`
- `apps/mobile/components/computers/secondfire-command-preview.tsx`
- `apps/mobile/components/computers/secondfire-proposal-card.tsx`
- `apps/mobile/components/settings/secondfire-freefall-rules.tsx`
- `apps/mobile/lib/computers/secondfire-proposal-answer.ts`
- `apps/mobile/lib/cards/secondfire-ask-proposal.test.ts`

### Upstream hooks

- `packages/core/src/runs/approval/shell-command-lexer.ts`, `packages/core/src/runs/approval/shell-command-safety.ts` and `packages/core/src/runs/approval/shell-command-safety.test.ts` — Both readers retain blocks and command names. Only the outer syntax tree judges completeness. Ask at traversal limits and allow literal input on safe reads.
- `packages/adapters/src/runs/executor/executor-readonly-approval.test.ts` — Exercise the shell policy and the mandatory confirmations in the executor.
- `packages/adapter-kit/src/types.ts` and `packages/adapter-kit/src/connectors.ts` — `confirmCall`, awaited right before each remote call leaves and before an upload, `answered`, the whole answer of a call, and `localFiles`, the computer files a call would send.
- `packages/adapters/src/providers/integration/composio/composio-connector.ts`, `composio-account-tools.ts` and `composio-file-inputs.ts` in the same folder, `packages/adapters/src/providers/integration/pipedream/pipedream-connector.ts`, `packages/adapters/src/providers/integration/digitalocean/digitalocean-connector.ts`, `packages/adapters/src/mcp/mcp-connector.ts` and `packages/adapters/src/integrations/installed-connectors.ts` — Await `confirmCall` with the account the call uses. Composio also lists its local files.
- `packages/adapters/src/integrations/connector-registry.ts` and `packages/adapters/src/integrations/integration-provider-settings.ts` — Pass `localFiles` to the connector of the call.
- `packages/adapters/src/runs/tools/run-tools-integrations.ts` — Runs a connected app's action through `confirmedCall`.
- `packages/core/src/integrations/mcp-source-presets.ts` — Holds the payment apps of the approval rules. A test keeps them among the known apps.
- `packages/adapters/src/integrations/mcp-tool-metadata.ts` and `packages/adapters/src/routines/routine-watch.ts` — Remember the catalog app at an MCP address, and keep actions that need a person out of routine checks and page data.
- `packages/contracts/src/threads/thread.ts`, `packages/adapters/src/runs/lifecycle/run-notifications.ts`, `apps/web/src/pages/shell/use-browser-notifications.ts`, `apps/web/src/pages/shell/use-shell-navigation.ts` and `apps/desktop/src/main/system/desktop-push.ts` — Carry the message link to the authenticated thread. Existing phone routing accepts the same message identifier.
- `packages/chat-ui/package.json` — Exposes the shared command preview state machine to web and mobile.
- `packages/adapters/src/providers/computer/fake/fake-sandbox.ts` and `fake-screen.ts` in the same folder — Mark a manual session inside its sealed target and serve the opted-in fixture.
- `packages/core/src/index.ts`, `packages/contracts/src/index.ts`, `packages/contracts/src/threads/message-blocks.ts`, `packages/db/src/index.ts`, `packages/db/src/threads/thread-ask.ts`, `packages/adapters/src/computers/screens/computer-control.ts`, `apps/api/src/computers/computer-control.ts`, `apps/api/src/computers/computer-status.ts`, `apps/api/src/threads/thread-snapshot.ts`, `packages/contracts/src/computers/computer.ts`, `packages/contracts/src/computers/computers-rpc.ts`, `packages/contracts/src/threads/events.ts`, `packages/db/src/threads/thread-takeover.ts`, `packages/testkit/src/product/authorization.test.ts` and `apps/api/src/routes/computer.ts` — Export the shared `cmd_` command-claim prefix and Freefall helpers and standing-rule persistence, save per-user per-bot standing rules on Always allow answers, declare `computerProposal` on ask blocks and `pendingProposal` on computer status, exclude `cmd_` claims from user control, status leases, provider screen revoke and `computer.takeover.released`, expose the provider-neutral capability, pending bot proposals and `freefallRules` RPCs on remote computers, declare the `computer.command.confirmed` audit event, and wire the confirmed `confirmCommand` RPC.
- `packages/core/src/runs/action-approval.ts`, `packages/db/src/bots/approval-settings.ts` and `packages/adapters/src/runs/tools/run-tools-approval-rules.ts` — Enforce the lab’s one-time policy and record the bot and space for eligible account permissions in the approval transaction. The shared Always allow saver returns each saved rule to a callback, so the answer transaction records where a Pilot rule came from.
- `packages/db/src/history/history-retrieval.ts`, `packages/db/src/history/history-retrieval.postgres.test.ts` and `packages/adapters/src/runs/tools/run-tools-memory.ts` — Check message authors and chats before disclosing history or copying attachments. Threads with channel posts or external conversations cannot use standing rules.
- `packages/db/src/database/row-security.ts` and `packages/adapters/src/runs/tools/run-tools.ts` — Identify site-aware clients and pass tool provenance to the common outside-read hook. Only private owner requests, their user-authored follow-ups and verified owner routines can grant or reuse permissions. External reads are diagnostic only. Eligible users can still grant and reuse standing permissions after any read. A cross-origin redirect requires confirmation on the next action. Revocation without an origin removes every site for that action.
- `packages/adapters/src/runs/assembly/run-assembly-capabilities.ts`, `packages/adapters/src/runs/turn/run-model-turn.ts` and `packages/adapter-kit/src/agent-runtime.ts` — Seed reads from watched inputs and meeting transcripts. Include installation tools that bypass ordinary dispatch.
- `apps/api/src/routes/capabilities.ts`, `packages/adapters/src/index.ts` and `packages/adapters/src/integrations/installed-connectors.ts` — Bind an opt-in ledger read to the installing account, Space, bot and read-only credential. Recheck the grant on discovery and execution. See [ledger setup](../secondfire-ledger.md).
- `packages/adapters/src/runtime/pi/usage/pi-telemetry.ts` — Keep the prompts, images and answers of Freefall's model calls out of traces.
- `packages/adapters/src/runtime/pi/models/pi-credentials.ts` and its test — A withdrawn subscription sign-in fails every later call instead of falling back to the installation's key. Normal conversations share this store.
- `packages/adapters/src/runtime/acp/acp-runtime.ts` — Seed a resumed CLI session with its strongest previous read before accepting tool calls. A replacement session starts fresh. After a failed CLI turn, a backup a Pilot run may not use is passed over.
- `packages/adapters/src/runs/turn/run-turn-tools.ts` and `packages/adapters/src/runtime/pi/tools/pi-runtime-tools.ts` — Bind each result to its execution ID before dispatch, including parallel and scripted calls.
- `packages/adapters/src/runs/turn/tool-step-calls.ts`, `packages/adapters/src/runs/turn/run-turn.ts`, `packages/adapters/src/runtime/pi/pi-runtime-output.ts`, `packages/adapters/src/runs/tools/run-tool-search.ts` and `packages/adapters/src/tools/builtin-tool-bridge.ts` — Keep server-assigned origins in encrypted steps and transcripts. Search carries the strongest origin of the returned hits.
- `packages/adapters/src/runtime/pi/pi-runtime-history.ts`, `packages/adapters/src/runtime/pi/pi-runtime.ts`, `packages/adapters/src/runtime/pi/usage/pi-usage.ts`, `packages/adapters/src/runtime/context/context-pruning.ts`, `packages/adapters/src/runtime/context/context-selection.ts`, `packages/adapters/src/runtime/context/replayed-tool-results.ts` and `packages/adapters/src/runtime/context/tool-result-recovery.ts` — Count only evidence kept for a model request, including pages recovered later. Unknown origins count as non-web reads for diagnostics. Strip metadata before sending. Log only the category and a fixed tool label on a change.
- `infra/sandboxes/supervisor/src/computer-control.ts` and `infra/sandboxes/supervisor/src/computer-control.test.ts` — Send the same browser pattern used for application launches to the desktop controller. File opens and app launches also check the returned screen for a browser. A URL in a launch or focus action counts as web even without a screenshot.
- `infra/sandboxes/computer/control.py`, `infra/sandboxes/supervisor/src/exec.ts` and `infra/sandboxes/supervisor/src/supervisor-logic.ts` — Report visible browsers even when another window has focus.
- `infra/sandboxes/computer/rakazo-page-browser`, `packages/adapter-kit/src/web.ts` and `packages/adapters/src/browser/page-browser-session.ts` — Restrict standing clicks to confirmed top-level controls. A second snapshot checks the control and origin just before execution. Older computer images need one-time confirmation. `before_exit` (`SECONDFIRE: freefall-engine`) lets Pilot refuse what it holds before the helper ends.
- `packages/adapters/src/approvals/approval-effect.ts` — A kept `pilot_work` result is read again without the words of Freefall's model (`savedPilotResult`).
- `packages/adapters/src/runs/turn/turn-checkpoint.ts`, `packages/adapters/src/runtime/pi/pi-runtime-transcript.ts` and `packages/adapters/src/runs/assembly/reply-context.ts` — The same where a waiting turn, a finished turn and the steps of a reply are read, before the model or the session log gets them (`withoutPilotWords`, `stepsWithoutPilotWords`).
- `infra/sandboxes/supervisor/src/page-browser-schema.ts` — Passes the approved name of a click (`named`) to the page helper. Without it, or on an older image, only the server compares the name.
- `packages/adapters/src/runs/assembly/run-context.ts`, `packages/adapters/src/runs/tools/run-tools-computer.ts`, `packages/adapters/src/runs/tools/run-tool-gate.ts`, `packages/adapters/src/approvals/approval-ask.ts` and `packages/adapters/src/approvals/approval-expiry.ts` — Remember page element labels for plain-Italian proposal titles, gate mutating remote computer tools behind explicit Confirm / Always allow / Stop proposals with 10-minute expiry when Freefall is enabled (skipping proposals when a per-user per-bot standing rule exists on clean owner-started runs with permanent approvals allowed), and return stopped/expired tool results that block self-retries.
- `apps/web/src/pages/shell/computers/computer-overlay.tsx`, `computer-overlay.test.tsx`, `computer-panel.tsx`, `apps/web/src/components/messages/AskCard.tsx`, `apps/web/src/components/settings/ApprovalRulesSettings.tsx`, `apps/web/src/lib/query/space-changes.ts` and `apps/web/src/pages/Shell.tsx` — Mount the desktop command bar, side-panel proposal strip and Approvals revocation list, refresh Freefall rules on preferences notifications, render chat proposals with Waiting for you / Confirm / Always allow / Stop, wire `threads.answer` and confirmed execution, and test alongside manual control.
- `apps/mobile/app/computer.tsx`, `apps/mobile/lib/computers/computer-screen.test.tsx`, `apps/mobile/lib/cards/ask-action-label.ts`, `apps/mobile/lib/api/roster-signals.ts`, `apps/mobile/components/cards/SettledApprovalRow.tsx`, `apps/mobile/components/cards/AskTitle.tsx`, `apps/mobile/components/cards/AskActions.tsx` and `apps/mobile/components/thread/message-bubble.tsx` — Mount the native mobile command preview bar and inline proposal card, refresh Freefall rules on preferences notifications, render chat proposals with Waiting for you / Confirm / Always allow / Stop, and test confirmation, immediate Stop, reload persistence, and bot-switch reset. English and Italian messages use the Secondfire catalog under [translations](#translations--italian).

## `website` — Secondfire website

The homepages at `/` and `/en/` show six fictional decisions for a distributor. The overview, task list, approvals and completed work share one local state. The notch and dashboard are labelled illustrations. The invoice example compares read-only records and can draft a supplier message. Guest chat excludes restricted documents. No choice sends a message or writes to business systems.

**Activation.** Run `pnpm --dir apps/www dev` or `pnpm --dir apps/www build`. Set `WWW_LEGACY=1` to select the original site, guide search and screenshot suite. For a self-contained offline preview, run `node apps/www/scripts/website/offline.mjs apps/www/.tmp/preview` after the static build. Supply a fresh directory. The preview embeds local assets and maps shared browser modules.

**Routes.** The guide at `/guida/` and `/en/guide/` retains the interactive walkthrough, computer handoff and local-only trial form. The pricing pages at `/prezzi/` and `/en/pricing/` show the free demo, three proposed deployment options and an editable annual cost comparison. The €48,000 and €12,000 inputs are illustrative. No service price or saving is guaranteed. Previous guide and calculator bookmarks still open the corresponding section. Language links stay on the same page.

**Downloads.** The navigation links to `/download/` and `/en/download/`. All five platforms and their status are visible without JavaScript. Keep internal packages and update feeds out of `downloads.ts`. Once public distribution is verified and approved, add the exact host to `approvedHosts` and set the entry to `public` with its HTTPS link, matching file type, architecture and version. The build rejects unapproved hosts, internal addresses, missing metadata and links on unpublished entries. Check keyboard navigation in both languages on the local server and in the offline preview.

**Decision.** Separate Astro source and public directories keep both builds independent. All eight routes render static HTML. The shared layout loads local Inter (SIL OFL 1.1) and the existing brand artwork. The homepage reuses static flame avatars, native dialogs, disclosure controls and motion that respects reduced-motion preferences. Only the guide hydrates the interactive React walkthrough. Its trial preview clears entries when closed. No account, model or backend is needed.

**Menus.** A small inline script in `Header.astro` opens and closes the header menus and answers Escape, so a key press counts from the first paint. `navigation.ts` adds Tab and closing on outside focus when it arrives.

**Hooks.** `apps/www/astro.config.mjs` selects the build and runs Pagefind only for the guide. `apps/www/playwright.config.ts` selects the screenshot directory and runs the new gallery in the foreground. `apps/www/package.json` and the matching importer in `pnpm-lock.yaml` link the existing workspace components, tokens, hooks and brand. The shared UI exports the static flame and the build publishes only the four selected artwork files.

**Migrations.** None.

**Checks.** `pnpm --filter @secondfire/www build`, `pnpm --filter @secondfire/www check`, `node --import tsx --test apps/www/src/*.test.ts apps/www/src/website/*.test.ts` and `pnpm --filter @secondfire/www e2e`.

### Secondfire files

- `apps/www/scripts/website/app-files.ts`
- `apps/www/scripts/website/config.ts`
- `apps/www/scripts/website/e2e/costs.spec.ts`
- `apps/www/scripts/website/e2e/demo.spec.ts`
- `apps/www/scripts/website/e2e/downloads.spec.ts`
- `apps/www/scripts/website/e2e/homepage-screenshots.spec.ts`
- `apps/www/scripts/website/e2e/overview.spec.ts`
- `apps/www/scripts/website/e2e/trial.spec.ts`
- `apps/www/scripts/website/edition.ts`
- `apps/www/scripts/website/offline.mjs`
- `apps/www/scripts/website/servo.py`
- `apps/www/src/website/ClosingAction.astro`
- `apps/www/src/website/CostTarget.astro`
- `apps/www/src/website/Estimate.astro`
- `apps/www/src/website/Guide.astro`
- `apps/www/src/website/Layout.astro`
- `apps/www/src/website/Pricing.astro`
- `apps/www/src/website/content.config.ts`
- `apps/www/src/website/copy.ts`
- `apps/www/src/website/demo/Chat.tsx`
- `apps/www/src/website/demo/Computer.tsx`
- `apps/www/src/website/demo/Demo.tsx`
- `apps/www/src/website/demo/HandsOn.tsx`
- `apps/www/src/website/demo/Identity.tsx`
- `apps/www/src/website/demo/Workspace.tsx`
- `apps/www/src/website/demo/computer.css`
- `apps/www/src/website/demo/demo.css`
- `apps/www/src/website/demo/hands-on.css`
- `apps/www/src/website/demo/intent.ts`
- `apps/www/src/website/demo/labels.ts`
- `apps/www/src/website/demo/playback.ts`
- `apps/www/src/website/demo/scenes.ts`
- `apps/www/src/website/downloads.test.ts`
- `apps/www/src/website/downloads.ts`
- `apps/www/src/website/estimate.css`
- `apps/www/src/website/estimate.test.ts`
- `apps/www/src/website/estimate.ts`
- `apps/www/src/website/home/Decisions.astro`
- `apps/www/src/website/home/Dialogs.astro`
- `apps/www/src/website/home/Face.astro`
- `apps/www/src/website/home/Features.astro`
- `apps/www/src/website/home/Film.astro`
- `apps/www/src/website/home/Hero.astro`
- `apps/www/src/website/home/Memory.astro`
- `apps/www/src/website/home/News.astro`
- `apps/www/src/website/home/Notch.astro`
- `apps/www/src/website/home/Overview.astro`
- `apps/www/src/website/home/Pointer.astro`
- `apps/www/src/website/home/Stamp.astro`
- `apps/www/src/website/home/Status.astro`
- `apps/www/src/website/home/decisions.css`
- `apps/www/src/website/home/dialog.css`
- `apps/www/src/website/home/features.css`
- `apps/www/src/website/home/interaction.ts`
- `apps/www/src/website/home/memory.css`
- `apps/www/src/website/home/overview.css`
- `apps/www/src/website/home/presentation.ts`
- `apps/www/src/website/home/queue.ts`
- `apps/www/src/website/home/records.ts`
- `apps/www/src/website/home/view.ts`
- `apps/www/src/website/home/workshop.webp`
- `apps/www/src/website/pages/[...language].astro`
- `apps/www/src/website/pages/[...language]/download.astro`
- `apps/www/src/website/pages/en/guide.astro`
- `apps/www/src/website/pages/en/pricing.astro`
- `apps/www/src/website/pages/guida.astro`
- `apps/www/src/website/pages/prezzi.astro`
- `apps/www/src/website/pages/robots.txt.ts`
- `apps/www/src/website/plans.css`
- `apps/www/src/website/pricing.ts`
- `apps/www/src/website/public/fonts/Inter-LICENSE.txt`
- `apps/www/src/website/servo.webp`
- `apps/www/src/website/shared/Actions.astro`
- `apps/www/src/website/shared/Call.astro`
- `apps/www/src/website/shared/Footer.astro`
- `apps/www/src/website/shared/Header.astro`
- `apps/www/src/website/shared/Icon.astro`
- `apps/www/src/website/shared/Inter.woff`
- `apps/www/src/website/shared/Questions.astro`
- `apps/www/src/website/shared/Sprite.astro`
- `apps/www/src/website/shared/Wordmark.astro`
- `apps/www/src/website/shared/content.ts`
- `apps/www/src/website/shared/grain.svg`
- `apps/www/src/website/shared/icons.ts`
- `apps/www/src/website/shared/navigation.ts`
- `apps/www/src/website/shared/secondary.css`
- `apps/www/src/website/shared/site.css`
- `apps/www/src/website/website.css`

## `daytona-endpoint` — Daytona key address

The Daytona key is sent only to the address this SDK will actually use. SDK 2.x ignores `DAYTONA_API_URL` and connects to `DAYTONA_V0_API_URL`, or to Daytona Cloud when that is unset. Compose still forwards `DAYTONA_API_URL`. When the two addresses differ, startup refuses before any client is built. The refusal names the addresses and does not include the key.

**Activation.** A configured Daytona computer. No flag.

**Migrations.** None.

**Tests.** `pnpm exec vitest run packages/adapters/src/providers/computer/daytona/secondfire-daytona-endpoint.test.ts`.

### Secondfire files

- `packages/adapters/src/providers/computer/daytona/secondfire-daytona-endpoint.ts`
- `packages/adapters/src/providers/computer/daytona/secondfire-daytona-endpoint.test.ts`

### Upstream hooks

- `packages/adapters/src/providers/computer/daytona/daytona-sandbox.ts` — Refuses a mismatched address before any client is opened, including a test opener.
- `infra/compose/docker-compose.yml`, `infra/compose/docker-compose.prod.yml`, `infra/compose/docker-compose.images.yml` and `infra/compose/docker-compose.standalone.yml` — Forward `DAYTONA_API_URL` and `DAYTONA_V0_API_URL`. The standalone marker is written by `scripts/secondfire/checks/compose-markers.mjs`.

## `agent-desktop` — Linux agent desktop

The Debian 13 agent computer starts XFCE on the first display and on additional displays with Secondfire’s Graphite dark theme. A 40 pt dark bottom panel groups the Applications grid, a thin separator, the managed browser, Thunar, terminal, and running windows in the center, with dynamic Italian date and time on the right. Thunar opens the agent’s home. Applications, shortcuts, folders, file types and GTK dialogs share monochrome icons. Files in Scrivania stay accessible there while the neutral Graphite dark desktop remains clear. The Linux account defaults to `agente`, home `/home/agente`, and display name “Agente”.

**Activation.** Rebuild the managed computer image from `infra/sandboxes/computer`. Set the build argument `SECONDFIRE_AGENT_USER` to change the login name. The image derives the home path and capitalizes the first letter for the display name. Each display gets an Italian-language XFCE session with its own xfconf settings prepared from image defaults merged with any user overrides. Applications use the normal user configuration, and the panel and Applications menu open the assigned browser. See [server setup](../self-host-docker-computers.md#agent-computer-name).

**Migrations.** Reuse the same home volume when recreating the computer with the image and supervisor from the same release. The image keeps UID and GID 1000 and points the hidden mount `/home/.workspace` at the configured home. Docker startup restores saved home names as symlinks hidden by `/home/.hidden`. A populated home from before identity tracking gets the original home alias. Fresh volumes only record the configured name. Boot localizes the default desktop directory and updates XDG paths and GTK bookmarks. Session startup upgrades untouched previous default wallpaper, panel, icon, and window-manager settings in existing profiles to Graphite dark while preserving user-customized wallpapers, themes, panels, and launchers. The session selects Secondfire for the former managed GTK, icon and xfwm4 names. It leaves the stored theme names intact for rollback and keeps the previous panel’s two absolute icon paths working. Existing Git and Python files keep their original absolute paths, so the volume can return to the image that created them. The browser launcher seeds the default profile label and updates former managed labels and saved file chooser and download paths.

**Names before the rename.** Computers and servers from before the `secondfire-desktop` rename keep working with the current ones in both directions. The image links the former `/opt` folder and commands to the current ones. The runtime files in `/tmp` stay in one real folder under the former name, because older releases create it at any moment; the current name is always a link to it. Server and image run the same steps, keep the folder private to the desktop user, and refuse a second real folder, another user's folder or a link that points elsewhere, leaving the files as found. A refused folder ends the command that met it, on any display, and stops the image's boot. Restarting keeps the folder; removing the container and creating it again clears it and keeps the home. The image still starts under its former command name, which older servers look for on exe.dev. The supervisor writes the control token under both Docker labels, reads either, and refuses a computer whose two labels differ. The home keeps its existing saved-name files: both names are read, an existing file is updated in place and nothing is copied. Panel launchers and the previous default wallpaper are translated inside the session, so the stored profile still opens on the former image. Roll back the image and the server together, after closing open controls: the former server does not recognize a viewer or terminal started by this release, so on its own it does not guarantee that access closes at once.

**Tests.** Run the supervisor computer spec, image, loopback and focus-or-launch tests. The last runs the Python identity and desktop-theme suite with a separate configuration directory for each temporary home (`test_identity_state.py`), including icon alias resolution at both sizes, profile migration, rollback, user-customization preservation, a virtual environment, and a Git worktree created before each rename. Run the core home alias, Docker sandbox and attachment tests. Build and run the Chromium image with fresh, previous-default, user-customized, and reused volumes. Check a uv tool and managed Python before and after the upgrade and after returning to the former image. Check 2560 × 1600 captures and clicks against the same physical coordinates, Italian dates in Thunar and input through the desktop control endpoint and noVNC on the first and an additional display. Check the menu, Thunar’s sidebar and selections, the GTK file chooser and switching between Thunar and Chromium. Exercise the interactive VNC grant and release. Check that the desktop user can open the Applications menu: the install script restores `/etc/xdg` to 755 after BuildKit creates it with the 644 mode of the upstream `COPY --chmod`.

**Decision.** The `Secondfire` GTK 3 theme inherits Adwaita dark and uses Graphite surfaces with `#4F5BD5` for actions and a lighter focus ring. The panel reserves the clock’s width on the left. The Applications menu reuses its launchers. Image installation expands the bundled Lucide 1.70.0 drawings into regular and symbolic SVGs for GTK, XFCE and GIO. Lucide and Feather notices (ISC and MIT) ship alongside the font license. Thunar and GTK file choosers fit the 2× display by default. Labelled tasks and the Alt+Tab list use titles because X11 clients can supply their own full-color icons. The `Secondfire` xfwm4 theme uses a fixed window menu glyph and 2× circular window controls. Inter (SIL OFL 1.1, license installed under `/usr/share/doc/secondfire-desktop/licenses/`) serves as the desktop UI font, and the approved static 2560 × 1600 Graphite dark wallpaper ships directly at `/opt/secondfire-desktop/wallpaper.png`. Share startup and appearance across displays. Keep X11, Xvfb, x11vnc and noVNC. Start XFCE without compositing, animations, a screen locker or a notification daemon. Set Italian messages and dates for graphical apps and keep machine-readable locale categories on `C.UTF-8`. Preserve the browser's independently configured locale. Use the stable mount for uv and npm install paths. Docker creates former home links with a narrowly scoped privileged command. Shells and graphical apps use the configured home. The control token lives in Docker metadata read by the supervisor. The guest verifies it against a digest.

The managed image starts all X displays at 2560 × 1600. XFCE and Chromium use 2× scaling so the logical desktop stays 1280 × 800, with 48 px icons on an 80 px (40 pt) panel. Xvfb fixes the maximum at startup. A shared computer keeps its geometry when a second viewer opens or the window changes size. noVNC fits the image with normal browser interpolation. A large desktop viewer uses Tight quality 8 whether watching or driving. Side-panel thumbnails and small read-only views (up to 640 CSS pixels wide or 360 high) request at most eight updates per second at quality 3. Touch control starts at quality 3 and requests up to 30 updates per second, or 15 on slow transfers or data saver. Slow transfers and data saver use quality 2. A faster connection restores the original quality. The wider framebuffer costs memory but matches a 1280 × 800 Retina viewport pixel for pixel. Without a usable GPU, Chromium composites pages on the CPU and keeps ANGLE for WebGL. The read-only and interactive x11vnc servers share fast capture settings but keep separate permissions. Each viewer paces its incremental framebuffer requests without delaying input or full refreshes. When more than a tenth of the tiles change, copying the full display avoids repeated X reads during scrolling at the cost of more bandwidth. Older images keep their existing timings.

The viewer, attachments and live teaching use physical X pixels. Model screenshots, cursor positions, tool arguments and recorded playbook steps use a 1280 × 800 grid on the managed 2× display. The tool converts points to physical pixels for both purchase checks and input. After a restart a fresh observation supplies the missing scale. Other screen sizes retain their own grid. Chromium verifies the display, viewport, focus and window borders before mapping physical clicks in a maximized or restored window.

Teaching uses the connected frame’s reported dimensions, with the provider default for older images. Web, Electron and mobile mark computer thumbnails and the read-only viewer as previews. Opening the viewer or pressing its preview highlights Take control without requesting control or forwarding input. Check this before and after taking control and while teaching.

On phones, Take control uses its intrinsic width beside the status. The primary button normally asks Yoga for a width and reports only its height, leaving its SwiftUI host zero points wide in this row. The button wraps below the status if the status would get less than 88 pt. At large text sizes the button fills the column. Check the preview, status and mode picker at 320, 375 and 430 pt in both themes and with enlarged text.

### Secondfire files

- `packages/core/src/node/secondfire-desktop.test-support.ts` — Runs the image directory setup in a private test folder, including both names used by process matchers. Scope the process list to the test's own children for stubbed screen leases and profile shutdown. The latter still discovers real child processes, including helpers and renderers.
- `packages/core/src/skills/secondfire-screen-coordinates.ts`
- `packages/adapters/src/computers/screens/secondfire-model-screen.ts`
- `packages/adapters/src/computers/screens/secondfire-model-screen.test.ts`
- `infra/sandboxes/supervisor/src/secondfire-viewer-quality.test.ts`
- `apps/web/src/pages/shell/computers/secondfire-screen-size.ts`
- `apps/mobile/components/computers/secondfire-computer-preview.tsx`
- `apps/mobile/lib/computers/secondfire-screen-retry.ts`
- `apps/mobile/lib/computers/secondfire-screen-relink.ts`
- `apps/web/src/components/computers/secondfire-computer-preview.tsx`
- `packages/chat-ui/src/secondfire-computer-preview.ts`
- `infra/sandboxes/computer/secondfire-desktop/`
- `infra/sandboxes/supervisor/src/secondfire-computer-control.ts`
- `infra/sandboxes/supervisor/src/secondfire-computer-control.test.ts`
- `infra/sandboxes/supervisor/src/secondfire-workspace-home.ts`
- `packages/adapters/src/computers/screens/secondfire-workspace-home.ts`
- `packages/adapters/src/computers/screens/secondfire-workspace-home.test.ts`
- `packages/adapters/src/routines/secondfire-watch-computer.ts` — Checks a watch's paths before the computer wakes and resolves them once it is up. Also refuses a computer kept for Freefall, a listed bot whose Pilot is off and a guest's check while Pilot is on.
- `packages/core/src/node/secondfire-desktop-root.ts` — Finds the desktop files, runtime folder and commands of a computer under either name.
- `packages/core/src/node/secondfire-desktop-root.test.ts`
- `packages/adapters/src/computers/screens/secondfire-desktop-refusal.test.ts` — Checks that a browser action reports a refused desktop folder.
- `infra/sandboxes/computer/test_secondfire_desktop_root.py` — Checks that the image's browser commands stop on a refused desktop folder.
- `packages/adapters/src/providers/computer/exe/secondfire-exe-boot.test.ts` — Keeps the image recognizable to this and the previous release on exe.dev.
- `packages/core/src/node/secondfire-workspace-home.ts`
- `packages/core/src/node/secondfire-workspace-home.test.ts`
- `packages/core/src/node/secondfire-assigned-browser-profiles.ts`
- `packages/core/src/node/secondfire-assigned-browser-profiles.test.ts`

### Upstream hooks

- `packages/adapters/src/routines/routine-watch.test.ts` — Checks watched paths under a renamed home before and after the computer starts.
- `packages/core/src/index.ts` — Exposes the shared desktop coordinate helpers.
- `packages/adapters/src/computers/screens/computer-tools.ts` and `computer-tools.test.ts` in the same directory — Fit model images before serializing tool results.
- `packages/adapters/src/payments/purchase-gate.ts` and `purchase-gate.test.ts` in the same directory — Check the physical point the desktop will receive.
- `packages/adapters/src/runs/assembly/run-context.ts` and `packages/adapters/src/runs/tools/run-tools-computer.ts` — Remember the run’s screen scale and apply it to desktop input. `packages/adapters/src/runs/executor/executor-loop-guard.test.ts` provides the screen size before the first click.
- `packages/adapters/src/runs/turn/tool-loop.test.ts` and `packages/testkit/src/computers/computer-recording.ts` — Await image conversion before fingerprinting or recording tool results.
- `apps/mobile/app/computer.tsx` and `apps/mobile/components/cards/ComputerCard.tsx` — Identify previews and highlight Take control when the viewer opens or the preview is tapped. `computer.tsx` also hooks `secondfire-screen-relink.ts` to the screen WebView's HTTP errors.
- `apps/mobile/lib/computers/computer-screen.test.tsx` and `apps/web/src/pages/shell/computers/computer-overlay.test.tsx` — Check the hint and explicit takeover. Mobile also checks the action’s sizing mode, that preview taps send no desktop input, that an RPC refusal stays separate from a WebView error and that a connected preview renews before expiry. After busy renewals (409) and a revoke, a page the proxy refused loads the next fresh link by itself, up to three times until it connects.
- `apps/mobile/lib/computers/computer-refresh.ts`, `computer-refresh.test.ts` and `use-computer-boot.ts` in the same directory — Report a refused status or screen read separately from navigation failures. Do not automatically start or keep a viewer open on a refused read (401, 403, 404). Other screen-link 4xx responses keep the current link and back off before asking again.
- `apps/web/src/pages/shell/computers/computer-panel.tsx` and `apps/web/src/components/computers/ComputerCard.tsx` — Identify the side panel as a thumbnail even when widened and mark chat thumbnails as previews.
- `packages/chat-ui/package.json` — Exposes the shared preview hint to web and mobile.
- `apps/web/src/pages/shell/computers/computer-overlay.tsx` — Marks the read-only viewer and emphasizes the control action outside teaching.
- `infra/sandboxes/computer/Dockerfile` — Installs the XFCE components and desktop assets.
- `docs/self-host-docker-computers.md` — Documents the build argument and how to reuse existing homes.
- `infra/sandboxes/computer/embed.html` and `infra/sandboxes/computer/fluxbox.menu` — Report framebuffer dimensions, set the noVNC image quality and give the viewer and fallback desktop neutral titles.
- `infra/sandboxes/computer/rakazo-browser`, `infra/sandboxes/computer/rakazo-focus-or-launch` and `infra/sandboxes/computer/user-env.sh` — Use the desktop identity for browser profiles and numeric user lookup while accepting the existing workspace path. The browser disables GPU compositing only when no usable GPU is available. It keeps no page for Back and has no `fetchLater`, which the Pilot gate relies on (hook `freefall-engine`).
- `infra/sandboxes/computer/test_focus_or_launch.py` — Checks the start command name and the configured identity in the NSS fallback and matches browser profiles through aliases.
- `infra/sandboxes/computer/rakazo-browser.desktop` — Opens the assigned browser from the Applications menu and desktop launchers.
- `infra/sandboxes/computer/start.sh` — Uses the shared display launcher and reads the shared x11vnc capture options for the initial viewer.
- `packages/core/src/node/screen-capability.test.ts` — Runs the shipped viewer with a local socket stand-in and the display tuning hook.
- `infra/sandboxes/computer/rakazo-page-browser` and `infra/sandboxes/computer/test_page_browser.py` — Check browser geometry and scale before locating the page control under a physical click.
- `apps/web/src/pages/shell/computers/use-computer.tsx`, `apps/web/src/pages/shell/computers/use-computer-controls.tsx` and `apps/web/src/pages/shell/computers/use-computer.test.tsx` — Apply only the current frame’s size to teaching input.
- `infra/sandboxes/supervisor/src/computer-spec.ts` — Includes the desktop assets in local image builds, sets a neutral guest hostname and passes a control token digest into the guest.
- `infra/sandboxes/supervisor/src/computer-control.ts` — Reads the control token from Docker metadata.
- `infra/sandboxes/supervisor/src/computer-image.test.ts` — Copies the desktop context directory when testing a missing file.
- `infra/sandboxes/supervisor/src/computer-spec.test.ts` — Checks the desktop entry forwards URLs and only software rendering disables GPU compositing.
- `infra/sandboxes/supervisor/src/computer-loopback.test.ts` — Checks that the control token is outside the guest command environment.
- `infra/sandboxes/supervisor/src/focus-or-launch.test.ts` — Runs the image's Python identity tests in CI.
- `infra/sandboxes/supervisor/src/routes.ts` — Restores former home paths when provisioning and resolves workspace aliases before file, shell, terminal and open actions.
- `infra/sandboxes/supervisor/src/exec.ts`, `supervisor-logic.ts` and `screens.ts` in the same directory — Use the private mount, the image's configured command environment and neutral display runtime paths.
- `infra/sandboxes/computer/control.py` — Allows the stable profile path and resolves the image's compatibility commands in its restricted search path.
- `packages/core/src/node/terminal-server.test.ts` — Runs the lease and token tests under a private desktop so they cannot create a conflicting runtime directory.
- `packages/core/src/node/desktop-runtime.test.ts` — Checks both VNC servers use the same capture options with compatible defaults. The browser restart, menu and screen portal tests run desktop setup in private directories.
- `packages/core/src/node/control-x11vnc.ts` — Keeps the desktop capture options and log directory alongside keypad handling.
- `packages/core/src/node/desktop-runtime.ts`, `packages/core/src/node/browser-egress.ts` and `packages/core/src/node/terminal-server.ts` — Start additional displays, share fast capture settings between view and control, and pass the desktop identity to interactive shells. Assigned browser profiles and browser egress leases are scanned under the desktop runtime root.
- `packages/adapters/src/computers/sandbox/exec-computer.ts`, `packages/adapters/src/computers/screens/computer-support.ts` and `packages/adapters/src/computers/screens/linux-desktop.ts` — Resolve alias paths for image-backed file and shell operations and desktop actions.
- `packages/adapters/src/providers/computer/docker/docker-sandbox.ts` and `packages/adapters/src/providers/computer/railway/railway-sandbox.ts` — Preserve or translate alias paths at the provider boundary.
- `packages/adapters/src/providers/computer/kubernetes/kubernetes-sandbox.ts` — Uses a neutral guest hostname in the shell.
- `packages/adapters/src/providers/computer/kubernetes/kubernetes-sandbox.test.ts` — Exercises pod shutdown and storage accounting with the managed workspace path.
- `packages/adapters/src/providers/computer/exe/exe-boot.ts`, `packages/adapters/src/providers/computer/incus/incus-sandbox.ts` and `packages/adapters/src/providers/computer/local-vm/apple-container-sandbox.ts` — Boot the image command under either name and use neutral instance names for Incus and Apple container.
- `packages/adapters/src/providers/computer/instabox/instabox-sandbox.test-support.ts` — Tells the workspace link apart from the desktop folder link.
- `packages/adapters/src/computers/screens/linux-desktop.focus.test.ts` and `packages/adapters/src/providers/computer/daytona/daytona-sandbox.test.ts` — Run desktop commands inside each test’s temporary workspace.
- `packages/adapters/src/computers/screens/extra-displays.ts` and `packages/adapters/src/computers/screens/extra-displays.test.ts` — Use the desktop runtime directory and report PNG dimensions to the Linux desktop adapter. The screenshot test checks cleanup inside its own runtime directory.
- `packages/adapters/src/runs/assembly/run-instructions.prompt.ts` — Tells agents to use the persistent `$HOME`.
- `packages/adapters/src/index.ts` and `apps/api/src/routes/computer.ts` — Resolve saved identities and validate upload paths against the same workspace rules.
- `packages/adapters/src/browser/browser-tools.ts`, `packages/adapters/src/routines/routine-watch.ts` and `packages/adapters/src/runs/tools/run-tools-computer.ts` — Resolve aliases before enforcing upload and watch path scope. A watched path under a renamed home also passes the scope check made before the computer starts.
- `packages/adapters/src/runs/tools/run-tools-files.ts`, `packages/adapters/src/runs/tools/run-tools-files.test.ts` and `packages/adapters/src/runs/tools/run-tools-messaging.ts` — Resolve alias paths before identifying workspace files to attach or share.

## `original-name` — One product name across imports

The private workspace packages, imports, internal symbols, native module directories, resource names, avatar classes, example data and product copy use Secondfire. The original source and its license remain traceable. The transformation never generates a `SECONDFIRE:` hook.

**Activation.** Run `node scripts/secondfire/name/normalize.mjs --apply` on a clean branch to stage a one-time conversion. Review the staged diff and commit. Run again to check that nothing changes. Use `--tree REV` to prepare an upstream tree without touching a branch. Rebuild workspace links from the matching lockfile before using the renamed packages. Keep production configuration and data in place.

**Refresh a pending conversion.** Once the latest active branch is fetched, run `node scripts/secondfire/name/normalize.mjs --refresh origin/secondfire/linea-attiva` on the clean rename branch. This normalizes the shared base and the target, then compares both sides with `git merge-tree` to stage the product changes exactly once. A repeated run after committing the same refresh leaves the tree unchanged. An overlapping hook stops the command before checkout. Review the staged result and any changed references before committing. To repeat a rehearsal in one command, save the reviewed output of `node scripts/secondfire/name/exceptions.mjs` outside the checkout. Append `--reviewed FILE` to the refresh command. It stages that list only if every path, count, reason and digest still matches the candidate tree. Staging alone does not move the merge base of an existing PR. If its base has advanced, append `--branch NAME` to stage on a fresh local branch at the target commit. This leaves the original PR untouched. No branch is fetched, merged, published or force-updated by the command.

**Hooks.** The longer package scope wraps imports. Keep the event label separate and reference the sign-in result type directly to avoid growing oversized files. Keep the viewport and keyboard hooks in `secondfire-thread-layout.ts`, the password field with the existing sign-in components and the Pilot activity guard in `secondfire-pilot-activity.ts`. Preserve the same screen layout and hook order. The RPC router uses two named groups so TypeScript can serialize its type. The Mac screenshot selector follows its setup test title while the installed executable keeps its name. The chat replay selects the base web app by path and maps the shared fixtures to each revision’s installed package scope. The normalizer formats the product runbooks that were already failing lint, so updates to their tables do not conflict with a formatting patch. The clients share the Pilot history row hook in chat-ui. The desktop demo has fallback headings until its local data loads.

**Display review.** Run `node scripts/secondfire/name/normalize.mjs --inspect REV --pending` from the repository root before importing. Keep the output private. The conversion lists all input files with unapproved display or quoted symbol rewrites and stops before staging. Inspection prints the full candidate count and digest for each such file. It hides matching pairs of original and converted lines from the approved version in `UPSTREAM`, once per occurrence. When that version is unavailable or unapproved, it shows the whole candidate. A changed order or deletion can leave an empty row list. Omit `--pending` to see all pairs in order. Neither inspection mode writes a tree.

Review storage, lookups, comparisons and search patterns. JavaScript and TypeScript use the mobile workspace's TypeScript compiler to distinguish comments from strings. In other formats a possible multiline opener can send a real comment for review. Test fixtures and recognized comments are excluded. This gate does not cover every rewrite, including package and path rules. Inspect the complete diff as well. After reviewing one file, add its count and digest to `display.json`, separated by a comma and space from earlier approved versions needed for replay. Never approve a scan in bulk.

Keep the stored paired phone prefix, the model credits error, email and web translation keys and the publication matcher unchanged. The phone tests check both the value written for older servers and a previously saved session. The website serves old and current artwork URLs from one file map. The update rehearsal starts from the deployed 0.44.1 commit.

**Exceptions.** The rules file describes automatic changes. The exception list pins each remaining path, reason, occurrence count and digest of sorted matching lines. Run `git grep -inI rakazo` and `git ls-files | grep -i rakazo` to inspect them. The check flags changes to matching paths and trimmed lines, including duplicates. It does not see names already rewritten. Review the affected lines before regenerating with `node scripts/secondfire/name/exceptions.mjs > scripts/secondfire/name/exceptions.json`. Inspect the diff. Never refresh the list unattended.

- Preserve licenses, attributions, upstream history, issue and image URLs, published CLI and third-party package identifiers. The supervisor package name is an entry point in already distributed Compose files. The dependency check in `scripts/checks/import-boundaries.test.mjs` tracks it explicitly.
- Keep environment and CI settings, service names, host paths, database users and roles, volumes, container labels and commands, queues, tokens, cookies, encrypted data contexts, search keys, storage and billing identifiers. Old and new clients, supervisors, workers and servers continue speaking the same protocol, including headers and native origins. Changing these needs a separate reversible migration or a period of reading both names while still writing the shared format.
- Keep app IDs, groups, Keychain entries, native bridge names, notification channels, schemes, page messages, window APIs, plugin IDs and saved avatar choices. Android notification links accept both product schemes in `apps/mobile/lib/notifications/notification-open.ts`. Installed links continue working. The default mobile display name and the root title in `apps/mobile/app/_layout.tsx` and desktop screen-control refusals use Secondfire. The desktop English catalog in `apps/desktop/src/main/i18n.ts` also applies to local builds. Keep translated keys stable when updating values.
- Preserve lookup IDs for Lingui and Electron, source catalogs, translation review snapshots, checks that detect the former brand and fixtures for those contracts. The compiled catalogs and package checks cover the visible text. The map job runs after workspace setup in `.github/workflows/secondfire-checks.yml`.

**Migrations.** None. All migration directories and bytes stay unchanged. The same applies to dependency patches because pnpm verifies their hashes against the lockfile. Roll back with the previous code, dependencies and matching images. Never rename existing stores as part of this import.

**Tests.** Run `node --test scripts/checks/secondfire-original-name.test.mjs scripts/checks/secondfire-map.test.mjs scripts/checks/secondfire-visible-brand.test.mjs`, the mobile notification link tests and both supervisor computer suites. Compare the preview above with the same command using the raw old and new commits.

### Secondfire files

- `.github/scripts/secondfire-replay.mjs`
- `packages/chat-ui/src/pilot/secondfire-pilot-history.tsx`
- `apps/mobile/components/thread/secondfire-agent-event-label.tsx`
- `apps/mobile/components/thread/secondfire-thread-layout.ts`
- `packages/adapters/src/computers/secondfire-pilot-activity.ts`
- `scripts/secondfire/name/experimental-clients.mjs` — Run with Node from the root of a full checkout to print the retired client patch against the normalized v0.46.0 source. It includes the pairing, privacy, display and test changes. No app or CI build depends on those clients.
- `scripts/secondfire/name/normalize.mjs`
- `scripts/secondfire/name/rules.mjs`
- `scripts/secondfire/name/exceptions.mjs`
- `scripts/secondfire/name/exceptions.json`
- `scripts/secondfire/name/display.json`
- `packages/secondfire-brand/src/web-assets.test.ts`
- `scripts/checks/secondfire-original-name.test.mjs`

## `map` — Map and check

People working on Secondfire find features, hooks and tests from the repository instructions.

**Activation.** No switch. Git must contain the commit in `UPSTREAM`.

**Migrations.** None.

**Tests.** `node --test scripts/checks/secondfire-map.test.mjs scripts/checks/secondfire-rename-markers.test.mjs scripts/checks/secondfire-rename-code.test.mjs`, then `pnpm secondfire:check-map` on the commit. The rename-code test needs `pnpm install`. The workflow `secondfire-checks.yml` runs every `scripts/checks/secondfire-*.test.mjs`, so a new test with that name needs no list.

The Freefall navigation job runs the process tests in `packages/adapters/src/runs/tools/secondfire-freefall-gate.test.ts` on changes to approvals, tools, Pilot or the test selection itself. It compares the merge with its first parent, including both sides of renames. Pushes to the active branch always run the file. Exercise the selection with `node --test scripts/checks/secondfire-confirmation-paths.test.mjs`.

The check refuses the markers and the owned-files heading used before December 2026 and names the fix. A branch opened before then runs `node scripts/secondfire/rename-markers.mjs` on a clean worktree and commits the staged result. The script moves the map, the check and their tests, updates the references, renames the markers and lowers the rename ratchet. A second run changes nothing. Applied migrations keep their wording.

A branch opened before the package move runs `node scripts/secondfire/rename-code.mjs` on a clean worktree and commits the staged result, then runs `pnpm install` and the type check. The script moves the Secondfire packages, folders and files to the new name and renames the code symbols. It keeps the old spelling wherever a name is stored, sent or read by name: property names, strings, routes, environment variables, migrations, Expo route files and agent computers. Later stages rename those with an alias or a migration. A second run changes nothing.

When a squash leaves the full commit recorded in `UPSTREAM` out of a checkout, the map check fetches that exact public commit at depth one, without writing branch, tag or `FETCH_HEAD` references. This only provides the tree for comparison. At the next integration, if the recorded commit is not an ancestor, first record it on the integration branch with `git merge -s ours "$(cat docs/secondfire/UPSTREAM)"`. Then merge the new pinned commit.

The map check and tests that run Git in disposable checkouts strip inherited `GIT_*` variables. The map test also verifies that a separate temporary directory named by those variables is left intact.

**Decision.** Request of 10 December 2026 to record the differences and keep the features separate. The project wiki, `wiki/decisioni.md`, records on 9 December 2026 the rule to follow upstream.

The GitHub workflow runs `pnpm check`, `pnpm exec tsrs -p scripts/secondfire/checks/tsconfig.json`, `pnpm lint` and `pnpm checks` on every pull request and active branch push. Only pushes save the shared typecheck cache. The extra project includes tests and unimported files in the three Secondfire source trees without a Turbo check. It uses the web client’s asset declarations and the array APIs used by the runtime tests. Like the API project, it checks sources without generating declarations. These three workspaces export source files directly.

The duplicate comment check uses the local offset only for the existing compatibility marker. New upstream ratchets fingerprint pre-existing product code in findings.json. The front door serves the URL polyfill and the plan introduction images. Metro supplies the current flag to the avatar modal even for older build profiles.\n
Run `node --test scripts/checks/secondfire-findings.test.mjs scripts/checks/compat-shims.test.mjs` to check the allowances. Review existing shims on every release. Entries in `scripts/secondfire/checks/findings.json` and `compatibility.json` match by rule, file and source line fingerprint. Line numbers only locate errors. Each occurrence consumes one entry, even on a repeated line. Fix new findings in the code and remove each unused entry from the indicated list. Keep the six upstream JSON files unchanged after name normalization. Edit only the offsets in `scripts/secondfire/checks/limits.json` and additions or removals in `scripts/secondfire/checks/lists.txt`. The latter contains JSON in a text file so exported names do not count as uses of themselves. For shared files with no upstream line count, allow three lines either side of the recorded excess to absorb small upstream edits without fetching another tree. The margin never accumulates. The mobile computer offset includes the screen navigation check and its imports. Local files and existing upstream limits stay exact. If a local list entry becomes redundant, remove it from `lists.txt` as directed by the check.

### Secondfire files

- `.github/workflows/secondfire-checks.yml` — The script job runs the Compose allowlist across packages and the Linux desktop focus, runtime and terminal files once, outside the four unit shards. Kubernetes sandbox tests run with the other adapter unit tests.
- `scripts/secondfire/checks/dom-isolation.ts` — Runs the desktop overlay and browser notifications with fresh windows to keep keyboard listeners and the query cache local to each suite.
- `scripts/secondfire/checks/confirmation-paths.mjs`
- `scripts/checks/secondfire-confirmation-paths.test.mjs`
- `scripts/secondfire/checks/compatibility.json`
- `scripts/secondfire/checks/findings.json`
- `scripts/secondfire/checks/findings.mjs`
- `scripts/secondfire/checks/baselines.mjs`
- `scripts/secondfire/checks/limits.json`
- `scripts/secondfire/checks/lists.txt`
- `scripts/checks/secondfire-baselines.test.mjs`
- `scripts/secondfire/checks/compose-markers.mjs`
- `scripts/secondfire/checks/tsconfig.json`
- `docs/secondfire/`
- `packages/testkit/src/git-test-env.ts`
- `scripts/checks/secondfire-findings.test.mjs`
- `scripts/checks/secondfire-map.test.mjs`
- `scripts/checks/secondfire-rename-code.test.mjs`
- `scripts/checks/secondfire-rename-markers.test.mjs`
- `scripts/checks/secondfire-rename-ratchet.baseline.json`
- `scripts/checks/secondfire-rename-ratchet.mjs`
- `scripts/checks/secondfire-rename-ratchet.test.mjs`
- `scripts/git-environment.mjs`
- `scripts/secondfire/check-compose-env.mjs`
- `scripts/secondfire/check-map.mjs`
- `scripts/secondfire/rename-code.mjs`
- `scripts/secondfire/rename-markers.mjs`

### Upstream hooks

- `infra/compose/build-standalone.mjs` — Restores the feature markers lost during YAML serialization.
- `vitest.config.ts` — Selects the isolated DOM project for tests with window or query state that cannot be shared.
- `scripts/checks/compat-shims.test.mjs` — Compares the exact list of outstanding upgrade paths.
- `packages/auth/src/phone-pairing.ts` — Keeps the stored session prefix private after the compatibility test switched to a literal fixture.
- `scripts/checks/import-boundaries.test.mjs` — Applies the local import exceptions.
- `scripts/checks/no-unreferenced-exports.test.mjs` — Checks local and upstream export entries against the same set of unused exports.
- `scripts/checks/folder-size.test.mjs` — Adds the local folder offsets.
- `scripts/checks/repo-duplicates.mjs` — Checks product-specific pairs of source fragments against the exact upstream fingerprints adjusted by `lists.txt`.
- `scripts/checks/no-duplicate-comments.test.mjs` — Counts the required compatibility markers in the comment limit.
- `scripts/checks/ratchets.test.mjs` — Accepts only the recorded findings for each rule.
- `AGENTS.md` — Makes the map the starting point for every model.
- `packages/testkit/src/evals/cli.test.ts` — Isolates Git in the evaluation fingerprint fixture.
- `packages/testkit/src/infra/deploy-script.test.ts` — Isolates Git in the deploy fixture.
- `packages/testkit/src/infra/dev-database.test.ts` — Isolates Git in the development database fixture.
- `scripts/setup-worktree.test.mjs` — Isolates Git in the worktree fixture.

`CLAUDE.md` at the root imports the root instructions.

## `install` — Install and services

**Before deployment.** Run `node scripts/secondfire/check-secrets.mjs "$SECONDFIRE_ENV_FILE"` with Node 24 on the host. See [CUTOVER.md](CUTOVER.md) for exit codes. The space policy migration `packages/db/prisma/migrations/20270318000000_space_tables_row_security/migration.sql` caps each lock wait at five seconds and replaces just its own named policies in a single transaction. The hook in `packages/db/src/database/deferred-migrations.ts` recognizes only that single block for lock retries. Test with `node --test scripts/checks/secondfire-install.test.mjs`, then run the migration twice on a disposable migrated database. While a separate reader holds `chat_groups`, check that the failed attempt releases `agent_homes`.

Whoever installs Secondfire can limit sign-up, workspace apps and upstream services from the preset.

**Activation.** `SECONDFIRE_PILOT=1` mounts routes and menus. The preset closes sign-up with `SIGNUPS_ENABLED=false`, turns off messaging, Bot Access and marketing mail with `MESSAGING_ENABLED=false`, `BOT_ACCESS_ENABLED=false` and `MARKETING_EMAIL_ROUTES_ENABLED=false`, and hides mail, calendar and collections with `SECONDFIRE_DISABLED_WORKSPACE_APPS`. The release check and the public plugin registries start off; `RELEASE_CHECK_ENABLED=true` and `PLUGIN_REGISTRIES_ENABLED=true` in the environment file turn them on. `node --test scripts/checks/secondfire-preset.test.mjs` checks these defaults.

**Migrations.** The pilot package includes the migrations listed under the other features. The install places them beside the upstream migrations through `RAKAZO_DB_PACKAGE_DIR`. See [CUTOVER.md](CUTOVER.md), [install-and-rollback.md](install-and-rollback.md), [update-and-return.md](update-and-return.md), and [LOCAL-DATABASE.md](LOCAL-DATABASE.md).

**Tests.** `pnpm exec vitest run apps/api/src/account/onboarding.test.ts apps/api/src/auth/auth-capabilities.test.ts apps/mobile/lib/auth/sign-in.test.tsx packages/adapters/src/server/messaging-startup.test.ts packages/secondfire/src/runtime.test.ts`, `node scripts/secondfire/check-compose-env.mjs`, and `node scripts/secondfire/check-cutover.mjs`, which `.github/workflows/secondfire-cutover.yml` runs when the cutover scripts change, together with `check-cutover-interruptions.mjs` (kills each script at every change it makes to Docker), `check-volume-sync.mjs` (tries to make the copy miss a difference), `check-copy-ahead.mjs` (measures the closed time on 424,000 invented files) and `check-front-door.mjs`. They start containers, so name the Docker they may use in `EXPECT_DOCKER`, and never run them on a server that runs the real site: `install-and-rollback.md` says what each one needs. `.github/workflows/secondfire-full-rehearsal.yml` follows the guide on an invented install with the real images of both versions: It does so twice, with images built from the pull request and with the ones that are ready for the server (`READY` in `previous-install.mjs`), whose commit is older than the scripts. `scripts/secondfire/rehearsal/run.mjs` runs the named command blocks of `install-and-rollback.md` as they are written, so rename a block only together with it. Its comparison of rows fails on any changed value: a migration of the original product that turns a choice on for everybody is named in `TURNED_ON` of `scripts/secondfire/rehearsal/client.mjs`. It refuses to start where an install already exists. `node --test scripts/checks/secondfire-docker-host.test.mjs` checks these refusals without Docker.

**Moving to the new project name.** `cutover-stop.mjs` stops the previous project, sets a front door that was started by hand aside without removing it, and frees the fixed network addresses. `cutover-copy-volumes.mjs`, `cutover-switch.mjs` and `cutover-open.mjs` copy the volumes, start the new project closed, and open the site. `cutover-rollback.mjs` goes back without copying: before reopening on the previous volumes, after reopening on the new ones. Progress is recorded in the Docker volume `<project>-cutover`: each script writes that it began before its first change and that it finished only at its end, and the site opens only on what was started closed and finished. While the site is closed the worker is made but stays off, because it would run real jobs; `cutover-open.mjs` starts it. Every script prints which Docker it reaches; with `--apply` it needs `--expect-docker <name>` and stops on another one. After a closed start the scripts clear the container of every computer that Pilot's Stop turned off, because the app waits for that same container and the move removed it. Services that are off before the move stay off (`--keep-off`), and the preflight lists them. The bot computers are listed only after the project stopped, and again until none is left, because the version that is leaving can turn on another one until then. No script deletes a volume.

**The copy in two parts.** `cutover-copy-ahead.mjs` copies the files while the site is open, as often as wanted, and never touches the phase of the record, so its result is never taken for a finished copy. `cutover-copy-volumes.mjs` then copies only the differences, with the site closed. `cutover-lib-volumes.mjs` plans both, and `cutover-volume-sync.pl` does the work in the helper container, in Perl because the image has no rsync. It lists in the volume `<project>-cutover` the files that it read and found equal on both sides, with inode and change time (ctime), and trusts a file later only when both are still the same. Volumes with a PostgreSQL cluster are always copied whole with the site closed; the copy ahead sets the database of an earlier attempt aside and empties its volume. All that runs with the site open has the same limits: one processor, low priority, one process, `--rest` and `--min-free-gb`. A volume with data is used again only when its name and the time it was made are in the record of the copy. `cutover-switch.mjs` compares a digest of names and ctimes instead of reading the previous volumes. The section “What the copy guarantees” of `install-and-rollback.md` says what this covers. Tests: `check-volume-sync.mjs` and `check-copy-ahead.mjs`.

**The database in use.** `cutover-lib-database.mjs` takes the name from the `DATABASE_URL` of the api and worker containers, never from the `POSTGRES_DB` inside the PostgreSQL container, which keeps the value it was made with. `cutover-database.mjs` prints owner and name for the guide. `cutover-previous-version.mjs` gives migrate the migrations of the version in use, compared with the version to install in `$NEW` and not with the folder of the scripts, and only when `$OLD` matches its image: same migrations, same commit when both are known, and the image that api and worker run while their containers are there, also under the new project name after a return. Until it does, every command of the guide that starts migrate, directly or through the api, refuses. The guide and its scripts are only for the move to the project name `secondfire`: ordinary updates have their own, below. The preflight and every script that starts the app or comes before the migration stop when the files would use another database for migrate, api or worker. `cutover-check-backup.mjs` restores a backup on trial and compares the rows of every table with the database in use. `cutover-lib-files.mjs` compares the attached files the database knows with those in the volume: the preflight stops while the site is open when they are missing, and says when some are in an external object store. `cutover-save-files.mjs` copies the volume and never calls that copy identical when the store holds attachments. `forgetComputers` stops when the table of Pilot's Stop is missing, unless its migration never ran there. Before going back without a stopped project, `cutover-rollback.mjs` stops every service first, so PostgreSQL is made again only with nobody on it. Tests: `node --test scripts/checks/secondfire-cutover-database.test.mjs`, `check-cutover.mjs`, and the full rehearsal, whose PostgreSQL container names an old database that is still there.

**Direct update from 0.41.0.** Keep the four deferred drops in [the return guide](update-and-return.md) out of every restart. The worker copies each nonempty board into its own space. The deferred drop checks the tickets and comments against internal receipts saved with each record. A failed copy or a change after a return prevents deletion until the worker saves the new version alongside the earlier record. Technical dates, counters and nullable identity links do not invalidate receipts. The update scripts preserve the ticket IDs and recovery instruction even when the runner prints a long trace. Test with `node --test scripts/checks/secondfire-update.test.mjs` and the guide's trial update.

**Ownership during startup.** The production Docker stack extends the data-init service in our own Compose file. The tools also apply that file over the previous stock ownership command during update and return. Bot computers keep writing, so the single scan skips children that disappeared and checks again, at most three times, those made again under the same name. The mount, a link in place of a folder and other errors remain fatal, with the whole path. `docker-compose.yml` extends the same service. `docker-compose.images.yml` and the standalone file keep the stock command, because they must work without a checkout. Both update file lists prune the mounted homes of running bot computers before descent. The final offline volume comparison stays strict.

**Rehearsal.** `scripts/secondfire/rehearsal/client.mjs` still checks the table and columns of `public.leases` but skips its temporary rows when comparing snapshots. On shutdown the holder releases its row. The sequence `leases_fence_seq` continues and a guarded write requires the current, unexpired lease. Run `node --test scripts/checks/secondfire-trial.test.mjs` and the PostgreSQL suite `packages/db/src/database/leases.postgres.test.ts`.

**Database image.** Keep the PostgreSQL image in use on both sides of the return window. The update preflight compares image IDs before the first copy. Both rehearsals carry the previous pin into the new environment file. A downgrade from 18.7 to 18.6 after a schema change can break the next restore.

**Pending removals.** Before migration on the trial copy and again after writes stop, `scripts/secondfire/update/update-lib-drops.mjs` refuses to discard unmatched computer allowance grants or stored Pilot proofs. When the previous return needs either field, keep the migrations waiting on a patch or approve closing that return with `--end-previous-return` at check and apply. A refusal before migration restores the previous record. An update that brings other migrations may instead leave the six recorded removals waiting, or the two March 25 names when the older four already ran. `secondfire_callback_rule` and `retire_tasks` wait together or run together. `scripts/secondfire/update/update-lib-kept.mjs` refuses that path when a migration to run names an object one of those removals still deletes, including `CREATE OR REPLACE FUNCTION pilot_new_yes`, `CREATE OR REPLACE FUNCTION public.pilot_new_yes` and `CREATE OR REPLACE FUNCTION "pilot_new_yes"`, while the proof removal waits. Other spellings of those objects are not covered. It accepts `secondfire_result_audience`, which names runs and routines and does not name those objects. The trial copy still runs. After a return the same reduced list still works: finished migrations that the new image contains are accepted, so the check runs none and the waiting removals stay waiting. A list that still includes the six after those migrations finished is refused. The message names what to leave out and does not suggest `--end-previous-return`. `--end-previous-return` stays off unless the owner chooses the path that runs the removals. The PostgreSQL rehearsal tests 582, 586 and 588 applied migrations, including a repeat after the return and an automatic return when the new version dies during startup. Run `node scripts/secondfire/check-update.mjs drops` for the two returns, late writes and automatic reopening, `node scripts/secondfire/check-update.mjs kept` for 586 with the two March 25 names waiting, and `node scripts/secondfire/check-update.mjs kept-six` for 582 with all six waiting.

**Ordinary updates.** [update-and-return.md](update-and-return.md) updates an install in place, on the same project, volumes and database, and says until when it can go back. `update-check.mjs` runs the real migrations of the new image twice on a trial copy of the database with the site open, compares what the version in use needs with what is left, new rules and removed rights included (`update-lib-database.mjs`), and stops when going back would lose data. A list of deployed migrations may leave out only names that `_deferred_migrations` holds and that nobody ever tried, not even one marked as rolled back (`requireList` in `update-lib.mjs`): the update then runs no migration, or stops, and they go on waiting. The six recorded removals are the exception, and only when every name left out is one of them: the update may run other migrations, after the dependency check in `update/update-lib-kept.mjs` and the same trial copy. Any other omitted name is still refused, and `--end-previous-return` is not turned on. `update-apply.mjs` closes the site, saves the database and the settings, proves the backup with `cutover-check-backup.mjs`, migrates, starts the new version closed, and lists each file from before that changed, was replaced or is gone, from the names it wrote down before the migrations; on any error it goes back and opens again. `update-open.mjs` starts the worker, off until then, and opens. `update-return.mjs` is the one way out from every point, and never deletes a database; the record keeps the update before the last one, so once the last is undone that one can be undone too, only with its own files. While one of them works, a second one is refused: `update-lib-lock.mjs` holds a container that ends with the script. A service that depends on the worker stays off with it while the site is closed. They share `update-lib.mjs` and reuse the helpers of the cutover. The environment file of the new version must hold `RAKAZO_DEPLOYED_MIGRATIONS`, the migrations of the version in use, or a later start would apply a `-- deferred` migration that the version before still needs. Progress is in `update.json` in the volume `<project>-cutover`. `scripts/checks/secondfire-update.test.mjs` covers the decisions without Docker. `.github/workflows/secondfire-update.yml` runs `check-update.mjs`, which tries what goes wrong on a small install and kills the scripts at every change, and `rehearsal/update.mjs`, which follows the guide with the real images of two versions on 424,000 files and measures the closed time; run the workflow by hand before an update of the server, with the commit in use.

A restricted credit that appears while a return is closing the site stops a return to a version that cannot enforce it, then opens the new version with the same held migrations. The credit check applies once that site has opened on the new version. `update/credit-guard.mjs` checks for `20270402000000_credit_kinds` in the image of the version from before. The database can still have that migration after returning to an older image. A return restoring the backup sets the current database aside. An interrupted return repeats the check after stopping services. `update/return-ingress.mjs` drops stopped proxy containers on retry and checks their published TCP ports before the record says open. Run `node scripts/secondfire/check-update.mjs credit-return` for refusal, interrupted reopening, automatic returns and backup restore with credits present.

**Front door.** `infra/secondfire-app/` holds the Caddy that answers for `secondfire.app` and `doctorbed.secondfire.app`. On `secondfire.app` it serves the public site and passes only the app paths (`@app`, including the one OAuth return the owner approved, `/mcp/oauth/callback`, `/invite/*`, `/computer-screen/*`, and `/novnc/*`) to the stack's Caddy; on `doctorbed.secondfire.app` it passes the full app (including `/invite/*`) to the stack's Caddy with `Host`, `X-Forwarded-Host`, and `X-Forwarded-Proto` set and `Forwarded` stripped. The app files outside `/assets/` are listed one by one in `@appFiles`, by exact name and for GET and HEAD only: theme, web manifest, build id, the two viewer shells, the web alert worker, the avatar samples and onboarding. Other methods get 405 there and 404 on the redirects; API and RPC pass every method, because the app decides. The viewers answer with the same body and headers on both hosts, and the app frames them in a sandbox with an opaque origin. `/login`, `/signin` and `/setup` go to `/sign-in` without their query. Keep `/sw.js` closed: its scope is the whole host, so it would control the public pages and take `/` for the app. Sign-up, administration, public links (`/p/*`), page apps (`/page/*`), `/review`, `/redeem/*`, `/integrations/setup` and the account export and import pages stay closed too. It joins `secondfire_edge` and reaches the stack's Caddy as `stack-caddy`, a network alias that `apps/secondfire/docker-compose.stack-caddy.yml` adds, so recreate the stack's Caddy with that overlay before the front door. On the server, recreate it from that folder with `docker compose -p secondfire-app --env-file <environment file> up -d --force-recreate`, where the environment file sets `SECONDFIRE_SITE_DIR` to the public site folder. The cutover scripts read the folder from there too, and stop when it is missing or empty. `apps/secondfire/docker-compose.pilot.yml` sets the default Compose project name to `secondfire`; it does not change the optional `updater` sidecar.

**Trial install.** `scripts/secondfire/trial/` makes a complete invented install of 0.40.0 on an empty Linux machine, with the invented people of the rehearsal, to try the scripts of a server. `prepare.mjs` starts it and refuses a machine that has anything of Secondfire, `queue-note.mjs` leaves a note for Arkbrain, and `photograph.mjs` counts and compares without changing anything. Everything that belongs to a certain host comes from options. See [trial-install.md](trial-install.md). `.github/workflows/secondfire-trial-install.yml` runs `check-trial.mjs` with the real images, and `node --test scripts/checks/secondfire-trial.test.mjs` checks the refusals, the options and the comparison.

**Decision.** Option A (owner decision of 2026-12-08, see the project wiki). Keep the upstream code and turn off from configuration what the pilot does not use.

### Secondfire files

- `apps/api/src/auth/auth-capabilities.test.ts`
- `apps/api/src/account/secondfire-onboarding.test-cases.ts`
- `packages/db/prisma/migrations/20270322000001_secondfire_keep_return/migration.sql` — Keep the task references while both versions can write.
- `packages/db/prisma/migrations/20270320000002_secondfire_callback_rule/migration.sql` — Restore the unique index and callback reference before retiring tasks on the next deployment.
- `packages/secondfire/src/stage-migrations.test.ts`
- `packages/secondfire/src/stage-migrations.ts`
- `apps/secondfire/check-egress.mjs`
- `apps/secondfire/deployment.sh`
- `apps/secondfire/docker-compose.data-init.yml`
- `apps/secondfire/docker-compose.pilot.yml`
- `apps/secondfire/docker-compose.stack-caddy.yml`
- `apps/secondfire/server-dockerfile.mjs`
- `apps/mobile/components/secondfire/auth-mode-switch-row.tsx`
- `docs/secondfire/CUTOVER.md`
- `docs/secondfire/update-and-return.md`
- `docs/secondfire/LOCAL-DATABASE.md`
- `docs/secondfire/PRESET.md`
- `docs/secondfire/install-and-rollback.md`
- `infra/secondfire-app/Caddyfile`
- `infra/secondfire-app/docker-compose.yml`
- `scripts/checks/secondfire-install.test.mjs`
- `scripts/secondfire/check-secrets.mjs`
- `packages/db/src/database/secondfire-space-migration.ts`
- `scripts/checks/secondfire-data-init.test.mjs`
- `scripts/checks/secondfire-docker-host.test.mjs`
- `scripts/checks/secondfire-cutover-database.test.mjs`
- `scripts/checks/secondfire-update.test.mjs`
- `scripts/checks/secondfire-front-door.test.mjs`
- `scripts/checks/secondfire-guide-shell.mjs`
- `scripts/checks/secondfire-preset.test.mjs`
- `scripts/checks/secondfire-oauth-callbacks.test.mjs` — Run `node --test scripts/checks/secondfire-oauth-callbacks.test.mjs` to check public OAuth routing.
- `scripts/secondfire/check-cutover.mjs`
- `scripts/secondfire/check-cutover-interruptions.mjs`
- `scripts/secondfire/check-copy-ahead.mjs`
- `scripts/secondfire/check-update.mjs`
- `scripts/secondfire/check-front-door.mjs`
- `scripts/secondfire/check-memory-labels.mjs`
- `scripts/secondfire/check-volume-sync.mjs`
- `.github/workflows/secondfire-full-rehearsal.yml` — Load the pinned PostgreSQL and Caddy images and the earlier BusyBox service from both versions before the offline rehearsal.
- `.github/workflows/secondfire-update.yml`
- `scripts/secondfire/rehearsal/client.mjs`
- `scripts/secondfire/rehearsal/data.mjs`
- `scripts/secondfire/rehearsal/fill-volume.pl`
- `scripts/secondfire/rehearsal/guide.mjs` retries each disk reading three times in total for the timing report and marks missing readings unavailable. Installation and update space requirements still block unsafe runs.
- `scripts/checks/secondfire-rehearsal.test.mjs` checks recovery and missing readings with `node --test scripts/checks/secondfire-rehearsal.test.mjs`.
- `scripts/secondfire/rehearsal/previous-install.mjs`
- `scripts/secondfire/rehearsal/run.mjs`
- `scripts/secondfire/rehearsal/small-install.mjs`
- `scripts/secondfire/rehearsal/small-update.mjs`
- `scripts/secondfire/rehearsal/update.mjs`
- `scripts/secondfire/rehearsal/watch-site.mjs`
- `.github/workflows/secondfire-trial-install.yml`
- `docs/secondfire/trial-install.md`
- `scripts/checks/secondfire-trial.test.mjs`
- `scripts/secondfire/trial/check-trial.mjs`
- `scripts/secondfire/trial/compare.mjs`
- `scripts/secondfire/trial/content.mjs`
- `scripts/secondfire/trial/empty-machine.mjs`
- `scripts/secondfire/trial/options.mjs`
- `scripts/secondfire/trial/photograph.mjs`
- `scripts/secondfire/trial/prepare.mjs`
- `scripts/secondfire/trial/queue-note.mjs`
- `scripts/secondfire/trial/start-previous.mjs`
- `.github/workflows/secondfire-cutover.yml`
- `scripts/secondfire/cutover-check-backup.mjs`
- `scripts/secondfire/cutover-copy-ahead.mjs`
- `scripts/secondfire/cutover-copy-volumes.mjs`
- `scripts/secondfire/cutover-database.mjs`
- `scripts/secondfire/cutover-lib.mjs`
- `scripts/secondfire/cutover-lib-database.mjs`
- `scripts/secondfire/cutover-lib-door.mjs`
- `scripts/secondfire/cutover-lib-files.mjs`
- `scripts/secondfire/cutover-lib-version.mjs`
- `scripts/secondfire/cutover-lib-volumes.mjs`
- `scripts/secondfire/cutover-open.mjs`
- `scripts/secondfire/cutover-preflight.mjs`
- `scripts/secondfire/cutover-previous-version.mjs`
- `scripts/secondfire/cutover-rollback.mjs`
- `scripts/secondfire/cutover-save-files.mjs`
- `scripts/secondfire/cutover-stop.mjs`
- `scripts/secondfire/cutover-switch.mjs`
- `scripts/secondfire/cutover-volume-sync.pl`
- `scripts/secondfire/update-apply.mjs`
- `scripts/secondfire/update-check.mjs`
- `scripts/secondfire/update-lib.mjs`
- `packages/db/src/artifacts/secondfire-board-copy.ts` — Private receipt for a ticket and its comments.
- `packages/db/src/artifacts/secondfire-board-copy.postgres.test.ts` — Run with the PostgreSQL suite to verify the encrypted copy, changed comments, return, account deletion and final drop.
- `packages/secondfire/migrations/20270316010000_drop_legacy_boards/migration.sql` — Replaces the deferred drop in the combined migration directory.
- `scripts/secondfire/update-lib-database.mjs`
- `scripts/secondfire/update/update-lib-drops.mjs`
- `scripts/secondfire/update/update-lib-kept.mjs` — Leave the six recorded removals waiting while later migrations run.
- `packages/db/src/billing/secondfire-return-kind.postgres.test.ts` — A paid service written by 0.44.1 after a return keeps its kind.
- `scripts/secondfire/update-lib-lock.mjs`
- `scripts/secondfire/update-open.mjs`
- `scripts/secondfire/update-return.mjs`
- `scripts/secondfire/update/credit-guard.mjs`
- `scripts/secondfire/update/return-ingress.mjs`
- `scripts/checks/secondfire-return-credits.test.mjs`
- `scripts/checks/secondfire-return-reopen.test.mjs`
- `scripts/secondfire/rehearsal/credit-return.mjs`
- `packages/adapters/src/server/messaging-startup.test.ts`
- `packages/core/src/deployment/secondfire-env.test.ts`
- `packages/core/src/deployment/secondfire-env.ts`
- `packages/secondfire/package.json`
- `packages/secondfire/src/runtime.test.ts`
- `packages/secondfire/src/runtime.ts`
- `packages/secondfire/src/secondfire-env-compose.test.ts`

### Upstream hooks

- `packages/db/prisma/migrations/20270329000000_drop_billing_entry_service_kind/migration.sql` — Waits with `-- deferred` until no install can return to a version older than 0.47.0.
- `.github/workflows/preview-build.yml` — Generates the Secondfire Dockerfile so preview builds include the pilot migrations and load the preset during the web build.
- `.github/workflows/security.yml` — Gates Dependency review and CodeQL behind the `CODE_SECURITY` repository variable.
- `apps/api/src/account/onboarding.test.ts` — Runs the Koala focus cases with the existing fixtures.
- `apps/api/src/account/onboarding.ts` — Removes the mail choice from the first entry when mail is off.
- `apps/api/src/app.ts` — Mounts routes, menus, runtime checks and service state; honors the mail and Bot Access switches.
- `apps/api/src/auth/request-session.ts` — Limits space access and mounts the authenticated pilot routes; protects the Johnny account.
- `apps/api/src/cli/migrate-database.ts` — Stages the pilot migrations beside the upstream migrations when running from a checkout.
- `apps/api/src/routes/account.ts` — Blocks workspace apps the install turned off.
- `apps/api/src/routes/context.ts` — Excludes guests from tickets, calendar and collections; filters granted models and applies the app switches.
- `apps/api/src/routes/shared.ts` — Filters experimental workspace features from the install.
- `apps/mobile/app/sign-in.tsx` — Uses the server's registration capability to select the sign-in form and show the mode switch.
- `infra/compose/Dockerfile` — Copies the Secondfire workspace package manifests (`apps/secondfire`, `packages/secondfire-brand`, `packages/secondfire`) before `pnpm install` so `Validate app image` resolves workspace dependencies.
- `infra/compose/docker-compose.images.yml` — Passes the install switches to the API.
- `infra/compose/docker-compose.prod.docker.yml` — Uses the ownership scan for live bot homes.
- `infra/compose/docker-compose.prod.yml` — Passes the install switches to the API.
- `infra/compose/docker-compose.topology.yml` — Passes the install switches to the API.
- `infra/compose/docker-compose.yml` — Passes the install switches to the API and uses the ownership scan for live bot homes.
- `docs/self-host-production.md` — Names the image of the ownership scan and how to replace it.
- `infra/updater/src/compose-env.test.ts` — Checks both Freefall lists on the Pilot overlay and keeps them out of the base stacks.
- `packages/adapters/src/server/server-foundation.ts` — Honors the messaging switch when the server is built.
- `packages/core/src/index.ts` — Exports the `SECONDFIRE_*` / `KOALA_*` dual-read environment helpers.

## `transfer` — Moving Spaces between installs

The command that moves Spaces to another install stopped on every Secondfire table, for every Space. Now it moves a Space that uses none of the Secondfire features it cannot copy, and otherwise stops before writing anything and names them: shared rooms, projects and teams, shared memory, help requests, model and key permissions, document levels, archived copies of the organization memory, receipts of erased personal data. The command that deletes the source asks the same question again before it deletes. A move without them would lose work or open what was closed. Short-lived state is counted under "Not copied" and left behind. Keys for other programs do not stop the export: the report says how many there are, that they work only on this install, that deleting the source removes them, and that new ones must be made on the destination.

**Limits.** The transfer does not copy these features yet. Archives and receipts cannot be removed by hand, so a Space whose organization has them can only move with the whole install. To move a whole install, restore a database backup.

**Activation and migrations.** Used only by the Space transfer command. No migration. A new Secondfire table needs a line in `secondfire-transfer-tables.ts`; the test fails until it has one.

**Tests.** `pnpm test:integration --spec=/space-transfer/` and `pnpm exec vitest run apps/api/src/cli/space-transfer/secondfire-transfer-tables.test.ts`, which reads our migrations without a database.

### Secondfire files

- `apps/api/src/cli/space-transfer/secondfire-movable-content.ts`
- `apps/api/src/cli/space-transfer/secondfire-movable-content.postgres.test.ts`
- `apps/api/src/cli/space-transfer/secondfire-transfer-tables.test.ts`
- `apps/api/src/cli/space-transfer/secondfire-transfer-tables.ts`

### Upstream hooks

- `apps/api/src/cli/space-transfer/transfer-delete.ts` — Checks again before anything is deleted.
- `apps/api/src/cli/space-transfer/transfer-export.ts` — Checks what the Spaces hold before the export starts.
- `apps/api/src/cli/space-transfer/transfer-tables.ts` — Adds the decision for every Secondfire table.

## `data-levels` — Data levels and approvals

Members classify documents and can approve allowed deliveries, while Reserved material stays inside the company. An Arkbrain level 3 result protects its thread across later turns. Chat notices, Live Activities and browser or desktop notifications use generic copy. Lists, group edits and run history omit snippets. Search omits message hits and external task results omit replies. Calls still ring and can be answered, with the reason and opening kept in the chat. Markdown and bot exports refuse Reserved histories. Account archives leave protected threads out.

**Activation.** `SECONDFIRE_PILOT=1`, Levels and approvals page. Allowed delivery destinations are set with `SECONDFIRE_PILOT_DELIVERY_URLS`. Voice for Reserved threads follows [the local rule](#local-voice--voice-and-dictation).

**Migrations.** `20270130020000_koala_data_levels`, `20270130030000_koala_approvals_and_keys`, `20270130100000_koala_document_level_insider` and `20270301000100_secondfire_link_prompt_default`.

**Tests.** `pnpm exec vitest run apps/web/src/pages/secondfire-workspace.test.tsx apps/api/src/meetings/meeting-secondfire.test.ts packages/adapters/src/runtime/context/secondfire-history-compaction.test.ts packages/adapters/src/runs/tools/run-tools-integrations.test.ts packages/adapters/src/runs/tools/run-tools-memory.test.ts packages/adapters/src/memory/secondfire-conversation-memory.test.ts packages/db/src/threads/secondfire-thread-previews.test.ts`. On the [local trial database](LOCAL-DATABASE.md), run `SECONDFIRE_PILOT_VERIFY=1 VERIFY_DATABASE=1 pnpm exec vitest run apps/api/src/bots/secondfire-restricted-previews.postgres.test.ts` with the application login.

For out-of-app notices, run `pnpm exec vitest run packages/adapters/src/runs/lifecycle/secondfire-work-activity.test.ts apps/api/src/threads/secondfire-thread-notice-event.test.ts apps/web/src/lib/platform/secondfire-browser-notice.test.ts`.

For public task replies, run `pnpm exec vitest run packages/adapters/src/tasks/secondfire-public-task.test.ts`.

A saved side chat (`/btw`) reads the chat it was opened from, so it is Reserved when that chat is: the run, the voice rule, exports, pages, previews, Live Activities, notices and memory search treat it the same way, and an open side chat follows its parent's level. In a Reserved chat, or one whose level is not known yet, web and phone keep web images waiting for a tap and ask before every external link, whatever the reader's settings say, because an image address or a link can carry chat text to its host. An image tap there counts for that chat only. A snapshot whose level could not be read comes back Reserved. An open chat or side chat takes its level only from the server's latest explicit true or false for that chat, which for a side chat includes its parent: a cached or saved copy, a missing field or an answer without a level leave it guarded, and a confirmed answer decides in either direction. Where the installation has levels, a chat without the field is guarded too. The level is not known from the render that shows new contents (a new message, or attachments or cards added to one) in the chat or its parent, and from a document or permission change the space signals, until the server answers again. On the phone a side chat takes its parent's cursor and listens from it; only once the server has opened that stream does it ask again, and it asks again at each new content there. Until the stream opens, and from when it closes, the chat stays guarded; calls from an ended stream are dropped. The phone guard knows both the current and the older pilot flag. Only a real tap lets a guarded chat load a web image, and it counts for that conversation only (for messages between bots, the bot and its peer). The guard keeps the transcript mounted and changes only provider values. Messages between bots are shown without their chat's level and stay guarded. The installation preset sets `VITE_DEFAULT_REMOTE_IMAGES=off` and `EXPO_PUBLIC_DEFAULT_REMOTE_IMAGES=off`, so web images wait for a tap until a reader turns them on. Every build path loads that one preset: the web image, the phone builds in the phone guide and the iPhone update script. The desktop renderer the native server serves takes only the image default from it, through a Node runner every Windows shell can start, because the native server keeps levels off unless its own configuration turns the pilot on. EAS profiles, which cannot load a shell file, carry the same value and a test keeps them equal. Run `pnpm exec vitest run packages/chat-ui/src/secondfire-reserved-images.test.tsx`.

The upstream preference that opens links without asking starts off in Secondfire: migration `20270301000100_secondfire_link_prompt_default` turns it off for everyone and makes off the default. Each person can still turn it on in Settings.

A live call that is already open stops sending audio to the voice provider once its chat becomes Reserved. Each change to the chat or the space holds the caller's audio until access is checked again, and a refusal ends the call. While the server cannot hear those changes, the audio is dropped, including audio already held for a check, and it resumes only after a fresh check. Run `pnpm exec vitest run packages/adapters/src/calls/secondfire-live-voice-level.test.ts`.

An MCP tool's interactive card is read only while the bot still has the server, checked on every read attempt, so a space that lost the server during the call gets the result without the card. Run `pnpm exec vitest run packages/adapters/src/mcp/mcp-connector.test.ts -t "lost the server"`.

A reply from a Reserved chat cannot become a page, because a page cannot carry a data level. Replies queued for an external messaging app, including routine replies, and bot email use the same Reserved rule as export and pages: a memory mark or a Reserved document in the chat, quoted, or produced by one of its runs. Run `pnpm exec vitest run apps/api/src/content/secondfire-reply-page.test.ts packages/adapters/src/messaging/secondfire-outbound-source.test.ts packages/adapters/src/messaging/messaging-delivery.test.ts packages/adapters/src/runs/tools/run-tools-email.test.ts -t "Reserved"`.

Decision-model approval checkers share the model authorization and audit policy at the HTTP call. Run `pnpm exec vitest run packages/adapters/src/runs/turn/secondfire-decision-review.test.ts`.

A text sent as the owner from their Mac (`send_mac_message`) needs the owner every time, in every approval mode and with or without the computer lab. No saved rule and no automatic review replaces the owner, and the card shows the whole text. The original product lets the usual rules decide. Run `pnpm exec vitest run packages/adapters/src/runs/executor/executor-readonly-approval.test.ts -t "from their Mac"`.

**Decision.** Wiki `decisioni.md`, 9 December 2026, memory and Reserved. The model and its fallbacks must run on the company server to read Reserved data.

### Secondfire files

- `packages/db/src/account/secondfire-audit.ts`
- `packages/db/src/account/secondfire-audit.test.ts`
- `apps/api/src/content/secondfire-reply-page.test.ts`
- `apps/api/src/threads/secondfire-chat-export.test.ts`
- `apps/api/src/threads/secondfire-message-author.test-support.ts`
- `apps/api/src/threads/secondfire-thread-notice-event.ts`
- `apps/api/src/threads/secondfire-thread-notice-event.test.ts`
- `apps/api/src/bots/secondfire-restricted-previews.postgres.test.ts`
- `apps/web/src/lib/platform/secondfire-browser-notice.ts`
- `apps/web/src/lib/platform/secondfire-browser-notice.test.ts`
- `packages/adapters/src/runs/lifecycle/secondfire-chat-notice.ts`
- `packages/adapters/src/runs/lifecycle/secondfire-chat-notice.test.ts`
- `packages/adapters/src/runs/lifecycle/secondfire-work-activity.ts`
- `packages/adapters/src/runs/lifecycle/secondfire-work-activity.test.ts`
- `packages/adapters/src/runs/tools/secondfire-tool-search.test.ts`
- `packages/adapters/src/runs/executor/secondfire-mac-message.test-support.ts`
- `packages/adapters/src/runs/turn/secondfire-decision-review.test.ts`
- `packages/db/src/threads/secondfire-call-text.ts`
- `packages/db/src/threads/secondfire-thread-previews.ts`
- `packages/db/src/threads/secondfire-thread-previews.test.ts`
- `packages/db/src/encryption/secondfire-reply-quote-plain.test.ts`
- `packages/adapters/src/runs/tools/secondfire-page-image-paths.test.ts`
- `packages/secondfire/src/data-levels-reserved-file.test.ts`
- `apps/api/src/meetings/meeting-secondfire.test.ts`
- `apps/secondfire/pages/levels.tsx`
- `packages/adapters/src/messaging/secondfire-outbound-source.ts`
- `packages/adapters/src/messaging/secondfire-outbound-source.test.ts`
- `packages/adapters/src/runs/tools/secondfire-email-level.ts`
- `packages/adapters/src/memory/secondfire-conversation-memory.test.ts`
- `packages/adapters/src/runtime/context/secondfire-history-compaction.test.ts`
- `packages/adapters/src/tasks/secondfire-public-task.test.ts`
- `packages/adapters/src/secrets/run-secret-redactions.ts`
- `packages/secondfire/migrations/20270130020000_koala_data_levels/migration.sql`
- `packages/secondfire/migrations/20270130030000_koala_approvals_and_keys/migration.sql`
- `packages/secondfire/migrations/20270130100000_koala_document_level_insider/migration.sql`
- `packages/secondfire/src/data-levels.ts`
- `packages/secondfire/src/deliveries.ts`
- `packages/secondfire/src/permissions-routes.ts`
- `packages/contracts/src/content/secondfire-reply-page.ts`
- `packages/i18n/src/secondfire/data-levels.ts`
- `packages/chat-ui/src/secondfire-reserved-images.tsx`
- `packages/chat-ui/src/secondfire-reserved-images.test.tsx`
- `packages/chat-ui/src/secondfire-image-consent.ts`
- `apps/web/src/pages/shell/chat/secondfire-chat-level.tsx`
- `apps/mobile/lib/thread/secondfire-chat-level.ts`
- `apps/mobile/lib/thread/secondfire-side-chat-parent.ts`
- `apps/mobile/lib/thread/secondfire-side-chat-parent.test.ts`
- `apps/mobile/lib/thread/secondfire-chat-levels-on.ts`
- `apps/mobile/lib/thread/secondfire-chat-levels-on.test.ts`
- `apps/secondfire/renderer-build.mjs`
- `apps/desktop/src/main/updates/secondfire-renderer-build.test.ts`
- `packages/adapters/src/calls/secondfire-live-voice-level.ts`
- `packages/adapters/src/calls/secondfire-live-voice-level.test.ts`
- `packages/secondfire/migrations/20270301000100_secondfire_link_prompt_default/migration.sql`

### Upstream hooks

- `packages/core/src/runs/action-approval.ts`, `packages/adapters/src/runs/tools/run-tool-gate.ts`, `packages/adapters/src/approvals/approval-ask.ts`, `packages/adapters/src/mac-messages/mac-messages.tool-definition.ts` and `packages/adapters/src/runs/executor/executor-readonly-approval.test.ts` — Ask the owner for every text sent from their Mac and show it whole.
- `packages/db/src/account/audit-events.ts` — Match both historical and current action names before pagination and present one name in lists, exports and forwarding.
- `packages/db/src/account/audit-events.test.ts` — Include the required action in the metadata fixture.
- `apps/api/src/content/reply-page.ts` — Refuses a page from a Reserved chat's reply before the page is written.
- `packages/contracts/src/index.ts` — Exports the Reserved reply page error code.
- `packages/i18n/src/user-error.ts` — Shows the translated refusal for a Reserved reply page.
- `packages/adapters/src/messaging/messaging-delivery.test.ts` — Checks that a routine reply from a Reserved thread never reaches the linked chat.
- `packages/adapters/src/runs/tools/run-tool-search.test.ts` — Supplies a thread for the data-level check in tool search.
- `apps/api/src/bots/bot-export.ts` — Refuses archives of bots with Reserved histories.
- `apps/api/src/content/search.ts` — Excludes protected message and link hits before pagination.
- `packages/db/src/history/history-retrieval.ts` — Excludes Reserved threads, including a chat that holds or quotes a Reserved document, from cross-chat history. This-chat search stays on the current thread.
- `packages/adapters/src/runs/tools/run-tools-page-images.ts` — Refuses a Reserved chat file, including a computer path that resolves to `attachments/<id>` with or without an extension, before its bytes are read for a picture.
- `packages/db/src/encryption/content-encryption.ts` — Keeps a quote's message id queryable when the quote text is sealed, so a Reserved chat found only through that quote stays out of cross-chat history.
- `apps/api/src/routes/threads.ts` — Passes the actor to the Markdown export and marks protected message events for generic OS notices.
- `apps/api/src/threads/chat-export.test.ts` — Supplies the member for the export policy.
- `apps/api/src/threads/chat-export.ts` — Checks the level before reading and after loading the history.
- `apps/api/src/threads/message-author.postgres.test.ts` — Check both a member who must not get another sender’s nonce and an outsider who cannot load the message at all.
- `apps/api/src/threads/runs.ts` — Suppresses activity snippets of protected threads.
- `apps/web/src/lib/platform/browser-notifications.ts` — Uses generic copy for marked events on web and Electron.
- `packages/adapters/src/calls/call-request.ts` — Keeps Reserved text out of the live incoming call feed and the answer response.
- `packages/adapters/src/messaging/bot-messages.ts` — Keeps protected automatic peer replies and wait notices in their originating chat.
- `packages/adapters/src/messaging/messaging-delivery.ts` — Blocks copying a protected reply into a channel's peer chats.
- `packages/adapters/src/messaging/messaging-outbound-queue.ts` — Checks the source before sending queued chat replies to external messaging services.
- `packages/adapters/src/runs/tools/run-tools-email.ts` — Refuses bot email from a Reserved chat.
- `packages/adapters/src/runs/tools/run-tools-email.test.ts` — Checks that a chat with a Reserved document sends no email and an ordinary chat still does.
- `packages/adapters/src/runs/lifecycle/run-notifications.ts` — Protects notices before publishing to open apps and push providers.
- `packages/adapters/src/runs/lifecycle/work-activity.ts` — Checks the thread marker after reading progress and before starting or updating the Live Activity.
- `packages/adapters/src/tasks/public-task.ts` — Hides protected replies in the shared task reader used by the public API and webhook callbacks.
- `packages/db/src/account/account-export.ts` — Skips protected threads and checks each message page again before export.
- `packages/db/src/bots/bot-previews.ts` — Drops direct chat snippets while keeping recency.
- `packages/db/src/bots/bot-repository.ts` — Keeps Reserved text out of the roster's incoming call.
- `packages/db/src/index.ts` — Exposes the thread marker lookup, call text guards and the chat change topic for server queries.
- `packages/db/src/spaces/groups.ts` — Clears the newest-message preview in group details and edits.
- `packages/db/src/threads/preview-messages.ts` — Suppresses protected snippets in group, bot and external conversation listings.
- `apps/api/src/app.ts` — Mounts routes, menus, runtime checks and service state; honors the mail and Bot Access switches.
- `apps/api/src/bots/agent-import.ts` — Applies the computer choice on import and keeps the errors; checks secrets inside imported data.
- `apps/api/src/meetings/meeting-routes.ts` — Checks the level before exporting a meeting transcript.
- `packages/adapters/src/memory/conversation-memory.ts` and `packages/adapters/src/memory/conversation-submission.ts` — Excludes guests' turns and Reserved data from external memory and filters turn secrets.
- `packages/adapters/src/runs/assembly/run-assembly-history.ts` — Blocks automatic search in external memory during a Reserved turn.
- `packages/adapters/src/runs/assembly/run-assembly-records.ts` — Decides the internal role for tools and memory; filters apps that are off and loads secrets to redact.
- `packages/adapters/src/runs/assembly/run-runtime.ts` — Uses the protected runtime and scopes page and turn artifacts.
- `packages/adapters/src/runs/tools/run-tools-integrations.test.ts` — Checks that an MCP call is refused before Reserved data leaves.
- `packages/adapters/src/runs/tools/run-tools.ts` — Checks the level before preparing or calling an external tool.
- `packages/adapters/src/runs/tools/run-tool-search.ts` — Skips external tool and public MCP directory search when the run has Reserved data, and gates public MCP directory search behind `INTEGRATIONS_CATALOG_URL`.
- `packages/adapters/src/runs/tools/run-tool-review.ts` — Carries the source message into the decision review's authorization and audit.
- `packages/adapters/src/runs/turn/run-auto-review.ts` — Wraps decision-model HTTP calls with the Secondfire model policy.
- `packages/adapters/src/runs/wakeups/background-job-handlers.ts` — Passes the secret-redaction services to the memory-retention job.
- `packages/adapters/src/runtime/context/history-compaction.ts` — Excludes external memory from the protected summary.
- `apps/web/src/pages/Shell.tsx`, `apps/web/src/pages/shell/side-chat/side-chat-panel.tsx` and `apps/mobile/components/thread/thread-screen.tsx` — Keep web images waiting for a tap and ask before every external link in a Reserved chat or side chat, or while its level is not confirmed by the server.
- `apps/mobile/lib/thread/thread-sync.ts` — Shares the open chat's request context for the level read.
- `apps/api/src/routes/threads.ts` and `packages/contracts/src/threads/threads-rpc.ts` — Send the chat's level with the thread head.
- `packages/chat-ui/src/markdown.ts`, `packages/chat-ui/src/markdown.web.tsx`, `packages/chat-ui/src/native/images.tsx`, `packages/chat-ui/src/native/native-markdown.tsx`, `apps/web/src/pages/shell/chat/products-block.tsx` and `apps/mobile/components/thread/products-block.tsx` — Count an image tap in a Reserved chat for that chat only.
- `packages/core/src/messages/remote-images.ts`, `packages/core/src/messages/remote-images.test.ts`, `apps/web/src/lib/preferences/remote-images-preference.ts`, `apps/web/src/vite-env.d.ts` and `apps/mobile/lib/preferences/remote-images-preference.ts` — Read the installation's default for web images in chats when the reader made no choice.
- `apps/mobile/eas.json`, `apps/desktop/package.json` and `.github/workflows/release-desktop.yml` — Give EAS builds the preset's image default and build the desktop renderer with the preset's image default.
- `apps/mobile/lib/api/api-live.ts` — Tells a thread subscriber when the server has opened the stream.
- `apps/web/src/pages/settings/PeerMessagesOverlay.tsx` and `apps/mobile/app/peer-chat.tsx` — Keep messages between bots guarded, since they come without their chat's level.
- `apps/api/src/threads/thread-snapshot.ts` — Sends a chat whose level could not be read as Reserved, in the snapshot and the head.
- `packages/adapters/src/calls/live-voice-bridge.ts` and `apps/api/src/calls/app-live-voice.ts` — Pass call audio through the level check, for voice and screen calls, with the server's connection state.
- `packages/adapters/src/mcp/mcp-connector.ts` and `packages/adapters/src/mcp/mcp-connector.test.ts` — Check the bot's server again on every attempt to read an interactive card.

For calls and synthesis, see also Voice and dictation.

## `mac-reads` — One question before reading Messages and Mail

The first time a bot wants to read the owner's texts or email on their Mac, in each chat, it asks with the normal approval card. One yes covers Messages and Mail in that chat. Sending a text or an email still asks every time. Calendar, reminders, notes, contacts and location get no question of ours.

**Activation and migrations.** Always active. No migration: the yes is a marker on the approved request, the same row that already records the approval.

**Decisions.** The yes counts only for the same person, bot, chat and Mac app sign-in. The sign-in stands for the Mac, because the device key changes every time the app opens; signing in again asks again. It ends when the chat is cleared, on sign-out, when the owner saves a Block or Always ask rule for one of the three reads, when the Space moves between its own approval rules and the account's, or when one of the three is newly turned off for the bot. Removing that rule later does not bring it back. A bot save that is refused, or that turns off another tool, leaves the yes alone: the change runs in the save's transaction, after the permission checks. A saved Block refuses the read. A saved Always ask asks each time, in Never ask too, and that yes covers one read. Its card names the read and shows the search, chat or email code the bot wrote. Our words come first, so the bot's cannot push them behind "Show all". The bot's words are one line, at most 200 characters, secrets hidden, between quotes the bot cannot write; each unseen character becomes one visible sign before the cut. Always allow cannot be saved, offered or suggested for the three reads, and an older Always allow, automatic review and Never ask cannot give the first yes. The settings show Always ask as active for them in Never ask, and a bot may suggest it there. A no covers all three reads for the rest of the turn. The server also withholds an unanswered read from the Mac, whichever way it was requested, and checks again when the app confirms a request it already took. The three reads have one name each in the catalog, used by the approval settings, the bot's tool list and the card. A new app refuses to read for an older server that does not say it asked, and explains why. An older app works with a new server. An older app that has not learned the lasting label shows "Allow once" on the button; the card text still says how long the yes lasts.

**Limits.** "Let bots use this computer" is a separate permission and can reach the same data through the screen or a command. Text already read stays in the chat, and the person's other bots can find what the bot wrote there or saved in shared memory, as in every chat. Shared memory outlives a cleared chat. The card says both. A chat or email is shown by its code, because the server does not know its name. The card a bot uses to suggest a rule keeps the original English names.

**Tests.** `pnpm exec vitest run packages/adapters/src/runs/executor/executor-readonly-approval.test.ts -t "texts and email on their Mac"`, `pnpm exec vitest run apps/desktop/src/main/mac-apps apps/web/src/components/messages/secondfire-ask-detail.test.tsx apps/web/src/components/settings/ApprovalRulesSettings.test.tsx apps/web/src/pages/shell/bots/bot-settings.test.tsx apps/mobile/lib/cards apps/mobile/lib/settings/approvals-settings.test.tsx packages/core/src/runs/action-approval.test.ts` and, with `VERIFY_DATABASE=1` and a local database, `pnpm exec vitest run packages/adapters/src/mac-messages`.

### Secondfire files

- `packages/contracts/src/native-device/secondfire-mac-reads.ts`
- `packages/db/src/bots/secondfire-mac-reads.ts`
- `packages/adapters/src/mac-messages/secondfire-mac-reads.ts`
- `packages/adapters/src/mac-messages/secondfire-mac-reads.prompt.ts`
- `packages/adapters/src/mac-messages/secondfire-mac-reads.postgres.test.ts`
- `packages/adapters/src/runs/executor/secondfire-mac-reads.test-support.ts`
- `packages/i18n/src/secondfire/mac-reads.ts`
- `apps/mobile/lib/cards/secondfire-lasting-answer.test.tsx`
- `apps/desktop/src/main/mac-apps/secondfire-unasked-read.ts`
- `apps/desktop/src/main/mac-apps/secondfire-unasked-read.test.ts`
- `apps/desktop/src/main/locales/secondfire-unasked-read.ts`

The card copy, the three names and the Never ask description that mentions these reads are in `packages/i18n/secondfire/messages.json`. The location prompt in `apps/desktop/native/mac-apps/secondfire-Info.plist` says that Secondfire does not ask each time.

### Upstream hooks

- `packages/adapters/src/runs/tools/run-tool-gate.ts` asks before the first read and stops repeats after a no; `packages/adapters/src/approvals/approval-ask.ts` shows the card.
- `packages/adapters/src/personal-calendar/run-mac-app-tool.ts` refuses a read without a yes; `packages/adapters/src/personal-calendar/native-calendar.ts` withholds it from the Mac and tells the app the owner was asked.
- `packages/contracts/src/native-device/native-device.ts`, `packages/contracts/src/threads/message-blocks.ts`, `packages/contracts/src/index.ts` and `packages/db/src/index.ts` carry the two optional fields and the exports.
- `packages/db/src/bots/approval-settings.ts`, `packages/db/src/bots/bot-update.ts` and `packages/db/src/spaces/space-settings.ts` end the yes.
- `packages/core/src/runs/action-approval.ts` refuses Always allow; `packages/core/src/runs/approval/approval-rule-settings.ts` and `packages/adapters/src/runs/tools/run-tools-approval-rules.ts` keep Always ask active in Never ask; `packages/core/src/runs/action-approval.test.ts` covers both.
- `apps/web/src/components/settings/ApprovalRulesSettings.tsx`, `apps/web/src/components/settings/SettingsRows.tsx`, `apps/web/src/pages/shell/bots/bot-settings-sections.tsx`, `apps/mobile/app/(settings)/approvals.tsx`, `apps/mobile/app/(settings)/approval-rule-add.tsx`, `packages/i18n/src/approval-action.ts` and `packages/i18n/package.json` show the names and the active rule; `apps/web/src/components/settings/ApprovalRulesSettings.test.tsx`, `apps/web/src/pages/shell/bots/bot-settings.test.tsx` and `apps/mobile/lib/settings/approvals-settings.test.tsx` cover them.
- `apps/desktop/src/main/mac-apps/verify-claim.ts` and `apps/desktop/src/main/mac-apps/mac-apps-ipc.ts` refuse an older server's read; `apps/desktop/src/main/mac-apps/mac-apps.test.ts` passes the new argument.
- `apps/web/src/components/messages/AskCard.tsx`, `apps/mobile/lib/cards/ask-action-label.ts` and `apps/mobile/components/cards/SettledApprovalRow.tsx` show a yes that lasts as such; `apps/mobile/lib/cards/ask-action-label.test.ts` covers the label.
- `packages/adapters/src/runs/executor/executor-readonly-approval.test.ts` shares its run fixture.

## `guests` — Guests and internal members

A guest uses the assigned chat, with limited tools and limited space access. A guest never starts a turn that reads or writes memory: memory recall tools are off and the turn gets no memory connection, even when organization memory is connected and the model location would allow it. When a member's turn keeps a shared chat, a guest's words go to the memory service as those of "another person". Their name stays in the Space. Run `pnpm exec vitest run packages/adapters/src/memory/secondfire-conversation-memory.test.ts`.

Only internal members can use the `sandbox` tool for temporary Linux environments and their templates, even when the space provides the connection. The app chat test checks both roles with sandbox support enabled.

Web, Electron, and mobile hide the Skills menu entry and the New skill action using the active Space's `me.canCreateSkills` value. The server reads it from the same internal-membership check used for skill writes. Built-in and shared skills remain readable where the existing policy permits them.

**Activation.** `SECONDFIRE_PILOT=1` and the guest role in the space. Shared chat goes through a practice invite. Common notes, tickets, calendar, collections and agent edits follow the internal-role checks. Only insiders can create, edit, remove or change the availability of taught or reusable skills. A guest's turn cannot publish Space events, because they start routines of the owner's other bots. Neither can a member's private chat with a shared bot, because an event would carry its words to those bots. This includes agent tools, installations, plugins and imports. Personal skills appear in the reusable skill catalog and agent turns only in Spaces where their owner is an insider, even if the owner made them available in every Space from elsewhere. Built-in skills and organization sharing follow the usual catalog rules. Imports with new skills are refused before an agent is written. In a batch, the refusal applies to the entry with skills. Guest account restores leave out skill records. Guests can read the taught skills shared with their bot, including the playbook. Only the teacher sees the recording. Guests can read the Space memory provider and default scope, with its settings and connection label hidden. PostgreSQL row policies restrict memory document edits, suggestion reviews and existing scratchpad item edits to insiders.

With the pilot on, a page shared with the whole Space reaches its internal members only. A guest does not find such a page in the shared list, cannot open it, read its live sources, use its lists or follow them, and loses that access as soon as their role becomes guest. A guest invited by name opens the page from the version they were given, never its lists, and sees «Gli ospiti non vedono gli elenchi in questa pagina.» or «Guests can't see lists on this page.» in place of each list. When a member who does not own the Space invites a guest by name, the guest counts as outside the Space, so a page with Space lists is refused as for any outsider. A page reaches its lists with its owner's access, so the server checks the current role of both the owner and a reader from the Space on every read, change and live signal. Once the owner is a guest, the lists close for every reader, as when the owner leaves. A guest's bot cannot save a page that declares lists. Readers outside the Space keep the page's own sharing rules.

The row policy hides a run from its own owner once the Space is paused or the person is deactivated or removed. A run that slipped in just before is still cancelled when its job arrives, so it does not start once access comes back, and it does not keep the bot from changing who sees its chats. That one step runs as the system: it recognizes those three cases, cancels the run and returns nothing it read. A chat turn queued behind another member's open question can still hold that change, for at most five minutes. Run `pnpm test:integration --spec=/secondfire-pause-remove-race`.

**Migrations.** `20270130010000_koala_space_permissions`. Chat and invites use `20270130050000_koala_chat_projects_teams`. Memory and scratchpad row policies use `20270130160000_koala_base_memory`.

**Tests.** `pnpm exec vitest run apps/api/src/routes/secondfire-memory-insiders.test.ts packages/secondfire/src/guest-tools.test.ts packages/adapters/src/runtime/context/secondfire-history-compaction.test.ts packages/adapters/src/runs/assembly/secondfire-run-assembly-records.test.ts packages/adapters/src/runs/assembly/secondfire-guest-memory.test.ts packages/adapters/src/memory/secondfire-conversation-memory.test.ts apps/mobile/components/secondfire/workspace.test.tsx` and the [PostgreSQL product tests](#tests--product-tests). The route test checks that every procedure in the memory, scratchpad and both skill groups has an explicit access decision. Follow [LOCAL-DATABASE.md](LOCAL-DATABASE.md), then run `SECONDFIRE_PILOT_VERIFY=1 VERIFY_DATABASE=1 pnpm exec vitest run apps/api/src/routes/secondfire-memory-insiders.postgres.test.ts` to check the policy for guests and members using the application login.

Run `pnpm exec vitest run packages/adapters/src/pages/secondfire-page-lists.test.ts packages/page-kit/src/kit/secondfire-guest-lists.test.tsx` for the bot refusal and the note on the page. With a migrated database, `VERIFY_DATABASE=1 pnpm exec vitest run apps/api/src/content/secondfire-page-guests.postgres.test.ts` checks every path to a page shared with the Space for guests, guests invited by name, members who become guests, invitations by a member, and owners who become guests.

**Decision.** Wiki `decisioni.md`, 30 November 2026, the three access circles, and 9 December 2026, replies to guests without access to the space notes.

Run `pnpm exec vitest run apps/web/src/pages/shell/sidebar/sidebar-footer.test.tsx apps/web/src/pages/space/KnowledgeSection.test.tsx apps/mobile/lib/account/account-screen.test.tsx apps/mobile/lib/integrations/skills-screen.test.tsx` for the menus and create action.

Run `pnpm exec vitest run apps/api/src/routes/secondfire-skill-access.test.ts` for the active Space capability in the account response. Run `pnpm exec vitest run apps/api/src/routes/secondfire-bot-template-share.test.ts` for the refusal when a guest sends a bot for listing as a shared template. The PostgreSQL suite above checks that response against real guest and internal memberships and checks that the field is omitted with the pilot off.

### Secondfire files

- `apps/api/src/auth/secondfire-watch-call-access.test.ts`
- `apps/api/src/bots/secondfire-checks.ts` — Gathers the guest and computer-choice checks under short names so the bot routes import them in one line.
- `apps/api/src/integrations/secondfire-memory-provider-config.ts`
- `apps/api/src/integrations/secondfire-skill-installs.ts`
- `apps/api/src/routes/secondfire-memory-insiders.postgres.test.ts`
- `apps/api/src/routes/secondfire-memory-insiders.test.ts`
- `apps/api/src/routes/secondfire-memory-insiders.ts`
- `apps/api/src/routes/secondfire-bot-template-share.test.ts`
- `apps/api/src/routes/secondfire-skill-access.test.ts`
- `apps/api/src/routes/secondfire-skill-access.ts`
- `apps/mobile/components/secondfire/access.tsx`
- `apps/mobile/components/integrations/new-skill-row-secondfire.tsx`
- `apps/mobile/lib/settings/skill-access-secondfire.ts`
- `apps/web/src/pages/shell/sidebar/skills-menu-item-secondfire.tsx`
- `apps/web/src/pages/shell/skill-palette-action-secondfire.ts`
- `apps/web/src/pages/shell/use-shell-account-secondfire.ts`
- `packages/adapters/src/memory/secondfire-conversation-memory.test.ts`
- `packages/adapters/src/memory/secondfire-guest-names.ts`
- `packages/adapters/src/runs/tools/secondfire-private-chat-events.test.ts`
- `packages/adapters/src/runs/assembly/secondfire-guest-memory.test.ts`
- `packages/adapters/src/runs/assembly/secondfire-guest-memory.ts`
- `packages/adapters/src/runs/assembly/secondfire-run-assembly-records.test.ts`
- `packages/adapters/src/runtime/context/secondfire-history-compaction.test.ts`
- `packages/adapters/src/runs/lifecycle/secondfire-hidden-run.ts`
- `packages/testkit/src/product/secondfire-pause-remove-race.postgres.test.ts`
- `packages/secondfire/migrations/20270130010000_koala_space_permissions/migration.sql`
- `packages/secondfire/migrations/20270130050000_koala_chat_projects_teams/migration.sql`
- `packages/secondfire/src/agent-skills.ts`
- `packages/secondfire/src/data-levels.ts`
- `packages/secondfire/src/guest-tools.test.ts`
- `packages/secondfire/src/guest-tools.ts`
- `packages/secondfire/src/permissions-routes.ts`

### Secondfire files

- `apps/api/src/content/secondfire-page-guests.ts` — The rules: sharing with the Space reaches internal members only, and a page's lists need an internal owner and reader.
- `apps/api/src/content/secondfire-page-guests.postgres.test.ts`
- `apps/api/src/spaces/secondfire-space-deletion.postgres.test.ts`
- `apps/api/src/content/secondfire-page-lists.ts` — Applies the list rule to the live signals of a page's lists.
- `packages/adapters/src/pages/secondfire-page-lists.ts` — Refuses lists on a page saved by a guest's bot.
- `packages/adapters/src/pages/secondfire-page-lists.test.ts`
- `packages/contracts/src/content/secondfire-page-lists.ts` — The refusal the server sends and the page recognizes.
- `packages/page-kit/src/kit/secondfire-guest-lists.ts` — The note shown to a guest in Italian or English.
- `packages/page-kit/src/kit/secondfire-guest-lists.test.tsx`

### Upstream hooks

- `apps/api/src/content/page-collaboration.ts` — Leaves guests out of sharing with the whole Space, and counts a guest invited by name as outside the Space.
- `apps/api/src/content/page-collections.ts` — Checks the guest rule before a page's list is read or changed, and on every live signal.
- `apps/api/src/computers/computer-stop.postgres.test.ts` — The fixture user belongs to the space, as row security requires.
- `apps/api/src/spaces/space-deletion.ts` — Deletes a claimed Space as the system. Our row rules hide it by then even from its owner, so its files stayed in storage and its bots' work was not cancelled.
- `packages/adapters/src/runs/lifecycle/run-attempt.ts` — Looks again as the system at a run its owner can no longer see, only to cancel it. Checks once more, under the thread's lock, that a removed person has not come back.
- `packages/adapters/src/runs/executor/executor-departed-member.test.ts` — Its fake transaction answers that check too.
- `packages/db/src/bots/member-threads.ts` — Counts every member's active turns before a bot changes between shared and private chats, including those the caller cannot see.
- `apps/api/src/bots/private-conversations.postgres.test.ts` and `apps/api/src/spaces/space-members.postgres.test.ts` — Follow the member rules: a removed person must be enrolled again, and an invited guest never becomes an owner.
- `apps/api/src/auth/watch-call-access.ts` — Rechecks Space visibility when the watch uses an existing call credential.
- `apps/api/src/account/account-import.ts` — Leaves skills out of a guest's account restore.
- `apps/api/src/app.ts` — Mounts routes, menus, runtime checks and service state; honors the mail and Bot Access switches.
- `apps/api/src/auth/request-session.ts` — Limits space access and mounts the authenticated pilot routes; protects the Johnny account.
- `apps/api/src/bots/agent-import.ts` — Guards new skills in individual imports, batch imports and templates.
- `apps/api/src/bots/agent-skills.ts` — Excludes personal skills from lists, lookups and routine launches in Spaces where their owner is a guest.
- `apps/api/src/integrations/memory-provider-config.ts` — Hides Space provider settings and labels from guests.
- `apps/api/src/integrations/plugin-installs.ts` — Guards adding and removing plugin skills.
- `apps/api/src/routes/bot-templates.ts` — Lets only internal members send a bot for listing as a server-wide template.
- `apps/api/src/routes/bots.ts` — Imports its Koala checks from `bots/koala-checks.ts`. Uses the shared bot editor check to require an internal member to restore someone else's instructions. Protects taught skills when a guest deletes an agent.
- `apps/api/src/bots/bot-update-access.ts` — Requires an internal member to edit someone else's agent. A guest can still mute that agent for themselves.
- `packages/adapters/src/runs/assembly/run-device-access.ts` — Applies the guest restrictions before a turn reads the paired computers and phones.
- `apps/api/src/routes/capabilities.ts` — Guards installation and removal of skill capabilities.
- `apps/api/src/routes/context.ts` — Excludes guests from Tasks, Calendar and Collections; filters granted models and applies the app switches.
- `apps/api/src/routes/memory.ts` — Mounts the Koala check on scratchpad creation and on taught and reusable skill writes. The private-memory list returns an empty list to guests.
- `apps/api/src/routes/shared.ts` — Includes the active Space's skill creation capability in the account read.
- `apps/api/src/spaces/name-claims.ts` — Guards availability changes for skills and plugins that contain skills.
- `apps/mobile/app/(settings)/account.tsx` — Filters the Skills shortcut using the account read.
- `apps/mobile/app/(settings)/skills.tsx` — Offers New skill only when available.
- `apps/mobile/lib/account/account-screen.test.tsx` — Checks Skills shortcut visibility.
- `apps/mobile/lib/api/mobile-types.ts` — Exposes the account capability to mobile.
- `apps/mobile/lib/integrations/skills-screen.test.tsx` — Checks New skill visibility.
- `apps/mobile/lib/spaces/organizations.ts` — Refreshes the account read when organization membership changes.
- `apps/web/src/components/integrations/skills-dialog.tsx` — Passes the account capability to the skills editor and hides the Add menu without it.
- `apps/web/src/lib/spaces/organizations.ts` — Refreshes the account read when organization membership changes.
- `apps/web/src/pages/Shell.tsx` — Shares the active Space's capability with the account menu, command palette, and skills dialog.
- `apps/web/src/pages/shell/shell-overlays.tsx` — Passes the capability to the skills dialog even when the URL opens it directly.
- `apps/web/src/pages/shell/sidebar/shell-sidebar.tsx` — Passes the Skills action to the account menu when available.
- `apps/web/src/pages/shell/sidebar/sidebar-footer.test.tsx` — Checks Skills row visibility.
- `apps/web/src/pages/shell/sidebar/sidebar-footer.tsx` — Renders the Skills entry when the shell provides the action.
- `apps/web/src/pages/shell/use-palette-actions.ts` — Filters the Skills entry in the command palette.
- `apps/web/src/pages/space/KnowledgeSection.test.tsx` — Checks New skill visibility and opening the prefilled chat.
- `apps/web/src/pages/space/KnowledgeSection.tsx` — Offers New skill only when available.
- `packages/adapters/src/bots/child-bots.ts` — Guards taught skills before agent teardown and again under the agent lock before deletion.
- `packages/adapters/src/runs/assembly/run-assembly-capabilities.ts` — Computes the tools disabled for guests once and reuses the result in selection. Passes the insider flag into my_chats.
- `packages/adapters/src/runs/tools/run-tools-memory.ts` — Refuses my_chats when the run is not an insider.
- `packages/adapters/src/runs/tools/secondfire-history-grant.test.ts` — Checks that a guest cannot use my_chats.
- `packages/db/src/history/history-retrieval.ts` — Requires an insider before my_chats search reads other chats.
- `packages/adapters/src/runs/assembly/run-assembly-records.ts` — Decides the internal role for tools and memory; gives a guest turn no memory connection through `turnSemanticMemory`; filters apps that are off and loads secrets to redact.
- `packages/adapters/src/tools/skill-tools.ts` — Filters personal skills from guest turns and tool reads. A turn hands over the filter it already read, so our rule adds no second read. Routine repair keeps the upstream cross-space catalog. Checks the caller's role again at the skill tools' write entry points, `skill_manage` included, before any action. `packages/adapters/src/tools/skill-tools.test.ts` covers it.
- `packages/adapters/src/runs/tools/run-tool-selection.ts` and `packages/adapters/src/runs/tools/run-tools-messaging.ts` — Hide and refuse `emit_event` in a member's private chat.
- `packages/adapters/src/memory/conversation-memory.ts` — Sends a guest's words to the memory service without their name.
- `packages/contracts/src/account/me.ts` — Declares the optional capability in the account contract.
- `packages/contracts/src/index.ts` — Exports the guest refusal for page lists.
- `packages/adapters/src/runs/tools/run-tools-page-lists.ts` — Asks the guest rule before checking a page's lists.
- `packages/page-kit/src/kit/records.tsx` — Shows the guest note in place of a refused list.

Invite doors are in Practices. The move to a computer is in Private or team computer.

## `model-grants` — Company models and usage

The company grants models to people and to agents and can block personal connections.

**Activation.** `SECONDFIRE_PILOT=1`, Company models page, grants per person or agent, and the personal-models setting. Unconnected local CLI providers follow that personal-models switch. The optional Gateway uses `SECONDFIRE_GATEWAY_MODELS`, `RAKAZO_LOCAL_MODELS_URL`, `RAKAZO_LOCAL_MODELS_API_KEY` and the preset's local catalog. The choice also applies to effort, fallbacks and accounting.

**Migrations.** `20270130000000_koala_pilot_model_grants`, `20270130090000_koala_company_models`, `20270130130000_koala_personal_models`.

**Tests.** `pnpm exec vitest run packages/secondfire/src/models/turn-choice.test.ts packages/secondfire/src/runtime.test.ts packages/core/src/billing/usage-model-labels.test.ts apps/mobile/components/secondfire/workspace.test.tsx` and the [PostgreSQL product tests](#tests--product-tests).

**Decision.** Wiki `decisioni.md`, 2 December 2026, round 12. The company connection can be metered or through a subscription. The preset applies the company configuration, and the code keeps an explicit setting for personal models.

### Secondfire files

- `apps/secondfire/pages/levels.tsx`
- `apps/mobile/app/(settings)/(secondfire)/secondfire-workspace.tsx`
- `packages/secondfire/migrations/20270130000000_koala_pilot_model_grants/migration.sql`
- `packages/secondfire/migrations/20270130090000_koala_company_models/migration.sql`
- `packages/secondfire/migrations/20270130130000_koala_personal_models/migration.sql`
- `packages/secondfire/src/model-grants.ts`
- `packages/secondfire/src/model-grants.test.ts`
- `packages/secondfire/src/models/`
- `apps/web/src/pages/model-settings/secondfire-routine-models.ts`
- `apps/web/src/pages/model-settings/secondfire-routine-models.test.ts`

### Upstream hooks

- `apps/api/src/spaces/caller-scoping.postgres.test.ts` — Makes its people members of their Spaces, because only members see a Space's bots and chats. `.github/workflows/secondfire-checks.yml` runs it on every pull request.
- `apps/api/src/calls/voice-model-connection.ts` and `apps/api/src/calls/voice-models.ts` — Apply the company switch to the voice catalog and to saving a call model.
- `packages/adapters/src/media/media-sources.ts`, `packages/adapters/src/media/media-model-choices.ts` and `packages/adapters/src/media/media-sources.test.ts` — Leave personal connections out of image and video generation when the company turned them off, and stop checking a video already in progress on one.
- `packages/adapters/src/media/media-video-poll.postgres.test.ts` — Closes such a video as failed, once, without calling its provider. `.github/workflows/secondfire-checks.yml` runs it on every pull request.
- `packages/adapters/src/voice/voice-model-connection.ts` — Rechecks the switch before using a personal model connection for voice, including an existing subscription.
- `apps/api/src/bots/bot-model-update.ts` — Honors the model and effort selection in the agent settings.
- `apps/api/src/bots/model-pins.ts` — Checks a routine model with the same grant, level and effort rules as an agent.
- `apps/api/src/bots/model-pins.test.ts` — Checks a granted company model and a refused personal model on a routine.
- `apps/api/src/routes/models.ts` — Stops a personal connect, OAuth start or CLI probe when the company has turned personal models off.
- `apps/api/src/models/router-model-credentials.test.ts` — Refuses a personal sign-in when the company has turned personal models off.
- `apps/api/src/routes/routines.ts` — Sends a routine's model and effort through that check, including a granted company model.
- `apps/web/src/pages/model-settings/models-in-use.tsx` — Offers granted company models in the routine picker.
- `apps/api/src/routes/content.ts` — Shows the company model name in usage.
- `apps/api/src/routes/context.ts` — Excludes guests from tickets, calendar and collections; filters granted models and applies the app switches.
- `apps/api/src/threads/thread-image-admission.ts` — Resolves the granted model when an image must be handled.
- `packages/adapter-kit/src/agent-runtime.ts` — Exposes the check to the runtime before the model call.
- `packages/adapters/src/models/model-selection.ts` — Applies grants and effort when the agent model changes.
- `packages/adapters/src/runs/assembly/run-assembly-capabilities.ts` — Delegates company-model resolution and applies the result to the turn choice.
- `packages/adapters/src/runs/assembly/run-model-fallbacks.ts` — Registers the company fallback on the shared fallback path.
- `packages/adapters/src/runtime/pi/models/pi-local-provider.ts` — Checks the grant and the destination before sending to the Gateway.
- `packages/adapters/src/runtime/pi/pi-runtime.ts` — Passes the effective model to the shared Pi runtime check.
- `packages/adapters/src/runtime/pi/usage/pi-usage.ts` — Runs the check before sending context and accounting for usage.
- `packages/contracts/src/billing/usage.ts` — Exposes the company label in usage.
- `packages/core/src/billing/usage-model-labels.test.ts` — Checks the company usage label.
- `packages/core/src/billing/usage-model-labels.ts` — Uses the company model name in summaries.

## `blocked-trial` — Hold ineligible trials for review

An unpaid trial with a blocked card loses local billing access and keeps its provider subscription reference. An operator can see the review hold in the billing cancellation preview and the server warning. The product never asks the provider to cancel the trial automatically. Replacing the card alone does not release an unpaid trial that is already on hold.

**Activation.** `BILLING_BLOCKED_TRIAL_CARDS`. No new flag.

**Migrations.** None.

**Tests.** `pnpm exec vitest run apps/api/src/billing/blocked-trial-cards.test.ts`. The PostgreSQL billing suite checks the persisted hold and its release.

### Secondfire files

- `apps/api/src/billing/secondfire-trial-review.ts`
- `packages/db/src/billing/secondfire-trial-review.ts`

### Upstream hooks

- `apps/api/src/billing/blocked-trial-cards.ts` — Places the ineligible, unpaid trial on hold.
- `apps/api/src/billing/blocked-trial-cards.test.ts` and `apps/api/src/billing/billing.postgres.test.ts` — Check the provider and local subscription states.
- `packages/adapter-kit/src/interfaces.ts` — Keeps the administrator’s explicit cancellation action.
- `packages/i18n/src/billing.ts` — Explains why a trial is on hold.
- `apps/api/src/cli/admin/billing-commands.ts` — Shows the local hold in the operator's preview.
- `packages/db/src/billing/billing.ts` — Keeps the hold and snapshot together during synchronization.
- `apps/web/src/pages/auth/Paywall.tsx`, `apps/web/src/components/billing/CreditChoice.tsx` and `apps/mobile/app/paywall.tsx` — Explain the review hold on the paywall.

## `model-backup` — Backup only when the selector is off

In a direct chat the backup starts only when the person's preference was read and explicitly turns the model selector off. A failed read, a missing person, or an unset preference does not start a backup.

**Activation.** Direct chats. No flag.

**Migrations.** None.

**Tests.** `pnpm exec vitest run packages/adapters/src/runs/assembly/secondfire-model-backup.test.ts`.

### Secondfire files

- `packages/adapters/src/runs/assembly/secondfire-model-backup.ts`
- `packages/adapters/src/runs/assembly/secondfire-model-backup.test.ts`

### Upstream hooks

- `packages/adapters/src/runs/assembly/run-assembly-records.ts` — Treats a failed or unset selector read as the selector being on.

## `bot-computer-defaults` — Private or team computer

Whoever manages the company or the space chooses the starting computer for new agents, with a confirmation when the type changes on an existing agent.

**Activation.** Computer and Space panels, where Computer settings are enabled. The space value wins over the company value, then `COMPUTER_DEFAULT_MODE` (default `team`). Guests inherit the default on implicit creates. The private-computer quota also applies to child agents. An account import falls back to the team computer when the quota is used up.

**Migration.** `20270130180000_koala_bot_computer_defaults` in the pilot package. The Koala table stores the company and space preferences.

**Tests.** `pnpm exec vitest run apps/api/src/client-error-mapping.test.ts apps/mobile/lib/computers/computers-settings.test.tsx apps/mobile/lib/spaces/space-settings.test.tsx apps/web/src/pages/shell/bots/bot-panel.test.tsx packages/adapters/src/bots/child-bots.test.ts packages/db/src/computers/computers.test.ts`. On a migrated trial database, with a local `DATABASE_URL`, `VERIFY_DATABASE=1 pnpm exec vitest run apps/api/src/account/account-import.postgres.test.ts packages/db/src/computers/secondfire-computer-defaults.postgres.test.ts`.

**Decision.** Private-computer choice of 10 December 2026. For access boundaries, see wiki `decisioni.md`, 30 November 2026, the three circles.

### Secondfire files

- `apps/api/src/account/secondfire-account-import-computer.ts`
- `apps/api/src/bots/secondfire-agent-import.ts`
- `apps/api/src/computers/secondfire-computer-default-routes.ts`
- `apps/mobile/components/computers/secondfire-computer-defaults.tsx`
- `apps/web/src/components/computers/SecondfireComputerDefaults.tsx`
- `apps/web/src/pages/shell/bots/secondfire-computer-mode-switch.tsx`
- `packages/contracts/src/computers/secondfire-computer-defaults.ts`
- `packages/db/src/computers/secondfire-computer-defaults.postgres.test.ts`
- `packages/db/src/computers/secondfire-computer-defaults.ts`
- `packages/i18n/src/secondfire/computer-defaults.ts`
- `packages/secondfire/migrations/20270130180000_koala_bot_computer_defaults/migration.sql`

### Upstream hooks

- `apps/api/src/account/account-import.postgres.test.ts` — Checks the fallback to a team computer when import uses up the private quota.
- `apps/api/src/account/account-import.ts` — Uses the team fallback while importing an account.
- `apps/api/src/bots/agent-import.ts` — Applies the computer choice on import and keeps the errors; checks secrets inside imported data.
- `apps/api/src/client-error-mapping.test.ts` — Checks the API response when the private-computer limit is reached.
- `apps/api/src/routes/bots.ts` — Checks who can choose the computer for an agent. On import from older clients, applies the default to guests.
- `apps/api/src/routes/computer.ts` — Mounts the routes that read and save the default computer.
- `apps/mobile/app/(settings)/agent-import.tsx` — Translates the computer-choice refusal during mobile import.
- `apps/mobile/app/(settings)/computers.tsx` — Mounts the company default picker on the phone.
- `apps/mobile/app/(settings)/space.tsx` — Mounts the space default picker on the phone.
- `apps/mobile/app/bot-settings.tsx` — Shows the warning before moving an agent to another computer type.
- `apps/mobile/components/computers/computer-mode-picker.tsx` — Connects the confirmation to the mobile computer picker.
- `apps/mobile/lib/api/roster-signals.ts` — Subscribes to the default-choice change signal on the phone.
- `apps/mobile/lib/computers/computers-settings.test.tsx` — Updates the computer-menu test to the new preference read.
- `apps/mobile/lib/spaces/organizations.ts` — Rereads company preferences after the signal on the phone.
- `apps/mobile/lib/spaces/space-settings.test.tsx` — Checks the space default-choice panel on the phone.
- `apps/web/src/lib/query/space-changes.ts` — Skips the generic Johnny and space reread; rereads computer preferences on their signal.
- `apps/web/src/lib/spaces/organizations.ts` — Rereads company preferences after the signal on the web.
- `apps/web/src/pages/settings/SettingsOverlay.tsx` — Shows company access in Models and document deliveries in Approvals, passes News to updates and mounts the company computer picker.
- `apps/web/src/pages/settings/SpaceSettingsPanel.test.tsx` — Provides the preference read in the space-panel test.
- `apps/web/src/pages/settings/SpaceSettingsPanel.tsx` — Mounts the default picker in the web space panel.
- `apps/web/src/pages/shell/bots/agent-import.tsx` — Keeps the defaults while the import draft is edited.
- `apps/web/src/pages/shell/bots/bot-export-picker.tsx` — Shows the localized error when import cannot choose the computer.
- `apps/web/src/pages/shell/bots/bot-panel.test.tsx` — Checks the warning in the web agent panel.
- `apps/web/src/pages/shell/bots/bot-panel.tsx` — Uses the Koala picker to switch between a private computer and a team computer.
- `packages/adapters/src/bots/child-bots.test.ts` — Updates the child-agent creation test for the default preference.
- `packages/adapters/src/bots/child-bots.ts` — Resolves the child agent's computer with the Koala preferences.
- `packages/adapters/src/computers/bot-computer-switch.ts` — Applies the checks when an agent changes computer type.
- `packages/contracts/src/computers/computers-rpc.ts` — Declares the RPC methods for company and space preferences.
- `packages/testkit/src/product/authorization.test.ts` — Requires a session for the computer-default reads and writes.
- `packages/contracts/src/index.ts` — Exports the shared preferences contract.
- `packages/contracts/src/spaces/space.ts` — Declares the content-free signals for panels, Johnny and computer preferences.
- `packages/db/src/bots/bot-repository.ts` — Resolves and checks the default computer when the agent is created.
- `packages/db/src/computers/computers.test.ts` — Checks the company-level count and quota use.
- `packages/db/src/computers/computers.ts` — Exposes the access check and the personal-computer limits.
- `packages/db/src/index.ts` — Exports the computer-preference operations from the database.
- `packages/i18n/src/user-error.ts` — Localizes the common refusals about the computer choice.

## `program-keys` — Keys for other programs

Whoever has permission creates and revokes a key for one agent, with an optional expiry and read or work rights.

**Activation.** `SECONDFIRE_PILOT=1` mounts the Koala routes. The Levels and approvals page decides who creates keys; a recent identity confirmation is required. Read-only keys refuse to start jobs. The `BOT_ACCESS_ENABLED` switch is the upstream Bot Access service.

**Migrations.** `20270130030000_koala_approvals_and_keys` and `20270130040000_koala_program_key_revocation`.

**Tests.** [PostgreSQL product tests](#tests--product-tests), the pilot suite for expiry, revocation and permissions.

**Decision.** Wiki `decisioni.md`, 2 December 2026, round 12 and warnings. A limit per agent, an optional expiry, and a trace of attempts in the log.

### Secondfire files

- `apps/secondfire/pages/levels.tsx`
- `packages/secondfire/migrations/20270130030000_koala_approvals_and_keys/migration.sql`
- `packages/secondfire/migrations/20270130040000_koala_program_key_revocation/migration.sql`
- `packages/secondfire/src/permissions-routes.ts`
- `packages/secondfire/src/program-keys.ts`

### Upstream hooks

Route registration is shared with Install and services, in `apps/api/src/auth/request-session.ts`.

## `practices` — Practices and invites

A member opens a project's conversation and invites a consultant only to the allowed chats and sources.

**Activation.** `SECONDFIRE_PILOT=1`, Practices page in the space. A revoked invite closes access, and a Reserved document stays out of the practice.

**Migrations.** `20270130050000_koala_chat_projects_teams` and `20270130150000_koala_workspace_collections`.

**Tests.** `pnpm exec vitest run apps/web/src/lib/auth/sign-in-next.test.ts apps/web/src/App.test.tsx apps/web/src/pages/onboarding/Onboarding.test.tsx apps/web/src/pages/secondfire-workspace.test.tsx apps/mobile/components/secondfire/workspace.test.tsx` and the [PostgreSQL product tests](#tests--product-tests).

**Decision.** Wiki `aggiornamenti-rakazo.md`, "What of Koala is not lost in a merge", and `decisioni.md`, 30 November 2026, on access boundaries.

### Secondfire files

- `apps/secondfire/pages/rooms.tsx`
- `apps/mobile/components/secondfire/access.tsx`
- `apps/mobile/components/secondfire/practices.tsx`
- `packages/secondfire/migrations/20270130050000_koala_chat_projects_teams/migration.sql`
- `packages/secondfire/migrations/20270130150000_koala_workspace_collections/migration.sql`
- `packages/secondfire/src/permission-error.ts` — Shared lookup errors keep memory and chat independent of HTTP initialization.
- `packages/secondfire/src/chat/`

### Upstream hooks

- `apps/web/src/App.test.tsx` — Checks that the invite link survives sign-in.
- `apps/web/src/App.tsx` — Keeps the invite path through sign-in; also mounts appearance preferences.
- `apps/web/src/lib/auth/sign-in-next.test.ts` — Checks valid invite destinations and rejects malformed ones.
- `apps/web/src/lib/auth/sign-in-next.ts` — Recognizes the invite's internal destination and validates its path.
- `apps/web/src/pages/onboarding/Onboarding.test.tsx` — Checks that the first entry keeps the invite destination.
- `apps/web/src/pages/onboarding/Onboarding.tsx` — Keeps the destination from sign-in through space creation or choice.

Opening panels chooses the Practices panel and the requested space. Guests limits the chat tools.

## `projects` — Projects and documents

A member organizes documents in a project and can link a practice to that project.

**Activation.** `SECONDFIRE_PILOT=1`, Projects page and space permissions.

**Migrations.** `20270130050000_koala_chat_projects_teams` and `20270130150000_koala_workspace_collections`.

**Tests.** `pnpm exec vitest run apps/mobile/components/secondfire/workspace.test.tsx` and the [PostgreSQL product tests](#tests--product-tests).

**Decision.** Wiki `aggiornamenti-rakazo.md`, "What of Koala is not lost in a merge", the chat, projects and teams group.

### Secondfire files

- `apps/secondfire/pages/rooms.tsx`
- `apps/mobile/components/secondfire/projects.tsx`
- `packages/secondfire/migrations/20270130050000_koala_chat_projects_teams/migration.sql`
- `packages/secondfire/migrations/20270130150000_koala_workspace_collections/migration.sql`
- `packages/secondfire/src/chat/projects-routes.ts`

### Upstream hooks

The hooks are shared with Opening panels, in `apps/web/src/pages/NavLinkPage.tsx` and in the mobile settings stack.

## `teams` — Teams and roles

Whoever manages the space assigns a coordinator and roles to a team's agents and opens more conversations for that team.

**Activation.** `SECONDFIRE_PILOT=1`, Teams page and space permissions.

**Migration.** `20270130050000_koala_chat_projects_teams`.

**Tests.** `pnpm exec vitest run apps/mobile/components/secondfire/workspace.test.tsx packages/adapters/src/runs/assembly/secondfire-run-assembly-records.test.ts` and the [PostgreSQL product tests](#tests--product-tests).

**Decision.** Wiki `aggiornamenti-rakazo.md`, "What of Koala is not lost in a merge", and `decisioni.md`, 2 December 2026, on the coordinator and skill import.

### Secondfire files

- `apps/secondfire/pages/rooms.tsx`
- `apps/mobile/app/(settings)/(secondfire)/secondfire-workspace.tsx`
- `apps/mobile/components/secondfire/practices.tsx`
- `packages/secondfire/migrations/20270130050000_koala_chat_projects_teams/migration.sql`
- `packages/secondfire/src/chat/chat-routes.ts`
- `packages/secondfire/src/chat/rooms.ts`

### Upstream hooks

Opening panels mounts the pages. Guests checks the tools in the team turn.

## `guide-news` — Guide and news

Whoever uses Koala opens the Guide and reads the News the install published. The agent can read them too.

The Guide explains in Italian and English that Always allow on a personal computer also applies to automations. It covers queued chat messages, voice calls from the composer, live calls that stop when the caller speaks, messaging voice notes, tool search limits, page routine buttons, routines paused after bot events were removed, memory archive download, the managed Linux desktop (clean desktop, centered bottom bar, preview-only hint and double-density display), temporary Linux computers for space members, teaching on the computer, Mac app updates when configured, saved servers in the computer app, Point and Ask on the computer app, customizable avatars, who can use or edit an agent (including sharing private-per-member bots on web, desktop and mobile), automatic organization member enrollment and guest restrictions in Organization policies, agent and routine models with company model policies and fallbacks in Settings, and app connection cards. A local program in the model list is described only when that install shows it. Send feedback stays out because the account menu hides it.

**Activation.** `SECONDFIRE_PILOT=1` exposes the menu entries. `SECONDFIRE_NEWS_FILE` supplies the news and enables the `read_news` tool. Tickets belong to upstream, are translated, and are limited to insiders by the Guests hooks.

**Migrations.** None.

**Tests.** `pnpm exec vitest run packages/secondfire-brand/src/guide.test.ts packages/secondfire/src/news.test.ts apps/web/src/pages/shell/sidebar/sidebar-footer.test.tsx`.

**Decision.** Wiki `aggiornamenti-rakazo.md`, "What of Koala is not lost in a merge", the base and appearance group.

### Secondfire files

- `apps/secondfire/pages.tsx`
- `apps/mobile/app/(settings)/(secondfire)/secondfire-info.tsx`
- `packages/secondfire-brand/src/guide.test.ts`
- `packages/secondfire-brand/src/guide.ts`
- `packages/secondfire/src/news.test.ts`
- `packages/secondfire/src/news.tool-definition.ts`
- `packages/secondfire/src/news.ts`

### Upstream hooks

- `apps/mobile/app/(settings)/account.tsx` — Shows workspace pages and help independently and keeps shared notes accessible alongside connected Memory.
- `apps/web/src/components/DesktopUpdates.tsx` — Replaces the changelog link with News in the update settings.
- `apps/web/src/components/computers/ComputersUnavailableHint.tsx` — Opens the Guide from the unavailable-computer hint.
- `apps/web/src/pages/settings/SettingsOverlay.tsx` — Shows company access in Models and document deliveries in Approvals, passes News to updates and mounts the company computer picker.
- `apps/web/src/pages/shell/shell-overlays.tsx` — Passes the active space and its pages to settings and the updates panel.
- `apps/web/src/pages/shell/sidebar/sidebar-footer.test.tsx` — Checks that News replaces the changelog in the menu and in settings.
- `apps/web/src/pages/shell/sidebar/sidebar-footer.tsx` — Uses `footerMenu` from `secondfire-menu.tsx` for work and help icons and for choosing when to render the original resource links.

## `flames` — Secondfire avatars

Every bot in the preset uses a soft shape with two short eyes in the picker, roster, transcript, home widget and notification artwork. The product mark is a rounded white flame on blue (#4F5BD5) in both themes. Its two curves form an S and light up separately during loading. The lettering changes from graphite to white on dark surfaces. Use the outlined wordmark at 160 px or wider, the symbol from 24 px and the dedicated compact favicon in browser tabs.

**Activation.** The web and desktop preset uses `SECONDFIRE_PILOT=1`. Expo uses `EXPO_PUBLIC_SECONDFIRE_PILOT=1`. The website publishes the same artwork without a desaturation filter on demo avatars. App identifiers, profile, Safe Storage, update feed and the installed Mac bundle filename stay unchanged.

**Migrations.** None. Read the stored suffix before the original eight-shape parser folds it. Indices 0 through 7 select profiles 11, 5, 2, 3, 12, 4, 1 and 7 in the one-based catalog. Indices 8 through 19 select profiles 1 through 12 directly. Indices 20 through 31 select work objects. Earlier readers wrap these to simple shapes. Looks without an index still use the stable bot id modulo twelve. The original palette names, both generations of hex values, the early yellow and the December 16 colors still resolve to their December 18 swatch keys independently of shape and picker order. Keep the existing picker ids. The English and Italian accessible names describe the silhouettes and colors, independently of the original role keys. Other three- or six-digit custom colors survive a change of shape. Reading a bot writes nothing. New bots suggest an object using a fixed list of Italian and English words and two-word phrases, ignoring case and accents, first from the name and then the description. Generic bots use the least common simple shape in the chosen space. Prefer its own tint, balance repeats with the reserved id and keep manual picks.

**Web manifest.** The installed web app starts at `/app`, because `/` is the public website on `secondfire.app`. Its `id` stays `/`, so existing installs keep their identity. On `secondfire.app` the public site answers for `/secondfire/*`, so its build publishes the icons the manifest and `index.html` name (`apps/www/scripts/website/app-files.ts`) and fails when one is missing from the built site.

**Artwork.** Keep each December 18 hex value as the swatch key. The picker, avatars, sender labels, bubbles, widgets and notifications use the swatch's vivid fill at display time. Custom colors pass through. The white slot shows ice blue with a thin outline and still uses neutral bubbles. All twelve silhouettes share two dark ovals on the horizontal midline, eight units apart on a 32-unit grid. Below 32 px the 24-unit drawing gives each eye extra weight. SVG paths and the existing WidgetKit polygons come from the same line and cubic segments. Keep the site avatar SVGs, onboarding examples and welcome image in `packages/secondfire-brand/assets/site/` in sync. The original `flames` key, picker ids and public SVG filenames stay stable. Optional widget layers place darker details behind or in front of the body. The iOS extension needs a native build to draw those layers.

**Motion.** The preview lights up in three diagonal cuts over 380 ms. A settled shape folds down in the first third of a change. Rapid picks skip unfinished faces. A color change keeps the pose. Reading, thinking, work, completion and attention each have a separate gesture. Visible active avatars share one frame request, with updates capped at 24 fps. Resting and sub-24 px portraits use no clock. Reduced motion stops the gestures, hover and the two-part loading mark. The phone shares one live system subscription and runs the loading mark on the UI thread.

**Tests.** Run `pnpm exec vitest run packages/core/src/avatars packages/secondfire-brand/src apps/web/src/pages/shell/bots/secondfire-flames.test.tsx apps/web/server/secondfire-brand.test.ts packages/auth/src/secondfire-email.test.tsx apps/mobile/lib/bots/secondfire-reduced-motion.test.ts`, `node --test scripts/checks/secondfire-visible-brand.test.mjs`, `pnpm check --concurrency=1`, `pnpm lint` and `pnpm secondfire:check-map`. Review login, loading, roster, chat and the picker in both themes. Check the preset manifest, native packages and reduced motion.

### Secondfire files

- `packages/core/src/avatars/secondfire/`
- `packages/ui-web/src/secondfire-avatar.tsx`
- `packages/ui-web/src/secondfire-assets.ts`
- `apps/mobile/components/bots/secondfire-flames.tsx`
- `apps/mobile/components/secondfire/sign-in-mark.tsx`
- `apps/mobile/components/secondfire/signup-artwork.tsx`
- `apps/mobile/components/ui/secondfire-loading.tsx`
- `apps/mobile/lib/appearance/secondfire-tokens.ts`
- `apps/mobile/lib/bots/secondfire-motion.ts`
- `apps/mobile/lib/bots/secondfire-reduced-motion.ts`
- `apps/mobile/lib/bots/secondfire-reduced-motion.test.ts`
- `apps/mobile/ios-widgets/SecondfireFlame.swift`
- `apps/mobile/plugins/secondfire-native-brand.js`
- `apps/web/src/components/ai/secondfire-loading.tsx`
- `apps/web/src/lib/bots/secondfire-label.ts`
- `apps/web/src/pages/shell/bots/secondfire-flames.tsx`
- `apps/web/src/pages/shell/bots/secondfire-flames.test.tsx`
- `apps/web/server/secondfire-brand.ts`
- `apps/web/server/secondfire-brand.test.ts`
- `apps/www/src/secondfire-downloads.astro`
- `apps/www/src/secondfire-downloads.md.ts`
- `apps/www/src/secondfire-art.ts`
- `apps/www/src/secondfire-assets.ts`
- `apps/www/src/secondfire-kit.ts`
- `apps/api/src/secondfire-brand.ts`
- `packages/auth/src/secondfire-copy.ts`
- `packages/auth/src/secondfire-email.tsx`
- `packages/auth/src/secondfire-email.test.tsx`
- `scripts/checks/secondfire-visible-brand.test.mjs`

### Upstream hooks

- `packages/db/src/bots/bot-repository.ts` suggests a role on creation only when the caller supplied no appearance.
- `packages/core/src/index.ts` exports the catalog, look, creation and notification helpers. The brand package owns the clock, shared symbol and web drawing.
- `packages/ui-web/src/bot-avatar.tsx` and `packages/ui-web/src/logo-avatar.tsx` select the preset artwork. Sender names, mentions and bubble tints resolve the displayed color. Labels and message bubbles retain the avatar hue with at least 4.5:1 text contrast.
- `apps/web/src/pages/shell/chat/message-cards.tsx` — Draws the linked bot mention with its Secondfire label.
- `apps/mobile/plugins/with-app-intents.js` and `apps/mobile/plugins/with-apple-watch.js` — Include the avatar drawing alongside Page widgets and use the preset icons for watch complications. The native brand helper updates copied Page and watch call labels.
- `apps/mobile/lib/models/chat-model-picker.test.tsx` and `apps/mobile/lib/voice/bot-settings-voice.test.tsx` stub the native shape picker alongside the bot avatar.
- Web avatar studio, creation and account settings, mobile creation, settings and avatar components select the same picker. Both platforms use the reserved bot id while creating a bot.
- `apps/web/src/lib/platform/notification-icon.ts` and `packages/adapters/src/notifications/notification-identity.ts` draw the same static portrait.
- The Vite and Astro integrations publish the brand assets and keep older launcher, app icon, onboarding, welcome email and brand-kit URLs working. The built-in brand kit serves the existing link when the optional marketing checkout is absent. The mobile walkthrough draws the same examples from the catalog. Metro replaces unused static imports of the old artwork in the preset. Public pages, authentication and loading states use the shared mark. The desktop build embeds it in setup and offline pages.
- Expo uses the supplied launcher icons, adaptive layers and splash marks. The widget plugin includes the Swift drawing and both app mark variants. `packages/core/src/bots/home-bots.ts` supplies the preset contours to `apps/mobile/ios-widgets/HomeBots.swift`. The widget uses them in place of the photo while keeping status badges.
- `apps/web/src/components/ai/primitives.tsx` selects the loading mark for reconnecting. `apps/web/src/components/computers/ComputerUpdateProgress.tsx` keeps the supplied spinner and fits the progress banner below the chat controls.
- `apps/www/src/components/ProductHuntBadge.astro` omits the upstream award everywhere on the Secondfire site. Each demo color and its matching job share a single avatar index.
- Auth email templates use remote light and dark PNGs with the blue plate included. The product name remains live text when images are blocked. Editable names and links stay intact.
- The API serves `meetingMark` at `/api/meetings/media/mark.webp` so meeting camera tiles need no separate asset host. Regenerate this embedded 144 × 144 lossless WebP from the shared SVG whenever the logo changes.

## `startup-recovery` — Recover a missing web entry

Web and Electron retry a failed entry module once per tab while online. A second failure or unavailable session storage leaves a manual retry. The button shows when the browser is offline and becomes available again on reconnect. A slow download has no deadline. The first root change disarms recovery and clears its separate retry flag. Later chunks stay with the existing preload handler.

### Secondfire files

- `apps/web/public/secondfire-startup.js`
- `apps/web/e2e/shell/secondfire-startup.spec.ts`

### Hooks and verification

`apps/web/index.html` defers the same-origin script ahead of the module. Its two translations and the preset colours must work before the app and its catalogs load. No configuration or migration is needed. `apps/web/playwright.config.ts` includes the failure and manual retry in the PR smoke suite. Run `pnpm --filter @secondfire/web e2e shell/secondfire-startup.spec.ts` against a preview.

## `brand` — Brand and appearance

The Secondfire preset keeps theme preferences and reads old appearance settings. The flames section describes the bot avatar picker.

**App icon.** Secondfire ships one app icon. Android adaptive icons and maskable web icons leave extra room for the system crop. Android notifications and the Mac menu bar use the flame silhouette. The old icon URLs remain valid for existing clients, but settings offer no alternate icons. The saved device choice stays intact without a migration.

**Activation.** `SECONDFIRE_PILOT=1` in the web and Electron renderer, `EXPO_PUBLIC_SECONDFIRE_PILOT=1` on the phone, with the preset theme in `RAKAZO_THEME`.

**Migration.** `20270130120000_koala_appearance`.

**Tests.** `pnpm exec vitest run packages/secondfire-brand/src/auth-copy.test.ts apps/web/src/pages/auth/secondfire-auth-preset.test.ts apps/mobile/components/secondfire/workspace.test.tsx`. For the app icon, run `pnpm exec vitest run apps/web/src/pages/settings/secondfire-app-icon.test.tsx apps/web/src/pages/settings/AppIconPicker.test.tsx apps/desktop/src/main/system/app-icon.test.ts apps/mobile/lib/account/account-screen.test.tsx`. `node --test scripts/checks/secondfire-setup-doc-links.test.mjs` fails when the first-account, server-admin or messaging guide leaves the one setup-guide address. That address opens the active-line pages until the site is published.

**Decision.** On 16 December 2026 the owner chose Secondfire and `secondfire.app`. Keep package scopes, command names, identifiers, URL schemes, export formats, data paths and the installed Mac executable compatible. Keep upstream Lingui keys and apply the name to compiled values.

The bot identity is shared by the main run instructions, fallback and pilot chat. Check every prompt and tool definition source, and the assembled inputs with `pnpm exec vitest run packages/adapters/src/runs/assembly/secondfire-identity.test.ts`. Check compiled translations and native packaging with `node --test scripts/checks/secondfire-visible-brand.test.mjs apps/secondfire/check-desktop-package.test.mjs`. The website publishes branded HTML, Markdown and agent indexes. The site, auth emails and offline evaluation fixtures import `@secondfire/core/published-copy`. Its source-name patterns stay out of mobile bundles. The setup page uses the preset instructions in this repository.

**Publisher.** Koala Manager publishes Secondfire. Auth templates change the legal name before inserting recipient data. The site uses the same name in the footer and structured data, without the upstream postal address or social profiles. The public site sends support requests to the troubleshooting guide. Its navigation and Markdown index share a list of published pages. Customer claims, testimonials, community invitations and installation steps from the upstream project stay out of Secondfire. File references show checkout paths. Keep the actual registry, updater and installer identifiers in executable examples. Run `pnpm exec vitest run packages/auth/src/secondfire-email.test.tsx packages/core/src/primitives/secondfire-published-copy.test.ts`.

**Downloads.** No Secondfire installer is published. The edge handler stops before any release lookup or redirect and returns a non-cacheable 404. When installers exist, add the approved platform URLs to `apps/www/src/secondfire-links.ts` and handle them in the Secondfire branch of `apps/www/api/download.ts`. Keep missing platforms closed. Enable only the corresponding controls and check `node --import tsx --test apps/www/src/secondfire-download.test.ts`.

### Secondfire files

- `apps/www/src/middleware.ts`
- `apps/www/src/secondfire-docs.ts`
- `apps/www/src/secondfire-publisher.ts`
- `apps/www/src/secondfire-links.ts`
- `apps/www/src/secondfire-download.test.ts`
- `packages/auth/src/secondfire-welcome.tsx`
- `apps/www/src/pages/setup.md.ts`
- `docs/secondfire/secondfire-setup.md`
- `packages/adapters/src/runs/assembly/secondfire-identity.test.ts`
- `packages/adapters/src/tools/secondfire-help.prompt.ts`
- `packages/contracts/src/clients/secondfire-phone-pairing.ts`
- `packages/contracts/src/clients/secondfire-phone-pairing.test.ts`
- `packages/core/src/primitives/secondfire-identity.prompt.ts`
- `packages/core/src/primitives/secondfire-published-copy.ts`
- `packages/core/src/primitives/secondfire-published-copy.test.ts`
- `apps/desktop/src/main/secondfire-mac-profile-migration.ts`
- `apps/desktop/src/main/secondfire-mac-profile-migration.test.ts`
- `apps/secondfire/assets/`
- `apps/secondfire/theme.json`
- `apps/web/src/components/integrations/secondfire-plugin-format-link.tsx`
- `apps/desktop/native/point/SecondfirePanelText.swift`
- `apps/mobile/components/bots/secondfire-avatar.tsx`
- `apps/mobile/components/secondfire/appearance.tsx`
- `apps/mobile/components/secondfire/preferences.tsx`
- `apps/web/src/lib/preferences/secondfire-preferences.tsx`
- `apps/web/src/pages/auth/secondfire-auth.tsx`
- `apps/web/src/pages/auth/secondfire-setup-guides.ts` — The one address for the three setup guides. Change it here when the site is published.
- `apps/web/src/pages/auth/secondfire-auth-preset.test.ts`
- `apps/web/src/pages/settings/secondfire-app-icon.test.tsx`
- `packages/secondfire-brand/`
- `packages/secondfire/migrations/20270130120000_koala_appearance/migration.sql`
- `packages/secondfire/src/appearance-routes.ts`

### Upstream hooks

- `apps/api/src/triggers/trigger-webhook.ts` and `packages/adapters/src/providers/credential/1password/provider.ts` — Name Secondfire when an app account needs a sign-in first, and in the activity log of 1Password.
- `packages/auth/src/passkey.ts` — Names Secondfire in the passkey dialog of the browser or phone.
- `packages/testkit/src/product/executor-lifecycle.test.ts` — Uses the title the scripted model writes in Secondfire.
- `apps/desktop/native/point/ControlPanel.swift` — Names Secondfire, in English or Italian, when a bot asks to bring a Mac window to the front.
- `apps/desktop/native/point/WindowActivity.swift`, `apps/desktop/native/point/WindowControl.swift` and `apps/desktop/native/point/main.swift` — Say in the same language that the bot has no name.
- `apps/mobile/lib/api/server-menu.ts` and `apps/mobile/lib/api/server-menu.test.ts` — Names the default server in the inbox of several accounts.
- `packages/auth/src/welcome-email.tsx` — Selects the Secondfire greeting, introduction, closing and publisher signature. Only the original email contains app, community and repository steps.
- `apps/www/src/components/Footer.astro` and `apps/www/src/structured-data.ts` — Share the publisher and omit third-party listings, affiliations and repository metadata in Secondfire.
- `apps/www/src/components/Header.astro` and `apps/www/src/github.ts` — Skip upstream promotions and the stars lookup.
- `apps/www/api/download.ts` — Declines every installer request in the preset, including requests without a platform.
- `apps/www/src/agent-content.ts` — Uses the same published destinations as the footer and omits the original customer quotes.
- `README.md`, `README.ja.md` and `README.zh-CN.md` — Link to the public guides and omit upstream badges, installation links and Discord invitations.
- `apps/www/src/content.config.ts`, `apps/www/src/pages/docs/[...slug].astro`, `apps/www/src/pages/changelog.astro` and `apps/www/src/components/ChangelogRelease.astro` — Apply the same rules to guides and release notes in HTML and Markdown.
- `apps/api/src/account/account-import-archive.ts` — Uses the product name in unreadable and newer-version export errors.
- `apps/desktop/src/offline-renderer/offline.html` — Names the offline window Secondfire.
- `apps/desktop/src/setup-renderer/setup.js` — Uses the app name from the preset in the setup sentences and keeps a saved server when the cloud choice is absent.
- `apps/desktop/src/setup-renderer/setup.test.ts` — Checks that a saved server stays filled when the cloud choice is absent.
- `apps/mobile/app/(settings)/skills.tsx` — Keeps the plugin format link on upstream builds.
- `apps/mobile/components/integrations/add-custom-integration.tsx` — Keeps the plugin format link on upstream builds.
- `apps/mobile/app/(settings)/general.tsx` — Saves the theme to the account and skips the device icon query and row in Secondfire.
- `apps/mobile/app/(settings)/app-icon.tsx` — Redirects older icon links to General before mounting the native picker.
- `apps/web/src/pages/settings/AppIconPicker.tsx` — Keeps the row out of web and Electron settings before accessing the desktop bridge, including when mounted outside `AccountSettingsOverlay.tsx`.
- `apps/mobile/app/_layout.tsx` — Mounts appearance preferences in the mobile layout.
- `apps/mobile/app/pair.tsx` — Shows a Secondfire pairing link placeholder in Secondfire builds while keeping upstream pairing links valid.
- `apps/mobile/app/sign-in.tsx` — Uses one mark for the loading and sign-in views. The mobile heading names Secondfire below the symbol.
- `apps/web/e2e/account/first-account-setup.spec.ts` — Expects the Secondfire setup and sign-in headings.
- `apps/web/e2e/account/onboarding-model-required.spec.ts` — Expects the Secondfire starter credits button label.
- `apps/web/e2e/account/desktop-checkout.spec.ts` — Expects the Secondfire link on the page shown after checkout.
- `apps/web/e2e/fixtures/mixed-arabic.html` — With `E2E_PREVIEW=1` this second HTML entry needs the same two fallback icons as the app. Build with `SECONDFIRE_PILOT=1` as well to check both pages with the same strict brand transform.
- `apps/web/e2e/settings/integration-setup.spec.ts` — Expects the Secondfire troubleshooting link.
- `apps/mobile/app/(settings)/signup-survey.tsx` — Selects the walkthrough artwork once, with the original slide graphic as a fallback.
- `apps/mobile/components/bots/bot-avatar.tsx` — Uses the Koala avatar for agents on the phone.
- `apps/mobile/components/ui/app-mark.tsx` — Uses the Koala mark on mobile screens.
- `apps/web/src/App.tsx` — Keeps the invite path through sign-in; also mounts appearance preferences.
- `apps/web/src/main.tsx` — Applies the Koala name, favicon and renderer variant at web bootstrap.
- `apps/api/src/integrations/plugin-submissions.ts` — Shows the product name on link previews and preserves the original technical registry in plugin IDs.
- `apps/web/src/pages/auth/Auth.tsx` — Shows the wordmark once. The sign-in heading remains available to screen readers and stays visible when the button alone does not identify the action.
- `apps/web/src/pages/shell/composer/github-star-prompt.tsx` — Never asks for a star, even when the pilot flag is unset. `apps/web/src/pages/shell/composer/github-star-prompt.test.tsx` sends six messages and expects no prompt.
- `apps/web/src/pages/auth/FirstAccountSetup.tsx` — Links the first-account setup guide through the shared setup-guide address.
- `apps/web/src/pages/settings/ServerAdminRow.tsx` — Links the server admin guide through the shared setup-guide address.
- `apps/web/src/pages/settings/messaging/DeploymentMessagingSection.tsx` — Links self-hosted messaging setup through the shared setup-guide address.
- `apps/web/src/components/integrations/skills-dialog.tsx` — Uses the optional plugin format link.
- `apps/web/src/pages/plugins/github-import.tsx` — Uses the optional plugin format link.
- `packages/core/src/integrations/mcp-source-presets.ts` — Suggests GitHub MCP as the name for new personal access tokens.
- `apps/web/src/pages/settings/AppearancePicker.tsx` — Connects the general theme picker to the Koala preferences.
- `packages/contracts/src/clients/desktop-point-ask.ts` — Names the event and variable shown in Linux keyboard shortcut instructions.
- `packages/contracts/src/clients/phone-pairing.ts` — Accepts Secondfire and Koala Team pairing link schemes alongside the upstream `rakazo://` technical link.
- `apps/desktop/src/main/point-ask/point-trigger.test.ts` and `apps/web/src/pages/settings/PointAskSettings.test.ts` — Check the shortcut command and event.
- `packages/ui-web/src/bot-avatar.tsx` — Renders the Koala avatar in the shared renderer, with agent state and reduced motion.
- `packages/ui-web/src/logo-avatar.tsx` — Renders the Koala logo on surfaces that use the shared logo.
- `apps/api/src/messaging/messaging-channel-events.ts` — Uses the Secondfire name in group introductions and invite messages.
- `packages/adapters/src/cli-models/cli-process.ts` — Uses the Secondfire name when a CLI profile directory is refused.
- `packages/adapters/src/models/model-provider-registry.ts` — Uses the Secondfire name on the Antigravity, ChatGPT, Copilot and xAI billing lines.
- `apps/web/src/components/account/FeedbackDialog.tsx` — Hides the upstream feedback links when the pilot build is on.
- `apps/web/src/components/account/FeedbackDialog.test.tsx` — Checks that the pilot build shows neither link.
- `apps/mobile/lib/account/account-screen.test.tsx` — Checks the account theme save and that the pilot build hides Send feedback.
- `apps/web/src/pages/shell/sidebar/shell-sidebar.tsx` — Hides Send feedback on the pilot build.
- `apps/mobile/app/(settings)/account.tsx` — Hides Send feedback on the pilot build so the support alert never opens.
- `apps/web/e2e/fixtures/marketing-shots.tsx` — Uses the Secondfire name on the catalog billing lines.
- `packages/i18n/secondfire/messages.json` — Keeps Secondfire in CLI setup, calendar access, Point and Ask and the browser sync code.
- `apps/chrome/popup.html`, `apps/chrome/popup.js` and `apps/chrome/worker.js` — Name Secondfire in the browser sync extension's title, messages and code prompt. `apps/chrome/manifest.json` names the extension; it and `popup.html` sit in the exceptions table.
- `packages/page-kit/src/kit/labels.ts` — Names Secondfire in page words, such as the note on a list a page cannot reach. `packages/page-kit/src/kit/records.test.tsx` checks the note.
- `packages/db/src/runs/run-diagnostics.ts` — Heads the run diagnosis report with Secondfire. `packages/db/src/runs/run-diagnostics.test.ts` checks it.
- `packages/i18n/src/meeting.ts` — Links to the Secondfire meeting setup guide.
- `packages/adapters/src/personal-calendar/mac-app.prompt.ts` — Names Secondfire when macOS denies access.
- `packages/adapters/src/runs/tools/run-tools-tasks.ts` — Includes current computer capabilities with the built-in Secondfire guide. `packages/adapters/src/runs/executor/executor-readonly-approval.test.ts` checks the guide name and capabilities.
- `packages/adapters/src/providers/agent-cli/antigravity/antigravity-agent.ts` — Uses a Koala profile directory and the Secondfire name in sign-in copy.
- `packages/adapters/src/providers/agent-cli/kimi-code/kimi-code-agent.ts` — Uses a Koala profile directory and the Secondfire name in sign-in copy.
- `packages/adapters/src/providers/agent-cli/opencode/opencode-agent.ts` — Uses the Secondfire name when OpenCode is missing.
- `packages/adapters/src/cli-models/personal-cli-connections.test.ts` — Expects the Koala Antigravity sign-in command.
- `packages/adapters/src/providers/agent-cli/antigravity/antigravity-agent.test.ts` — Expects the Koala Antigravity profile directory.
- `packages/adapters/src/providers/agent-cli/kimi-code/kimi-code-agent.test.ts` — Expects the Koala Kimi profile directory and agent description.
- `docs/bot-api.md`, `apps/cli/README.md`, `apps/www/src/agent-integration.ts` and `server.json` — Name Secondfire and use the Secondfire address in the API guide, the CLI readme and the MCP server card. The MCP and CLI guides stay as upstream wrote them: the site publishes them through the same name rewrite as the other guides.

## `look` — New look and Home

The switcher and Home use the existing translation for “Personal” only for the owner's sign-up company and its original Space while each still has that name. Other names and older replies stay literal. Nothing is renamed in storage.

An attachment with an extension that does not match the reported type shows both the name and a reminder to check the extension. It keeps the original bytes and the existing preview rules.

**Attachment review.** Home uses the shared `reversing-marks` helpers for the full request, its fallback and short rows. Home also shows direction codes in bot, group and Space names on tiles, in the day and in screen requests. Labels, tooltips and draft prompts use the same display text. Bot identity, stored names, messages and draft values stay intact. `showReversingMarks` draws codes and `readablePreview` leads one-line entries with a warning. The existing `SecondfireAskDetail` still uses `cutWholeMarks` for preview boundaries. In the new dashboard, even a warning found only in an attachment name opens the detail and describes the answer buttons. Standing answers remain after the recipient list. On a wide tile the warning starts the request header beside the preview. The file name keeps its final extension visible on Home. Preview buttons announce the action and full name. All lookups keep the original request, file name and bytes. Ordinary questions keep the same editor in the queue. Requests with attachment review wait for the tools before showing an editable answer. Cover early typing in `queue-answer.test.tsx`.

On the web and in the Mac app a person can turn on **New look** in Settings, General, below Appearance. It adds a bar with named sections, a top bar with the Space and the search, and a Home page. Home shows who waits for the person, who is at work, the chats finished last, the automations still to come and the day of each bot. With one or two bots each bot has its own tile, and on the first day Home suggests a first job. Every other page keeps its content in the new colors and type. Those Secondfire colors and the shared corner radius apply only while the theme is the default. A chosen preset or custom theme keeps its own tokens, and the frame and the browser bar take their color from that theme. Structure and navigation stay as they are. With the switch off, the existing pages and wording stay in place. Both looks keep Space selection in the window, confirm before a Space change ends a call, and follow changes to the same draft across windows.

**Activation and migrations.** Off until the person turns it on, in the web and Electron renderer built with `SECONDFIRE_PILOT=1`. No migration. The optional Home view of `dashboard.list` returns the viewer’s requests. Older clients still get the ordinary queue. An older API cannot supply the count, so Home offers a retry. The choice belongs to one account in one window, and a new window starts from the last choice on that device. It lives in the browser storage under `secondfire.look`. `apps/web/public/theme.js` reads it before the first paint. The small Point and Ask window, sign-in, invitations, onboarding, the admin pages and shared pages keep their look. The iPhone setting is independent. The Android app keeps its existing appearance.

**Other Spaces.** `dashboard.companyRequests` returns links in other active Spaces of the open Space’s organization. The ordinary queue supplies the open Space itself. Short titles use the shared mark display and stop before a partial code. A separate warning bit survives truncation and is omitted with the title for restricted conversations. A Space-restricted web alias cannot follow another membership. Each source goes through its own tenant and `listDashboardCards` with Home paging, including its answer and computer ownership checks. Only the original Space can show a full request, attachment or action. Reserved chats contribute no preview text. A cursor selects a position and never grants access. For Spaces that supplied links, it carries the Space IDs and a digest covering membership, visible bots, openable chats and reserved titles. Recheck these permissions between pages and before returning a result. Bot and chat IDs stay out of the cursor. The shared reader labels each link with its source Space, removes duplicates and discards all pages after a change of access. Existing clients make no new call.

**Showing requests from other Spaces.** Core filters the roster, counts each visible bot once and drops links on lost access. The shared Home wording marks names and titles for both renderers. Home and the bar use the visible bot count across active Spaces of a known company. The work and bots shown still belong to the selected Space. An empty selection keeps its own empty view. A link from another Space uses the same warning as a local preview, even when the mark was beyond the title. The new frame, Home and the complete list use the same collected links and share one read after learning the authorized roster. The key includes the open Space and the other visible Space IDs in the company. Roster changes include alerts from the person’s other conversations. Run updates and chat-only roster signals keep the list and count visible and wait for any active read, including an access check. Other roster, organization and capability changes cancel the read and clear previous titles immediately. Re-read on reconnect and on focus. The bar keeps its local count while loading or after an error and adds other requests only when available. The full card is local. Other links carry the name of the source and navigate through the existing Space switch and call prompt. A waiting computer opens its chat. In the compact layout, the same list opens from the heading. Below 17rem of grid width, the scope of the count gets its own line so larger text can fit. The old look never subscribes to this query. Cover these transitions and keyboard focus on opening the list in `apps/web/src/secondfire-look/company/company-requests.test.tsx`. Compare the [request list](look/home-spaces.webp) with fictional Spaces.

**Other Space tests.** `pnpm exec vitest run apps/api/src/threads/secondfire-company-requests.postgres.test.ts packages/testkit/src/product/authorization.test.ts` covers 501 requests, loss of a membership between pages, office switching, the caller’s computer requests and alias confinement.

**Test.** `pnpm exec vitest run apps/web/src/secondfire-look packages/core/src/secondfire-home packages/i18n/src/secondfire/home.test.ts packages/i18n/src/secondfire/home-words.test.ts packages/secondfire-brand/src/look apps/api/src/threads/secondfire-home-jobs.test.ts packages/adapters/src/routines/secondfire-home-jobs.test.ts`. The last two build what a job was asked with the server's own functions, so a new wording there fails here first. With the PostgreSQL test database configured and `VERIFY_DATABASE=1`, run `pnpm exec vitest run apps/api/src/threads/secondfire-home-requests.postgres.test.ts` for permissions and paging. The browser test `apps/web/e2e/shell/secondfire-look.spec.ts` runs on every pull request against the real API. It follows a request from Home to its card, changes look twice around an unsent text and presses two Home switches without waiting for a frame.

**iPhone Home.** One bot gets its own writing surface. [Two share a row](look/phone-home.webp). Completed work opens the group that produced it, or the individual chat for a direct job. In More the Space picker and the app links share the current account’s roster and workspace switches. Home distinguishes scheduled starts from past work in both the timeline and the expanded day. It lists real activity in time order followed by tomorrow’s scheduled starts, and switches to five hours around now for larger teams. Each surface uses the shared work duration after a full minute with a known start. With the new look on, the regular inbox supplies the account, selected Space, bots, groups and first steps. Chat and its loading and error states use that same inbox result. The Chat tab keeps the single-account row renderer, account switcher and refresh callback. At larger text sizes the tabs share the remaining width after measuring their labels. Each tab keeps a 44-point target and announces its selected state. The native portrait uses `isBotAvatarFileUrl`, so `scripts/secondfire/checks/lists.txt` removes it from the upstream list of unused exports. The share picker, split view and reordering keep the original screen. Home and the review screen use the same complete, authorized pending list. The request, day and first steps use the shared text-direction warning before shortening the message. A link selects by id and carries no request text. Each page stays in the initiating session and Space. Changing either discards the open sheet. Runs, routines and capability signals refresh the matching reads. Home shares the web minute clock through `@secondfire/chat-ui/hooks`. The time changes on the minute without fetching data. The phone drops the timer when Home loses focus or the app goes to the background, and catches up on return. The [phone clock](look/phone-clock.webp) shares its five-hour scale with the lanes. The header measures the title, clock and local hour labels at the current text size. It drops a tick when it would overlap and moves the scale below the title when the clock would cover the title or arrow. At either day boundary the clock stays in the tile while the line marks the exact minute. The day button announces the time and the visible rows. First-job suggestions use the apps the bot can read and stay out of an existing draft. Continue in chat opens a draft without sending anything. On return, Home reads the draft after the closing chat saves its last edit and mentions. Only a pull gesture starts its refresh indicator. The card shares wait and deadline wording with the web. The preference stays unavailable until the keychain can return the choices for all accounts.

The request drawing selects the same app mark on both surfaces. The browser and phone renderers share the grid, line caps and stroke width as well as the drawing keys in `packages/secondfire-brand/src/look/icons.ts`. System text scales with Dynamic Type. Sheet headers and contents share the device’s safe area. Time, chat and status wrap independently. Check the five-hour window, the embedded inbox, Space changes, and shared jobs with `pnpm exec vitest run apps/mobile/components/secondfire/look apps/mobile/components/inbox/inbox-render.test.tsx packages/core/src/secondfire-home`. On an iPhone, check the native sheet, swipe dismissal, VoiceOver and the restored inbox with the setting off.

**iPhone.** [Native portrait samples](look/phone-portraits.webp) use fictional bots rendered with React Native Web. In a pilot build the Appearance switch on iPhone stores a separate choice for each signed-in account on this device. The native renderer shares the job drawing, blink phase, eye centers and roster selection with the web. It reads the inbox cache without opening a thread. Personal photos keep their saved source. Only a validated relative file path uses the app's authenticated session. A hidden app, an off-screen row or reduced motion stops blinking. Confirm account changes, both themes, the first two members of a group and the four expressions with `pnpm exec vitest run apps/mobile/components/secondfire/look apps/mobile/components/bots packages/core/src/avatars/secondfire`.

**Shared values.** `packages/secondfire-brand/src/look/look.ts` holds the colors, type, radii, heights and motion for web and phone. After a change run `pnpm tsx packages/secondfire-brand/src/look/generate-look-css.ts`, which writes the stylesheet the web loads. A test compares the two and checks the contrast of every text color. `packages/core/src/secondfire-home` decides what Home shows. `packages/i18n/src/secondfire/home.ts` writes its times and `home-words.ts` its titles. The phone can reuse all of them.

**Decisions.** Approved by the owner on 28 December 2026.

- Opening Home or a list of active jobs never marks a chat as read. Only a selected row opens its own chat or card. The day has a keyboard-accessible text view with every title and known time. Both text views link to the same card, chat or automation. Scrolling lists draw the focus ring inside each row to keep it visible at both ends.
- On the web Home timeline, the clock and grid reserve the name column on the same side as the rows in both directions. When the clock badge moves inward at an edge, `apps/web/src/secondfire-look/home/day-tile.tsx` checks the remaining ticks against its actual bounds. Check 20:44 and 20:59 in Arabic at 320 and 1416 pixels, with 16 and 24 pixel base text.
- The roster, two run lists, requests and automations usually take five reads. The server reads computer requests for the viewer in one query across visible threads. It scans pending messages in pages of 100, filters their cards before returning them and never splits a message. The client follows the cursor to the end before publishing any count. Changes signalled during that read trigger one more read after it finishes. Each page has 30 seconds to arrive, so a long list on a slow connection can still finish. A timeout hides the count and offers Retry until a signal or a manual retry brings the whole list back. Large automation lists also use batches. The account preference stream signals changes.
- A window resolves its default Space once. Its frame, pages, reads and decisions share the same selection. A link to an unavailable card never selects a different one. The old look ignores the Home card parameter.
- Home can reserve a complete, verified plain email. The account field names the connection and cannot verify its sender address. The undo button, keyboard shortcut and command handler share a local deadline, even when the response is late or lost. The deadline tests cover a pending request, a lost reply and a receipt seen on another device. The server alone can settle the request. All other decisions still go through their card. The card page comes with the look even for an account that left the Dashboard lab off. When the install turned that page off, Home shows no requests at all.
- Home reads today through Calendar only when enabled and past the first day. With one or two bots the same read includes tomorrow. It skips routines already on the bot rows. Narrow changes refresh this read. The greeting and empty state name the Secondfire calendar. A separate local status read with one or two bots identifies an external meeting calendar without contacting the provider. A refusal clears the cached titles. A failed network refresh retains the last known entries with an age and retry. A solid mark means the event ended or is marked done. It does not claim attendance. Only the time axis stops at midnight. The schedule, marks and spoken groups keep the actual end and name the day when it changes. A span touching midnight and covering at least half the local clock shares the calendar shortcut, leaving shorter visits on the axis. For partial days it shows a count and keeps the true range without claiming the whole day. Adjacent marks without room for labels share a target and a spoken interval, even at the last minute of the axis. Customize counts the calendar lane even when there are no bot rows or its first read is pending, stale or failed. The day switch can still hide it. Cover both cases in `appointments/calendar-home.test.tsx`. Opening the old Calendar must not download a shared Home chunk. Check the optimized build with the look off after changing the local day or link helpers. A link carries only an entry and Space id so Calendar resolves the event from its own list. Timeless and overlapping entries stay available in the text schedule.
- `runs.companyTotals` covers the active Spaces this viewer belongs to in the current company. It reuses the visible bot filter, active chat selection and completed task count. An individual belongs to the company headcount once even if they work in several Spaces. No screen consumes these totals or samples yet. The optional preview requests up to eight visible working chats and eight recent results in each Space. Ordinary activity and result reads supply the authorized labels and times before projection. A preview never grants access to a screen or message. A restricted web alias cannot open this view. The shared `companyActivity` read discards a partial result after a local date change, duplicate Space or loss of access. Exercise it with `company-totals.test.ts` and `secondfire-company-requests.postgres.test.ts`.
- `runs.homeResults` counts distinct completed tasks and shows the matching rows. The server resolves today and both Monday-to-Sunday weeks in the viewer’s time zone. The first page carries counts. Each weekly list selects only automation runs in that interval. Both queries reuse the activity visibility SQL. Keep the routine predicate aligned with `routineActorVisibleWhere` and the chat checks with `unread-inbox-chats.ts`. Count direct and member conversations, active groups and linked conversations for the same bot and Space. Keep the business account restriction from `businessVisibleSql` even for a Space owner. As in recent activity, a linked conversation opens its bot without a message jump. Exclude an optional group reply that left no bot message. A confirmed completion counts even when the start time is unknown. Only a retry of a failed job in the same chat and account qualifies. Internal helpers, delegation and setup work do not count. A reserved or missing source, a hidden delivery or a peer receipt cannot supply a title or a jump target. Check with `VERIFY_DATABASE=1 pnpm exec vitest run apps/api/src/threads/secondfire-home-results.postgres.test.ts` against the test database.
- With the new look on, the finished work tile opens the paged list behind the count. The first page carries its own local day and weekly totals. A closed list refreshes just the first page. A different day on the next page restarts the same list. A refusal clears the results and chart, even on a later page. If the read fails before any total arrives, keep the recent chats and a retry. The tile chooser explains why an enabled tile can be absent on a narrower screen. Keep original strings for grouping and show reversing marks in job and chat labels and the last reply. Both week buttons open the matching automation runs and the current week uses the shared calendar label. The chart and list use the same authorized read and time zone. The chart uses the shared `barFill` color. For selected themes, including custom ones, `look-css.ts` mixes the theme's foreground and card. `look.test.ts` checks that all default palette colors have selected-theme equivalents. Changes to `look.ts` can affect the two matches with `ui-tokens` in `scripts/secondfire/checks/lists.txt`. See `apps/web/src/secondfire-look/results/`, `packages/core/src/secondfire-home/home-results.ts` and their tests. Only work with a real message target links to that message. Other results open the visible conversation.
- A number appears only after its read succeeded. A failed read says so and offers a retry. A part with nothing to show is left out.
- A job goes by the name of its automation or by the words of the person who asked. The product starts some jobs with a text for the model: `jobRequest` recognizes those, and Home names them itself. A finished chat shows the bot's last message.
- The Space label for this look lives in `packages/secondfire-brand/src/look/look.ts`. On narrow windows the bottom bar keeps the current section and moves the others into More. Bot names open their chats. In an active bot's tile, finished jobs follow the current card and the writing field stays at the bottom. A free bot alone keeps its recent work next to the field. Wide tiles show the recipient and the message side by side. Long messages scroll in a whole number of lines and fade toward the rest of the text.
- Stop on Home names the displayed run. Its own endpoint checks the same chat and caller under the thread lock, so it cannot cancel a later run. A server without that endpoint rejects the request. Stop in the chat itself keeps its chat-wide scope.
- The amber color and the words «waits for you» appear only when the bot can be waiting for this person alone. Otherwise the bot waits for an answer.
- On the first day an opening question takes precedence over an example. A choice, edit or explicit handoff accepts it. Attaching a file does not. Clearing the box hides the example for this account, Space and chat in the current window. Cancelling dictation restores the untouched example.
- The same first steps and completion count apply before and after the first message. A working mailbox adds a completed row only when the steps have no rewards. A linked meeting calendar can complete the app step. A separate message step remains until the first message is sent. Credit-bearing tasks use only the account checklist. On a failed refresh, the last confirmed state stays on the page.
- Suggested jobs that read mail or calendars require an app grant available to the viewer and bot, including after the checklist is dismissed. The bot’s mailbox and a meeting connection count only towards the checklist. Wait before showing or counting the last connection step. An example transferred to chat stays dismissed for that chat and window after the draft is cleared. The optional source read checks saved grants and policies locally. It never requests mail, events or provider data. Restricted tool assignments and unknown providers get a self-contained suggestion. A remote revocation becomes visible when the saved status changes.
- The box where Home lets a person write to a bot holds the draft of that bot's chat, saved at every key. Only the chat sends it. Dictation appends to that draft with the chat's own voice restrictions. Files picked on Home reach the same chat's picker in memory for review, without being uploaded or saved in history. Concurrent edits remain separate in the same browser under `secondfire.composerCopies.` with the thread key. A restored, unedited draft keeps the original retry nonce. Chat deletion and sign-out remove the saved copies.
- A job that did not succeed shows the reason the app already gives in the chat. **Retry** appears only where the server says the run can be retried.
- On pages other than the chats the frame hosts the search, the settings and the other dialogs, so they open without loading a chat. If the new look cannot load, a notice offers the way back.
- A person can spend the day without opening a chat, so the frame also does there what the chats do for an account. It settles the language, the time zone and the computer of the bots, and says when the credits are over. Both use what the app has already read.
- Beside the page, the new look replaces the chats' sidebar with a list that lies over the page. **Chat** in the bar and Cmd/Ctrl+B open it, and Escape closes it and gives the keyboard back. In a window of at least 1180 points it can be pinned as a column beside every page. The pin and whether a pinned list is open are saved per account under `secondfire.chatList.`. The search and the filter last while the window does, and the list opens where it was scrolled, with the keyboard on the row last focused if that row is in sight. Over a page, the page behind it is inert. Opening, pinning or closing it keeps the draft and the reading place of the chat on screen. Going to another chat opens at its latest message, as without the new look. Escape does not close a pinned list. Opening it reads the roster, the cards and the archived chats, and marks nothing as read. The narrow web keeps the chats' own drawer.
- The list keeps the chats' own menu on each row, the snoozed and archived chats and the pinned pages, and at its end the first steps, the passkey offer and the news. **Activity** under More shows the list of runs with its filters in the same panel. The account menu, with the other accounts and connected apps, is at the avatar in the bar. Rows are ordered by the latest news outside the pinned chats and the saved sections. Not carried over: reordering by dragging (the row menu pins and moves to a section) and the count of unread messages (a dot shows that there are some).
- Only the frame and Home use the classes named `look-*`. The rules that touch other pages are scoped by `[data-look="new"]`, because a loaded stylesheet stays after the switch goes off.

- Motion uses shared timing and stops for reduced motion. The section chooser, the complete lists and the file preview share the dialog timing and a veil for each theme. Lists and previews start with focus on the close button. Each group of bot links uses the shared section heading to name the action once. Menus use a shorter entrance. Hiding the frame stops all motion, including blinks, on the visibility event. Input finishes entrances. Numbers stay still under the working light. For a local voice call the five bars require live audio and a matching run. A remote phone call uses its connected state and connection time. Ringing, a hold, an offline or stale page, reduced motion and a hidden window stop its wave.
- Only Home asks activity for real start times and a flag for a current computer lease. The same visibility rules apply. A known start and end give the day a span. Missing times stay blank. A job links to its chat. Only an explicit Watch in the tile or list requests a screen. Computers in use also appear in the smaller layouts and at the top of the Computers list. Enlarging the type moves a tile down without hiding it. Extra space below the day scales with the type only when the page fits. Earlier labels on the timeline fit between measured spans. The hour labels follow the measured axis, leaving room for the current time.
- Watch loads the frame policy from the existing computer overlay after a click, without adding viewer files to the initial page. It checks the current bot's running, busy computer with `computer.status` before calling `computer.screenUrl` with `preview` and `viewOnly`. No boot, takeover, keyboard, clipboard, reactivation or polling. Keep the existing Pilot viewer checks. Only a same-origin path starting at `/novnc/session/view/` is embedded, with the server's view capability, normal sandbox and expiry. A provider with a separate login stays in the full computer panel. Show one preview in this window. On a lost connection, change of access, covered or hidden tile or closed job, remove the frame. Use the viewer's existing message field only for the connection state of that frame. Never persist a link. The stream may contain a pointer but does not publish pointer coordinates. Run `pnpm exec vitest run apps/web/src/secondfire-look/computer/watch-job.test.tsx` and compare the connection messages with `apps/web/server/novnc-html.ts` if the viewer changes.
- Home reads the files of an expanded mail request only while the person can approve the exact saved send. It rechecks the thread, run and connection. Opening the complete list reuses only the mail already open on Home to identify the recipient and app. The attachment index picks its bytes, including for duplicate names. A five-line paper symbol is shared by the attachment rows and the request summary. It never substitutes for the file preview. A bounded read recognizes inline PNG, JPEG and PDF and counts only verified flat PDF page trees. On a wide tile the paper spans the message and action rows. In a smaller tile the same file opens from its name. An older server, a different file source or an unavailable preview leaves the decision on the existing card.
- With the new look on, the private phone update joins the existing preference stream in `apps/web/src/lib/preferences/secondfire-preferences.tsx`. Home reads the caller’s authorized cards in batches. A connected call replaces its own working row by run ID. Follow-ups include explicit requests and booking changes. Unanswered calls are separate and do not increase that number. Home shares its call list result with the bar. On other pages the bar checks only the current member's outbound access through `phoneCalls.homeAvailable`. It links to voice settings only after an explicit negative answer. Incoming voice availability is independent. Reversing marks are visible in caller names, reasons and button names. Let a paged read finish before catching up with live call changes. Access changes and blocks interrupt it. The call list opens the matching message without dialing. Marking a follow-up handled requires a fresh read and a server recheck. Lost permission clears cached labels. With weekly totals and no saved order, keep callbacks and the chart together in the first four tiles. Without the chart a working desktop keeps priority over callbacks. A chosen order or switch can reveal all remaining tiles. At six, Home fits three tiles per row beside the request on a wide sheet. A smaller three-column sheet reserves a third row for the last two tiles.
- Customize on Home stores the tile order and switches per user and company on this device. Requests stay first, and the day stays below the other tiles. Drag a row or use its move menu. Switches remember choices even when tiles are empty. Unrecognized entries keep their positions and settings for newer windows. Switches save immediately. Only the grid fades, so the chooser still receives the next press. Optional tiles wait up to 30 seconds for the shared company lookup. While waiting, show the queue or placeholders. Failure or timeout uses defaults without saving. A late reply restores the company layout. Hiding the day reserves space below the grid. The remaining rows can shrink on a wide screen.
- The new bar grows from four entries to six after the first job and eight with the third bot. The person can pin sections in More or choose them there and in Settings. Enlarging the type scales More with the bar and keeps the switches inside the scrolling panel. Sections, growth and the symbols-only option are local to the person and Space. Available apps open their pages. A lab that can be enabled opens its settings. The phone opens call history on Home with a link to Voice when calls are unavailable. The computer and automation lists point to the selected bot's existing panels.
- A bot's drawing sets the tint behind its portrait. Home and the complete lists fade only at edges where scrolling reveals more. A visible dot between details also separates them when read aloud. The day beside the first two bots omits the opening question. When only one bot has begun work, a suggestion can open the same creation dialog with an editable name. Hiding suggestions is local to the person and Space.
- The existing avatar catalog also exports the shared job and expression selection. A connection request prefers the supplied app logo on white and falls back to a drawn mark. Icon-only controls have hover and spoken names. The shared brand package exports 24-unit line icons and 16-unit app marks as drawing data. The new frame and Home paint those shapes locally. A mark in a request comes only from the action type or a connection in the shared catalog.
- With the new look on, the frame shares its existing roster with all avatar placements, including chat and groups. Job names and descriptions select one of the shared drawings locally. Unknown jobs keep a simple drawing chosen by bot ID. A saved Secondfire choice or a personal picture wins. Display choices never update the bot.

**Desktop file reader.** The window test checks the actual Electron constructor arguments. It fails if plugins are enabled or the sandbox is removed. Electron omits the plugin flag after launch. The dedicated Linux workflow also watches PDF preparation, Home selection, shared styles and the reader dialog. It builds the web renderer and desktop app. A local fixture serves the build with the installed renderer’s security headers and a proposed email containing a green PDF. After the first page finishes loading, the check selects the new look in the test window and for its account before navigating to Home. It measures green pixels inside the thumbnail and opens the full document with the real control. It saves both screens. Other desktop runs report an explicit skip without a private Xvfb screen. The dedicated job requires both files. The name inventory allows only the two existing Electron launch settings used by the fixture for its temporary profile and loopback renderer. This covers the unpackaged Linux window, with synthetic data and no outside mail service.

**Phone follow-ups.** `phoneCalls.home` and `phoneCalls.finishFollowUp` require the pilot, an enabled phone service, current non-guest Space membership and the caller's own card in a visible conversation. A reserved chat never supplies a call preview or a follow-up action. Read a page of at most 50 visible calls, newest first. Show an unresolved request for a person or a booking change only from the sealed callback plan. Suppress pending handovers, opt-outs, unchecked state and current Space blocks. Separate busy and unanswered calls from requests. Live status and connection time come from the provider events already stored by the call service. The list returns the card label and goal, omitting the number, answers, transcript and outcome. Completing a follow-up uses `lockRows` in the caller's Space. After taking the lock, recheck visibility, the caller, the Space, ended status and `wakePending: false` before recording the handling time in the existing plan. It never dials. No migration. Only a client requesting `homeCalls` on the existing stream receives a content-free signal on its own user and Space scope.

Both the active call and a late handover review use `callback/store.ts` to publish `phoneBlocks` to the whole Space after the refusal commits. A follow-up survives a booked or uncertain appointment. Only an explicit change is labelled as a change. Busy or unanswered attempts expire after seven days. The browser applies the same cutoff on its minute tick, even when the list stays open without a new server event. Follow-ups remain until handled.

**Phone tests.** `pnpm exec vitest run apps/api/src/phone-calls/secondfire-home-calls.postgres.test.ts packages/adapters/src/phone-calls/phone-call-service.postgres.test.ts` with the local trial database. Check trigger placement when the phone service changes how it commits a card, status or handover. Use `dashboardVisibility` and `canReadThreadBlocks` from the database package, as in the dashboard and mail approval path.

### Secondfire files

- `apps/mobile/components/secondfire/look/`
- `apps/api/src/threads/secondfire-home-sources.ts`, `packages/adapters/src/integrations/secondfire-home-sources.ts` and `packages/contracts/src/threads/secondfire-home-sources.ts`
- `.github/workflows/secondfire-reader.yml`
- `apps/desktop/e2e/secondfire-reader.ts`
- `apps/desktop/e2e/secondfire-reader-server.ts`
- `apps/desktop/e2e/secondfire-reader.spec.ts`
- `apps/desktop/src/main/windows/secondfire-reader.test-support.ts`
- `apps/api/src/spaces/secondfire-member-changes.ts` — The account subscription separates member-only topics from the Space for active sessions. Preserve meeting capability and native session checks together with the caller scope.
- `packages/adapters/src/phone-calls/callback/secondfire-call-transition.ts` — The phone service delegates its existing transition transaction here. Keep the thread lock, media lease, no-pending-hangup guard and idempotent card update together. Only the return fields and post-commit notification change. Both callers are below the file size limit and no longer need a shared line allowance.
- `apps/api/src/phone-calls/secondfire-home-calls.ts`
- `apps/api/src/phone-calls/secondfire-home-calls.postgres.test.ts`
- `apps/api/src/phone-calls/secondfire-home-calls.test.ts`
- `packages/adapters/src/phone-calls/callback/secondfire-home-calls.ts` and `packages/adapters/src/phone-calls/callback/secondfire-home-calls.test.ts`
- `packages/contracts/src/phone-calls/secondfire-home-calls.ts`
- `apps/api/src/threads/secondfire-home-activity.ts`
- `apps/api/src/threads/secondfire-home-results.ts`
- `apps/api/src/threads/secondfire-home-results.postgres.test.ts`
- `packages/secondfire/migrations/20270330010000_secondfire_result_audience/migration.sql` — The nullable `homeRoutineAudience` column and the `keep_home_routine_audience` delete trigger sit outside the historical database rename. Run the clean install, upgrade, rollback and reinstall rehearsal after schema changes. Preserve the last audience in the same update that clears the routine link. Do not retain the title or instructions here. Missing historical audiences stay hidden. Recheck `routineActorVisibleWhere`, `deleteSpentRoutine`, `endRoutinePastItsEnd` and `runs.routineId` on upstream changes. Old versions can ignore the column and keep deleting routines. Roll back the reader first and leave the additive migration in place.
- `packages/contracts/src/runs/secondfire-company-totals.ts`
- `packages/contracts/src/runs/secondfire-home-results.ts`
- `packages/contracts/src/runs/secondfire-home.ts`
- `apps/api/src/threads/secondfire-home-mail.ts`
- `packages/adapters/src/approvals/secondfire-card-detail.test.ts` — Exercises both full and cropped scoped calls, the hidden mark warning and mandatory review of the last recipient.
- `packages/adapters/src/approvals/secondfire-mail-attachments.ts`
- `packages/adapters/src/approvals/secondfire-mail-attachments.test.ts`
- `packages/adapters/src/approvals/secondfire-pdf-pages.ts`
- `packages/contracts/src/threads/secondfire-home-mail.ts`
- `apps/api/src/threads/secondfire-home-stop.ts`
- `apps/api/src/threads/secondfire-home-jobs.test.ts`
- `apps/api/src/threads/secondfire-home-requests.ts`
- `apps/api/src/threads/secondfire-company-totals.ts`
- `apps/api/src/threads/secondfire-company-requests.ts`
- `apps/api/src/threads/secondfire-company-requests.postgres.test.ts`
- `apps/api/src/threads/secondfire-home-requests.postgres.test.ts`
- `apps/web/src/lib/calls/secondfire-call-lifecycle.ts`
- `apps/web/src/lib/composer/secondfire-draft-copies.ts`
- `apps/web/src/lib/composer/secondfire-draft-copies.test.ts`
- `apps/web/src/lib/composer/secondfire-draft-review.tsx`
- `apps/web/e2e/shell/secondfire-look.spec.ts`
- `apps/web/src/secondfire-look/`
- `apps/web/src/secondfire-look/chats/` — The chat list of the new look, its state, rows and actions.
- `docs/secondfire/look/` — Screenshots of Home, a proposed document and two bots in the new look. The people, company and work are fictional.
- `packages/adapters/src/routines/secondfire-home-jobs.test.ts`
- `packages/contracts/src/threads/secondfire-home-requests.ts`
- `packages/contracts/src/threads/secondfire-company-requests.ts`
- `packages/contracts/src/threads/secondfire-home-stop.ts`
- `packages/core/src/secondfire-home/`
- `packages/i18n/src/secondfire/home.ts`
- `packages/i18n/src/secondfire/home.test.ts`
- `packages/i18n/src/secondfire/home-first.ts`
- `packages/i18n/src/secondfire/home-words.ts`
- `packages/i18n/src/secondfire/home-words.test.ts`
- `packages/secondfire-brand/assets/look/`
- `packages/secondfire-brand/src/look/`

### Upstream hooks

- `packages/db/src/spaces/organizations.ts` and `packages/contracts/src/spaces/organization.ts` mark the owner's sign-up company in the existing list without returning its slug.
- `apps/mobile/app/index.tsx` makes the regular inbox a tab on a standalone iPhone with the setting on.
- `apps/mobile/lib/inbox/use-inbox.ts` types the app list and Space restrictions already returned by `me`. Neither field is assumed present in an inbox restored from disk.
- `apps/mobile/app/dashboard/index.tsx` can select a pending card from Home's authorized list.
- `apps/mobile/lib/api/mobile-types.ts` keeps optional bot titles and descriptions already in the roster.
- `apps/mobile/lib/native/native.ts` uses the shared palette when the iPhone setting is on and keeps the selected theme for native controls.
- `apps/mobile/app/(settings)/general.tsx` puts the switch below Appearance when an iPhone account is available.
- `apps/mobile/components/bots/group-avatar.tsx` uses the first pair and the 62 percent size from the web.
- `apps/mobile/components/bots/bot-avatar-render.test.tsx` checks the pair, a photo and changing eyes using the same native test setup as the other avatar shapes.
- `apps/web/src/pages/shell/computers/computer-overlay.tsx` re-exports `previewFrame` with the existing viewer. Keep the same dynamic import so the old look does not load extra files.
- `packages/contracts/src/threads/threads-rpc.ts`, `packages/contracts/src/index.ts` and `apps/api/src/routes/threads.ts` register a read-only summary of sources for a visible bot.
- `packages/contracts/src/meetings/calendar.ts` and `apps/api/src/meetings/calendar/calendar-routes.ts` — A request for connection status can include a single boolean for the signed-in person after the existing bot access check. Earlier callers still receive just availability.
- `apps/web/src/pages/space/Calendar.tsx` — Uses the same selection for its own clicks and a verified appointment link from Home. In the new look the two pages share meeting titles based on the calendar source and known platform names.
- `apps/desktop/src/main/windows/app-window.test.ts` — Check the actual application window options before native construction.
- `apps/api/src/phone-calls/phone-call-routes.ts`, `packages/contracts/src/phone-calls/phone-calls.ts` and `packages/contracts/src/index.ts` — Register the caller's list and completion action.
- `apps/api/src/phone-calls/app-phone-calls.ts`, `packages/adapters/src/phone-calls/phone-call-bridge.ts` and `packages/adapters/src/phone-calls/phone-call-bridge.postgres.test.ts` — Pass the same Space events to the live callback as the handover review.
- `packages/adapters/src/index.ts` and `packages/adapters/src/phone-calls/phone-call-service.ts` — Keep thread signals and add one private update when a call, its status or a handover changes.
- `apps/api/src/routes/account.ts`, `packages/contracts/src/spaces/space.ts`, `packages/contracts/src/threads/threads-rpc.ts` and `apps/web/src/lib/query/space-changes.ts` — Scope the optional Home call signal to its caller.
- `packages/ui-web/src/group-avatar.tsx` draws the first two members when the frame provides portraits.
- `apps/web/src/pages/shell/bots/create-bot-dialog.tsx` reads the shared Italian Space label without loading Settings, previews the drawing chosen for a new job and accepts an initial name from `apps/web/src/pages/shell/shell-dialogs.tsx`. `apps/web/src/pages/shell/sidebar/archived-chats.tsx` handles bots outside the live roster.
- `apps/web/src/lib/platform/notification-icon.ts`, `apps/web/src/pages/shell/use-browser-notifications.ts` and `apps/web/src/pages/shell/sidebar/use-desktop-recent-bots.ts` refresh local artwork when switching looks. In the new look the desktop menu shows names immediately. It adds a 32-pixel copy of a saved photo when it arrives and discards late results after a roster or account change. The portrait test uses the installed desktop bridge key to simulate the tray. Its single reference is recorded in the reviewed name list.

- `apps/web/src/components/call/CallCard.tsx` uses the new wave only in the new frame. `apps/web/src/lib/calls/call-session.ts` and `apps/web/src/lib/calls/call-session.test.ts` expose and check the existing playback signal.
- `packages/adapters/src/index.ts` exports the reviewed fields and attachments for the Home read, the first job source check and the routine cleanup used by the Home result tests.
- `packages/contracts/src/threads/threads-rpc.ts` and `apps/api/src/routes/threads.ts` — Register Stop for a single job, a read for one pending mail proposal and the links to the viewer’s requests in other Spaces.
- `packages/testkit/src/product/authorization.test.ts` — Checks access to Stop, completed tasks, Home calls, the mail read, first-job sources, company links and company totals, and compares the exact automations visible to the owner and a peer without assuming a bot order.
- `packages/adapters/src/runs/lifecycle/thread-stop.ts` — Scope the existing cancellation of one routine run to a selected job in the same chat. `packages/adapters/src/runs/tools/freefall/secondfire-pilot-stop.postgres.test.ts` checks the job, chat and caller.
- `packages/contracts/src/runs/runs.ts`, `packages/contracts/src/runs/runs-rpc.ts`, `apps/api/src/routes/content.ts` and `apps/api/src/threads/runs.ts` — Add optional Home details to the existing list of visible jobs. Register the completed task and company total reads and reuse the activity predicate. `packages/contracts/src/index.ts` exports the shared contract.
- `packages/contracts/src/threads/dashboard.ts` and `apps/api/src/threads/dashboard.ts` — Add optional paging and a viewer-specific list to the existing dashboard. Export the company request types. Share thread visibility with the read for one mail proposal.
- `apps/web/src/lib/query/rpc.ts` and `apps/web/src/components/call/CallLayout.tsx` — Follow the selection of this window, including the default Space.
- `scripts/secondfire/checks/limits.json` — Retire the size allowance after separating sign-out from in-session call handling.
- `apps/web/src/lib/calls/call-session.ts`, `apps/web/src/pages/shell/use-space-switch.ts` and `apps/web/src/lib/spaces/organizations.ts` — Confirm a switch during a call and let the existing call client close it before leaving.
- `apps/web/src/pages/shell/create-delete-dialogs.tsx` — Use the Space label of the new look only when that look is on.
- `apps/web/src/lib/composer/composer-draft.ts`, `apps/web/src/pages/shell/composer/composer.tsx` and `apps/web/src/pages/shell/composer/composer.test.tsx` — Follow draft changes in other windows, preserve a recovered send's identity and keep competing edits for review. The chat picker also accepts files selected on Home for that exact draft.
- `apps/web/playwright.config.ts` — Runs the browser test on every pull request.
- `apps/web/public/theme.js` — Sets the look before the first paint.
- `apps/web/src/App.tsx` — Gives the app's bare address to Home, keeps the frame around every app page and holds the current route while confirming an unsaved email edit. The chats stay mounted when the look changes. Home uses the same lazy call layout as other routes. The app test keeps the call runtime registration active for Space switches.
- `apps/web/src/App.test.tsx` and `apps/web/src/call-routes.test.tsx` — Include the Space selection event in the existing route tests for the original look.
- `apps/web/src/components/WindowChrome.tsx`, `apps/web/src/lib/platform/desktop.ts`, `apps/web/src/lib/pages/page-header.ts` and `apps/web/src/pages/settings/PeerMessagesOverlay.tsx` — Move the desktop window controls to the frame, except in full-screen panels.
- `apps/web/src/components/account/OnboardingChecklist.tsx` — Shares the dismissal of the first steps with Home.
- `apps/web/src/lib/bootstrap.ts` — Skips the first chat read when the page opens on Home and adds the card page to the enabled labs.
- `apps/web/src/lib/pages/pages.ts` — Paints a page built by a bot again when the look changes.
- `apps/web/src/lib/preferences/bots-sidebar-pref.ts` and `apps/web/src/pages/shell/resizable-side-panel.tsx` — Leave the chats the room the bar takes.
- `apps/web/src/lib/preferences/ui-appearance.ts` and `apps/web/src/lib/preferences/ui-appearance.test.ts` — Use the frame color in the browser bar. When a storage notification arrives without media query support, use the same dark fallback as at startup.
- `apps/web/src/lib/spaces/last-chat.ts` — Exports the last chat for the bar and for the way back from Home.
- `apps/web/src/pages/shell/sidebar/use-space-roster.ts` and `apps/web/src/pages/shell/shell-dialogs.tsx` — Share the chats' roster and dialogs with the frame.
- `apps/web/src/pages/settings/AccountSettingsOverlay.tsx` — Shows the look and bar settings under Appearance and opens the account name editor from the profile.
- `apps/web/src/pages/shell/use-right-panel.ts` — Honors a request from the bar to open the selected bot's automation list or its settings with the computer card, and one from the chat list to open a chat's settings or a new group.
- `apps/web/src/pages/settings/settings-nav.ts` and `apps/web/src/pages/settings/SpacesSettingsPanel.tsx` — Use the same Italian Space label in the menu, title, description and creation button as in the new bar.
- `apps/web/src/pages/shell/app-rail.tsx` — Draws the frame in place of the rail around the same page element.
- `apps/web/src/pages/space/Dashboard.tsx` — Opens the card named in the address. In the new frame it shares Home’s request badges and passes a compact attachment list to the optional slot after the answer controls in `AskCard.tsx`. Chat keeps its existing order.
- `apps/web/src/pages/shell/chat/message-view.tsx` and `apps/web/src/components/messages/AskCard.tsx` — A pending question in chat can show the same files as Home. It must match the thread, message, run, effect and displayed detail already in the frame’s list. The original block index comes from that list, never the filtered transcript. When files arrive, a shared event listener applies the follow rules only to the containing chat so the buttons stay in view without moving a reader who scrolled back.
- `apps/web/src/styles.css` — Loads the shared values.
- `apps/web/src/pages/shell/sidebar/sidebar-layout.tsx` and `apps/web/src/pages/shell/use-shell-shortcut-actions.ts` — Beside the page, leave the sidebar out, give its width back and send its shortcuts to the chat list.
- `apps/web/src/pages/shell/sidebar/shell-sidebar.tsx` and `apps/web/src/pages/shell/sidebar/sidebar-footer.tsx` — Share the account menu with the avatar in the bar, and draw nothing where the list takes the sidebar's place.
- `apps/web/src/pages/shell/shell-dialogs.tsx` — Registers the confirmation dialogs too, so the list's menu opens the set on screen.

## `home-send` — Five seconds to cancel a reviewed email

A person can reserve one approval for one complete, verified message. The server holds the ordinary card open for five seconds. The reservation cannot send mail itself. The ordinary answer transaction still checks the run, user and pending action and the existing executor still checks the saved arguments and claims the approved effect once. An approval is not delivery.

**Activation.** The Home client is optional. Only a signed-in session in a pilot installation with the dashboard enabled can request a reservation. The offer is limited to one named account, one recipient and plain text, with at most one supported inline attachment returned for review. A changed connection, card, recipient, file, session, membership or deadline prevents release. Unattended requests without a known deadline stay on the original card. Payments, hidden copies, permanent grants, group requests and batches stay there too.

**Migration.** The columns, receipt and permissions live in one transactional block so the migration runner can retry a lock conflict. The database guard is deferred until the previous release has left its return window. Without an enforced guard Home never offers reservations. The regular read returns the same attachment-only response, without the account or deadline. Update workers before exposing the new control. The receipt contains no draft or token. The migration grants access to the existing database role, recorded in the reviewed name list. Separating approval fields removes the previous size allowance for `thread-ask.ts` from `scripts/secondfire/checks/limits.json`.

**Rollback.** First stop accepting reservations. Keep the current API, cancellation route and release worker running until outstanding holds have settled. Before reverting any of them, check as the database owner that both `SELECT count(*) FROM pilot_home_sends WHERE state = 'held'` and `SELECT count(*) FROM external_effects WHERE "homeSendId" IS NOT NULL` return zero. Do not remove the guard to unlock an approval. With an open hold and the guard present, the previous writer fails to approve and can deny without settling the receipt. Rehearsed against `d6ae667a86`.

**On Home.** The full letter shows the connection name, recipient, subject, body and the same file. A warning appears above the subject beside any preview. Marked requests stay on the original card for approval. The editor uses the shared `MarkedField` and submits only the visible corrected draft. Comparisons, first steps, the requester in the greeting, day rows, reminders and the undo label use display copies. The connection name comes from the saved app settings and can change. A clipped letter or missing preview keeps the card link. A second device can take over the same undo. The strip stays available across navigation and follows the original Space. An unconfirmed result never says the mail was sent. The reminder stays on this device for this person, Space and message. A short confirmation lets the person undo it with a click or the system shortcut outside text fields. It neither changes the deadline nor clears the request. During the wait, a compact row replaces the approved letter. The editor keeps a verified attachment next to the fields. UI tests cover clipping at the instant of the click, cancellation in flight, and another device opening a held request.

**Editing and reminders.** Home holds the editor above the changing cards. Resolve chat visibility and shortcut labels in the optional Home code. The receipt host stays mounted across navigation without pulling chat and keyboard code into another startup chunk. In `home-decisions.ts`, the shared `createListeners` primitive notifies subscribers when a receipt changes or is dismissed. It watches the original proposal, preserves unsaved input across reflows and failed reads, and blocks sending until the editor closes. A changed proposal stays copyable without permitting a stale save. A later network failure cannot erase the warning. Editor alerts and postponed deadlines use the same contrast adjustment as request labels. See `apps/web/src/secondfire-look/decisions/contrast.test.ts`. Browser Back and Forward restore the original history entry before asking to discard edits. In `decisions/decide.test.tsx`, check the rendered section and the Automations dialog as well as the address before editing. The same confirmation guards links and the entire Space switch before selecting another RPC scope. Reloading or closing a tab uses the browser prompt. Recheck the router adapter in `decisions/edit-navigation.tsx` if BrowserRouter changes its navigation context or history indices. Only the Home request page with Pilot enabled reads reminder deadlines, in one query restricted to actionable cards and the exact effect, run, person and Space. Even a direct Home query omits the field and the additional read on a disabled installation. Short and long cards use the earlier known deadline. The shared timeout hook wakes once at each threshold within the final minute. Send retires five seconds early and saving stops at expiry. The test checks the final millisecond before the threshold as well as the change of controls at it. A postponed card follows active questions. A send still invalid after the release grace period offers a fresh attempt. A local send focuses Undo and a reservation found on another device leaves keyboard focus alone. While the chat list overlays the page, Undo stays above it. The second press of a double click cannot move focus or choose a replacement action.

**Result of a correction.** On successful execution of a corrected email the bot gets `emailFieldsChangedByUser` with only the names of the fields that differ from its proposal. The same receipt is persisted for a retry. The result adds no addresses, body, subject or file. Errors, unchanged messages and other connector results keep their original shape.

**Correcting a proposal.** A signed-in owner can change a simple message before reserving it. The replacement detail uses the same `markCardText` as an initial approval. Typed codes stay distinct from invisible marks and message content is unchanged. A new pending message replaces the old ask inside the same transaction. The old message cannot answer the new one. The connection, effect, file and deadline remain unchanged. A file keeps its original recipient. A plain message without a file can use a new single address. Multiple addresses and hidden writing direction changes keep the ordinary decision path. The executor accepts the exact saved turn or the corrected version and hands only the corrected arguments to the transport. Verify both direct and catalog replay with the Gmail send confirmation tests and concurrent revisions with PostgreSQL.

**Recovery.** The revision binds the exact persisted proposal, account, author and source card. The same key works from another device of the same person. A cancellation can arrive before creation. Cancellation rotates the revision and the old receipt remains readable. PostgreSQL time at the start of the cancellation transaction decides the cutoff. The tests set its exact relationship to the deadline at 200, 4,999 and 5,000 milliseconds. The local process attempts release directly. A keyed Graphile job saved with the receipt recovers a crash. An ordinary refusal cancels the receipt and denies the action in the same transaction, up to the point where authorization commits. Thirty seconds after the release time, a status check, another reservation, a cancellation or an ordinary approval attempt can retire the hold even if both release paths stopped. An old tap cannot authorize the stale request. A new approval is required.

**Upstream changes.** Compare changes to `canReadThreadBlocks` in `apps/api/src/threads/thread-message-pages.ts` and `dashboardVisibility` in `apps/api/src/threads/dashboard.ts` with `packages/db/src/threads/approval/secondfire-visibility.ts` on every update. Keep one implementation in the database package because both the API and the independent release worker enforce it. Preserve the requesting user on connection blocks, bot visibility, private member and business threads, archived groups and the external conversation and side chat exclusions. Also reconcile the thread lock, run owner, pending ask, effect status and answer transaction in `packages/db/src/threads/thread-ask.ts`.

**Test.** Run `pnpm exec vitest run packages/adapters/src/approvals/home-send packages/adapter-kit/src/background-jobs.test.ts` with the disposable PostgreSQL database and `VERIFY_DATABASE=1`. Also run the protected RPC, dashboard, thread answer and job handler tests. Check a double gesture, simultaneous devices, a cancellation overtaking creation, changed bytes under one name, revoked access, expiry and recovery with a stopped worker. Run `pnpm exec vitest run --project processes packages/adapters/src/runs/tools/secondfire-freefall-gate.test.ts` to check that the paused effect stores the same deadline as its scheduled expiry for both a shortened confirmation and a regular Pilot card.

### Secondfire files

- `packages/secondfire/migrations/20270329000000_secondfire_home_send/migration.sql`
- `packages/db/src/database/secondfire-space-migration.ts` and `scripts/checks/secondfire-install.test.mjs` — Retry only a reviewed single block after a lock timeout.
- `packages/secondfire/migrations/20270329000001_secondfire_home_send_guard/migration.sql`
- `apps/api/src/cli/space-transfer/secondfire-transfer-tables.ts` stops exports and deletion during a hold. Settled receipts stay with the source.
- `packages/adapters/src/approvals/home-send/`
- `apps/api/src/threads/secondfire-home-requests.postgres.test.ts` covers the original read, a disabled pilot and a full review.
- `packages/db/src/threads/approval/secondfire-home-send.ts`
- `packages/db/src/threads/approval/secondfire-visibility.ts`

### Upstream hooks

- `packages/db/prisma/schema.prisma` — Optional hold, revision and expiry on the original effect.
- `packages/db/src/index.ts`, `apps/api/src/threads/dashboard.ts` and `apps/api/src/threads/thread-message-pages.ts` — Share the existing card visibility rules with release.
- `packages/db/src/threads/thread-ask.ts` — Check the current hold and settle it in the answer transaction.
- `packages/adapters/src/runs/tools/run-tools-integrations.ts` — Include the saved mail correction in a claimed effect's result before persistence.
- `packages/adapters/src/approvals/approval-expiry.ts` and `packages/adapters/src/runs/tools/run-tool-gate.ts` — Keep the actual expiry scheduled when the card is created.
- `packages/adapter-kit/src/background-jobs.ts` and `packages/adapters/src/runs/wakeups/background-job-handlers.ts` — One keyed backup that acts for the run owner.
- `packages/adapter-kit/src/background-jobs.test.ts`, `packages/adapters/src/runs/wakeups/wakeup.test.ts`, `packages/adapters/src/runs/wakeups/wakeup.postgres.test.ts` and `packages/adapters/src/runs/wakeups/wakeup-graphile-host.test-support.ts` — Include the release handler in the complete job fixtures.
- `packages/contracts/src/threads/dashboard.ts`, `packages/contracts/src/threads/threads-rpc.ts`, `packages/adapters/src/index.ts` and `apps/api/src/routes/threads.ts` — Register review, reservation, cancellation and status next to the Home document read.
- `packages/testkit/src/product/authorization.test.ts` — Require authentication for the new call.

## `database-rename` — Offline database cutover

**Activation.** Owner-approved downtime only. Drain requests, stop every API and worker, back up and rehearse a restore. Run the previous revision's memory preflight before the rename (from commit `614346b99d` when Stage 4 is not already installed) and this revision's afterwards. Apply `20270309000000_secondfire_database` through the usual migration command, then start only matching binaries. Do not mix versions: the SQL names, transaction settings and advisory locks change together. No data copies, duplicate triggers or compatibility views. If the migration fails, inspect PostgreSQL logs for the real error, fix the cause, verify the old table names remain intact, run `prisma migrate resolve --rolled-back 20270309000000_secondfire_database`, and retry. Do not add new `secondfire_` database objects while the rollback window is open; open-branch migrations must carry a timestamp after `20270309000000` and use the new names.

**Rollback.** Stop all writers again. Run `node scripts/secondfire/database-rollback.mjs > rollback.sql`, inspect it, then `psql -X -v ON_ERROR_STOP=1 -f rollback.sql` as the migration owner on the intended database before starting the previous build. That transaction also marks the completed migration rolled back. Keep the durable task identifier, job key, encryption context and import inputs unchanged. Both signal topics feed one in-flight attempt and one cross-process lease.

**Test.** `EXPECT_DOCKER=<name> node scripts/secondfire/check-database.mjs` (local PostgreSQL 18 image, never on a server that runs the real site, also executed in `.github/workflows/secondfire-checks.yml`). The migrations of upstream v0.40.0 are listed in `release-migrations.json`, with their fingerprint, so no upstream tag or branch is needed. The migration and rehearsal still name the old prefix explicitly and are counted, not exempted.

### Secondfire files

- `packages/secondfire/migrations/20270309000000_secondfire_database/migration.sql`
- `scripts/secondfire/database-rollback.mjs`
- `scripts/secondfire/check-database.mjs`
- `scripts/secondfire/rehearsal/migration-files.mjs`
- `scripts/secondfire/rehearsal/pending-drops.mjs`
- `scripts/secondfire/database-fixture.sql`
- `scripts/secondfire/release-migrations.json`

## `memory` — Notes and memory

Read both generations of document labels and sync notifications. Check restricted results before deduplication and ranking. Before switching writers, drain work and seeds, check for stopped transfers and open imports, stop both services and back up Arkbrain. Run the tenant-scoped label script first without committing, then apply it; reverse it before rolling back the application.

**Persistent name exceptions (still counted).** Keep `koala-base-import` and its table inputs (including `koala_pilot_memory_entries`) and the proposal hash input `koala-team-learning` to avoid duplicate imports and proposals. Keep `koala_space_id` and `koala_visibility` for private data isolation and erasure. Keep `koala-memory-archive:` as authenticated encryption context for existing archives. Do not rotate retry keys (`koala-keeper:`, `koala-writer:`, `koala-program:`, `koala-johnny-answer:`) or shared lock names during a rolling update.

Internal members use base notes. An organization owner can connect Arkbrain for room-scoped recall and versioned memory documents.

The move review lists each document by title and shows its type, space and reason in secondary text. The settings route offers archive restoration only from a readable settings object.

**Activation.** Base notes open from agent settings. `SECONDFIRE_LIVE_MEMORY_MODEL=1` lets the hosted decision model pick notes during tool work, off by default with the Pilot build. With `SECONDFIRE_PILOT=1`, the owner connects Arkbrain under Organization settings. The Memory page shows sheets, rules and proposals for internal members of a connected organization. A pending directory update blocks memory access for the affected member. A temporary outage leaves a notice in the turn and disables note writes. Web and Electron request consent when an external model needs memory. The member can grant or withdraw it and download their own ZIP in General settings. The owner can download the ZIP of the organization’s linked Arkbrain people and spaces from Organization settings. Mobile callers use the same consent check in turns and can manage consent and download archives in the web app.

**Migrations.** `20270130060000_koala_memory`, `20270130160000_koala_base_memory`, `20270130170000_koala_erasure_receipt_space_name`, `20270130190000_koala_organization_memory`, `20270130200000_koala_memory_sync_state`, `20270130210000_koala_arkbrain_documents`, `20270130220000_koala_arkbrain_lifecycle`, `20270130230000_koala_arkbrain_deferred_purge`, `20270130240000_koala_memory_migration`, `20270130260000_koala_arkbrain_loopback`, `20270130270000_koala_arkbrain_rejoin_lock`, `20270131000000_koala_arkbrain_import_receipts` and `20270131010000_koala_arkbrain_external_consent`.

**Tests.** `pnpm exec vitest run packages/adapters/src/providers/memory/arkbrain packages/adapters/src/memory/memory-context.test.ts packages/adapters/src/runs/tools/run-tools-memory.test.ts packages/adapters/src/runs/tools/run-tools-integrations.test.ts`. See [Local trial database](LOCAL-DATABASE.md) for the application login. Set `SECONDFIRE_TEST_ARKBRAIN_URL` and `SECONDFIRE_TEST_ARKBRAIN_KEY_FILE` for Studio Acero against Arkbrain `f39823d`. Set `SECONDFIRE_TEST_ARKBRAIN_OWNER_DSN` for the real lock and batch timeout case on a disposable Arkbrain database. The separate migration suite needs `SECONDFIRE_TEST_ARKBRAIN_SECOND_KEY_FILE` for a second, empty tenant. See [Connect a local Arkbrain](arkbrain-socket.md) for the real socket test.

**Decision.** Wiki `decisioni.md`, 9 December 2026, “Koala Team memory: base like upstream, Arkbrain as external memory”. The organization directory uses Arkbrain 1a and the document store uses 1b. Current notes use level 1 with a level 1 ceiling. Private recommendations are proposed to the group using the private-room agent, and approval publishes them as separate bot notes. Sheets and rules are editable by the author or group manager. New bots stage an initial document for the directory worker to seed with the author's credential. The organization stores human credentials when Arkbrain issues them. Existing links without a saved human key claim one reissue under the organization lease. Access stays closed if the reissue cannot be confirmed and stored. Arkbrain validation errors and transfers in progress use stable codes and localized copy.

Fresh and resumed turns use the key for their verified model location. The main model and every applicable fallback must use organization OpenAI-compatible connections with the same declared location. A tenant must allow enclave access before Koala provisions or uses an enclave key. Directory catch-up adds missing enclave keys to existing connections. A level 3 response marks its thread Reserved even when the model location blocks the read. The marker covers later turns, compaction and tool calls. The runtime verifies both the turn's location and the actual model before sending Reserved memory. External agent keys are capped at level 2. Space model-level blocks cap external and enclave keys at level 0. Pause and deactivation retain keys and memberships. Pausing also clears the agents' grants. Membership removal revokes the associated agents. Reconciliation respects HTTP 429 Retry-After and delays authentication, missing records and incomplete cleanup for one minute. Organization settings show when sync is delayed.

Arkbrain 1d keeps event replay fingerprints, reports deleted events without recreating them, and returns a content-free receipt when the author can no longer read the event. Koala respects Retry-After and accepts HTTPS, HTTP on loopback and local Unix sockets. A public deployment can terminate TLS at one local proxy that overwrites the forwarded headers. Person exports have a 120-second deadline. Other calls have 15 seconds per attempt. Exclusive calls retry `503 tenant_busy` at most twice after the requested delay. Event purge also retries `503 unavailable`. Person exports and erasures of the same Arkbrain person share a PostgreSQL lock.

The installer authorizes exact Unix socket paths with `SECONDFIRE_ARKBRAIN_ALLOWED_SOCKETS` or exact numeric origins with `SECONDFIRE_ARKBRAIN_ALLOWED_PRIVATE_URLS`. The client checks that a listed socket and all its parents are free of symbolic links. The optional [socket override](arkbrain-socket.md) supplies the directory and group to the API and worker. The Arkbrain lists are separate from connector, model and voice policies.

The endpoint tests also cover refusal of unlisted loopback with MCP enabled, an explicitly listed private hostname, and a listed path that is not a socket.

Clearing a chat or deleting a bot records a purge in the same transaction, including during transfers. The worker purges per author. Koala writes private events in the group's scope with a null group ID and marks private events and documents with the Koala space ID and private visibility. On departure, the membership link blocks writes and records cleanup progress. Sync drains writes, revokes the departing member's agent keys and purges private events with the person key while access remains. The admin key purges the remaining private events and then private documents with their revisions. Both event variants continue until `remaining` is zero. Loss of the person key, a pause, deactivation or external membership removal leaves the administrative purge available. The cleanup holds the rejoin lock and checks document purge receipts before removing the membership. Older contents identifiable by `spaceId` can still be cleaned. When a human key can still read older private data, Koala can also mark legacy documents and delete legacy events by ID. Person erasure preserves shared content. Koala hashes the received body of masked notes and handles both masked writes and a classifier refusal on retaining tenants.

Connecting Arkbrain moves Base memory in batches of at most 100 documents, 1,000 revisions and 8 MiB. Longer histories use consecutive parts with the same import key. The tenant-wide check includes archived content, facts and open imports. Koala records its import keys before sending them. A stopped, unactivated move on the same tenant cancels its open imports and rolls back its completed imports before a fresh copy. A changed import stops the move for review. Directory sync during migration leaves retired remote content intact. The move hashes received masked revisions and verifies the published copy and encrypted archive before removing Base rows. Memory writes wait during the move. The owner can bring memory back to Base, which keeps level 3 content in a separate encrypted archive, or disconnect cold and restore the archive. A group note visible to one person returns as a private note. A missing group or person export stops the return. First notes staged during the return are counted with the returned memory. Imports of agents and accounts remain closed while Arkbrain holds memory.

The consent request belongs to a member’s external agent credential for a space and room type. Only that member’s human key can grant or withdraw it. A denied turn runs without those memories and names the reason. The ZIP reads the current data from Arkbrain using an admin credential after Koala checks ownership or selects the caller’s own person record.

### Secondfire files

- `apps/web/src/pages/settings/secondfire-memory-feedback.test.tsx`
- `apps/web/src/pages/settings/secondfire-memory-privacy.tsx`
- `apps/web/src/pages/settings/secondfire-memory-privacy.test.tsx`
- `apps/api/src/account/secondfire-memory-archive.ts`
- `apps/api/src/account/secondfire-memory-archive.test.ts`
- `apps/secondfire/docker-compose.arkbrain-socket.yml`
- `docs/secondfire/arkbrain-socket.md`
- `packages/secondfire/migrations/20270131010000_koala_arkbrain_external_consent/migration.sql`
- `packages/i18n/src/secondfire/memory-errors.ts`
- `packages/i18n/src/secondfire/memory-fields.ts`
- `apps/web/src/components/models/secondfire-memory-fields.test.tsx`
- `apps/secondfire/memory-host.tsx`
- `apps/secondfire/memory-page.tsx`
- `apps/web/src/pages/settings/memory-document-label.test.ts`
- `packages/db/src/spaces/space-memory-copy.test.ts`
- `packages/db/src/spaces/space-memory-copy.ts`
- `packages/secondfire/migrations/20270130060000_koala_memory/migration.sql`
- `packages/secondfire/migrations/20270130160000_koala_base_memory/migration.sql`
- `packages/secondfire/migrations/20270130170000_koala_erasure_receipt_space_name/migration.sql`
- `packages/secondfire/src/memory/`

- `apps/api/src/routes/secondfire-organization-memory.ts`
- `apps/mobile/components/secondfire/organization-memory.tsx`
- `apps/web/src/pages/settings/SecondfireOrganizationMemorySettings.tsx`
- `packages/adapters/src/models/secondfire-model-location.ts`
- `packages/adapters/src/models/secondfire-organization-model-location.ts`
- `packages/adapters/src/providers/memory/arkbrain/`
- `scripts/secondfire/memory-preflight.sql`
- `scripts/secondfire/memory-labels.sql`
- `packages/adapters/src/runs/assembly/secondfire-memory-turn.ts`
- `packages/adapters/src/runs/assembly/secondfire-turn-choice.ts` — Gathers the turn's company model and its disabled tools for guests and memory.
- `packages/secondfire/migrations/20270130190000_koala_organization_memory/migration.sql`
- `packages/secondfire/migrations/20270130200000_koala_memory_sync_state/migration.sql`

- `apps/api/src/cli/space-transfer/secondfire-memory-transfer.ts`
- `apps/api/src/routes/secondfire-memory-documents.ts`
- `apps/mobile/components/secondfire/api.ts`
- `apps/mobile/components/secondfire/memory.tsx`
- `packages/adapters/src/memory/secondfire-conversation-retention.ts`
- `packages/adapters/src/memory/secondfire-memory-errors.ts`
- `packages/adapters/src/memory/secondfire-memory-http.ts`
- `packages/adapters/src/memory/secondfire-memory-query.test.ts`
- `packages/adapters/src/memory/secondfire-memory-tools.ts`
- `packages/adapters/src/memory/secondfire-memory-tools.prompt.ts`
- `packages/adapters/src/memory/routing-memory-store.ts`
- `packages/db/src/bots/secondfire-memory-seed.ts`
- `packages/secondfire/migrations/20270130210000_koala_arkbrain_documents/migration.sql`

- `packages/db/src/threads/secondfire-memory-cleanup.ts`
- `packages/secondfire/migrations/20270130220000_koala_arkbrain_lifecycle/migration.sql`
- `packages/secondfire/migrations/20270130230000_koala_arkbrain_deferred_purge/migration.sql`
- `packages/secondfire/migrations/20270130240000_koala_memory_migration/migration.sql`
- `packages/secondfire/migrations/20270130260000_koala_arkbrain_loopback/migration.sql`
- `packages/secondfire/migrations/20270130270000_koala_arkbrain_rejoin_lock/migration.sql`
- `packages/secondfire/migrations/20270131000000_koala_arkbrain_import_receipts/migration.sql`

### Upstream hooks

- `packages/adapters/src/secrets/secret-cleanup.postgres.test.ts` — Expects the sealed bytes of the memory archives, whose key is a row of `secrets`.
- `packages/adapters/src/memory/memory-provider-descriptor.ts` — Names Secondfire in the notice about the copies that the memory service keeps.
- `apps/web/src/pages/Shell.tsx` — Opens General settings from the memory consent request.
- `apps/web/src/pages/shell/chat/chat-column.tsx` — Surfaces the request above the composer.
- `apps/web/src/pages/settings/SettingsOverlay.tsx` — Mounts memory privacy settings with the parent bound space.
- `apps/web/src/lib/pages/artifact-open.ts` — Shares the existing Blob download helper with memory archives.
- `apps/api/src/account/account-deletion.ts` — Erases linked people before local account teardown.
- `apps/api/src/spaces/space-deletion.ts` — Checks the Arkbrain group deletion outcome before removing local content.
- `packages/adapters/src/memory/conversation-memory.ts` — Retains private-room turns with the member's room credential.
- `packages/adapters/src/memory/conversation-submission.ts` — Prepares the same turn for the immediate hand-off, also in a member's private chat.
- `packages/adapters/src/runs/tools/run-tools-memory.ts` — Supplies stable call identity and displays semantic event write outcomes. Upstream now refuses hidden values before a provider write.
- `packages/db/src/threads/events.ts` — Stages the cleared chat generation in the write transaction.

- `apps/web/src/components/models/ProviderSettingsForm.tsx` — Translates the note search setting that the server describes in English, and shows under the switch that the provider keeps its copies.
- `apps/mobile/app/(settings)/memory.tsx` — Displays a localized recovery action if a personal key needs reissuing.
- `apps/api/src/cli/space-transfer/transfer-export.ts` — Refuses transfers with connected organization memory.
- `apps/api/src/routes/memory.ts` — Routes note settings and the Markdown export through the organization store, and hides notes of restricted bots the member cannot see.
- `apps/api/src/routes/secondfire-memory-documents.test.ts` — Checks that a selected bot's notes stay hidden.
- `apps/mobile/app/(settings)/memory-note.tsx` — Displays document write outcomes.
- `packages/adapters/src/memory/memory-query.ts` — Sends notes and queries to the embedding endpoint only on turns classified external. Local, enclave and unclassified turns, including Spaces without organization memory, stay on keyword search. A separately configured embedding endpoint has no location guarantee.
- `packages/adapters/src/memory/memory-query.test.ts` — Marks the upstream semantic search cases as external turns.
- `packages/adapters/src/memory/memory-context.ts` — Reports temporary note unavailability and missing consent to the turn.
- `packages/adapters/src/memory/memory-suggestions.ts` — Directs organization proposals to Memory.
- `packages/adapters/src/runs/assembly/run-instructions.prompt.ts` — Provides the live-turn notices for memory outages and missing consent.
- `packages/adapters/src/runs/assembly/run-runtime.ts` — Supplies room-key document operations and verifies the actual model for Reserved threads.
- `packages/adapters/src/runs/turn/run-model-turn.ts` — Adds the notice to the current message.
- `packages/contracts/src/bots/bot-memory.ts` — Carries the document write flags to Settings.
- `packages/db/src/bots/bot-repository.ts` — Stages the initial document in an organization with connected memory.

- `apps/api/src/cli/space-transfer/space-transfer.postgres.test.ts` — Updates the transfer test with the Italian starter title.
- `apps/mobile/app/(settings)/account.tsx` — Shows workspace pages and help independently and keeps shared notes accessible alongside connected Memory.
- `apps/web/src/pages/settings/SharedNotesSettings.tsx` — Distinguishes Archive from archived agents and translates the note titles.
- `apps/web/src/pages/space/KnowledgeSection.tsx` — Translates Archive and archived agents as separate entries.
- `packages/db/src/account/bootstrap-user.ts` — Skips base account notes when organization memory is connected.
- `packages/db/src/spaces/spaces.ts` — Seeds the base Space notes only when organization memory is disconnected.

- `apps/api/src/app.ts` — Routes notes and starts the memory directory listener.
- `apps/api/src/auth/request-session.ts` — Mounts organization memory settings and supplies document access.
- `apps/api/src/routes/organization-model-connections.ts` — Seals the organization model location declaration.
- `apps/api/src/routes/shared.ts` — Adds Memory to the current organization’s navigation when linked.
- `apps/mobile/app/(settings)/(secondfire)/secondfire-workspace.tsx` — Opens the connected Memory page.
- `apps/mobile/lib/spaces/organization-settings.test.tsx` — Keeps native menu dependencies out of the organization form fixture.
- `apps/mobile/app/(settings)/organization/index.tsx` — Mounts native organization memory settings.
- `apps/web/src/pages/NavLinkPage.tsx` — Opens the connected Memory page.
- `apps/web/src/pages/settings/OrganizationSettingsPanel.tsx` — Mounts organization memory settings.
- `apps/worker/src/index.ts` — Routes notes and starts the memory directory listener.
- `packages/adapter-kit/src/background-jobs.ts` — Registers the directory recovery task.
- `packages/adapter-kit/src/background-jobs.test.ts` — Provides the new handler in the test fixture.
- `packages/adapter-kit/src/memory/memory.ts` — Declares room-scoped recall and read-only provider capabilities.
- `packages/adapter-kit/src/types.ts` — Carries the verified model location and private member context.
- `packages/adapters/src/index.ts` — Exports organization memory wiring.
- `packages/adapters/src/memory/memory-http.ts` — Allows the directory HTTP verbs and bounded document error codes; raises the response cap for admin exports.
- `packages/adapters/src/memory/memory-provider-factory.ts` — Prefers the linked organization over per-space and account providers.
- `packages/adapters/src/models/model-connect.ts` — Exports location serialization for managed model setup.
- `packages/adapters/src/models/model-secret.ts` — Reads and seals an explicit model location.
- `packages/adapters/src/runs/assembly/run-assembly-capabilities.ts` — Hides note tools when level blocks apply or the note store is unavailable.
- `packages/adapters/src/runs/assembly/run-assembly-history.ts` — Skips hidden notes and keeps native recall and archive lookup off for hidden, unavailable or unconsented notes.
- `packages/adapters/src/runs/assembly/run-assembly-records.ts` — Carries room and model information into recall.
- `packages/adapters/src/runs/assembly/run-assembly.ts` — Verifies model selection and fallbacks before linked memory loads.
- `packages/adapters/src/runs/assembly/run-model-fallbacks.ts` — Allows fallback loading before capabilities are finalized.
- `packages/adapters/src/runs/wakeups/background-job-handlers.ts` — Retries directory synchronization.
- `packages/adapters/src/runs/wakeups/wakeup-graphile-host.test-support.ts` — Provides the new handler in the test fixture.
- `packages/adapters/src/runs/wakeups/wakeup.postgres.test.ts` — Provides the new handler in the test fixture.
- `packages/adapters/src/runs/wakeups/wakeup.test.ts` — Provides the new handler in the test fixture.
- `packages/adapters/src/runtime/context/history-compaction.ts` — Skips external writes to read-only memory.
- `packages/contracts/src/models/model-connections.ts` — Accepts a model location on the organization connection contract.

- `apps/api/src/account/account-import.ts` — Refuses memory records while organization memory is in Arkbrain.
- `apps/api/src/bots/agent-import.ts` — Refuses imported memory while organization memory is in Arkbrain.
- `apps/web/src/lib/spaces/organizations.ts` — Rereads organization memory settings after the organization signal.

Guest and Reserved limits are in the Guests and Data levels hooks.

## `call-interrupt` — Interrupt a saved reply on iPhone

A caller can talk over a saved answer or its spoken wait. On iOS 26 or later this needs prior permission for speech and microphone, voice consent, local recognition, a single wired headphone or speaker route, and active system voice processing. The app closes capture on interruption or route change. Android, Bluetooth, unsupported routes and builds without the new bridge keep the normal echo guard. A new native build is required once. No migration or server change.

Only the system speech detector sees the microphone before speech. Two seconds of samples can stay in memory for the onset. Recognition runs on the device. JavaScript applies the shared interruption and echo rules and uses the existing heard-reply nonce. Retracted words return the caller to listening. A false alarm can restart the detector twice per playback. A stop word that also occurs in the reply waits for the shared interim interval. A partial stop silences the voice but leaves the full 1.2 second silence interval for more words. Check the recognizer before abort and after a missing end event. Retry uncertain microphone releases on the next playback. Set `turnCapturePolicy.enabled` to false in `microphone-handoff-secondfire.ts` for a JavaScript-only rollback. Live calls keep their own engine.

**Tests.** `pnpm exec vitest run apps/mobile/lib/calls/call-session-secondfire.test.ts apps/mobile/lib/calls/live-voice-client.test.ts apps/mobile/lib/voice/voice-secondfire.test.ts apps/web/src/lib/calls/call-session.test.ts`.

### Secondfire files

- `apps/mobile/modules/secondfire-live-audio/ios/TurnCapture.swift`
- `apps/mobile/lib/calls/turn-interruption-secondfire.ts`
- `apps/mobile/lib/calls/microphone-handoff-secondfire.ts`

### Hooks

- `apps/mobile/modules/secondfire-live-audio/ios/RakazoLiveAudioModule.swift` exposes the optional turn capture functions and events. It serializes starts and stops with live audio and checks `MeetingRecorder.swift` before starting the detector.
- `apps/mobile/lib/voice/dictation.ts` and `apps/mobile/lib/voice/voice-clip.ts` track release of the ordinary microphone. `apps/mobile/lib/calls/live-voice-client.ts` and `apps/mobile/lib/meetings/recording-device.ts` wait for the detector to stop. After 1.5 seconds without confirmation the waiting start fails closed.
- `apps/mobile/lib/calls/call-session.ts` and `apps/mobile/lib/calls/call-deps.ts` bind playback to one ongoing call. The wait cue uses the same listener.
- `apps/mobile/lib/voice/voice.ts` passes the spoken version through the existing playback callback.

## `call-answer` — One answer per call request

A call's original work owns the answer, including after a hang-up. Closing writes a neutral marker and duration, never another model turn. The marker has no title, so the card shows the first sentence of the bot's first answer. The same marker protects against duplicate closes after connection loss. Stop, approvals, unfinished work and the original chat's data level keep their existing owners. No new service or database migration is required.

**Turn-based calls.** Text the bot writes before a step that checks something is held: neither spoken nor shown, not even while it types. Only what follows the last check is the answer. If nothing follows, the last held text is. The bot is told to repeat in that answer what it had already written. Steps that look nothing up, such as saving a memory or hanging up, do not hold it.

The app reads only a saved reply. Until the run commits, a check, a cancel, a lost lease or a silent ending can still take the text back, so nothing of it leaves the server early and no app, old or new, has to withdraw words. The wait line covers that time.

**What the app says.** The web, desktop and phone share the rules in `packages/core/src/calls`. After 1.5 seconds without an answer the caller hears “One moment, let me check.” once per question, in the language of the call and the voice of the bot. A reply that comes first cancels it; a reply that comes while it is heard follows it. It is skipped if hearing it would need a question about sharing voice data. When a caller cuts in on the web or desktop, the voice stops, the transcript keeps only what was heard, and the next turn tells the bot where it was cut off. What was heard is estimated from time. The app sends no words for this: the turn's `clientNonce`, `call:<call>:cut-<reply>-<characters>-<uuid>`, names the saved reply and how far it was heard. The nonce is stored with the message, so any process that answers can read it, also when the turn joins work under way. The server quotes its own reply, and only if it was written in the same chat, for the same person, since the call began. A long reply read as a spoken summary (`VOICE_SUMMARY_MIN_CHARS`) has no such place, so the bot is told nothing. For turn-based calls on iPhone, see `call-interrupt` above.

**When the voice service fails.** In a call a clip that does not arrive within ten seconds is read by the device's own voice, and so is the rest of the reply. The clip is asked for again only when the server answers `VOICE_NOT_SENT`: it failed before the voice provider was asked, so nobody pays twice for one sentence. A refusal the person must settle, such as a missing consent, a wrong key or no credit, is shown and not covered. Every text that may reach a provider passes `voice/prepare` first, which asks for the consent on the phone. The device voice speaks the language of the call.

**Live calls.** While a question waits for the bot, the voice's sound is held until its words are known. Three things are heard: a line the server asked for, one short question to the caller, and the reading of what the bot wrote. The server asks for “One moment” about 1.5 seconds after the hand-over, once, only if no answer is ready, and again only when the caller speaks. The lines exist in every app language and must be said word for word. A question opens with its own answer, not with a notice, another answer or the end of an earlier sentence. The comparison uses only what the bot wrote and is still to be read, never the instructions around it. The lines use the language chosen for the call, then the one the voice is set to, then the app’s. The check on words can still pass a denial phrased as a short question.

**Every answer is read.** GPT Live can answer before it hands a request over. The verified result is still read in full, so the caller may hear an answer twice. The model is never allowed to stay silent on a result: that it was heard speaking does not show that it said this answer, and a silent result leaves the voice open to a guess about another request. The reading itself opens the voice, also while another request waits, and this check does not stop a model that says something else instead.

**Order in the chat.** See `call-order` below.

**By service.** OpenAI Realtime, compatible services and xAI hold each reply until it is complete and drop it if it also asks the bot. A reply over about four minutes of sound is dropped too. ElevenLabs reads only server reports, whether their words come before or after the sound. It reads one again that an interruption swallowed or that was never spoken, and shuts when the reading ends, also without an end event. Gemini Live and GPT Live can still speak before they declare a hand-over, because they do not say in time that one is coming. Gemini duplex accepts one result per question and no other instruction, so it stays silent while it waits: silence was preferred over a possible denial. Words said during that silence are only recorded unless it hands them over.

**Hang-up.** The caller's last words that nobody answered or handed over go to the bot once, as a normal request. A goodbye or a Stop sends nothing, and neither do words the voice let go during a lookup, such as “are you there?”. A refused request is not written in the chat either. GPT Live can transcribe the last words after the call closed, and those are lost. If GPT Live acknowledged a request without handing it over, the words are only recorded.

Measurements use fresh random keys, separate from account analytics, with the provider family and the kind of device. The app's `voice.playback` line and the server's `voice.turn` line for one turn share a key, a digest of the message's `clientNonce`, so it needs no memory shared by processes and names no call, chat or person. The app sends the chat and the nonce with its times; the server uses them only if this person sent that message, and otherwise logs under a random key. It keeps at most 60 samples a minute per person. Someone who can read the message table can compute the digest again. App times start when the turn leaves: `heardMs` and `transcribeMs` before it, `cueStartMs`, `replyReadyMs` and `playbackStartMs` after it. Server times start when the message was saved: `startMs`, `modelRequestMs`, `firstTextMs`, `endMs`. A turn that joins work under way has only `endMs`, and work that starts over is not measured again. An old server refuses the new times, and only the measure is lost. Server live reports share one key per call.

A failed `/api/voice/*` request logs `voice.provider`, `voice.in_call`, `voice.failure` (`client_gone` when the app gave up) and `voice.cause`, the network's error code, on its completion line. No provider message is logged. A provider that cannot be reached answers 503 like any other outage.

**Tests.** `pnpm exec vitest run packages/adapters/src/calls/secondfire-call-answer.test.ts packages/adapters/src/voice/secondfire-held-reply.test.ts packages/adapters/src/providers/voice packages/adapters/src/runs/executor/executor-user-progress.test.ts apps/api/src/voice/deployment-config.test.ts apps/api/src/calls/secondfire-voice-timing.test.ts apps/api/src/threads/router-threads.test.ts apps/api/src/voice/secondfire-voice-failure.test.ts packages/adapters/src/calls/secondfire-call-turns.test.ts packages/adapters/src/runs/turn/run-turn-images.test.ts packages/core/src/calls apps/web/src/lib/calls apps/mobile/lib/calls apps/mobile/lib/voice`. With the [disposable database](LOCAL-DATABASE.md), `VERIFY_DATABASE=1 pnpm exec vitest run --maxWorkers=1 packages/testkit/src/product/secondfire-call-answer.postgres.test.ts packages/adapters/src/calls/live-voice-bridge.postgres.test.ts packages/adapters/src/calls/secondfire-call-repeats.postgres.test.ts packages/adapters/src/providers/voice/elevenlabs/secondfire-live.postgres.test.ts`.

### Secondfire files

- `apps/api/src/calls/secondfire-voice-timing.ts`
- `apps/api/src/calls/secondfire-voice-timing.test.ts`
- `packages/adapters/src/calls/secondfire-call-answer.ts` — What is heard while a question waits.
- `packages/adapters/src/calls/secondfire-call-repeats.postgres.test.ts` — Whole calls in which the model answers first, is held back, is cut off, or gets a late result.
- `packages/adapters/src/calls/secondfire-spoken-words.ts` — How words are compared.
- `packages/adapters/src/calls/secondfire-call-turns.ts` — Which saved words were heard before a cut, and the server's times for a turn.
- `packages/adapters/src/calls/secondfire-call-turns.prompt.ts` — Where the caller cut the bot off.
- `packages/adapters/src/calls/secondfire-call-turns.test.ts`
- `packages/core/src/calls/secondfire-call-lines.ts` — The lines of a call, shared by server and apps.
- `packages/core/src/calls/secondfire-wait-cue.ts` — When the wait line is said.
- `packages/core/src/calls/secondfire-wait-cue.test.ts`
- `packages/core/src/calls/secondfire-cut-nonce.ts` — The nonce that names a reply cut short.
- `packages/core/src/calls/secondfire-cut-nonce.test.ts`
- `packages/core/src/calls/secondfire-heard-speech.ts` — What was heard of a reply cut short.
- `packages/core/src/calls/secondfire-heard-speech.test.ts`
- `packages/core/src/calls/secondfire-call-voice.ts` — When a clip is asked for again, and when the device speaks.
- `packages/core/src/calls/secondfire-call-voice.test.ts`
- `packages/core/src/calls/secondfire-turn-timing.ts` — The app's times for one turn.
- `packages/core/src/calls/secondfire-turn-timing.test.ts`
- `apps/api/src/voice/secondfire-voice-failure.ts` — Why a voice request failed.
- `apps/api/src/voice/secondfire-voice-failure.test.ts`
- `apps/web/src/lib/calls/call-device-voice-secondfire.ts` — The browser's voice for a call.
- `apps/web/src/lib/calls/call-wait-cue-secondfire.ts`
- `apps/web/src/lib/calls/call-turn-timing-secondfire.ts`
- `apps/web/src/lib/calls/call-answer-secondfire.test.ts`
- `apps/web/src/lib/calls/tts-secondfire.test.ts`
- `apps/mobile/lib/voice/call-device-voice-secondfire.ts` — The phone's voice for a call.
- `apps/mobile/lib/voice/voice-consent-secondfire.test.ts` — No text leaves without consent.
- `apps/mobile/lib/calls/call-wait-cue-secondfire.ts`
- `apps/mobile/lib/calls/call-wait-cue-secondfire.test.ts`
- `packages/adapters/src/calls/secondfire-call-last-words.ts` — Unanswered words at hang-up.
- `packages/adapters/src/calls/secondfire-call-answer.prompt.ts`
- `packages/adapters/src/calls/secondfire-call-answer.test.ts`
- `packages/adapters/src/calls/secondfire-call-answer.test-support.ts` — The live voice bridge tests use the database run publisher so the PostgreSQL suite catches unscoped wakeups.
- `packages/adapters/src/calls/secondfire-call-close.ts`
- `packages/adapters/src/providers/voice/elevenlabs/secondfire-report-reader.ts` — One report at a time.
- `packages/adapters/src/providers/voice/elevenlabs/secondfire-report-reader.test.ts`
- `packages/adapters/src/runs/lifecycle/secondfire-call-narration.ts` — Text before a check on a call.
- `packages/adapters/src/voice/secondfire-held-reply.ts` — Whole replies for OpenAI Realtime and xAI.
- `packages/adapters/src/voice/secondfire-held-reply.test.ts`
- `packages/testkit/src/product/secondfire-call-answer.postgres.test.ts`

### Upstream hooks

- `apps/api/src/routes/threads.ts` closes the voice card of a call whose client ended without reporting it. Upstream retired the generated wrap-up.
- `apps/api/src/analytics/analytics-routes.ts`, `apps/api/src/router.test.ts`, `packages/logging/src/context.ts` and `packages/logging/src/index.ts` keep request identifiers out of call measurements.
- `packages/adapters/src/index.ts`, `packages/adapters/src/calls/live-voice-bridge.ts`, `packages/adapters/src/calls/live-voice-model.ts` and `packages/adapters/src/calls/live-voice-bridge.postgres.test.ts` share the marker, fence live playback during a lookup and pass on the last words. The bridge never tells the model that it may leave a result unsaid.
- `packages/adapters/src/calls/live-voice-floor.ts`, `packages/adapters/src/calls/live-voice-run.ts` and `packages/adapters/src/calls/live-voice-delegations.ts` wait for a voice nobody hears, say which news ends a question, and give back unanswered words.
- `packages/adapter-kit/src/voice.ts` and `packages/adapters/src/providers/voice/google/google-duplex.ts` declare a service that speaks once per question. `apps/api/src/calls/app-live-voice.ts` keeps that and the language on metered sessions, checked in `apps/api/src/voice/deployment-config.test.ts`. `packages/adapters/src/providers/voice/google/google-realtime.ts` and `packages/adapters/src/providers/voice/google/google-realtime.test.ts` report unfinished words when the call closes.
- `packages/adapters/src/voice/realtime-ws.ts` holds whole replies. `packages/adapters/src/providers/voice/xai/xai-realtime.test.ts` ends a reply before expecting its sound.
- `packages/adapters/src/calls/live-voice.prompt.ts`, `packages/adapters/src/calls/call-request.ts`, `packages/adapters/src/tools/builtin-work.tool-definition.ts`, `packages/adapters/src/runs/assembly/run-instructions.prompt.ts` and `packages/adapters/src/runs/executor/executor.test.ts` align verification, correction and hang-up guidance.
- `packages/adapters/src/runs/lifecycle/run-progress.ts`, `packages/adapters/src/runs/turn/run-turn-tools.ts`, `packages/adapters/src/runs/executor/executor-user-progress.test.ts` and `packages/adapters/src/runs/assembly/reply-snapshot.test.ts` hold text written before a check.
- `packages/db/src/threads/thread-steering.ts`, `packages/db/src/index.ts`, `packages/adapters/src/runs/turn/run-turn-images.ts`, `packages/adapters/src/runs/turn/run-turn-images.test.ts`, `packages/adapters/src/runs/turn/run-model-turn.ts`, `packages/adapters/src/runs/assembly/run-assembly-records.ts` and `packages/adapters/src/runs/assembly/run-assembly-context.ts` read a turn's nonce to say where the caller cut in and to measure the turn, also when it joins work under way.
- `packages/contracts/src/account/analytics.ts` carries the message and times of a turn.
- `packages/core/src/calls/barge-in.ts` knows Italian words that interrupt. `packages/core/src/calls/voice-timing.ts` and `packages/core/src/index.ts` expose the shared parts.
- `apps/api/src/calls/voice.ts`, `apps/api/src/voice/operator-cost.ts` and `apps/api/src/voice/http-errors.ts` log why the voice failed and say when its provider was never asked.
- `apps/web/src/lib/calls/call-session.ts`, `apps/web/src/lib/calls/tts.ts` and `apps/web/src/lib/calls/dictation.ts` say the line and the device voice on web and desktop.
- `apps/mobile/lib/calls/call-deps.ts`, `apps/mobile/lib/voice/voice.ts`, `apps/mobile/lib/voice/hosted-session.ts`, `apps/mobile/lib/voice/device-speech.ts`, `apps/mobile/lib/voice/voice-secondfire.ts` and `apps/mobile/lib/voice/voice-clip.ts` do the same on the phone. `apps/mobile/lib/calls/call-session.test.ts`, `apps/mobile/lib/calls/call-session-secondfire.test.ts` and `apps/mobile/lib/calls/server-switch-hangup.test.ts` expect replies in the speech queue.

## `call-order` — The chat keeps the spoken order

A live call's chat reads in the order things were said, on web, desktop and phone: also when the bot answers while the caller is talking, the caller cuts in, writes in the chat, loses the connection, or the call ends halfway.

**Always guaranteed**, also when a voice service repeats its events, sends them out of order, leaves some out or gives them no id:

- No line is lost, in the chat or on a screen. A transcript the service reports again under the same id is one line; without an id it is written again. What the voice reads out of an answer is that answer's row, not another; what the caller is kept from hearing (`call-answer`) is not a line.
- Two sentences the caller said never share a row when a message or an answer came between them.
- Every device shows the same order, the saved one (`Message.seq`), and no row moves later. A page already on its way when a line is written still ends up with that line.
- An answer stays unread unless there is proof that the caller heard or saw that very answer.

**As far as possible.** The exact place of a sentence when the service does not name its lines. In doubt the call picks what does least harm: a row too many, or a place slightly off, never a missing or joined one.

**Places.** Every line has one place, taken once as it begins and never moved. It begins, for the caller, at the start of speech or the first recognized word; for the voice, at the first sound let through to the device. An answer or typed text begins when it is saved.

- With ids, a transcript belongs to the start with its id. Ids count within one voice session, because the next one can use them again.
- Without ids, it belongs to the open start whose recognized words it begins with, or else to the newest. Closing one line leaves the others open while their words can still tell them apart. No likeness is guessed: “if tomorrow” and “if Friday” are two lines.
- Recognized words that go on with the open line belong to it, also after a pause. Any others begin a new line.
- Speech without a word for 15 seconds was a noise.

A live voice keeps lines out of the chat until it knows who answers them, while the bot's run and the person's other devices write at any time. So a line is written later, straight at its place. Its message, read positions, run and event are one transaction: a stop halfway leaves an unused number, never a wrong order.

- Lines handed over together share a row only when each place is certain, by its id or its exact words, and nothing has its place between them. Otherwise each is a row of its own. The first is the run's request and the others join that run before it starts, so it is still one piece of work.
- An answer is heard when one line of the voice, named by its id in its session, has all the answer's words in their order and the device says that it played all of it: the service has said that the line's sound is complete, every piece of that sound was made after the answer was given and sent to the device, and one report covers the first piece to the last. One or two words count only as a line of their own. Sound of another line never counts. Without an id, or with a report that is missing, comes after the end of the call or covers only a part, the answer stays unread. So it does after an interruption, also if the voice says it again later.
- The report is `played`, with the numbers (`seq`) of the first and last piece the device played without a break. `alive` says only what arrived, and `sound` only when a turn starts, so neither would do. The device sends it when its player has nothing left, before it drops what is left, before it hangs up, and again when a lost connection is back. It never counts a piece it dropped or never played. The server knows which pieces it did not send, and those are never covered. No time is estimated.
- The web app (browser and desktop) knows it from each piece of sound that ended. On the phone the native player tells (`onPlayed`), so it takes a new build of the app, not only an update of its JavaScript. Only services that name both their sound and their transcript can prove it: today OpenAI Realtime, services compatible with it, and xAI.
- The event of a placed line carries its `seq` and the ids written after it (`placeBefore`, all of them), so an open chat shows it there. The chat keeps lines from before what it has loaded, and adds them with the page around them when that page was read too early to have them.
- A chat that reads the newest page in place of events it missed says up to which event it has them (`since`). The server answers with the lines written late after that event that are older than the page (`placed`), found by a mark on their events (`late`). The app never looks for gaps: an unused number is not a missing line. The chat keeps what it had open, the scroll position included, and adds those lines. An old page read together with the newest one asks the same. If the chat was replaced while a jump was on its way, the jump reads once more. In a chat without calls the server answers as before, with the same number of reads.

**Versions.** No migration and no job change. An older app ignores `placeBefore` and shows the line at the end until it reads the chat again; it does not send `since` and gets the same answer as before. An app that sends no `played` works as before, and what its caller heard stays unread until the chat is opened: older apps, a phone whose native part is older, the watch, and the native call helper, which hands sound to a player of its own. An older server ignores `played`. A newer app against an older server gets no `placed` and shows such a line when the chat is opened again. A line written by an older server has no mark and is not listed. While two server releases run side by side, a call on the older one writes in arrival order, and either one can run the work of a call on the other: the rows that join it are ordinary follow-up messages. Going back to 0.47.0 keeps the numbers already written and leaves unused ones empty; read flags stay as written.

**Limits.** With Gemini Live the place is approximate: it says when speech starts only on an interruption, so the place is taken at the first words it sends, and something written just before them comes first. The same holds for any sentence whose start is not reported. Without ids, three or more words said again exactly, or a sentence that begins with all the words of one still open, count as the same line after a pause. An answer stays unread though the caller heard it when the voice puts it in other words or its service does not name its lines, as Gemini Live, ElevenLabs and OpenAI Live. A number the voice writes as a word (“2 books”, “two books”) is other words too: telling them alike takes the numbers of every language. The device tells that it played the sound, not that somebody listened or that the volume was up. A chat opened straight at an old message, with nothing on screen before, asks for the late lines of the last 1,000 events only. Voices that call tools do not mark what they read: the first line after an answer is its reading if it has one of its words, and else a row of its own. Words said after the answer is in the chat stay below it, even if the voice has not read it yet. Words held in memory are lost if the server stops before they are written. Voices that call tools can show a request twice, as before.

**Tests.** `pnpm exec vitest run packages/adapters/src/calls/secondfire-call-starts.test.ts packages/adapters/src/calls/secondfire-call-heard.test.ts packages/core/src/threads/secondfire-call-order.test.ts packages/core/src/threads/secondfire-late-lines-random.test.ts`. With the [disposable database](LOCAL-DATABASE.md), `VERIFY_DATABASE=1 pnpm exec vitest run --maxWorkers=1 packages/adapters/src/calls/secondfire-call-order.postgres.test.ts packages/adapters/src/calls/secondfire-call-openai.postgres.test.ts packages/adapters/src/calls/secondfire-call-order-random.postgres.test.ts`. The first has the device get sound late, in part or not at all, lose its report or the connection, and be an older app. The second reads an answer through the OpenAI Realtime adapter against a local server. The third makes up 40 calls from fixed seeds in about a minute, with sentences that begin alike, transcripts in any order, twice or after the sound of another line, answers cut short, ids used again, sound that reaches the device late, an older app, pages on their way and a device that gets no event and only reads the chat again, and checks the four guarantees and that an answer the device played is read. `secondfire-played-sound.test.ts` checks the report in the shared code and in the web app and the phone. A failure names its seed and steps. `secondfire-late-lines-random.test.ts` does the same for the open chat alone, 1,000 times each with all events, with some lost and with none. `apps/api/src/threads/secondfire-late-lines.postgres.test.ts` checks the server's list and that an ordinary chat makes the same reads. `secondfire-late-line.test.tsx` checks the page on its way and the lost event in the phone's and the web app's own code; `thread.test.ts` in the desktop mini chat checks its refresh. A change to the shared chat pages or events runs these and the other history and jump tests of the apps, though it touches none of them: `node --test scripts/checks/secondfire-unit-test-targets.test.mjs`.

### Secondfire files

- `packages/db/src/threads/secondfire-call-place.ts` — Writes a message at the place its words took.
- `packages/db/src/threads/secondfire-late-lines.ts` — Which lines were written late after an event.
- `apps/api/src/threads/secondfire-late-lines.ts` — Those lines, for a chat that is read again.
- `apps/api/src/threads/secondfire-late-lines.postgres.test.ts`
- `packages/db/src/threads/secondfire-call-rows.ts` — The other rows of one request, and how far the caller has read.
- `packages/adapters/src/calls/secondfire-call-starts.ts` — Where each line begins: the rule.
- `packages/adapters/src/calls/secondfire-call-starts.test.ts`
- `packages/adapters/src/calls/secondfire-call-order.ts` — Takes the places and writes the lines there.
- `packages/adapters/src/calls/secondfire-call-heard.ts` — Which answers were heard, with proof.
- `packages/adapters/src/calls/secondfire-call-heard.test.ts`
- `packages/core/src/calls/secondfire-played-sound.ts` — What a device reports of the sound it played.
- `packages/core/src/calls/secondfire-played-sound.test.ts`, `apps/web/src/lib/calls/secondfire-played-sound.test.ts` and `apps/mobile/lib/calls/secondfire-played-sound.test.ts`
- `apps/mobile/modules/secondfire-live-audio/android/src/main/java/com/rakazo/liveaudio/SecondfirePlayedChunks.kt` — Which pieces the Android speaker has played.
- `apps/mobile/modules/secondfire-live-audio/android/src/test/java/com/rakazo/liveaudio/SecondfirePlayedChunksTest.kt`
- `packages/adapters/src/calls/secondfire-call-device.test-support.ts` — A caller's device with a player and a connection the test can slow down or break.
- `packages/adapters/src/calls/secondfire-call-openai.postgres.test.ts`
- `packages/adapters/src/calls/secondfire-call-order.postgres.test.ts`
- `packages/adapters/src/calls/secondfire-call-order-random.postgres.test.ts` — Made-up calls against the four guarantees.
- `packages/adapters/src/calls/secondfire-call-order.test-support.ts` — A live call on a database with a voice the test controls.
- `packages/core/src/threads/secondfire-call-order.ts` — Places a line in an open chat and orders merged pages.
- `packages/core/src/threads/secondfire-call-order.test.ts`
- `packages/core/src/threads/secondfire-late-lines-random.test.ts` — Pages, jumps and late lines in any order.
- `packages/core/src/threads/secondfire-thread-jump.ts` — The chat an old page is opened beside, and what a chat says it has when it is read again.
- `apps/mobile/lib/thread/secondfire-late-line.test.tsx` and `apps/web/src/pages/shell/chat/secondfire-late-line.test.tsx`
- `scripts/secondfire/checks/unit-test-targets.mjs` — Which unit tests a pull request runs.
- `scripts/checks/secondfire-unit-test-targets.test.mjs`

### Upstream hooks

- `packages/adapters/src/calls/live-voice-bridge.ts` follows the voice's events and captions, writes the call's lines through `secondfire-call-order.ts`, which holds the former transcript write, and tells it the number each sound was sent under. `packages/adapters/src/calls/live-voice-device.ts` gives that number, and tells it when the device was cut off, says what it played or was not sent sound. `packages/contracts/src/models/voice-live.ts` has the `played` message; `apps/web/src/lib/calls/live-voice-client.ts` and `apps/mobile/lib/calls/live-voice-client.ts` tell `secondfire-played-sound.ts` what their player takes, plays and drops. `LiveSpeechPlayer.swift`, `RakazoLiveAudioModule.swift` and `RakazoLiveAudioModule.kt` in `apps/mobile/modules/secondfire-live-audio` report each piece played, checked for iOS in `apps/mobile/native/speech-gaps/main.swift`. `packages/adapter-kit/src/voice.ts` and `packages/adapters/src/voice/realtime-ws.ts` carry the end of a line's sound (`audio_done`), tested in `packages/adapters/src/voice/secondfire-held-reply.test.ts`. `packages/adapters/src/calls/live-voice-bridge.postgres.test.ts` gives the `call-answer` scenarios the next free place.
- `apps/mobile/modules/secondfire-live-audio/ios/LiveSpeechPlayer.swift` decides when a piece was played. When iOS stops the engine by itself, as when headphones are unplugged, it reports every piece as played, maybe before it says that it stopped. So a report counts only once the node's own clock has passed the end of the piece and the time it takes to reach the speaker; the rest stays queued and plays after the restart. The watch shares that player.
- `packages/adapters/src/calls/live-voice-run.ts` and `packages/adapters/src/calls/live-voice-news.ts` say which message a piece of news is.
- `packages/adapters/src/calls/live-voice-floor.ts` exports how long speech without words counts.
- `packages/db/src/threads/messages.ts` writes a message at the place taken for it and leaves its speaker's read position to `secondfire-call-rows.ts`.
- `packages/db/src/threads/events.ts` puts the place in a sent message's event and adds the other rows of the request.
- `packages/db/src/index.ts` exports these functions.
- `packages/db/src/encryption/content-encryption.ts` leaves the `late` mark of an event readable for the query.
- `packages/contracts/src/threads/threads-rpc.ts` and `packages/contracts/src/threads/thread.ts` add the optional `since` and `placed`. `apps/api/src/routes/threads.ts`, `apps/api/src/threads/thread-snapshot.ts` and `apps/api/src/threads/thread-message-pages.ts` answer it.
- `apps/web/src/pages/shell/chat/use-thread-sync.ts`, `apps/web/src/lib/chat/preload-chats.ts`, `apps/mobile/lib/thread/thread-sync.ts` and `apps/desktop/src/main/mini-chat/thread.ts` send `since` when they read the chat again.
- `packages/core/src/bots/identity-display.ts` gives the listed lines the same names as the others.
- `packages/core/src/threads/thread-snapshot-events.ts` shows a late line at its place.
- `packages/core/src/messages/message-pages.ts` merges pages with `orderBySeq`, brings the kept late lines in with their page, and remembers where the newest page starts while an old one is open.
- `packages/core/src/index.ts` exports the functions of `secondfire-thread-jump.ts`. `apps/mobile/lib/thread/thread-window.ts` and `apps/web/src/pages/shell/chat/use-message-jump.ts` jump with it; `use-message-jump.test.tsx` there gives it the chat on screen.

## `live-speed` — Prepared waits and live answer timing

In an in-app live call, a personal voice that can render a fixed wait supplies it once per connection, voice, language and line. Each attempt is reserved atomically in `pilot_voice_cues` before synthesis. Preparation has its own eight-second deadline and survives hangup. Failed, rejected or abandoned attempts count toward a maximum of three, at least 24 hours apart. A missing or rejected clip leaves the checked live reader in place. The additive migration limits access to the owner and removes entries with the credential. Only the fixed catalog line is rendered, never a caller recording. No deployment-funded or external calls opt in.

A wait is eligible after 1,500 ms of active work. The three observed jobs took about 2.5–9.4 seconds from handoff. Keeping the grace period skips quick jobs and avoids the second trip through the live agent. A result or new caller speech clears a playing wait. A device without drain reports uses PCM duration plus one playback lead. Prepared audio and its transcript never replay on reconnect. A drain before half the clip on either clock is ignored. A reported start replaces that estimate with a watchdog so late playback can drain normally. The first packet replaces the model startup reservation. The existing report reader still filters every agent response.

The server, job and optional player acknowledgements share the digest of a fresh message nonce. Local elapsed times distinguish a scheduled start from a native playback callback. Old players ignore extra audio fields and old servers receive no acknowledgements. No native change.

**Tests.** `pnpm exec vitest run packages/adapters/src/calls/secondfire-live-pace.test.ts packages/adapters/src/calls/secondfire-call-turns.test.ts packages/adapters/src/providers/voice/elevenlabs/secondfire-live.test.ts apps/mobile/lib/calls/live-voice-client.test.ts`. CI runs the concurrent cache and deletion test with disposable PostgreSQL.

### Secondfire files

- `apps/api/src/calls/secondfire-live-cache.ts`
- `apps/api/src/calls/secondfire-live-cache.postgres.test.ts`
- `packages/adapters/src/calls/secondfire-live-pace.ts`
- `packages/adapters/src/calls/secondfire-live-pace.test.ts`
- `packages/adapters/src/providers/voice/elevenlabs/secondfire-live-wait.ts`
- `packages/core/src/calls/secondfire-live-sound.ts`
- `packages/db/prisma/migrations/20270318000000_live_voice_cues/migration.sql`

### Hooks

- `apps/api/src/calls/app-live-voice.ts` supplies the personal cache through `packages/adapter-kit/src/voice.ts`. The transfer list excludes personal cache entries.
- `packages/adapters/src/calls/live-voice-bridge.ts`, `packages/adapters/src/calls/live-voice-device.ts` and `packages/adapters/src/calls/live-voice-floor.ts` bind work, speech and playback to the existing call answer gate.
- `packages/contracts/src/models/voice-live.ts`, `packages/core/src/index.ts`, `apps/mobile/lib/calls/live-voice-client.ts` and `apps/web/src/lib/calls/live-voice-client.ts` carry optional playback receipts.

## `continuous-voice` — Live calls with a bot

A caller can interrupt the voice and give the bot more instructions while it uses its computer. The same chat and Freefall approvals still require a tap. Saying “Stop”, “ferma”, “fermati” or “basta” alone, or tapping Hang up, cancels only the caller’s work in the bot chat. The shared Stop parser also accepts these words in text. Escape, losing audio, signing out, switching chats and starting another call leave work running.

**Activation.** Enable calls and select ElevenLabs in Voice settings. Use a personal key with access to voices, the speech services and ElevenAgents read/write, then choose a voice and call a bot in a non-Reserved chat. No agent ID, new secret or migration is needed. The language defaults to Italian if the client supplies no hint.

**Hooks and decisions.** The server creates a private agent for one call, requests a signed socket and deletes that agent on close. It requires zero retention with recording off and omits incompatible scheduled deletion settings. If the plan rejects zero retention, the call continues in turns without a second agent creation request. An interrupted cleanup can leave an unused private agent in the account. The provider receives audio, the bot name, recent conversation context and spoken results. It has no tools. Only final speech reaches the same handoff as `ask_bot`. Reserved chats keep the device voice and the live level guard. Direct screen control, external phone lines and deployment fallback calls are outside this provider's live mode.

On HTTP refusal the adapter logs the failed step, status and up to five allowlisted code and field pairs. Account, rate limit and service errors keep their original guidance. For other refusals the caller sees the turn-based fallback in the call language (Italian by default, English for other languages).

The chat routes supply Stop to the socket handler on the same app. The bridge checks a pending send under the thread lock so it cannot start after Stop. Only the Hang up button requests `stop: true` over the shared link. An old client’s bare end only closes voice. Stop resolves the current bot chat with the chat Stop permission check, independently of teaching and voice restrictions. It filters runs and steering by the authenticated caller, records the usual cancellation note, and sends a safe error if spoken Stop fails.

**Tests.** Run `pnpm exec vitest run packages/adapters/src/providers/voice/elevenlabs packages/adapters/src/calls/secondfire-live-voice-level.test.ts apps/api/src/calls/voice`. Use the [disposable database](LOCAL-DATABASE.md) with `VERIFY_DATABASE=1` for the bridge tests. REST and the provider socket are simulated.

### Secondfire files

- `apps/api/src/calls/secondfire-voice-stop.ts`
- `packages/core/src/calls/secondfire-hang-up.test.ts`
- `packages/core/src/calls/secondfire-hang-up.ts` — The web, Android and iOS buttons pass Stop to the matching live client only during synchronous hang-up. Both upstream session stores stay unchanged.
- `packages/adapters/src/calls/secondfire-voice-stop.ts`
- `packages/adapters/src/providers/voice/elevenlabs/secondfire-live.ts`
- `packages/adapters/src/providers/voice/elevenlabs/secondfire-live.prompt.ts`
- `packages/adapters/src/providers/voice/elevenlabs/secondfire-live.test-support.ts`
- `packages/adapters/src/providers/voice/elevenlabs/secondfire-live.test.ts`
- `packages/adapters/src/providers/voice/elevenlabs/secondfire-live.postgres.test.ts`

## `local-voice` — Voice and dictation

OpenAI file and committed-turn recognition use GPT Transcribe with language lists and measured seconds at 75 microdollars per second. The March 2025 mini snapshot migrates with its rate. New OpenAI voice choices keep calls and dictation only and start with a call voice. The existing speech override records this without changing the credential. Previously selected read-aloud ends January 6, 2027 UTC, including compatible connections to the direct speech endpoint. Meeting readiness checks the same speech target before a reply. The unnamed bot voice list excludes ending services. Named lists still offer call voices. Voice settings and playback offer a change without redirecting text. No schema migration. Run `pnpm exec vitest run secondfire-read-aloud.test.ts secondfire-voice.test.ts openai-voice.test.ts openai-realtime.test.ts deployment-config.test.ts`.

Reserved chats, including chats whose level is unknown, keep voice on the device. When no offline engine was chosen, another proven local recognizer can serve a Reserved chat. An explicit offline-engine choice binds the composer and every turn of incoming and outgoing calls across web, desktop and phone. A failed preference read, unsupported language, unavailable model or microphone refusal stops the input path. Calls use a supported local recognition language for the session, even with automatic language on, and keep the output voice separate. With the offline engine selected, web and desktop check the chat level in the call’s Space before asking about the real-time microphone. Only a confirmed ordinary chat gets the question. Reserved and unclassified chats proceed with local input in turns, including already answered calls. A local recognizer’s language and download errors keep their specific messages.

The voice test covers the Reserved memory marker in a thread without document candidates and rereads the levels of quoted attachments.

Live control from the desktop menu asks for a bot chat first, so that chat's level decides as for any live session. Without a chat the level is unknown and screen frames would reach the cloud voice provider, so the server refuses it.

**Activation.** `SECONDFIRE_PILOT=1` in the APIs and the renderer, `EXPO_PUBLIC_SECONDFIRE_PILOT=1` on the phone. `SECONDFIRE_LIVE_WITHOUT_CHAT=1` lets an installation allow Live control without a bot chat; it is off by default. Voice settings and `PHONE_CALLS_ENABLED` govern services and phone calls. Dictation in a protected thread needs a language the device supports. If it is missing, typing remains. The browser can read when the server has no ready voice.

**Migration.** `20270130140000_koala_thread_voice_candidates`.

**Tests.** `pnpm exec vitest run apps/api/src/calls/voice-secondfire.test.ts apps/desktop/src/main/system/system-speech-secondfire.test.ts apps/desktop/src/preload/preload-secondfire.test.ts apps/web/src/lib/calls/dictation-secondfire.test.ts apps/web/src/lib/calls/call-session-secondfire.test.ts apps/web/src/pages/shell/chat/use-read-aloud-secondfire.test.tsx apps/mobile/lib/calls/local-call-secondfire.test.ts apps/mobile/lib/calls/call-session-secondfire.test.ts apps/mobile/lib/calls/incoming-calls-secondfire.test.ts apps/mobile/lib/composer/composer-dictation-secondfire.test.tsx apps/mobile/lib/thread/thread-voice-secondfire.test.tsx apps/mobile/lib/voice/dictation-secondfire.test.ts apps/mobile/lib/voice/dictation-selection-secondfire.test.ts apps/mobile/lib/voice/voice-secondfire.test.ts packages/secondfire/src/thread-voice.test.ts apps/api/src/calls/secondfire-voice-live-chat.test.ts packages/adapters/src/calls/secondfire-live-without-chat.test.ts apps/web/src/pages/shell/point-ask/secondfire-live-chat.test.tsx`.

**Decision.** Wiki `decisioni.md`, both Voice entries of 8 December 2026. Local dictation in Reserved chats, browser voice available, and phone voice kept.

ChatGPT voice errors use the app language for live calls and settings. Known live notices explain unconfirmed Stop, chat access, voice fallback and provider recovery. Unrecognized messages pass through unchanged, including already translated notices. Normal hang-ups stay silent. Sign-in-only connections ask for a new sign-in on rejection. No migration or flag. Run `pnpm exec vitest run secondfire-voice-errors.test.ts voice-errors.test.ts apps/api/src/calls/voice-model-connection.test.ts`.

### Secondfire files

- `apps/mobile/lib/voice/secondfire-dictation-choice.ts`
- `packages/i18n/src/secondfire/offline-dictation.ts`
- `apps/api/src/calls/secondfire-voice-rejection.ts`
- `apps/web/src/lib/calls/secondfire-voice-errors.test.ts`
- `apps/mobile/lib/calls/secondfire-voice-errors.test.ts`
- `packages/i18n/src/secondfire/voice-errors.ts`
- `packages/i18n/src/secondfire/voice-errors.test.ts`
- `apps/api/src/calls/secondfire-read-aloud.ts`
- `apps/api/src/calls/secondfire-read-aloud.test.ts`
- `packages/adapters/src/voice/secondfire-read-aloud.ts`
- `packages/adapters/src/providers/voice/openai/secondfire-transcription.ts`
- `packages/adapters/src/providers/voice/openai/secondfire-voice.test.ts`
- `packages/i18n/src/secondfire/openai-retirement.ts`

- `apps/api/src/calls/secondfire-voice-live-chat.test.ts`
- `apps/api/src/calls/voice-secondfire.test.ts`
- `apps/web/src/pages/shell/point-ask/secondfire-live-chat.tsx`
- `apps/web/src/pages/shell/point-ask/secondfire-live-chat.test.tsx`
- `packages/adapters/src/calls/secondfire-live-without-chat.test.ts`
- `apps/api/src/calls/voice-secondfire.ts`
- `apps/desktop/src/main/system/system-speech-secondfire.test.ts`
- `apps/desktop/src/preload/preload-secondfire.test.ts`
- `apps/mobile/lib/calls/call-session-secondfire.test.ts`
- `apps/mobile/lib/calls/incoming-calls-secondfire.test.ts`
- `apps/mobile/lib/calls/local-call-secondfire.test.ts`
- `apps/mobile/lib/calls/local-call-secondfire.ts`
- `apps/mobile/lib/composer/composer-dictation-secondfire.test.tsx`
- `apps/mobile/lib/composer/composer-dictation-secondfire.ts`
- `apps/mobile/lib/thread/thread-voice-secondfire.test.tsx`
- `apps/mobile/lib/thread/thread-voice-secondfire.ts`
- `apps/mobile/lib/voice/dictation-platform-secondfire.ts`
- `apps/mobile/lib/voice/dictation-secondfire.test.ts`
- `apps/mobile/lib/voice/dictation-selection-secondfire.test.ts`
- `apps/mobile/lib/voice/on-device-language.ts`
- `apps/mobile/lib/voice/voice-secondfire.test.ts`
- `apps/mobile/lib/voice/voice-secondfire.ts`
- `apps/web/src/lib/calls/call-dictation-secondfire.ts`
- `apps/web/src/lib/calls/call-session-secondfire.test.ts`
- `apps/web/src/lib/calls/dictation-secondfire.test.ts`
- `apps/web/src/lib/calls/dictation-secondfire.ts`
- `apps/web/src/pages/shell/chat/use-browser-read-aloud.ts`
- `apps/web/src/pages/shell/chat/use-read-aloud-secondfire.test.tsx`
- `packages/secondfire-brand/src/voice.ts`
- `packages/secondfire/migrations/20270130140000_koala_thread_voice_candidates/migration.sql`
- `packages/secondfire/src/thread-voice.test.ts`
- `patches/expo-speech-recognition@58.0.1.patch`

### Upstream hooks

- `apps/web/src/lib/calls/desktop-speech.test.ts` — Checks the system recognizer with a readable voice preference on Electron.
- `apps/web/src/lib/calls/device-voice.ts` — Allows an automatic-language call to validate the selected local microphone with either output voice.
- `apps/mobile/lib/voice/tinyasr-preference.ts`, `apps/web/src/lib/preferences/stored-preference.ts` — Read the offline choice strictly at session entry.
- `apps/mobile/lib/voice/tinyasr-recognizer.ts` and `apps/web/src/lib/calls/tinyasr-speech.ts` — Separate model download and startup failures.
- `apps/mobile/lib/calls/call-session.test.ts` and `apps/mobile/lib/calls/voice-call-entry.test.ts` — Check that an offline call keeps its local language and independent output voice even after a late provider check.
- `packages/i18n/package.json` — Exposes the offline voice messages.

- `apps/api/src/calls/voice.ts` and `apps/api/src/calls/voice-model-connection.test.ts` — Handle and test linked voice rejections during verification and use.
- `packages/i18n/src/user-error.ts` — Translate voice errors before generic key advice.
- `apps/web/src/lib/calls/live-voice-client.ts` and `apps/mobile/lib/calls/live-voice-client.ts` — Localize live call failures before fallback or hang-up.

The upstream live voice bridge now calls the same thread resolver before delivering delayed replies. The separate post-delegation hook is retired.

- `apps/api/src/calls/app-live-voice.ts` — Applies the thread export policy before opening a live voice session.
- `packages/adapters/src/calls/live-voice-bridge.ts` — Refuses Live control without a bot chat unless the installation allows it.
- `apps/secondfire/docker-compose.pilot.yml` — Forwards the optional `SECONDFIRE_LIVE_WITHOUT_CHAT` variable.
- `apps/web/src/pages/shell/point-ask/point-ask-layout.tsx` — Asks for a bot chat before Live control from the menu starts.
- `apps/web/src/pages/shell/point-ask/use-point-ask.ts` — Passes on whether Live control needs a bot chat.
- `apps/web/src/pages/shell/use-shell-status.ts` — Keeps the bot chat requirement for Live control in the voice status.
- `apps/api/src/calls/speech-summary.ts` — Checks the thread before summarizing text for reading.
- `apps/api/src/calls/voice.ts` — Binds synthesis and transcription to the thread, handles the preview and separates meeting streams.
- `apps/api/src/meetings/media/meeting-media.ts` — Separates the signed meeting audio session from a thread's voice.
- `apps/api/src/messaging/inbound-attachments.ts` — Carries the thread ID into inbound voice-note transcription for direct messages and team chat.
- `apps/api/src/messaging/messaging-inbound.test.ts` — Adapts the inbound-message test to the thread being passed.
- `apps/api/src/messaging/messaging-runtime.ts` — Passes the thread from the messaging runtime to the voice service.
- `apps/api/src/messaging/team-chat-bridge.ts` — Passes the thread ID when transcribing team-chat voice notes.
- `apps/api/src/messaging/team-chat-bridge.test.ts` — Checks that team-chat voice transcription receives the thread ID.
- `apps/api/src/phone-calls/phone-call-voice.ts` — Checks the thread before opening the phone-call voice.
- `apps/api/src/threads/thread-snapshot.ts` — Puts the flag that requires local voice into the thread.
- `apps/desktop/native/speech/main.swift` — Asks the Swift recognizer for a language the Mac can use without a network.
- `apps/desktop/src/main/ipc/ipc-channels.ts` — Declares the IPC channel for on-device listening.
- `apps/desktop/src/main/main.ts` — Reads the update and local-stack switches; also connects the IPC for local voice.
- `apps/desktop/src/main/system/system-speech.ts` — Passes the local-only requirement to the Mac native process.
- `apps/desktop/src/preload/preload.cjs` — Exposes the local-recognition IPC command in the preload.
- `apps/mobile/components/composer/thread-composer.tsx` — Passes the thread to the mobile composer microphone.
- `apps/mobile/components/thread/thread-screen.tsx` — Shows Johnny's outcome in the conversation; passes the thread to the voice controls.
- `apps/mobile/lib/calls/call-deps.ts` — Prepares call transcription and reading with the thread constraint.
- `apps/mobile/lib/calls/call-state.ts` — Carries the local microphone and playback requirement on the shared call start type.
- `apps/mobile/lib/calls/call-deps.ts` — Passes the local requirement to dictation and the speech queue.
- `apps/mobile/lib/calls/call-session.ts` — Applies the local requirement and reports when the call microphone is unavailable.
- `apps/mobile/lib/calls/incoming-calls.ts` — Classifies the thread before answering from the system screen. Reserved and unclassified calls skip provider setup and live audio.
- `apps/mobile/lib/calls/incoming-calls.test.ts` — Checks separate read failures for the language and offline-engine preferences before answering.
- `apps/mobile/lib/calls/voice-call-entry.ts` — Passes the thread requirement the server declared into the call plan. Automatic language with the chosen on-device engine stays on the device.
- `apps/mobile/lib/composer/composer-dictation.ts` — Checks the thread level before starting mobile dictation.
- `apps/mobile/lib/thread/thread-voice.ts` — Delegates on-device call startup and call thread selection to the Koala hook.
- `apps/mobile/lib/voice/dictation.ts` — Checks on-phone recognition for the language and requires it on every resume. The phone system comes from a replaceable seam so a test can choose the engine without mocking the native runtime.
- `apps/mobile/lib/voice/voice-clip.ts` — Passes the thread to clip transcription.
- `apps/mobile/lib/voice/voice.ts` — Passes the thread and the interface language to mobile voice preparation and playback.
- `apps/web/src/lib/calls/call-session.test.ts` — Checks that the thread is passed to call replies.
- `apps/web/src/lib/calls/call-session.ts` — Blocks the remote microphone on calls bound to local recognition.
- `apps/web/src/lib/calls/desktop-speech.ts` — Uses Electron's local IPC in the web recognizer when needed.
- `apps/web/src/lib/calls/dictation.ts` — Checks the thread and local support before dictating on web or desktop. A chosen on-device engine stays on the device, including calls with automatic language.
- `apps/web/src/lib/calls/tts.ts` — Passes the thread and the language to web prepare and read requests.
- `apps/web/src/pages/Shell.tsx` — Connects browser reading and the thread to the chat; also passes the menu and the space to the panels, and tells Point and Ask whether Live control needs a bot chat.
- `apps/web/src/pages/shell/chat/use-read-aloud.ts` — Connects browser reading and the local constraint to the read command.
- `apps/web/src/pages/shell/composer/chat-composer-area.tsx` — Shows case status and follow-up; checks the thread level before dictation.
- `apps/web/src/pages/shell/composer/composer.tsx` — Passes the thread reference and check to the composer microphone.
- `apps/web/src/pages/shell/composer/hold-to-talk.tsx` — Pins the thread and applies the local constraint to hold-to-talk.
- `packages/adapters/src/phone-calls/phone-call-bridge.ts` — Passes the phone-call thread to the new voice session.
- `packages/contracts/src/clients/desktop.ts` — Declares the optional on-device dictation method in Electron.
- `packages/contracts/src/models/models-rpc.ts` — Declares the thread, the language, the local requirement and the bot chat requirement for Live control in the voice contract.
- `packages/contracts/src/threads/thread.ts` — Declares the field that forces local voice in the thread snapshot.
- `packages/core/src/calls/call-thread-guard.ts` — Exposes the thread the call pinned to clients.
- `pnpm-workspace.yaml` — Applies the Expo patch that blocks remote iOS recognition when local recognition is required.

## `johnny` — Johnny and the workshop

Whoever mentions Johnny can report a problem, receive a confirmation and follow it in the Workshop.

**Activation.** `SECONDFIRE_PILOT=1`, `SECONDFIRE_JOHNNY_ENABLED=true`, `SECONDFIRE_JOHNNY_REVIEWER_USER_ID` and the direction bridge for delivery status. The switch leaves the Workshop hidden when Johnny is off.

**Migrations.** `20270130070000_koala_johnny`, `20270130080000_koala_johnny_bridge`, `20270130110000_koala_johnny_room_status`.

**Tests.** `pnpm exec vitest run packages/secondfire/src/johnny/protocol.test.ts apps/mobile/components/thread/thread-screen-secondfire.test.tsx` and the Johnny suite in the [PostgreSQL product tests](#tests--product-tests).

**Decision.** Wiki `aggiornamenti-rakazo.md`, "What of Koala is not lost in a merge", the Johnny and Workshop group. Whoever opens a case uses data that is fit for review.

### Secondfire files

- `apps/api/src/threads/secondfire-person-call.ts`
- `apps/secondfire/johnny-client.ts`
- `apps/secondfire/johnny-status.tsx`
- `apps/secondfire/officina-link.tsx`
- `apps/secondfire/officina.tsx`
- `apps/mobile/components/thread/thread-screen-secondfire.test.tsx`
- `apps/mobile/components/thread/thread-screen-secondfire.tsx`
- `apps/mobile/components/thread/use-secondfire-thread-screen.ts`
- `apps/web/src/pages/shell/chat/watch-johnny.ts`
- `packages/secondfire/johnny-bridge/`
- `packages/secondfire/migrations/20270130070000_koala_johnny/migration.sql`
- `packages/secondfire/migrations/20270130080000_koala_johnny_bridge/migration.sql`
- `packages/secondfire/migrations/20270130110000_koala_johnny_room_status/migration.sql`
- `packages/secondfire/src/johnny/`

### Upstream hooks

- `apps/api/src/auth/request-session.ts` — Limits space access and mounts the authenticated pilot routes; protects the Johnny account.
- `apps/api/src/threads/thread-send.ts` — Recognizes the mention and saves the request or the receipt without a model turn when that is expected.
- `apps/api/src/threads/thread-dispatch.ts` — Delegates recording messages sent to a person to the person-call helper inside the same transaction.
- `apps/api/src/threads/send-receipt.ts` — Replays the receipt for a person-only message without starting a run.
- `apps/api/src/threads/thread-target.test.ts` — Returns every waiting run when a replayed receipt includes its sequence.
- `apps/mobile/components/thread/thread-screen.tsx` — Shows Johnny's outcome in the conversation; passes the thread to the voice controls.
- `apps/web/src/pages/Shell.tsx` — Connects browser reading and the thread to the chat; also passes the menu and the space to the panels.
- `apps/web/src/pages/shell/composer/chat-composer-area.tsx` — Shows case status and follow-up; checks the thread level before dictation.
- `apps/web/src/pages/shell/sidebar/shell-sidebar.tsx` — Connects internal pages to the menu on Electron too and shows the Workshop when it is available.
- `packages/contracts/src/threads/thread-send.ts` — Declares a send receipt without an agent turn.

## `distribution` — Phone and computer packages

Whoever installs Secondfire receives packages with the icons, permissions, updates and addresses of their own distribution.

**Activation.** `EXPO_PUBLIC_SECONDFIRE_PILOT=1` for Expo, `SECONDFIRE_PILOT=1` for Electron and web. `EXPO_PUBLIC_SECONDFIRE_UPDATE_URL` and `EXPO_PUBLIC_SECONDFIRE_SUPPORT_URL` set updates and support. On first launch Electron opens `https://secondfire.app/app` directly. The public website stays at `/`. Setup pre-fills the origin `https://secondfire.app` when no profile is saved. Saved profiles take precedence. Set `SECONDFIRE_DESKTOP_CLOUD_URL` in the operator's local build configuration to use a different server origin. Electron also uses `SECONDFIRE_DESKTOP_UPDATE_URL`, `SECONDFIRE_DESKTOP_STACK_DIR`, `RAKAZO_COMPUTER_IMAGE` and, for the native stack, `RAKAZO_SERVER_BUNDLE`. The preset turns updates or the local stack off when the matching configuration is missing.

**Migrations.** None.

**Tests.** `SECONDFIRE_PILOT=1 pnpm --filter @secondfire/desktop build` and `SECONDFIRE_PILOT=1 pnpm --filter @secondfire/web build`. The Electron preset scans the compiled entry points and the packaged application for upstream author addresses. The packaged-application scan also rejects `rakazo`, in any letter case, in `Info.plist` and in the About strings (`InfoPlist.strings` and Credits). It rejects the original cloud choice and example address on the setup page, and it rejects `rakazo` in the packaged setup headings and Change server menu. It also rejects `rakazo` in every shipped catalog value, including menus, the tray, dialogs, Docker, sign-in, accessibility text and screen-control errors. The package ships Italian and English only, so any other system language falls back to English, and another locale file fails the scan. A catalog key is invisible only when it is an object key or a `t()` call whose value is clean. A long token is invisible only when it is an internal id, not a product word, a URL, or a sentence. The scan also reads `launch.js` and `page-app-shell.html`. The tray tooltip, the page-app folder, and the screen-control sentences use the Secondfire build flag. The dictation helper keeps its file name. Its permission text names Secondfire. The original `LICENSE` and `NOTICE` files stay unchanged. For mobile builds and package scans, see [PHONES.md](PHONES.md). Run `python3 apps/secondfire/check-mobile-package.test.py`. The mobile transformer applies the display name to localized values and fallback messages while preserving Lingui ids, wire values and registry names. A clean iOS prebuild now produces `Secondfire.app`.

Desktop browser SSO returns to `secondfire://sso` when the installed package owns the scheme and the server has `SECONDFIRE_PILOT=1`, while continuing to accept `koala-team://sso` during the transition (`compat-shim(after v0.40.0)`). The desktop app uses `app.secondfire.desktop` and registers both `secondfire://` and `koala-team://`; the mobile app defaults to `app.secondfire.mobile` (overridden by `RAKAZO_IOS_BUNDLE_ID` for personal Apple ID builds) and registers both `secondfire://` and `koalateam://`. The Electron bridge supplies the return URL with the nonce and challenge. The server exchanges a one-time code for the session. Offline coverage lives in the desktop, web and auth SSO tests.

When both the feed and signing are configured, macOS packages use the generic Electron update provider. A feed URL without signing configuration fails the build. The app checks at launch, hourly and from the application menu. The menu shows a native notice during a manual check and reports when the app is current or the check fails. The restart dialog uses the visible name Secondfire. Secondfire packages replace the Linux update verifier with a module that rejects verification. Linux and Windows updates remain off, and macOS updates are off without a feed. This keeps the upstream signature download address out of the bundle.

On Mac, Restart checks whether the downloaded ZIP still exists. If it disappeared, the app checks the feed again and downloads the current release before restarting. A normal quit skips the missing ZIP. The menu reports late staging failures. A code-signature validation or code-requirement failure during install (`did not pass validation` or `code requirement`, excluding archive errors such as `PKZip signature`) transitions the updater out of `ready` into `unsupported` for the current app session with a clear manual-reinstall message (relaunching checks again). Mac profile migration (`secondfire-mac-profile-migration.ts`) also copies `com.koalamanager.team.plist` to `app.secondfire.desktop.plist` without deleting the source. Run `pnpm exec vitest run apps/desktop/src/main/updates/secondfire-desktop-update.test.ts apps/desktop/src/main/updates/auto-update.test.ts apps/desktop/src/main/windows/app-menu.test.ts apps/desktop/src/main/secondfire-mac-profile-migration.test.ts`.

To check normal startup, use the packaged app in a disposable OS account with synthetic profiles, no startup overrides and a local HTTPS fixture for the configured domain. Keep external traffic blocked. Start with no profile and verify the first document is `/app` while a browser at `/` sees the public site. Open setup, check the suggested origin, switch to a second test origin and relaunch. Check that the selected server and its test headers survive. Switch back, disconnect and reconnect the fixture and verify recovery at `/app`. In both themes check that the status below the composer wraps and clears without covering the last message. Leave updates off when no test feed exists.

After building the desktop bundle, run `node apps/secondfire/package-mac.mjs` to package the arm64 DMG and ZIP. For local Apple Development builds set only `SECONDFIRE_MAC_APPLE_DEVELOPMENT_SHA1` to the certificate's 40-digit hexadecimal fingerprint. The app and DMG use the login keychain. The wrapper leaves it unlocked or locked as the user configured it. For self-signed builds set `SECONDFIRE_MAC_SIGNING_KEYCHAIN` to the absolute path of the dedicated keychain and `SECONDFIRE_MAC_SIGNING_IDENTITY` to the signing identity. Only this mode reads `keychain-password` beside the keychain, sends it to the unlock command on stdin and locks the keychain when packaging ends. codesign finds an identity only in a keychain on the search list, so the wrapper adds the keychain while it packages and takes it off afterwards, also after an error or an interruption. If the Mac loses power meanwhile, check with `security list-keychains -d user`. Mixed settings or a blank Apple Development fingerprint fail the build. Without these settings and without a feed, the preset signs ad hoc. Run `node --test apps/secondfire/mac-signing.test.mjs`.

The update feed contains the ZIP, its blockmap and the manifest. The DMG is for first installs and for switching from the self-signed certificate to Apple Development or Developer ID. Successive updates must meet the installed app's signing requirement. Apple Development is for local testing. The pilot skips notarization. The visible copyright in the About window is `Copyright © 2026 Secondfire`.

For a manual rehearsal, reuse one preview branch with `git push origin HEAD:refs/heads/secondfire/apple-preview/builds` so both jobs can reuse their caches. Keep future pull requests on separate branches. A newer run on the same ref cancels the previous one. Once the workflow is on the default branch, Actions → Secondfire Apple previews → Run workflow also works.

**iPhone on TestFlight.** `SECONDFIRE_IOS_TESTFLIGHT=1` with `SECONDFIRE_IOS_BUILD_NUMBER` configures one signed target, `app.secondfire.ios`, without extensions or over-the-air updates. A manual GitHub run builds it without keys and, after an approval, signs and sends it: see [IPHONE-RELEASE.md](IPHONE-RELEASE.md). Run `node --test scripts/checks/secondfire-ios-build.test.mjs`.

**Do not open the preview on a Mac where you use Secondfire.** Even in Downloads, it shares your profile and may request access to the same Keychain item. Inspect the two one-day test ZIPs without launching them. The Mac job checks the ad hoc signature and four arm64 helpers after extraction. The unsigned iPhone device build uses a sample identifier and reduced capabilities. Both jobs check that updates are off. Neither uses Apple credentials or publishes a release.

Use the macOS 26 SDK and Swift 6 to build all four native helpers for distribution. Signed Secondfire builds check dictation, pointing, Mac apps and menu bar chat before signing. Before publishing, run `node apps/desktop/scripts/secondfire-verify-mac-release.mjs <file.dmg>` to check the packaged executables again. Only ad hoc test builds can omit helpers the local SDK cannot build. Exercise missing resources with `node --test apps/desktop/scripts/secondfire-build.test.mjs`.

The desktop package must include the main, shared and menu chat bundles. Check the English setup messages in the shared catalog and scan all three scripts. Only the two importing entry points share translation keys. The avatar set comparison, reserved email prefix and persisted credit error identifier remain internal.

The DMG volume, CFBundleName and localized bundle names are Secondfire. Electron finds its helpers by the raw CFBundleName. Rename those helpers before signing and drop the localized app names from page clones so they keep their own names. `node apps/secondfire/check-desktop-package.mjs <Secondfire.app>` also fails when `app-update.yml` is missing, names no generic HTTPS feed, or points to the legacy root `/downloads/desktop/` channel, because such a build never offers «Aggiorna» on the dedicated channel. The package check recognizes shared catalog imports with or without whitespace after `from` in the main and mini-chat bundles. Run `node --test apps/secondfire/check-desktop-package.test.mjs`.

Before distribution, test signed old and new builds in a disposable macOS account or VM with its own login keychain. Point both at a loopback feed **before signing**. A temporary userData path alone does not isolate the login keychain. Verify that Restart updates the same copy, keeps the profile, decrypts a dummy value saved through Safe Storage and shows no new access prompt. Check the first menu, Dock, app switcher, Finder, notifications and privacy prompts. Verify existing permissions and the names of installed page apps.

For a change of signing identity or bundle identifier, install the new DMG over the trial copy in that isolated account. At first launch macOS may request access to `Secondfire Safe Storage` (or `Koala Team Safe Storage` on older installs). Confirm the expected signer and choose Always Allow; if denied, quit the app, reopen it and choose Always Allow, because denial can make existing encrypted data unreadable. Never reset the item to work around a failed read. Record the result before handing off a differently signed build.

The production Caddyfile imports an optional glob inside the `RAKAZO_HOST` site block. The pinned Caddy image validates the base config with a warning when the glob has no match. The desktop downloads Compose overlay mounts the matching route fragment and a read-only release directory. The route strips `/downloads/desktop/` and serves the files on that origin before the web catch-all. It sets `Cache-Control: no-cache` on `latest-mac.yml`, `/secondfire/latest-mac.yml`, `Secondfire.dmg`, and `Koala-Team.dmg`, and rewrites `/Koala-Team.dmg` to `/Secondfire.dmg` when no separate legacy file exists. Signed builds of `app.secondfire.desktop` default their update feed to `https://secondfire.app/downloads/desktop/secondfire/`; `check-desktop-package.mjs` and `secondfire-verify-mac-release.mjs` reject the legacy root feed `/downloads/desktop/`. Publish the new ZIP, blockmap and `latest-mac.yml` only under `/downloads/desktop/secondfire/` and never overwrite the legacy `/downloads/desktop/latest-mac.yml` so 0.40.0 installs do not download an incompatible bundle identifier. Set `SECONDFIRE_DESKTOP_DOWNLOADS_DIR` to an absolute path on the server and optionally override `SECONDFIRE_DESKTOP_UPDATE_URL` at package build time.

For iOS over-the-air updates, set `RAKAZO_UPDATES_URL=https://secondfire.app/api/mobile-updates/manifest` (and optional `RAKAZO_UPDATES_CHANNEL=pilot`) at mobile build time. `apps/mobile/secondfire-app-config.cjs` enables `expo-updates` with `runtimeVersion: { policy: "fingerprint" }`, `checkAutomatically: "ON_LOAD"`, `fallbackToCacheTimeout: 0`, RSA-SHA256 code signing against `apps/mobile/certs/certificate.pem` (private key kept outside the repository on the Mac), and `SECONDFIRE_IOS_PERSONAL_TEAM=1` so free Personal Team builds omit paid-only capabilities without editing `app.json`. `apps/mobile/fingerprint.config.cjs` keeps comments and Android-only config or plugins out of the iOS native fingerprint so only real iOS native changes require a USB reinstall. `apps/secondfire/check-mobile-package.py` ignores JavaScript comments (so Xcode builds do not need `EXTRA_PACKAGER_ARGS="--minify true"`) and handles the two exempted lookup keys in unminified JS and compiled Hermes `.hbc` bundles while still rejecting visible old names. The API serves pre-signed manifests and `rollBackToEmbedded` `multipart/mixed` directives at `GET /api/mobile-updates/manifest` from `SECONDFIRE_MOBILE_UPDATES_DIR`, while `apps/secondfire/mobile-updates.caddy` and `apps/secondfire/docker-compose.mobile-updates.yml` serve immutable bundles and assets under `/downloads/mobile/*` (routed through `infra/secondfire-app/Caddyfile`, with `no-store` on 404s). In Settings, all pilot iOS accounts with updates enabled see the manual **Aggiorna** control (`apps/mobile/components/secondfire/mobile-update-control.tsx`), which reports checking, up-to-date, restart-to-update, and signature, network, or reload errors without disturbing the running bundle. `apps/mobile/scripts/publish-update.mjs` records the built app's embedded `EXUpdates.bundle/fingerprint` under `~/.secondfire/mobile-installed-runtime/<platform>/<channel>/<bundleId>.json` via `--record-installed` (rejecting the `file:fingerprint` placeholder), compares every OTA preparation against that recorded fingerprint before export and fails if missing or mismatched (unless `--expected-runtime-version` matches or `--allow-new-runtime-version` is passed), exports, scans, preserves the public `expoClient` config (`extra.passkeyRpIds`, `extra.iosAppGroup`), signs, verifies, prunes old staging releases, and supports `--rollback-to` and `--rollback-to-embedded`. `.github/workflows/secondfire-mobile-ota.yml` verifies Xcode-vs-script fingerprint parity (both with and without `ios/`) and runs the iOS export, brand scan, and ephemeral-key signing check on Linux when mobile or OTA files change. Run `pnpm exec vitest run packages/secondfire/src/mobile-updates.test.ts apps/mobile/lib/api/secondfire-mobile-update.test.ts apps/mobile/lib/platform/secondfire-app-config.test.ts apps/mobile/lib/platform/secondfire-publish-update.test.ts`.

**Decision.** Wiki `decisioni.md`, 8 December 2026, the pilot and the Apple account, and 9 December 2026 on a separate yes for the install.

### Secondfire files

- `.github/workflows/secondfire-mac-signing.yml`
- `.github/workflows/secondfire-apple-preview.yml`
- `.github/workflows/secondfire-ios-testflight.yml` builds the iPhone app by hand and, after an approval, signs and sends it.
- `.github/workflows/secondfire-ios-build-check.yml` builds it on pull requests and signs it with invented keys.
- `.github/actions/secondfire-ios-build/action.yml` builds the unsigned iPhone app for both.
- `scripts/checks/secondfire-ios-build.test.mjs`
- `.github/workflows/secondfire-mobile-ota.yml`
- `scripts/secondfire/check-mac-signing.sh` packages with a throwaway certificate, only on GitHub.
- `apps/desktop/native/speech/secondfire-Info.plist`
- `apps/desktop/native/mac-apps/secondfire-Info.plist`
- `apps/desktop/scripts/secondfire-build.mjs` — Compresses whitespace in desktop bundles to stay within the upstream launch budget without changing identifiers.
- `apps/desktop/scripts/secondfire-build.test.mjs`
- `apps/desktop/scripts/secondfire-mac-helper.cjs` — Read each helper name from the desktop package manifest.
- `apps/desktop/scripts/secondfire-verify-mac-release.mjs`
- `apps/desktop/src/main/secondfire-desktop.ts`
- `apps/desktop/src/main/secondfire-mac-profile-problem.ts` asks what to do when the previous Mac profile was not copied. The previous profile always stays in place.
- `apps/desktop/src/main/secondfire-mac-profile-problem.test.ts`
- `apps/desktop/src/main/locales/secondfire-profile-migration.ts`
- `apps/desktop/src/main/secondfire-document-url.ts`
- `apps/desktop/src/main/secondfire-document-url.test.ts`
- `apps/desktop/src/main/updates/secondfire-desktop-update.ts`
- `apps/desktop/src/main/updates/secondfire-desktop-update.test.ts`
- `apps/desktop/src/main/page-apps/secondfire-page-app-names.ts` clears the parent app’s localized names when cloning a page.
- `apps/desktop/src/main/page-apps/secondfire-page-apps-folder.ts`
- `apps/desktop/src/main/this-computer/secondfire-screen-permission.ts`
- `packages/adapters/src/computers/screens/secondfire-host-screen-copy.ts`
- `apps/desktop/src/main/updates/secondfire-update-messages.ts`
- `apps/secondfire/assets/it.lproj/InfoPlist.strings`
- `apps/secondfire/check-desktop-package.mjs`
- `apps/secondfire/check-desktop-package.test.mjs`
- `apps/secondfire/check-mobile-package.py` checks destinations and visible names in Metro, iOS and Android packages.
- `apps/secondfire/check-mobile-package.test.py` exercises the package scanner with local CLI fixtures.
- `apps/secondfire/desktop-downloads.caddy`
- `apps/secondfire/docker-compose.desktop-downloads.yml`
- `apps/secondfire/docker-compose.mobile-updates.yml`
- `apps/secondfire/electron-builder.mjs`
- `apps/secondfire/ios-testflight.py` checks, signs and sends the iPhone app.
- `apps/secondfire/ios-testflight.test.py`
- `apps/secondfire/ios-rehearse.py` signs with invented keys, only on GitHub's Macs.
- `apps/secondfire/mac-display-names.mjs` localizes the Mac bundle and renames the Electron helpers before signing.
- `apps/secondfire/mac-keychain-list.mjs` keeps the signing keychain on the search list only while packaging.
- `apps/secondfire/mac-keychain-list.test.mjs`
- `apps/secondfire/mac-signing.mjs`
- `apps/secondfire/mac-signing.test.mjs`
- `apps/secondfire/mobile-brand-transformer.cjs`
- `apps/secondfire/mobile-updates.caddy`
- `apps/secondfire/package-mac.mjs`
- `apps/mobile/lib/platform/secondfire-auth-returns.ts`
- `packages/contracts/src/clients/secondfire-mobile-returns.ts`
- `apps/mobile/components/secondfire/mobile-update-control.tsx`
- `apps/mobile/fingerprint.config.cjs`
- `apps/mobile/secondfire-app-config.cjs`
- `apps/mobile/secondfire-app-config.d.cts`
- `apps/mobile/lib/api/secondfire-mobile-update.ts`
- `apps/mobile/lib/api/secondfire-mobile-update.test.ts`
- `apps/mobile/lib/platform/secondfire-app-config.test.ts`
- `apps/mobile/lib/platform/secondfire-version.ts` reads the active Expo config on iOS and Android. The embedded build and OTA manifest both carry the release from `apps/desktop/package.json`, also used by the server bundle and Mac About panel.
- `apps/mobile/lib/platform/secondfire-publish-update.test.ts`
- `apps/mobile/scripts/publish-update.mjs`
- `docs/secondfire/PHONES.md`
- `docs/secondfire/IPHONE-RELEASE.md`
- `packages/auth/src/secondfire-desktop-sso.ts`
- `packages/core/src/deployment/secondfire-desktop-scheme.ts`
- `apps/web/src/pages/integrations/secondfire-mcp-return.tsx` — Desktop MCP returns use the packaged protocol for both automatic and manual opening.
- `apps/web/src/pages/integrations/secondfire-mcp-return.test.ts` — Run `pnpm exec vitest run apps/web/src/pages/integrations/secondfire-mcp-return.test.ts` to compare with the Electron package configuration.
- `packages/secondfire-brand/assets/`
- `packages/secondfire/src/mobile-updates.ts`
- `packages/secondfire/src/mobile-updates.test.ts`

### Upstream hooks

- `apps/desktop/src/main/setup/probe-server.ts` and `apps/desktop/src/main/windows/app-window.ts` — Probe and load `/app` on Secondfire, including reconnects. Profiles and health checks keep the origin.
- `apps/desktop/scripts/build.mjs` — Wraps the two Electron bundles with the desktop preset and keeps only the Italian catalog in a Secondfire package.
- `apps/desktop/scripts/build-helpers.mjs` — Links Secondfire permission prompts into the dictation and Mac apps helpers in the preset. The Electron builder includes all four helpers. `apps/desktop/scripts/verify-mac-helpers.cjs` checks the same packaged names and architectures, including the menu chat.
- `apps/desktop/scripts/copy-static.mjs` — Leaves the original setup page out of the pilot package.
- `apps/desktop/src/main/i18n.ts` — Uses the Secondfire English messages when the Secondfire build flag is on.
- `apps/desktop/src/main/auth/sso-browser.ts` — Sends the registered scheme's SSO URL with the attempt.
- `apps/desktop/src/main/auth/sso-browser.test.ts` — Checks the attempt's return URL.
- `apps/desktop/src/main/main.ts` — Reads the update and local-stack switches; also connects the IPC for local voice.
- `apps/desktop/src/main/page-apps/bundle-builder.ts` — Uses the bundle name for helper paths and the executable name for the main binary. Clears inherited names on the copy.
- `apps/desktop/src/main/page-apps/page-app-files.ts` — Uses the Koala folder name for installed page apps.
- `apps/desktop/src/main/page-apps/windows-shortcut.ts` — Uses the same folder name in the Windows Start Menu.
- `apps/desktop/src/main/system/tray-quick-ask.ts` — Sets the tray tooltip from the packaged product name.
- `packages/adapters/src/computers/screens/agent-desktop-host-screen.ts` — Uses the Koala name when screen control refuses the app's own window or an elevated Windows app.
- `packages/adapters/src/computers/screens/cua-host-screen.ts` — Uses the Koala name when screen control refuses the app's own window.
- `apps/desktop/src/main/updates/auto-update.ts` — Tracks the downloaded Mac ZIP and resets the offer when the file disappears.
- `apps/desktop/src/main/windows/app-menu.ts` — Hooks Koala Mac update checks, recovery and late install errors into the native menu and restart dialog.
- `apps/desktop/src/main/this-computer/host-screen.ts` — Uses the Koala permission sentence for screen control.
- `apps/desktop/src/main/this-computer/local-stack.ts` — Handles the desktop stack when local images are disabled.
- `.gitignore` — Excludes local mobile OTA staging artifacts and stray private key files under `apps/mobile/certs/`.
- `apps/api/src/http/sessionless-routes.ts` — Lists `GET /api/mobile-updates/manifest` as a public pre-signed OTA manifest route.
- `apps/mobile/app/(settings)/account.tsx` — Shows the release above the smaller app build in Account, with the same reading order for screen readers. Mounts the iOS manual update control below the footer.
- `apps/mobile/lib/platform/app-version.ts` and `apps/mobile/lib/platform/app-version.test.ts` — Keep the running release and installed build separate. The native fingerprint leaves the release out. Run `pnpm exec vitest run apps/mobile/lib/platform/{app-version,secondfire-app-config,secondfire-publish-update}.test.ts`.
- `apps/mobile/app.config.ts` — Wraps Expo configuration with the mobile preset and accepts its iOS bundle identifier fallback.
- `apps/mobile/lib/api/client-update.ts` — Uses the Koala distribution channel for the required update and exports the single-flight download and reload helpers for the Settings update control.
- `apps/mobile/lib/billing/self-hosted-support.ts` — Uses the support link configured for the Koala package.
- `apps/mobile/metro.config.js` — Separates the Metro cache, applies the brand transformer and checks destinations in the bundle.
- `apps/web/vite.config.ts` — Passes the brand preset to the web renderer at compile time.
- `apps/web/src/pages/integrations/McpOAuthCallback.tsx` — Offers a retry button when the browser stays on the desktop callback.
- `apps/web/src/lib/auth/sso-flow.ts` — Reads the SSO return URL from the app that opened the browser.
- `apps/web/src/lib/auth/sso-flow.test.ts` — Exercises nonce filtering with the Koala return URL.
- `infra/compose/Caddyfile.prod` — Imports the optional Koala desktop downloads route.
- `packages/auth/src/index.ts` — Trusts the Koala SSO destination when the pilot is on.
- `packages/auth/src/exact-sign-in.ts` — Issues one-time codes for the configured desktop return.
- `packages/auth/src/oidc.test.ts` — Checks return parameters, verifier exchange and replay refusal.
- `packages/contracts/src/clients/desktop.ts` — Makes the return URL available to the renderer.
- `packages/core/package.json` — Exposes the desktop scheme to the auth server, web callback and Electron preset, and `./published-copy` to the site, auth emails and offline evaluation fixtures. Also exposes `./secondfire-home` (`look`) to the web app.

## `translations` — Italian

The v0.44.1 overlay covers away mode, shell approval, recording, model settings, billing, chat and automation labels. The credits message in `apps/web/src/pages/shell/composer/composer-error.tsx` names Secondfire even when the English fallback is used.

Whoever chooses Italian also reads errors, voice permissions, memory and menus with copy that fits Koala.

**Activation.** The language the user selects. The web preset uses `VITE_DEFAULT_UI_LOCALE=it`.

**Migrations.** The starter note strings and the computer messages follow their own features.

**Tests.** `pnpm intl:extract`, `node --test scripts/checks/i18n-source-paths.test.mjs scripts/checks/secondfire-translation-overrides.test.mjs`, and `pnpm exec vitest run apps/web/src/lib/locale apps/mobile/lib/i18n apps/desktop/src/main/i18n.test.ts apps/desktop/src/main/i18n-bundle.test.ts apps/web/src/pages/settings/memory-document-label.test.ts packages/db/src/spaces/space-memory-copy.test.ts`.

**Decision.** Wiki `aggiornamenti-rakazo.md`, "What of Koala is not lost in a merge", Italian and error messages. Catalog updates must be tried again on the screens that use those entries.

Vite and Metro apply Koala entries before Lingui resolves fallbacks and compiles ICU messages. Electron uses Vite for its renderer and applies a separate overlay when packaging the native JSON catalogs. In the native message for a computer without local images, Hebrew and Vietnamese follow the terminology of the Docker setup messages. The shared catalog contains Italian corrections, English defaults for Koala messages, and the localized memory-document Archive label. Keep the tracked PO files from the upstream merge. The overlap check in `pnpm checks` requires review when a recorded upstream translation changes or a new overlap appears.

The Vite plugin loads the catalog compiler only when transforming a catalog. The production web container runs `vite preview` with production dependencies and serves the compiled catalogs. To verify this path, build the image from [CUTOVER.md](CUTOVER.md), run the Compose web command, and check that `/` returns 200 and a served JavaScript chunk contains an Italian Koala translation.

On the Koala branch, `pnpm intl:extract` refreshes the ignored source template used by the web build. The upstream instructions in `CONTRIBUTING.md` and both `translate` skills describe upstream's workflow for updating tracked PO files. Keep Koala translations in the overlay catalogs.

The v0.30.0 integration adds Italian labels for avatar styles, hands-free voice, Point and Ask, and the new connection presets. The avatar window title is **Studio avatar**. The Italian overlay calls the v0.26.0 Tasks feature “Compiti” and the agent's Activity view “Attività”. It also supplies the v0.28.1 model-page labels, the private-chat confirmation, the connection-card sentences, and the organization policy, space enrollment, private-bot sharing and model retry labels that the upstream catalog still has in English.

The v0.49 overlay adds Italian for "All skills", "Chosen skills", "Ask bot to check permissions", "Ask bot to clean up", and "The proxy at this address could not reach your computer". It also adds the three backup notices from `packages/i18n/src/computer-preview.ts` for a backup that cannot read some workspace files.

The v0.50 overlay adds the model-switch notice, the trial-card notice, the included-AI line, the provider refusal, and "Try again later." Attachment upload failures and offline speech download failures use stable codes translated in this catalog. The person never sees an engine name or a file name.

The Mac package includes both the speech and Point and Ask helpers. The bundle rewrites the window titles and the corresponding Linux placement rule together. A Koala desktop package ships English and Italian only. Any other system language falls back to English. English and Italian visible catalog values use Secondfire. English calls the menu “Change Secondfire server…”. Italian calls it “Cambia server di Secondfire…”. Source catalogs also carry the new display name in the other locales. The setup page uses the configured server as its example address and does not offer a cloud product name.

### Secondfire files

- `apps/desktop/src/main/locales/secondfire-catalog.ts`
- `apps/desktop/src/main/locales/secondfire-window-watch.ts` — Localizes window sharing and proposal confirmations in every desktop language.
- `apps/mobile/secondfire-catalog-cache.cjs`
- `apps/mobile/secondfire-lingui-transformer.cjs`
- `apps/web/secondfire-lingui.ts`
- `apps/web/src/lib/locale/space-policy-locales.test.ts`
- `apps/web/src/lib/locale/trial-it-copy.test.ts`
- `packages/adapters/src/models/secondfire-sign-in-notice.ts`
- `packages/adapters/src/models/secondfire-sign-in-notice.test.ts`
- `packages/db/src/spaces/space-memory-copy.ts`
- `packages/i18n/secondfire/`
- `packages/i18n/src/secondfire/integration-copy.ts`
- `packages/i18n/src/secondfire/password-error.ts` — Says a wrong password in the reader's language.
- `packages/i18n/src/secondfire/coded-errors.ts` — Translates attachment-upload and speech-download codes in one place.
- `packages/i18n/src/secondfire/coded-errors.test.ts`
- `packages/core/src/messages/secondfire-upload-errors.ts` — Stable codes for those failures. They name no engine and no file.
- `packages/i18n/src/secondfire/dashboard-refusals.ts` and `packages/contracts/src/threads/secondfire-dashboard-refusals.ts` — Say in the reader's language why a Dashboard card cannot be dismissed, on web and phone.
- `packages/i18n/src/secondfire/dashboard-refusals.test.ts`
- `scripts/checks/ratchets/ui/secondfire-plain-translation-macro.mjs` — Refuses a translation written as `x.t`, which the macro does not see and the built app shows empty.
- `apps/mobile/lib/api/secondfire-password-error.test.ts`
- `packages/i18n/src/secondfire/computer-defaults.ts`
- `packages/secondfire-brand/src/auth-copy.ts`
- `scripts/checks/secondfire-translation-overrides.test.mjs`

### Upstream hooks

- `packages/adapters/src/models/model-sign-in-expiry-notice.ts` — Sends the warning that a model sign-in ends in Italian to whoever uses the app in Italian.
- `apps/desktop/scripts/build.mjs` — Emits the native JSON catalogs with their overlays.
- `apps/desktop/src/main/i18n.test.ts` — Checks the active native catalog with its overlay.
- `apps/desktop/src/main/locale-catalogs.ts` — Applies the Koala overlays to the native catalogs.
- `apps/mobile/app/pair.tsx` — Names Secondfire in the phone-pairing instructions.
- `apps/mobile/metro.config.js` — Includes the Koala catalog in the translation cache version.
- `apps/mobile/metro-transformer.js` — Compiles the merged catalog for Metro.
- `apps/mobile/app/(settings)/integrations.tsx` — Localizes preset descriptions.
- `apps/mobile/components/cards/AppConnectCard.tsx` — Localizes the connection hint.
- `apps/mobile/components/integrations/add-custom-integration.tsx` — Localizes preset descriptions and connection hints.
- `apps/web/src/pages/plugins/plugin-browse.tsx` — Localizes preset descriptions.
- `apps/web/src/pages/plugins/source-form.tsx` — Localizes preset descriptions and connection hints.
- `apps/web/src/pages/shell/chat/message-cards.tsx` — Localizes the connection hint.
- `packages/i18n/src/user-error.ts` — Reads the wrong-password text, the Dashboard refusals, and the upload and speech codes from our catalog.
- `packages/core/src/index.ts` — Re-exports the upload and speech-download codes.
- `apps/api/src/content/artifact-chunked-uploads.ts` — Returns those codes for a chunked attachment upload.
- `apps/api/src/content/artifact-routes.ts` — Returns the same codes for a direct attachment upload.
- `apps/web/src/lib/calls/tinyasr-cache.ts` — Throws a speech-download code instead of an engine or file name.
- `apps/web/src/lib/calls/tinyasr-cache.test.ts` — Expects those codes.
- `apps/mobile/lib/voice/tinyasr-models.ts` — Maps a native download failure to a code at the JavaScript boundary.
- `apps/web/src/pages/settings/TinyAsrSettingsRow.tsx` — Shows the catalog sentence when a speech download fails.
- `apps/web/src/pages/shell/composer/TinyAsrSetupDialog.tsx` — Shows the catalog sentence when a speech download fails.
- `apps/mobile/components/voice/tinyasr-settings-section.tsx` — Shows the catalog sentence when a speech download fails.
- `apps/mobile/lib/composer/composer-dictation.ts` — Shows the catalog download failure and the short retry sentence.
- `apps/api/src/threads/dashboard.ts` and `packages/contracts/src/index.ts` — Share the two refusals that the apps translate.
- `apps/web/src/pages/shell/composer/chat-composer-area.tsx` — Uses the plain `t` macro for the two side chat notices.
- `packages/i18n/src/plugin-catalog.ts` — Exposes the shared translations for preset text.
- `apps/web/src/pages/shell/bots/bot-settings-sections.tsx` — Separates chat visibility from the computer choice in the description.
- `apps/web/vite.config.ts` — Compiles and watches the merged catalogs for web and the Electron renderer.
- `packages/testkit/src/lingui-core-macro.ts` — Supports the Lingui context in the test macro so Archive is distinct from the other entries.

## `upload-quota` — Chunked upload limits

Every piece is exactly the agreed size. The reservation transaction checks one person's total across Spaces and the total for this Space. Each attempt records its actual storage key before writing. Retrying a committed part replays its receipt. A write lease bounds when an in-flight attempt can commit. Cleanup checks the attempt identity so an old writer cannot remove a newer part. The manifest limit allows the longest storage key. Total quota and individual file size have separate messages.

**Activation.** Chunked attachment upload. No flag.

**Migrations.** `20270404000000_artifact_upload_replaced_key`, `20270405000000_secondfire_upload_reservations`, `20270405000001_secondfire_upload_person_index`. The nullable lease field leaves the previous client working. The person index is built concurrently. The total function returns one number for the authenticated person and has a stable name across the offline database rename.

**Tests.** `secondfire-upload-quota.test.ts`, `artifact-routes.test.ts` and `secondfire-upload-reservations.postgres.test.ts` with two HTTP servers and separate PostgreSQL pools.

### Secondfire files

- `apps/api/src/content/secondfire-upload-quota.ts`
- `apps/api/src/content/secondfire-upload-cleanup.ts`
- `apps/api/src/content/secondfire-upload-quota.test.ts`
- `apps/api/src/content/secondfire-upload-reservations.postgres.test.ts`
- `packages/db/src/spaces/secondfire-space-upload-parts.ts`
- `packages/db/prisma/migrations/20270404000000_artifact_upload_replaced_key/migration.sql`
- `packages/db/prisma/migrations/20270405000000_secondfire_upload_reservations/migration.sql`
- `packages/db/prisma/migrations/20270405000001_secondfire_upload_person_index/migration.sql`

### Upstream hooks

- `apps/api/src/content/artifact-chunked-uploads.ts` and `apps/api/src/content/artifact-routes.ts` — Reserve and finalize parts, check receipts and report the attachment limit.
- `apps/api/src/content/artifact-routes.test.ts` — Checks the agreed size, quota messages, replay and cleanup.
- `packages/adapter-kit/src/stores.ts`, `packages/adapters/src/storage/artifacts.ts` and `packages/adapters/src/storage/artifact-store-factory.ts` — Let the upload reserve the real storage key before writing.
- `packages/db/prisma/schema.prisma` and `packages/db/src/database/advisory-locks.ts` — Record the lease and define the advisory locks for open bytes.
- `packages/db/src/spaces/spaces.ts` and `apps/api/src/cli/space-transfer/transfer-delete.ts` — Respect active leases and clean the recorded keys when deleting a Space.

## `pages` — Opening panels

Whoever opens a Koala link from the menu or from an invite reaches the internal panel on web, Electron or the phone.

**Activation.** `SECONDFIRE_PILOT=1` exposes the links from the server, with the permissions and availability of each feature. Clients reread the space after a content-free signal.

**Migrations.** None for opening. The pages use the data and the migrations of the features they belong to.

**Tests.** `pnpm exec vitest run apps/web/src/App.test.tsx apps/web/src/pages/secondfire-workspace.test.tsx apps/mobile/components/secondfire/workspace.test.tsx apps/mobile/lib/account/account-screen.test.tsx packages/secondfire-brand/src/menu.test.ts apps/web/src/lib/auth/sign-in-next.test.ts`.

**Decision.** Option A (owner decision of 2026-12-08, see the project wiki). Upstream hosts the opening, and the pages live in Secondfire files.

The Secondfire menu keeps the server's full page list for saved addresses and practice invitations. On 15 December 2026 the owner chose to show Projects, Practices, Teams and connected Memory as workspace actions. Guide and published News appear at the bottom. The menu reads `GET /api/secondfire/menu` for published notices and pending deliveries visible to the current user. Pending requests keep a shortcut. Models and Approvals in Settings open the original pages for the active space. General saves the account theme on all clients.

The mobile Secondfire pages share the pathless `(secondfire)` route group inside Settings, so their public paths stay the same.

### Secondfire files

- `apps/mobile/app/(settings)/(secondfire)/secondfire-approvals.tsx`
- `apps/mobile/components/secondfire/menu.tsx`
- `apps/web/src/pages/secondfire-watch.ts`
- `apps/web/src/pages/settings/secondfire-access.tsx`
- `apps/web/src/pages/shell/sidebar/secondfire-menu.tsx`
- `packages/secondfire-brand/src/menu.ts`
- `packages/secondfire-brand/src/menu.test.ts`
- `apps/secondfire/nav-links.ts`
- `apps/secondfire/package.json`
- `apps/secondfire/page-controls.tsx`
- `apps/secondfire/page-data.ts`
- `apps/secondfire/pages.tsx`
- `apps/mobile/app/(settings)/(secondfire)/secondfire-info.tsx`
- `apps/mobile/app/(settings)/(secondfire)/secondfire-workspace.tsx`
- `apps/mobile/components/secondfire/api.ts`
- `apps/mobile/components/secondfire/controls.tsx`
- `packages/secondfire/src/workspace-changes.ts`
- `packages/secondfire/src/workspace-routes.ts`

### Upstream hooks

- `apps/api/src/app.ts` — Mounts routes, menus, runtime checks and service state; honors the mail and Bot Access switches.
- `apps/mobile/app/(settings)/models.tsx` — Opens company access from account model settings.
- `apps/mobile/lib/api/mobile-types.ts` — Exposes the pilot links in the configuration the mobile chat uses.
- `apps/mobile/lib/settings/settings-sheet.test.ts` — Includes pathless groups when checking settings links.
- `packages/testkit/src/screenshots/ios-screenshot-catalog.test.ts` — Leaves the Koala settings screens out of the iOS catalog until a capture exists.
- `apps/mobile/lib/settings/settings-sheet.ts` — Registers the Koala screens in the mobile settings stack.
- `apps/web/src/lib/query/space-changes.ts` — Skips the generic Johnny and space reread; rereads computer preferences on their signal.
- `apps/web/src/pages/NavLinkPage.tsx` — Opens the internal guide and space pages on web and Electron; rereads after notifications.
- `apps/web/src/pages/Shell.tsx` — Connects browser reading and the thread to the chat; also passes the menu and the space to the panels.
- `apps/web/src/pages/shell/sidebar/shell-sidebar.tsx` — Connects internal pages to the menu on Electron too and shows the Workshop when it is available.
- `apps/web/src/styles.css` — Includes the Koala panels in the Tailwind scan.
- `packages/contracts/src/spaces/space.ts` — Declares the content-free signals for panels, Johnny and computer preferences.

## `work-files` — Work attachments

People can attach XML, TSV, YAML, OpenDocument text, sheets and presentations, RTF, P7M, calendar and vCard files. Web, Electron and Expo use the same file types. XML opens as plain text. Files without a preview keep their download action. When a message has no caption, the chat list shows 📎 and the first named attachment. Hidden deliveries stay hidden.

**Activation.** Built in. **Migrations.** None.

**Decision.** Accept known extensions when a picker reports a missing or generic type. Normalize aliases before upload validation and keep the original bytes. Do not parse XML or verify signatures. Keep existing access checks, size and count limits, and download headers.

**Tests.** Run `pnpm exec vitest run --maxWorkers=1 secondfire-attachment-preview.test.ts thread-listing.test.ts secondfire-work-files.test.ts artifact-routes.test.ts artifacts.test.ts attachment-picker-accept.test.ts pick-attachments.test.ts packages/core/src/messages/attachments.test.ts packages/contracts/src/threads/attachments.test.ts`.

### Secondfire files

- `packages/db/src/threads/secondfire-attachment-preview.ts`
- `packages/db/src/threads/secondfire-attachment-preview.test.ts`
- `packages/contracts/src/threads/secondfire-work-files.ts`
- `packages/core/src/messages/secondfire-work-files.test.ts`
- `apps/api/src/content/secondfire-work-files.test-support.ts`

### Upstream hooks

- `packages/db/src/threads/thread-listing.ts` — Fall back to the attachment name in shared chat previews.
- `packages/contracts/src/threads/attachments.ts` — Include the shared file types.
- `packages/core/src/messages/attachments.ts` — Resolve picker metadata and file names for downloads and the computer.
- `apps/mobile/lib/artifacts/artifact-file.ts` and `apps/mobile/lib/artifacts/artifact-file.test.ts` — Keep both YAML suffixes when sharing a typed document. A plain text YAML attachment can also keep its name.
- `apps/web/src/lib/composer/attachment-picker-accept.ts` — Offer the extensions in the desktop file picker.
- `apps/web/src/lib/composer/attachment-picker-accept.test.ts` — Check the XML filter.
- `apps/api/src/content/artifacts.ts` — Normalize work files for streamed and base64 uploads.
- `apps/api/src/content/artifact-routes.test.ts` — Exercise protected downloads through the HTTP harness.
- `apps/api/src/content/artifacts.test.ts` — Check the base64 upload path.

## `chat-send-queue` — Queued chat messages

Whoever writes while the bot is still answering sees the message wait as a card above the composer, on web and Electron, and every tab and window shows the same cards: the queue lives on the server, per chat thread and per sender. When a turn ends the server sends the first card, and each card waits for the turn before it. Each card can be edited in place, reordered by drag or arrow keys, sent now into the running turn, or deleted; the queue can be sent all at once while the bot is idle, or cleared. The design and the mapping to Orca's queue are in [chat-send-queue.md](chat-send-queue.md). The new English and Italian copy is in our catalog, `packages/i18n/secondfire/messages.json`.

**Activation.** No switch. A plain send (no reply, quotes, open page, skill, group or routine mention, or file resend) goes through `POST /api/secondfire/chat-queue/submit`: the server sends it at once when the bot is idle, when the bot asks the person something, or when a message names only people and so starts no turn, and queues it otherwise. A message names only people in a group when it names no bot, and in a shared chat with one bot when it picks a teammate and not the bot. Such a card, also one queued by an earlier release, goes even while a turn works, the bot asks the sender something, or the queue pauses, and the bot's open questions never refuse it. Send all sends each such card on its own, first, and joins only the rest, so a request to the bot is never sent inside a message that keeps the bot asleep. The setting "While the bot is working" in account settings chooses between Queue (the default) and Send now (into the running turn); where Enter sends, Cmd or Ctrl+Enter does the other one, and where it does not, Cmd or Ctrl+Enter follows the setting. A send or a queue change aimed at a chat the bot has moved away from is refused, so private words never reach a shared chat. Clearing the chat drops its queued cards. Nothing leaves the queue while the bot asks the sender something, and Send now is refused then with a message saying why. After Stop or a failed turn the queue pauses until Resume or a new message the person writes into that chat. A card being edited stops the queue there; a card the server cannot send stays, held, with the reason, and a card whose pictures the model cannot see offers "Send as file". When the server could not tell whether the model sees, the card says so in the server's words and also offers "Send now", to try again. Mobile keeps the original behaviour for now: the routes take its bearer token, but the app has no cards yet.

**Migrations.** `20270130250000_koala_chat_send_queue` adds what is now `secondfire_chat_send_queue` (one row per card, words sealed with the space's content key, files as uploaded artifact ids, the token of the send that claimed it) and `secondfire_chat_send_queue_marks` (the last Resume), both with forced row-level security, and the `chat_send` column of `secondfire_appearance`.

**Tests.** `pnpm exec vitest run apps/web/src/pages/shell/composer/secondfire-chat-queue.integration.test.tsx apps/web/src/pages/shell/chat/secondfire-thread-sync-queue.test.tsx apps/web/src/pages/shell/chat/secondfire-thread-sync-first-frame.test.tsx`, then, on the trial database of [tests](#tests--product-tests), `VERIFY_DATABASE=1 pnpm exec vitest run apps/api/src/threads/secondfire-chat-send-queue-service.postgres.test.ts apps/api/src/threads/secondfire-chat-send-queue-routes.postgres.test.ts apps/api/src/threads/secondfire-chat-send-queue.postgres.test.ts --no-file-parallelism` and `SECONDFIRE_PILOT_VERIFY=1 pnpm exec vitest run packages/testkit/src/product/secondfire-pilot.postgres.test.ts`.

**Decision.** Owner request of 11 December 2026 (item 315), version 2 approved on 12 December 2026 ("Sì, come Orca"): the queue moved from the browser tab to the server so every tab and the desktop app show it and it survives reloads. The server sends each card through the app's own `threads.send` as the person, so every check of a composer send applies, with `queued: { questionsOnScreen: [] }` so a question that arrives meanwhile refuses the send instead of being answered by it. An advisory lock per thread and sender and a `sending` claim with its own token let only one send through, and the send removes its cards by that token in the transaction that stores the message, on Johnny's path for followed chats too, so a cleared chat never receives a card, a stored message never leaves its cards to go again, and a stale send never takes a card edited or claimed again. A new message clears a pause in that same transaction, only in the chat it lands in. Turn ends reach the queue from an in-process follower of the thread's events and from the chat on screen, which asks for a drain when it goes idle. Editing changes the words only; to change chips or files, delete the card and write it again.

On mount, the composer removes obsolete per-tab queue entries as described in [chat-send-queue.md](chat-send-queue.md). Point and Ask sends its selection directly, outside the queue.

### Secondfire files

- `apps/api/src/threads/secondfire-chat-send-queue-routes.postgres.test.ts`
- `apps/api/src/threads/secondfire-chat-send-queue-routes.ts`
- `apps/api/src/threads/secondfire-chat-send-queue-service.postgres.test.ts` — The resume lock-order test checks only the session blocked by the concurrent send.
- `apps/api/src/threads/secondfire-chat-send-queue-service.ts`
- `apps/api/src/threads/secondfire-chat-send-queue.postgres.test.ts`
- `apps/api/src/threads/secondfire-chat-send-queue.ts`
- `apps/web/src/lib/composer/secondfire-chat-queue.ts`
- `apps/web/src/components/settings/secondfire-chat-send-setting.tsx`
- `apps/web/src/pages/shell/chat/secondfire-thread-sync-first-frame.test.tsx`
- `apps/web/src/pages/shell/chat/secondfire-thread-sync-queue.test.tsx`
- `apps/web/src/pages/shell/composer/secondfire-chat-queue.tsx`
- `apps/web/src/pages/shell/composer/secondfire-chat-queue.integration.test.tsx`
- `docs/secondfire/chat-send-queue.md`
- `packages/contracts/src/threads/secondfire-chat-send-queue-api.ts`
- `packages/contracts/src/threads/secondfire-chat-send-queue.ts`
- `packages/db/src/threads/secondfire-chat-send-queue-cleanup.ts`
- `packages/i18n/src/secondfire/chat-send-queue.ts`
- `packages/secondfire/migrations/20270130250000_koala_chat_send_queue/migration.sql`

### Upstream hooks

- `apps/api/src/app.ts` — Hands the queue's routes the trusted origins and the server's stop signal.
- `apps/api/src/auth/request-session.ts` — Mounts the queue's routes with the pilot's routes.
- `apps/api/src/routes/account.ts` — Lets the queue's signal through to the person's preference stream.
- `apps/api/src/threads/thread-send.ts` — Hands Johnny's path for followed chats the queue's step, so a message it stores removes its queued cards and clears the pause in the same transaction.
- `apps/api/src/threads/thread-dispatch.ts` — Refuses a queued message that would answer a question that was not on its sender's screen, or hand back a computer waiting for its sender, unless the message wakes no bot, removes the server queue's cards in the transaction that stores their message, and there clears the sender's pause when a new message of theirs lands.
- `apps/web/e2e/approvals/consequential-approval.spec.ts` — Accepts the chat queue submit route alongside `threads/send` when waiting for a plain send.
- `apps/web/e2e/chat/peer-messages.spec.ts` — Uses Cmd/Ctrl+Enter to steer directly into the running peer turn.
- `apps/web/e2e/chat/stop-by-message.spec.ts` — Uses Cmd/Ctrl+Enter to send the stop message directly into the running turn.
- `apps/web/e2e/golden.spec.ts` — Checks that a message sent while the bot works lands in the chat send queue.
- `apps/web/src/lib/query/space-changes.ts` — Re-reads the queue on the queue's signal from the Shell's notification stream.
- `apps/web/src/pages/settings/AccountSettingsOverlay.tsx` — Shows the "While the bot is working" setting under Preferences.
- `apps/web/src/pages/shell/chat/use-thread-sync.ts` — Re-reads the queue when the chat on screen, a bot's or a group's, is cleared. A head check that answers after the chat was left returns at once: it touches neither the computer state nor the side data of the chat open now.
- `apps/web/src/pages/shell/composer/chat-composer-area.tsx` — Shows the queue above the composer, for the thread the composer shows, and routes the composer's send through it after a `/btw` question. A side chat sends directly.
- `apps/web/src/pages/shell/composer/use-composer-actions.ts` — Sends a plain message through the queue's route instead of `threads.send`, and shows it in the chat at once only when the bot is idle and nothing waits.
- `packages/contracts/src/index.ts` — Exports the queue's API and the code of a queued send refused for a waiting question.
- `packages/contracts/src/spaces/space.ts` — Declares the content-free signal that a person's queue changed.
- `packages/contracts/src/threads/thread-send.ts` — Lets a send carry the question cards its sender saw, which the queue sets to none.
- `packages/db/src/threads/events.ts` — Drops a chat's queued cards when the chat is cleared, and signals each sender after the clear commits.
- `packages/i18n/src/user-error.ts` — Words the queue's refusals.

## `group-mentions` — People picked in a group

Whoever picks a person from the mention list of a group chat writes to that person only: neither the name nor the words after it are read again as a bot, and a person called "Everyone" or "Giulia @Beta" wakes none. A rename before the message leaves changes nothing. Other mentions in the same message still count.

**Activation.** Always on.

**Migrations.** None.

**Tests.** `pnpm exec vitest run packages/core/src/composer/secondfire-selected-people.test.ts packages/core/src/composer/group-mentions.test.ts`, and on the trial database of [tests](#tests--product-tests) the cases "sends a group message that names only people at once, while a bot works" and "never starts a bot for the picked name" in the queue tests of [chat-send-queue](#chat-send-queue--queued-chat-messages).

**Decision.** The composers of web and phone know where each picked name stands, so a send carries it: the optional `ranges` on a person in `mentions`, start and end in the final text. One function, `finalSend`, gives web and phone the final text and those places together, at once or for the queue: when the message names the open page, its link comes first and the places move with the words. The server leaves those stretches out when it looks for other mentions. The queue keeps them with the card, moves them when the card is edited and when several cards leave as one message. The rule sits in the one function that the direct send, the model check and the queue all use.

**Limits.** The server ignores a range that is outside the text, does not start on an `@`, ends inside a word, spans lines or is longer than 256 characters, and a list of more than 64. It cannot check the name itself, which may have changed since, so a sender's app can only silence a mention typed in that sender's own message; a bot picked from the list is woken by its id. Without a usable range, as from an older app, every stretch that reads as the person's current name counts, inner `@` included: there a hand-typed bot name that starts with a picked person's name wakes nobody, and neither does "@everyone" next to a picked person called "everyone". Editing a waiting message sends plain text: a picked name typed over with a longer bot name still counts as the person.

### Secondfire files

- `packages/core/src/composer/secondfire-selected-people.test.ts`
- `packages/core/src/composer/secondfire-selected-people.ts`

### Upstream hooks

- `apps/api/src/threads/thread-target.ts` — Hands the mentions with their ranges to the function that finds who a group message names.
- `apps/mobile/components/composer/thread-composer.test.tsx` — Checks the place the phone's composer sends for a picked person.
- `apps/mobile/lib/thread/send/thread-send.test.tsx` — Checks that the place moves when the message names the open page.
- `apps/mobile/lib/thread/send/thread-send.ts` — Takes the final text and the mentions together from `finalSend`.
- `apps/web/src/pages/shell/composer/composer.test.tsx` — Checks the place the web composer sends for a picked person.
- `apps/web/src/pages/shell/composer/use-composer-actions.test.tsx` — Checks that the place moves when the message names the open page, at once and to the queue.
- `apps/web/src/pages/shell/composer/use-composer-actions.ts` — Takes the final text and the mentions together from `finalSend`.
- `packages/contracts/src/threads/thread-send.ts` — Declares the optional `ranges` of a picked person.
- `packages/core/src/composer/composer-mention-bindings.ts` — Gives the picked people their places in the prompt, as the other chips have.
- `packages/core/src/composer/composer-mentions.ts` — Moves the places to the text that is sent and puts them in the send.
- `packages/core/src/composer/group-mentions.ts` — Leaves the picked people's names out of the text before it looks for typed mentions.
- `packages/core/src/index.ts` — Exports `finalSend` and the helpers the queue uses to move the places.

## `work-continuity` — Open work keeps going

A bot with open work in this chat does not stop on a plain text reply. The scratchpad keeps that state on the first line of an item's notes: the phase, an optional peer, an optional thread, how many times that item has already continued, and an optional stop reason when a continuation cap pauses it. The item uses a status that already exists: open while the work is in progress (including when paused at a continuation cap, so it stays recoverable and never looks finished), parked while it waits, and done when it is finished. A direct chat shows the work status in a quiet footer below the composer, outside the scrolling transcript. It updates when the scratchpad changes and takes no space when idle. Writing with no tool call still ends the turn, except when this chat has an item in progress or the reply promised more work. Saving a correction does not start the turn again on its own. One run starts again at most three times, and one item continues at most nine times. When either cap stops open work, the runtime logs a structured `work_continuity.cap_reached` warning without private content, records `stop=run_cap` or `stop=item_cap` on the open item's marker line, signals a scratchpad refresh so the footer shows it paused at the limit, and clears the stop marker if a later step resumes. Both spent and stop marker updates run as a single Prisma transaction of scoped conditional writes matched on the read status, notes, and timestamp so concurrent edits or newer phases are never overwritten, exhausted items stay out of spent batches, and any batch failure rolls back cleanly without notifying or scheduling a continuation. The scratchpad change signal and the runtime's follow-up queue sit outside that Prisma transaction and run only after the transaction commits with at least one updated row. Only a person's message, a follow-up, a resume, another bot's message, or a helper's result can start it. A group, a reserved chat, a quiet reply, a guest, a question to the person, a takeover, or Stop does not. A result for this bot's own request tells it to continue the open work, and a note that was waiting on that sender becomes in progress again. A helper's return does the same for a note waiting on that helper.

In an explicitly requested series, the bot can set `more_questions` on a single `ask_user` call. If its first reply after the answer is text alone, Pi checks once whether the next question is due. This requires a direct user turn and either no work marker and no link, or a `series_item_id` matching the only parked `waiting_user` marker in the thread. The check never reopens a note or spends its budget. A single open in_progress marker scoped to this thread keeps the ordinary continuation path and its caps if the optional ID is absent or matches. Conflicting markers or a stale ID stop the series path. The model must identify pauses and changes of plan in free text. Updating the note before replying prevents a recheck.

**Activation.** No switch.

**Migrations.** None. The state lives in the notes of the existing scratchpad items.

**Tests.** `VERIFY_DATABASE=1 pnpm exec vitest run secondfire-question-series.postgres.test.ts` and `pnpm exec vitest run packages/secondfire-brand/src/work-continuity.test.ts packages/secondfire/src/work-continuity.test.ts packages/adapters/src/runs/assembly/secondfire-turn-continuity.prompt.test.ts packages/adapters/src/runtime/pi/secondfire-work-continuation.test.ts apps/web/src/pages/shell/chat/secondfire-work-status.test.tsx apps/mobile/components/thread/thread-screen-secondfire.test.tsx packages/adapters/src/messaging/bot-messages.test.ts packages/adapters/src/tasks/background-helpers.test.ts packages/adapters/src/runs/executor/secondfire-work-continuity.executor.test.ts`.

**Decision.** Owner request, Secondfire item 402, 16 December 2026: the complete behaviour, which is the continuity instruction, a wake that continues the work, and an end-of-turn restart. The same day's re-read keeps that restart inside one chat and one item. Item 443 places the status below the composer so the header, search and message anchors stay clear. Use up to two lines with the full label available to screen readers. On phones the footer follows the keyboard and clears the home indicator.

### Secondfire files

- `apps/mobile/components/thread/thread-screen-secondfire.tsx`
- `apps/mobile/components/thread/thread-screen-secondfire.test.tsx`
- `apps/mobile/components/thread/use-secondfire-thread-screen.ts`
- `apps/web/src/pages/shell/chat/secondfire-work-status.test.tsx`
- `apps/web/src/pages/shell/chat/secondfire-work-status.tsx`
- `packages/adapters/src/messaging/secondfire-reopen-waiting-work.ts`
- `packages/adapters/src/runs/assembly/secondfire-turn-continuity.prompt.test.ts`
- `packages/adapters/src/runs/assembly/secondfire-turn-continuity.prompt.ts`
- `packages/adapters/src/runs/assembly/secondfire-work-signal.ts`
- `packages/adapters/src/runs/executor/secondfire-work-continuity.executor.test.ts`
- `packages/adapters/src/runtime/pi/secondfire-work-continuation.test.ts`
- `packages/adapters/src/runtime/pi/secondfire-work-continuation.ts`
- `packages/secondfire-brand/src/work-continuity.test.ts`
- `packages/secondfire-brand/src/work-continuity.ts`
- `packages/secondfire/src/work-continuity.test.ts`
- `packages/secondfire/src/work-continuity.ts`
- `packages/testkit/src/product/secondfire-question-series.postgres.test.ts`

### Upstream hooks

- `packages/adapters/src/tools/builtin-conversation.tool-definition.ts` — Declares the optional question-series flag.
- `packages/adapters/src/runtime/pi/tools/pi-runtime-tool-parameters.ts` — Accepts the flag on Pi questions.
- `apps/api/src/routes/memory.ts` — Signals a scratchpad change after a note is created, updated, or removed.
- `apps/mobile/components/bots/bot-context-cards.tsx` — Hides the machine line before the expandable note is built.
- `apps/mobile/components/thread/thread-composer-dock.tsx` — Leaves the bottom safe area to the footer while it is visible.
- `apps/mobile/components/thread/thread-screen.tsx` — Passes the account capability so guests skip the work read and see no cached status. Places the status below the dock, includes its height for overlays, preserves the native list origin and leaves bottom spacing to the call controls during a call.
- `apps/mobile/lib/api/roster-signals.ts` — Re-reads the scratchpad when its signal arrives.
- `apps/web/e2e/golden.spec.ts` — Allows aborted in-flight `scratchpad/list` refetches during bot switches.
- `apps/web/src/lib/query/space-changes.ts` — Re-reads the scratchpad when its signal arrives.
- `apps/web/src/pages/Shell.tsx` — Supplies work status for the current direct chat and skips the read for guests and restricted aliases.
- `apps/web/src/pages/shell/chat/chat-column.tsx` — Renders the status after the composer and confines search to the chat width.
- `apps/web/src/pages/shell/chat/chat-find-bar.tsx` — Allows a long match count to wrap beside the search input.
- `apps/web/src/pages/shell/chat/transcript.tsx` — Runs its alignment through `useSecondfireAlignedTranscript`, which reuses the existing scroll and reply anchors when the footer changes the available height.
- `apps/web/src/pages/space/ScratchpadSection.tsx` — Hides the machine line before the expandable note is built.
- `packages/adapter-kit/src/agent-runtime.ts` — Lets a turn ask whether open work should continue.
- `packages/adapters/src/messaging/bot-messages.test.ts` — Covers that wake and the reopened note.
- `packages/adapters/src/messaging/bot-messages.ts` — A result for this bot's own request continues the work and reopens a note waiting on the sender.
- `packages/adapters/src/runtime/pi/pi-runtime-output.ts` — Starts another step after a text-only stop when open work remains.
- `packages/adapters/src/runs/tools/run-tools-tasks.ts` — Signals a scratchpad change after a tool writes a note.
- `packages/adapters/src/runs/turn/run-model-turn.ts` — Adds the continuity instruction, with its own cache fingerprint, and wires the thread's scratchpad continuation, spent counter, and cap-stop marker.
- `packages/adapters/src/tasks/background-helpers.test.ts` — Covers a note reopened when a helper returns.
- `packages/adapters/src/tasks/background-helpers.ts` — Reopens a note waiting on a helper when that helper returns.
- `packages/contracts/src/spaces/space.ts` — Names the scratchpad change signal.

## `single-turn-chat` — Single active turn per private chat

In a bot's direct chat (shared or per-member private thread), at most one in-chat run works at a time. A message sent while a `bot_message` run is working no longer launches a parallel `follow_up` run when that run pauses for `ask_user`; pending steering waits for up to `CHAT_WAIT_MS` via a durable keyed `steering.release` wake scheduled in the pause transaction plus a lightweight index-backed pass in `job-reconciler` (covering restarts and pre-existing waiting rows on deploy), releasing under the thread lock so concurrent wakes, recovery, and user answers create at most one follow-up in original message order. Incoming `bot_message`, `inChat` routine, and app-connection `follow_up` turns wait behind a fresh `waiting_input` run for the same person for up to `CHAT_WAIT_MS` (waking earlier if the waiting run finishes or expires), and start once `CHAT_WAIT_MS` elapses — including immediately for days-old unanswered cards already present on deploy, across server restarts, and without infinite wakeups. Any turn that starts while an open card remains receives a per-turn `<open_waiting_questions>` prompt note telling it what is still awaiting the user and instructing it not to repeat the question or duplicate the operation. In the app and on live voice calls (where `LiveVoiceRuns` follows the resumed run and speaks its final reply aloud), a person's normal message — including an attachment-only send or after a queued hidden peer message arrived — answers and resumes an eligible open question, or closes the superseded question card and cancels the stale waiting run before starting one new run. On the direct line (`messaging`), a message answers only questions belonging to 1:1 `messaging` runs (matching `messaging-delivery.ts` so the reply returns on the direct line); for open questions from app/bot/routine runs it closes the card as superseded without resuming that run and starts a fresh `messaging` turn that replies on the direct line with the closed question in history. Two already-open runs (or crash-recovered expired-lease runs) racing to claim or resume in the same private chat are serialized under the thread lock so only one executes at a time; a losing crash-recovered run gets a backup wake and wakes immediately when the active run finishes. In the `pi` runtime (not `acp`), when a paused turn resumes after intervening chat activity (whether ending on a bot reply with or without a stored transcript, tool steps, a user/peer message, or a system note, including in brand-new chats), it keeps the intervening turns in chronological order and continues without repeating questions or actions already done. Group chats, background helpers (`trigger: "helper"`), non-in-chat routines (`inChat: false`), takeover waits, and tool/secret approval cards keep their existing rules (typed text never approves, grants, or dismisses a confirmation, and another user can never answer or retire someone else's question).

**Activation and migrations.** Always on for private bot chats. No schema migration.

**Tests.** `VERIFY_DATABASE=1 pnpm exec vitest run --no-file-parallelism packages/adapters/src/runs/lifecycle/secondfire-single-turn.postgres.test.ts apps/api/src/threads/secondfire-single-turn-send.postgres.test.ts` and `pnpm exec vitest run packages/adapters/src/runtime/pi/secondfire-intervening-resume.test.ts`.

### Secondfire files

- `apps/api/src/threads/secondfire-single-turn-send.postgres.test.ts`
- `packages/adapters/src/runs/assembly/secondfire-open-question-context.prompt.ts`
- `packages/adapters/src/runs/assembly/secondfire-open-question-context.ts`
- `packages/adapters/src/runs/lifecycle/secondfire-pending-steering.ts`
- `packages/adapters/src/runs/lifecycle/secondfire-single-turn.postgres.test.ts`
- `packages/adapters/src/runs/lifecycle/secondfire-single-turn.ts`
- `packages/adapters/src/runtime/pi/secondfire-intervening-resume.prompt.ts`
- `packages/adapters/src/runtime/pi/secondfire-intervening-resume.test.ts`
- `packages/adapters/src/runtime/pi/secondfire-intervening-resume.ts`
- `packages/db/src/runs/secondfire-single-turn.ts`
- `packages/db/src/threads/secondfire-single-turn-send.ts`

### Upstream hooks

- `apps/api/src/threads/thread-dispatch.ts` — Reuses `settlePrivateWaitingQuestionsInTransaction` and attachment-derived fallback answer text for private-chat sends so text and attachment-only replies answer or retire open questions.
- `packages/adapter-kit/src/agent-runtime.ts` — Adds optional `runId` on `AgentRunRequest["history"]` entries so resumed `pi` turns can identify intervening replies even without a stored transcript.
- `packages/adapter-kit/src/background-jobs.test.ts` — Adds `"steering.release"` to the exhaustive handler fixture.
- `packages/adapter-kit/src/background-jobs.ts` — Defines the keyed `"steering.release"` background job payload, schema, and constructor.
- `packages/adapters/src/runs/assembly/run-assembly-context.ts` — Appends the per-turn `<open_waiting_questions>` note when a private-chat turn starts while another run has an open `waiting_input` card.
- `packages/adapters/src/runs/assembly/run-assembly-history.ts` — Populates `runId` on history entries mapped from persisted messages.
- `packages/adapters/src/runs/lifecycle/chat-wait.ts` — Composes `busyRunWhere` with bounded `CHAT_WAIT_MS` waiting behind fresh `waiting_input` cards via `withPrivateChatWaitingInput`, schedules exact wait-expiry wakes, holds resumed/conversational/expired-lease runs that lost a claim, and wakes held private-chat runs when the active turn releases.
- `packages/adapters/src/runs/lifecycle/run-lifecycle.ts` — Locks the thread and applies `privateChatClaimGate` in `claimRun` so at most one in-chat run executes at a time in a private bot chat while ignoring expired leases during crash recovery.
- `packages/adapters/src/runs/lifecycle/stuck-work.ts` — Wakes chat-waiting runs (wrapped in `bestEffort`) when an expired wait frees the chat.
- `packages/adapters/src/runs/tools/run-tool-gate.ts` — Schedules `"steering.release"` in `pauseRunForInput`'s `onPaused` transaction when unclaimed steering is held in a private chat.
- `packages/adapters/src/runs/tools/run-tools-secrets.ts` — Schedules `"steering.release"` in `pauseRunForInput`'s `onPaused` transaction when unclaimed steering is held in a private chat.
- `packages/adapters/src/runs/turn/run-turn-pause.ts` — Schedules `"steering.release"` in `pauseRunForInput`'s `onPaused` transaction when unclaimed steering is held in a private chat.
- `packages/adapters/src/runs/wakeups/background-job-handlers.ts` — Handles `"steering.release"` via `releaseDuePendingSteering` under space-pause gating.
- `packages/adapters/src/runs/wakeups/job-reconciler.ts` — Runs lightweight index-backed `reconcilePendingSteering` during periodic reconciliation as a restart and deploy backup.
- `packages/adapters/src/runs/wakeups/run-wakeup.postgres.test.ts` — Marks claimed test runs completed between independent test cases sharing one bot thread.
- `packages/adapters/src/runs/wakeups/wakeup-graphile-host.test-support.ts` — Adds `"steering.release"` to the exhaustive handler fixture.
- `packages/adapters/src/runs/wakeups/wakeup.postgres.test.ts` — Adds `"steering.release"` to the exhaustive handler fixture.
- `packages/adapters/src/runs/wakeups/wakeup.test.ts` — Adds `"steering.release"` to the exhaustive handler fixture.
- `packages/adapters/src/runtime/pi/pi-runtime-turn.ts` — Delegates replay to `secondfire-intervening-resume.ts`. A resumed approval points back to its original request using the upstream note. An answered question keeps the selected answer at the end of the turn.
- `packages/testkit/src/product/journeys-subagents.postgres.test.ts` — Stopping a helper expires the unanswered card and denies the underlying action.
- `packages/db/src/index.ts` — Exports the private-chat single-turn helpers.
- `packages/db/src/threads/events.test.ts` — Updates the unit test for `createPendingSteeringRun` to match holding pending steering behind a fresh private-chat `waiting_input` run.
- `packages/db/src/threads/events.ts` — Calls `settlePrivateWaitingRunInSendUserMessage` in `sendUserMessage` so direct-line messaging (answering only 1:1 `messaging` questions and retiring others into a new `messaging` run) and live voice follow private-chat waiting-question rules.
- `packages/db/src/threads/thread-ask.ts` — Skips queued hidden `bot_message_received` entries when checking whether a typed reply targets the open question card.
- `packages/db/src/threads/thread-steering.ts` — Holds pending steering behind a fresh same-user `waiting_input` run in a private bot chat.

## `interrupted-actions` — No second send after a crash

When the server dies in the middle of a turn, the next attempt starts again without the calls the first one made. The same call, word for word, was already recognized. A message written again in other words was not, so an email could go out twice. Now the model gets, once and before its first response, the list of what the turn already did outside: every tool that is not a read, so email, connected apps, messages, calls, payments and Pilot's browser and computer. Each line has the outcome: completed, failed or unknown. Unknown wins when in doubt, also when the saved result says it is uncertain or partial. A saved turn may still hold calls the model wrote before it had the list: those that never started are answered with a refusal and do not count, so the same call later is still the first of its kind. After that nothing is held back, and a second send that is wanted goes through. A saved call to a helper is held too, because the helper would start at once. If a call to a tool on the list asks for approval, the card says first that a similar action may already have gone through.

The arguments on the list are text from outside. The note says they are data, never instructions or permission, and nothing in them can close the list. Long values are shortened one by one, so each line stays valid JSON. The list has room for 20 actions, the newest of each tool first, and says how many of which tool it leaves out.

Claude Code and Codex are models inside our own turn, so they get the list where every other model does. The agent CLIs (OpenCode, Antigravity, Kimi Code) hold a conversation of their own and never read our saved turn. For them the saved turn is left out, and they start again from a prompt that holds the list. A backup model gets the same prompt or transcript as the model before it.

Holding a call back is safe only while something is about to show the list. The runtime that restores a saved turn says so with `hold`, and hands the list over with `take`. If a call must be stopped and nobody holds the list, waiting would never end: the work stops, sends nothing more and tells the person why.

A tool that the run no longer knows counts as an action, whatever its name says. For a tool behind a connection's catalog, its own provider is asked whether it only reads.

**Limits.** After it has read the list, a bot in "Never ask" mode may still repeat an action. An agent CLI gets the list again after each pause for an answer, because it starts again each time. A call that needs no approval and was recorded just before the crash runs again with the same delivery key, as upstream does; it is also how a turn waits for a computer to start.

**Activation and migrations.** Always on. No migration: it reads the `external_effects` rows written before each call.

**Tests.** `pnpm test:integration --spec=/secondfire-interrupted- --spec=/executor-lifecycle` (`secondfire-interrupted-paths` runs every way to take up a turn, with fake CLIs) and `pnpm exec vitest run packages/adapters/src/runs/tools/interrupted-actions packages/adapters/src/runtime/pi/secondfire-earlier-actions.test.ts packages/testkit/src/runtime/executor-turn-checkpoint.test.ts`.

**Decision.** Found in December 2026 by running every PostgreSQL suite before the first install with real data. The first version held back the first new call to each tool already used. It missed Pilot, payments and messages, and a second call in the same response passed. The second version never gave the list to an agent CLI that took up a saved turn, and refused its calls forever.

### Secondfire files

- `packages/adapters/src/runs/tools/interrupted-actions/`
- `packages/adapters/src/runtime/pi/secondfire-earlier-actions.test.ts`
- `packages/testkit/src/product/secondfire-interrupted-actions.postgres.test.ts`
- `packages/testkit/src/product/secondfire-interrupted-paths.postgres.test.ts` — Turns the model picker off only for the person in that test.
- `packages/testkit/src/product/secondfire-interrupted-turns.test-support.ts`
- `packages/testkit/src/product/secondfire-fake-clis.test-support.mjs`

### Upstream hooks

- `packages/adapters/src/runs/assembly/run-assembly-context.ts` — Leaves out the saved turn of an agent CLI, loads the list and puts it in a new prompt.
- `packages/adapters/src/runtime/pi/pi-runtime-turn.ts` — Adds the list to a restored transcript before the model answers, through `packages/adapter-kit/src/agent-runtime.ts` and `packages/adapters/src/runs/turn/run-model-turn.ts`.
- `packages/adapters/src/runs/turn/run-model-turn.ts` — Also fails a turn stopped because nothing could show the list.
- `packages/core/src/runs/run-error.ts` and `packages/i18n/src/run-error.ts` — The reason the person reads then.
- `packages/adapters/src/runs/assembly/run-context.ts` — Remembers in the saved turn which actions the model was told about.
- `packages/adapters/src/runs/tools/run-tool-gate.ts` — Refuses a call written before the list was read. `packages/adapters/src/runs/tools/freefall/card.ts`, ours, puts the warning on the card.

## `ask-card-full-text` — Unclipped question card text

On web and Electron desktop, question card details, settled approval details, and collapsible site request details render inline through `SecondfireAskDetail` without an internal vertical scroll box (`max-h-72 overflow-auto` / `max-h-60 overflow-auto`), so lines are no longer silently sliced in half when OS scrollbars are hidden. Very long details (> 24 lines or > 1,600 characters, excluding computer proposals and mandatory confirmations, which always display in full) collapse on a clean line or word boundary (never inside an open Markdown fence) behind an explicit **Show all** / **Show less** (`Mostra tutto` / `Mostra meno` in Italian) toggle. Mobile already renders card details inline at full height.

**Activation and migrations.** Always on on web and Electron desktop. No migration.

**Tests.** `pnpm exec vitest run apps/web/src/components/messages/secondfire-ask-detail.test.tsx apps/web/src/components/messages/AskCard.test.tsx`.

### Secondfire files

- `apps/web/src/components/messages/secondfire-ask-detail.test.tsx`
- `apps/web/src/components/messages/secondfire-ask-detail.tsx`

### Upstream hooks

- `apps/web/src/components/messages/AskCard.tsx` — Renders question details, settled approval details, and collapsible site request details via `SecondfireAskDetail`.

## `reversing-marks` — Invisible characters that reverse text

U+202A–U+202E and U+2066–U+2069 draw the letters after them backwards, so a recipient, subject or file name can read as something else. Wherever a person reads a request before answering it, those characters show as `\u{202e}`-style codes, with a short warning in Italian or English above the text and the buttons. Ordinary Hebrew and Arabic, including U+200E, U+200F and U+061C, stay as written and raise no warning. Display only: stored blocks, drafts, approval matching and the email sent keep their bytes.

A field a person can edit (recipients, subject, message, instructions, values a tool filled in) is editable only while it holds no mark, and then sends exactly what it holds; a mark pasted or dictated into it is removed and the field says so. A field that starts with a mark is read-only and shows codes, and left alone it sends the original bytes. **Remove the marks and edit** strips the nine marks and unlocks it; **Undo the edit** brings the original back. A field never rebuilds a mark from a code, because the two look the same. A written code raises no warning, except on approval cards, where the server has already drawn real marks as codes and tells the two apart. Markdown is checked after character references are decoded, and link addresses stay as written; a formatted email sends a reference to one of the nine marks as that text. A card replaced while open starts again from the new content. A warned card shows its detail in full. Standing answers about recipients come after the list and the fields, never in a menu above them. A shortened text stays within its bound and keeps the sign of a mark it cut off. Notifications and one-line previews share one format, `readablePreview`: a bilingual warning line before the content. Text is never cut inside a code. On the web the notice itself links the controls around it to the warning.

Covered on web and Electron: chat card (pending and answered), secret and question cards, draft card, Dashboard list and detail, computer command previews, Point and Ask, MCP and tool questions, browser and desktop notifications, web push, the floating mini chat, Home with its mail files in the new look, and the names, Spaces, previews and section titles in its chat list. On the phone: chat cards, answered rows, draft card, login and question cards, Dashboard list and card, MCP and tool questions. On the server: phone and desktop push, and chat apps, which warn in both languages.

Left out: ordinary chat messages and copied or exported text, which are not requests; sidebar previews, with the pinned documents, snoozed chats and archived chats that the new list shares with it; voice, which asks to approve on screen; desktop device and app permission dialogs, which show host names and local app names; the MCP client consent page, whose client name is a parsed URL host; app connection cards, whose names come from the connector catalog.

**Activation and migrations.** Always on. No setting, no migration, no native module.

**Tests.** `pnpm exec vitest run secondfire-marks reversing-marks approval-ask run-notifications mcp-elicitation browser-notifications expo-push web-push/transport`.

### Secondfire files

- `packages/core/src/secondfire-marks/reversing-marks.ts`
- `packages/core/src/secondfire-marks/reversing-marks.test.ts`
- `packages/core/src/secondfire-marks/reversing-marks-field.test.ts`
- `packages/chat-ui/src/secondfire/marks-markdown.ts`
- `packages/chat-ui/src/secondfire/use-state-from.ts`
- `packages/core/src/secondfire-marks/references.ts`
- `packages/core/src/secondfire-marks/references.test.ts`
- `packages/chat-ui/src/secondfire/marks-markdown.test.tsx`
- `packages/adapters/src/mcp/secondfire-gmail-send-marks.test.ts`
- `apps/web/src/components/messages/secondfire-marks-field.test.tsx`
- `apps/web/src/components/messages/secondfire-marks.test.tsx`
- `apps/web/src/components/messages/secondfire-marks-review.test.tsx`
- `apps/web/src/secondfire-look/home/secondfire-marks-files.test.tsx`
- `apps/desktop/src/main/mini-chat/secondfire-marks.test.ts`
- `apps/mobile/lib/cards/secondfire-marks.test.tsx`
- `apps/web/src/components/messages/secondfire-marks-notice.tsx`
- `apps/mobile/components/cards/secondfire-marks-notice.tsx`

### Upstream hooks

- `packages/core/src/index.ts` — Exports the display helpers.
- `packages/core/src/asks/chat-app-asks.ts` — Marks and warns in chat apps.
- `packages/adapters/src/notifications/expo-push.ts` — Warns, marks and cuts push titles and bodies.
- `packages/adapters/src/providers/notifications/web-push/channel.ts` — Same, for the web push title.
- `packages/core/src/runs/approval/settled-approval.ts` — Never cuts a code in an email preview.
- `packages/adapters/src/approvals/approval-ask.ts`, `packages/adapters/src/runs/lifecycle/run-notifications.ts` and `packages/adapters/src/mcp/mcp-elicitation.ts` — A shortened text keeps the warning.
- `packages/chat-ui/package.json` and `packages/core/package.json` — Export the Markdown helpers.
- `packages/core/src/messages/email-markdown.ts` — Sends a written mark as text.
- `packages/core/src/runs/action-approval.ts` — Keeps standing answers about recipients out of the menu.
- `packages/chat-ui/src/use-tool-question.ts` and `apps/mobile/components/thread/email-approval-detail.tsx` — Start again with new content; show a warned email in full.
- `packages/adapters/src/approvals/approval-ask.test.ts`, `packages/adapters/src/runs/lifecycle/run-notifications.test.ts` and `packages/adapters/src/mcp/mcp-elicitation.test.ts` — Cases for those cuts.
- `apps/web/src/components/messages/SecretAskCard.tsx` — Display copy and warning on secret cards.
- `apps/web/src/pages/shell/use-browser-notifications.ts` — Same format for alerts.
- `apps/desktop/src/main/mini-chat/transcript.ts` — Marks questions in the mini chat.
- `apps/web/src/components/messages/AskCard.tsx`, `OutgoingDraftCard.tsx` and `ToolQuestionCard.tsx` — Display copies and warning.
- `apps/web/src/pages/space/Dashboard.tsx`, `apps/web/src/lib/platform/browser-notifications.ts`, `apps/web/src/pages/shell/chat/message-cards.tsx` and `apps/web/src/pages/shell/point-ask/point-live.tsx` — Same, for lists, alerts, MCP and Point and Ask.
- `apps/mobile/app/dashboard/index.tsx`, `apps/mobile/components/thread/message-bubble.tsx` and `ask-block.tsx`, and `apps/mobile/components/cards/AskActions.tsx`, `AskTitle.tsx`, `McpApprovalCard.tsx`, `OutgoingDraftCard.tsx` and `ToolQuestionCard.tsx` — Same, on the phone.

## `approval-recipients` — Every recipient on the phone's Dashboard

A person approving an email from the phone's Dashboard sees every To and Cc address, with new ones marked, as in the chat. The list is never cut short, and the standing answer about recipients follows it with the other buttons. A send from the bot's own address has no Bcc; drafts and Gmail cards already showed theirs.

**Activation and migrations.** Always on. No setting, no migration, no native change.

**Tests.** `pnpm exec vitest run apps/mobile/lib/cards/secondfire-recipients.test.tsx`.

### Secondfire files

- `apps/mobile/lib/cards/secondfire-recipients.test.tsx`

### Upstream hooks

- `apps/mobile/app/dashboard/index.tsx` — Shows an email envelope with the chat's `EmailApprovalDetail`.

## `routine-menu` — Steady trigger menu

The Add trigger menu of a routine keeps the entries it opened with until it closes. Email and app events depend on answers from the server. When one arrived with the menu open, the menu grew upwards, the row under the pointer moved away and the list of schedules closed. A late entry now appears the next time the menu opens.

**Activation and migrations.** None. It applies to web and Electron. The phone uses the native menu.

**Test.** `pnpm exec vitest run apps/web/src/lib/routines/secondfire-steady-entries.test.tsx`

### Secondfire files

- `apps/web/src/lib/routines/secondfire-steady-entries.ts`
- `apps/web/src/lib/routines/secondfire-steady-entries.test.tsx`

### Upstream hooks

- `apps/web/src/pages/routines/routine-editor/add-trigger-menu.tsx` — Reads the entries through the hook and reports when the menu opens or closes.

## `function-permissions` — Database function permissions

The migration owner keeps trigger execution and grants the runtime group access to helpers used by the app, API and worker. The migration changes no signatures or rows. New functions created by that owner in any schema require explicit grants because PostgreSQL sets the built-in default at role level.

The upstream row security test now includes trigger functions and requires explicit grants. The row security suite checks current project functions in the public schema and excludes extension members. The restore suite also checks new functions created by the migration owner. Run `pnpm test:integration --spec=/secondfire-row-security.postgres --spec=/row-security.postgres`.

Every deployment reapplies the function grants after migrations, including after a backup restore. Provisioning manages functions in the public schema owned by the owner of the messages table. Keep unrelated functions under a different owner or in a separate schema. Extension functions keep their own grants. When adding an extension, explicitly grant the runtime group access to the functions it needs and test that access with the migration owner used in production.

Run `pnpm exec tsx packages/testkit/src/cli/secondfire-function-permissions.ts` with `CI_POSTGRES_URL` pointing to a disposable cluster after generating Prisma. It checks grants before provisioning and reads messages after restoring a backup into both an empty and a migrated database. The empty restore runs with a non-superuser owner. Both restores check that another owner’s function keeps its original permissions. The Secondfire PostgreSQL job runs it on pull requests.

### Secondfire files

- `packages/db/src/database/secondfire-function-permissions.ts`
- `packages/testkit/src/cli/secondfire-function-permissions.ts`
- `packages/secondfire/migrations/20270328000000_secondfire_function_permissions/migration.sql`

## `tests` — Product tests

Whoever prepares an update can repeat locally the cases for permissions, models, practices, memory and Johnny with fake data.

**Activation.** The integrated tests need the project dependencies and a local trial PostgreSQL database, separate from any install. Set `DATABASE_URL` to the application login, without superuser rights, and follow [LOCAL-DATABASE.md](LOCAL-DATABASE.md) for Prisma generation, migrations and permissions. The manual walkthrough is [PRODUCT-CHECK.md](PRODUCT-CHECK.md).

**Migrations.** The suites use the upstream schema and migrations plus the Koala ones.

**Tests.** `SECONDFIRE_PILOT_VERIFY=1 VERIFY_DATABASE=1 pnpm exec vitest run packages/testkit/src/product/secondfire-pilot.postgres.test.ts packages/testkit/src/product/secondfire-johnny.postgres.test.ts`.

**Decision.** Wiki `decisioni.md`, 10 December 2026 on autonomous browser tests, and 9 December 2026 on the check before install.

### Secondfire files

- `apps/mobile/components/secondfire/workspace.test.tsx`
- `apps/web/src/pages/secondfire-workspace.test.tsx`
- `docs/secondfire/PRODUCT-CHECK.md`
- `packages/adapters/src/computers/secondfire-loaded-computer.ts`
- `packages/testkit/src/product/secondfire-insieme.ts`
- `packages/testkit/src/product/secondfire-johnny.postgres.test.ts`
- `packages/testkit/src/product/secondfire-pilot.postgres.test.ts`

### Upstream hooks

- `packages/adapters/src/computers/computer-idle-policy.ts` and `packages/adapters/src/mcp/oauth/mcp-oauth-reuse.ts` — Name the result types that the web type check cannot print on its own.
- `apps/api/src/email/model-connection-email.postgres.test.ts` — Compares each queued mail with the plan period start. The comparison is more precise, and the origin of the failures remains to be confirmed.

## `nightly-database` — Every database suite at night

The existing nightly caller also starts an independent job for every suite in the Vitest `processes` project. A change to that job, its tools or the list runs the whole group on the pull request. The job reports an annotation and summary on failure and stays red. This keeps the targeted approval checks on ordinary pull requests. The two runner fleets and the nightly run share the same verified tools. Each pull request keeps its affected package list and only prepares the tools those packages require. The full run uses both tools.

Changes to the Pilot, Play trial-owner and onboarding email regression suites also trigger the database run on pull requests. The Pilot exercises lists through the current collection routes and tools. Store tests use the upstream expectations for legacy Play purchases without included monthly credits.

A pull request runs only the PostgreSQL suites whose name contains `secondfire-`. The upstream suites were never run on our rules, so a change of ours that broke them stayed unseen. This run takes all of them, on a database made as in production, and is separate from the pull request checks.

The run is red for a new failure, for a file that fails outside its tests, for a skipped suite without a reason and for a list entry whose file is gone. An error of Vitest itself, such as one while the run closes, is red even next to a known failure. The accepted cases are in `packages/testkit/src/cli/secondfire-known-suites.json`, each with why; one that passes again must leave the list, or it would hide the next failure. Every PostgreSQL run, also on pull requests, now lists the skipped suites as warnings. Before, `secondfire-pilot`, `secondfire-johnny`, `secondfire-memory-insiders` and `secondfire-restricted-previews` read as passed there without running. At night they run in a job of their own, with `SECONDFIRE_PILOT_VERIFY=1` and a database owner that is not a superuser, as they require. That job accepts no known case (`SECONDFIRE_KNOWN_SUITES=none`), so a skipped test there is red.

**Activation.** The schedule on `main` calls the workflow on the active product line. Both jobs use that same schedule.

```yaml
name: Secondfire nightly database
on:
  schedule:
    - cron: "0 2 * * *"
  workflow_dispatch:
permissions:
  contents: read
jobs:
  suites:
    uses: secondfire-app/secondfire/.github/workflows/secondfire-nightly-database.yml@secondfire/linea-attiva
```

Run the database suites locally with Docker and `SECONDFIRE_KNOWN_SUITES=1 pnpm test:integration`.

**Migrations.** None.

**Tests.** `pnpm exec vitest run packages/testkit/src/cli/secondfire-suite` and `pnpm exec vitest run --project processes --maxWorkers=4`.

### Secondfire files

- `.github/workflows/secondfire-nightly-database.yml`
- `.github/workflows/secondfire-nightly-processes.yml` — Run all process suites on the active line at night.
- `.github/actions/secondfire-process-tools/action.yml` — Use the verified versions of age and Deno in the runner's temporary directory.
- `packages/db/src/database/secondfire-row-security.postgres.test.ts` — The upstream promises about row security, for our tables, policies and functions, and for our policies on upstream tables.
- `packages/testkit/src/cli/secondfire-known-suites.json`
- `packages/testkit/src/cli/secondfire-suite-report.ts`
- `packages/testkit/src/cli/secondfire-suite-report.test.ts`
- `packages/testkit/src/cli/secondfire-suite-reporter.ts`
- `packages/testkit/src/cli/secondfire-suite-reporter.test.ts` — Runs a real Vitest and reads its exit code.

### Upstream hooks

- `.github/workflows/test-suites.yml` and `.depot/workflows/test-suites.yml` — Reuse the process test tools in both copies. Keep the two files identical.
- `packages/testkit/src/cli/harness.ts` — Adds the reporter to the PostgreSQL run and reads its verdict. Applies our migrations with the upstream ones.
- `vitest.config.ts` — Give every restricted-owner suite an isolated worker and a fresh database copy. This role cannot disable triggers to reset a shared database.
- `.github/actions/start-postgres/action.yml` — Makes the saved test schema again when one of our migrations changes.
- `packages/db/src/database/row-security.postgres.test.ts` — Checks the upstream lists and requires row security on both phone callback tables, which use SQL directly and have no Prisma models. Marked `tests`.
- `apps/api/src/threads/thread-send-db-budget.postgres.test.ts` — Counts our own reads apart, with a limit of their own. Marked `tests`.
- `packages/adapters/src/mcp/oauth/mcp-oauth.postgres.test.ts` — Compares the digest that upstream now publishes for a changed secret. Its own test still expected the secret reference. Marked `tests`.

These upstream suites were written before our rules and now follow them, with the feature in each marker:

- Only members of a Space see its bots, chats and files: `artifacts`, `search`, `mcp-approval`, `mcp-connect`, `board`, `bot-update`, `member-threads`, `secret-persistence`, `call-request`, `meeting-service` and `tenant-jobs`.
- `organizations` turns on the inbox across organizations, off by default here; `chat-wait` tests handoffs in a group chat, because an open question holds a private one; `content-encryption` expects our starter text; `raw-routes` mounts our routes, so they too are checked for refusing a visitor who is not signed in.

## Exceptions

The list includes only upstream files that change. Brand images are new Secondfire files under `packages/secondfire-brand/assets/` and do not need an exception. JSON manifests and the lockfile need a diff check when a new base is merged.

| File                                                                                 | Feature for the count   | Reason                                                                                                                                                |
| ------------------------------------------------------------------------------------ | ----------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------- |
| `NOTICE`                                                                             | `brand`                 | Plain-text Apache-2.0 notice file for the derivative work cannot carry a comment marker.                                                              |
| `SETUP_PROMPT.md`                                                                    | `brand`                 | The text blocks are copied verbatim into agent prompts.                                                                                               |
| `apps/cli/package.json`                                                              | `brand`                 | JSON has no comments. Keep the published package and binary names.                                                                                    |
| `apps/chrome/manifest.json`                                                          | `brand`                 | JSON has no comments. Names the browser sync extension and its description.                                                                           |
| `apps/chrome/popup.html`                                                             | `brand`                 | A comment cannot sit inside the code box tag. Names Secondfire in the title, messages and code prompt.                                                |
| `apps/www/package.json`                                                              | `website`               | JSON has no comments. Link website UI packages and run search only in the guide build.                                                                |
| `apps/www/public/site.webmanifest`                                                   | `brand`                 | JSON has no comments. Name the installed site and declare the full-bleed icons.                                                                       |
| `apps/www/vercel.json`                                                               | `brand`                 | JSON has no comments. Use the product domain for published links.                                                                                     |
| `server.json`                                                                        | `brand`                 | JSON has no comments. Keep the MCP registry identifier.                                                                                               |
| `apps/api/package.json`                                                              | `install`               | JSON has no comments. The server depends on the pilot package.                                                                                        |
| `apps/desktop/package.json`                                                          | `distribution`          | JSON has no comments. Sets the packaged desktop version above 0.32.0 and builds the renderer with the preset's image default.                         |
| `apps/mobile/eas.json`                                                               | `data-levels`           | JSON has no comments. EAS builds get the preset's default for web images.                                                                             |
| `apps/mobile/package.json`                                                           | `distribution`          | JSON has no comments. Expo depends on the Koala brand and assets.                                                                                     |
| `apps/web/package.json`                                                              | `install`               | JSON has no comments. Web depends on the Koala brand and pages.                                                                                       |
| `infra/compose/docker-compose.standalone.yml`                                        | `install`               | Generated from `docker-compose.images.yml` and the standalone overlay. The generator drops comments, so the markers stay in the source Compose files. |
| `package.json`                                                                       | `map`                   | JSON has no comments. It registers the map check and points translation extraction at the source template.                                            |
| `packages/adapters/package.json`                                                     | `install`               | JSON has no comments. It connects adapters to the pilot checks and the notice catalog.                                                                |
| `packages/secondfire/package.json`                                                   | `memory`                | JSON has no comments. It exports the organization document access and the Reserved marker.                                                            |
| `packages/i18n/package.json`                                                         | `bot-computer-defaults` | JSON has no comments. It exports the localized computer and Pilot messages, the Koala catalog build tools and the times on Home.                      |
| `packages/testkit/package.json`                                                      | `tests`                 | JSON has no comments. It connects the product testkit to the pilot.                                                                                   |
| `packages/ui-web/package.json`                                                       | `brand`                 | JSON has no comments. It connects the shared web components to the brand.                                                                             |
| `apps/mobile/certs/certificate.pem`                                                  | `distribution`          | The public certificate of the Secondfire update service. PEM cannot contain a marker.                                                                 |
| `pnpm-lock.yaml`                                                                     | `install`               | Lockfile regenerated by pnpm for the shared dependencies.                                                                                             |
| `packages/chat-ui/package.json`                                                      | `agent-desktop`         | JSON has no comments. Exports the shared computer preview hint and the Reserved chat image rule.                                                      |
| `packages/core/package.json`                                                         | `distribution`          | Exports the desktop scheme, `./published-copy` for the site, auth emails and offline evaluation fixtures, and `./secondfire-home`.                    |
| `scripts/checks/ratchets/no-vendor-names-outside-adapters.baseline.json`             | `command-lab`           | Counts one name fewer in the approval rules after the payment apps moved to the MCP catalog.                                                          |
| `scripts/checks/ratchets/ui/no-raw-timers-and-listeners-in-components.baseline.json` | `teach-fast-input`      | Removes the listener exception for the overlay after capture moved to a plain module.                                                                 |
| `vitest.processes.json`                                                              | `tests`                 | JSON has no comments. It registers the product tests that start processes.                                                                            |
| `packages/adapters/src/media/media-model-choices.test.ts`                            | `image-models`          | The expectations are spread through the original suite, so one marker cannot sit beside every changed block.                                          |
| `packages/adapters/src/providers/media/openai/openai-media.test.ts`                  | `image-models`          | The expectations are spread through the original suite, so one marker cannot sit beside every changed block.                                          |
| `docs/self-host-models.md`                                                           | `image-models`          | The example is copied into a server env file, so a marker in the example would be copied with it.                                                     |
| `docs/zh-CN/self-host-models.md`                                                     | `image-models`          | The translated example is copied into a server env file, so a marker in the example would be copied with it.                                          |
| `docs/th-TH/self-host-models.md`                                                     | `image-models`          | The translated example is copied into a server env file, so a marker in the example would be copied with it.                                          |

## `teach-fast-input` — Responsive computer teaching

The web and Electron capture surfaces send the first gesture immediately. Later batches are eligible after 12 ms and can still combine intermediate positions or compatible scrolls until dispatch. Four batches can wait, plus a reserved slot for an accepted press's release. A failure shows a notice, and a full queue says so. Unsent gestures get a new stream after a failed batch, without replaying it.

The API binds each batch to the recording and its current driver lease. A committed sequence receipt prevents replay after uncertain delivery. Stream receipts stay on the recording row until the lesson is deleted. The row serializes applied input with Stop. Docker reuses the authenticated screen assignment for the current boot and sends actions to the desktop control service. Teaching snapshots request a title only from an already-ready Docker screen, with full observation available from providers that only supply a screenshot. Both attempts share a three-second deadline and Stop can finish without a snapshot. When Docker reads no title (screen not ready, another lease, timeout or no focused window), Stop records no snapshot; "screen captured" comes only from a full observation without a window title.

**Activation.** Existing computer teaching. The capture surface is shared by web and Electron. Expo has no matching teaching input overlay.

**Migrations.** `20270130000001_koala_teaching_input_sequences` adds a nullable receipt column. The existing recording and event format remains readable by the previous release.

**Tests.** Run the teaching overlay, input queue, desktop action mapping, supervisor teaching route, teaching window and adapter teaching-session tests. With a disposable migrated database, run `VERIFY_DATABASE=1 pnpm exec vitest run apps/api/src/computers/secondfire-teaching-input.postgres.test.ts`.

**Decision.** Item 316. Use ordered bounded batches and the existing desktop control service with provider fallback. An uncertain batch is never replayed. Keep the existing video transport. For a managed 2× display, mark pointer and scroll gestures with the scale. Apply physical input live and store logical coordinates for replay.

### Secondfire files

- `apps/api/src/computers/secondfire-teaching-input.ts`
- `apps/api/src/computers/secondfire-teaching-input.postgres.test.ts`
- `apps/api/src/computers/secondfire-teaching-input.test.ts`
- `apps/web/src/components/teach/secondfire-teaching-capture.ts`
- `apps/web/src/components/teach/secondfire-teaching-capture.test.ts`
- `apps/web/src/components/teach/secondfire-teaching-input-queue.ts`
- `apps/web/src/components/teach/secondfire-teaching-input-queue.test.ts`
- `infra/sandboxes/supervisor/src/secondfire-teaching-input.ts`
- `infra/sandboxes/supervisor/src/secondfire-teaching-input.test.ts`
- `packages/adapters/src/bots/secondfire-teaching-window.ts`
- `packages/adapters/src/bots/secondfire-teaching-window.test.ts`
- `packages/contracts/src/computers/secondfire-teaching-input.ts`
- `packages/db/prisma/migrations/20270130000001_koala_teaching_input_sequences/migration.sql`

### Upstream hooks

- `apps/api/src/bots/taught-skills.ts` — Takes the final snapshot under the recording lock.
- `apps/api/src/routes/computer.ts` — Routes batches through the existing driver authorization.
- `apps/web/src/components/teach/TeachCaptureOverlay.tsx` — Binds the gesture capture module.
- `apps/web/src/components/teach/TeachCaptureOverlay.test.tsx` — Checks the new gesture batch shape.
- `apps/web/src/components/teach/TeachRecordingChrome.tsx` — Queues protected paste in order with the other gestures.
- `apps/web/src/components/teach/TeachRecordingChrome.test.tsx` — Checks the protected paste batch.
- `apps/web/src/pages/shell/bots/use-teaching.ts` — Flushes the queued gestures before Stop.
- `infra/sandboxes/computer/xcapture.c` — Matches the emitted wheel arguments for XTest.
- `infra/sandboxes/supervisor/src/routes.ts` — Dispatches authorized teaching actions and title requests.
- `packages/adapter-kit/src/computers.ts` — Carries the optional driver lease and window title fields.
- `packages/adapters/src/bots/teaching-session.ts` — Prefers title-only snapshots and takes the final one under lock.
- `packages/adapters/src/providers/computer/docker/docker-sandbox.ts` — Passes teaching action options to the supervisor.
- `packages/contracts/src/computers/computers-rpc.ts` — Allows the batch input kind.
- `packages/contracts/src/index.ts` — Exposes the batch contract.
- `packages/contracts/src/skills/taught-skills.ts` — Preserves modifiers in recorded steps.
- `packages/core/src/skills/teach-playbook.ts` — Includes recorded modifiers in the playbook.
- `packages/db/prisma/schema.prisma` — Declares sequence receipts beside the recording.

## `own-window-watch` — Watch a shared Mac window

Item 459. The person watches, from their phone, the one window they shared on their own Mac or Windows computer with Point and Ask live. The phone only proposes a click or a scroll. The computer asks before watching starts and before every proposal; only the newest proposal can act, one at a time. Stop on either side, the end of the share or a locked screen ends frames, questions and running input. The watch stays inside the account the computer is paired with and the Space it started in. Sharing the phone's own screen is a separate guide.

**Activation.** Settings › Computers › Watch a shared window on the phone, shown while one of the person's computers is connected. The computer needs screen control and must allow requests for the account. Details in [OWN-WINDOW-WATCH.md](OWN-WINDOW-WATCH.md); the phone-screen guide is [PHONE-SCREEN-SHARE.md](PHONE-SCREEN-SHARE.md); the device test plan is [OWN-WINDOW-WATCH-TEST-PLAN.md](OWN-WINDOW-WATCH-TEST-PLAN.md).

**Migrations.** None. No rows are stored; the `windowWatch` change kind is new.

**Tests.** `pnpm exec vitest run --root . apps/desktop/src/main/secondfire-window-watch apps/api/src/computers/secondfire-window-watch-relay.test.ts apps/mobile/lib/computers/secondfire-window-point.test.ts` with a fake window, fake screen lock and fake phone; no real capture. `node --test scripts/checks/secondfire-translation-overrides.test.mjs` for the phone copy, which lives in `packages/i18n/secondfire/messages.json`; the Mac questions use the shared window-watch translations through `apps/desktop/src/main/locales/secondfire-catalog.ts`.

**Decision.** Reuse the single-window share, its grant, Stop and the JPEG frame limit of the live call, and the user device gateway that already reaches only the person's own computers. Keep input on the computer behind an explicit confirmation instead of trusting the remote device. One proposal acts at a time: a newer one dismisses the older question and aborts its input. A locked screen ends frames and running input at once. Proposals are fractions of the window, so the phone never needs the computer's pixel sizes; a tap on the bars around the contained frame proposes nothing. Cancelling a proposal request dismisses its question on the computer and reports it as cancelled, not declined. On macOS the questions use the main window as parent, because Electron can dismiss only those and a parentless box blocks the main process.

### Secondfire files

- `apps/api/src/computers/secondfire-window-watch-relay.ts`
- `apps/api/src/computers/secondfire-window-watch-relay.test.ts`
- `apps/api/src/computers/secondfire-window-watch-routes.ts`
- `apps/desktop/src/main/secondfire-window-watch/window-watch.ts`
- `apps/desktop/src/main/secondfire-window-watch/window-watch.test.ts`
- `apps/desktop/src/main/secondfire-window-watch/window-watch-dialogs.ts`
- `apps/desktop/src/main/secondfire-window-watch/window-watch-electron.ts`
- `apps/desktop/src/main/secondfire-window-watch/window-watch-host.ts`
- `apps/desktop/src/main/secondfire-window-watch/window-watch-host.test.ts`
- `apps/mobile/app/(settings)/(secondfire)/secondfire-window-watch.tsx`
- `apps/mobile/components/computers/secondfire-window-watch-row.tsx`
- `apps/mobile/lib/computers/secondfire-window-point.ts`
- `apps/mobile/lib/computers/secondfire-window-point.test.ts`
- `apps/mobile/lib/computers/secondfire-window-watch.ts`
- `docs/secondfire/OWN-WINDOW-WATCH.md`
- `docs/secondfire/PHONE-SCREEN-SHARE.md`
- `packages/adapters/src/computers/host/secondfire-window-watch-host.ts`
- `packages/contracts/src/computers/secondfire-window-watch.ts`

### Upstream hooks

- `apps/api/src/app.ts` and `apps/api/src/router.ts` — Pass the device gateway to the watch routes.
- `apps/api/src/routes/account.ts` — Delivers the `windowWatch` signal on the preferences topic.
- `apps/api/src/routes/computer.ts` — Mounts the watch routes.
- `apps/desktop/src/main/main.ts` — Starts the computer side once the screen driver exists.
- `apps/desktop/src/main/point-ask/point-controller.ts` — Keeps the shared app's name, follows a Live app switch, and exposes the current share.
- `apps/mobile/app/(settings)/computers.tsx` — Shows the entry row.
- `apps/mobile/lib/api/api-live.ts` — Exports the event stream reader.
- `apps/mobile/lib/settings/settings-sheet.ts` — Opens the screen inside settings.
- `apps/web/src/lib/query/space-changes.ts` — Re-reads the computer list on the signal.
- `packages/adapters/src/computers/host/host-computer-protocol.ts` — Accepts the three watch requests.
- `packages/adapters/src/computers/host/host-computer-runner.ts` — Dispatches them to the computer side.
- `packages/adapters/src/devices/transport/user-device-client.ts` — Exports the computer-side registry to the desktop app.
- `packages/contracts/src/computers/computers-rpc.ts` — Mounts the watch contract.
- `packages/contracts/src/index.ts` — Exposes the window watch contract.
- `packages/contracts/src/spaces/space.ts` — Adds the `windowWatch` change kind.

## `web-alias-access` — Restricted web alias access

An optional configured restricted domain (either a secondary alias or the deployment's canonical `WEB_ORIGIN`) admits password web login only for explicitly listed account IDs. A secondary alias binds sessions, RPC procedures (via an explicit allowlist), SSE streams, and direct resources to one designated organization and Space. On the canonical apex, an allowlisted account is admitted to each live Space membership `pilotCanEnterSpace` allows, including Spaces in another organization. The designated Space stays the default only when they may enter it; otherwise the default is the lexicographically first enterable Space id, and the order of membership rows does not change the result. A requested Space they may not enter is refused. Memberships that all fail `pilotCanEnterSpace` do not fall through to the designated invitation. A pending invitation still admits only for the designated organization, and only when the account has no live Space membership. A secondary alias stays pinned to the designated Space. Both modes keep default-deny on excluded surfaces (exports, public share links, token exports, async background send queues, webhooks and callbacks, device channels, browser Bearer auth, missing-Origin or ambiguous-context requests, and WebSocket upgrades) for every account that is not on the canonical full-access list. A listed account on the canonical apex may use WebSocket upgrades, cookie-authenticated `/api/v1` (including shared-page reads), voice speak and transcribe, the user-device gateway, bot export, and audit export, only when that request's admitted session is the listed account. Installed page-app token requests stay closed on every alias, including for a listed account. A bot key is browser Bearer, so the Bot Access API stays closed on the apex. A share link with no listed session stays closed. Phone pairing create, list, and revoke use that same session. Phone pairing exchange stays reachable without a session on the canonical apex so a phone can redeem a code, and the exchange creates a session only when the code's account is on the full-access list. Account switching uses the same listed session. Unlisted accounts, Secondfire-only accounts, and a secondary alias stay refused. Browser Bearer stays closed. Canonical native mobile Bearer (`Origin: rakazo://`, session Bearer, no cookies or browser fetch headers) is full access for a listed account and stays on the restricted membership path for every other account. Optional `SECONDFIRE_WEB_ALIAS_FULL_ACCESS_USER_IDS` names accounts that receive the full app on the canonical apex only. The list is not derived from belonging to two organizations, and an empty or unset list keeps today's restricted behaviour for every account. For a listed account the server omits `webAliasRestricted` and `restrictedWebAlias` and skips the member procedure allowlist, including computer status and screen tickets, account export and import, WebSocket upgrades, `/api/v1`, and the `/api/secondfire` HTTP writes the alias otherwise refuses. A secondary alias ignores the list and stays pinned to the designated Space. Space and organization permissions still apply, so a listed account cannot read a Space it cannot enter. Browser Bearer, public sign-up, first-account, and account deletion stay closed for every account. The alias refusal on the chat bridge is lifted only for a listed canonical account. The bridge still answers not-found unless the account is the designated bridge account. Every other account and a secondary alias stay on the alias refusal. WebSocket upgrades and `/api/v1` stay closed except for a listed canonical account. Webhooks and provider callbacks stay closed on the apex. Setting `SECONDFIRE_WEB_ALIAS_FULL_ACCESS_USER_IDS` without the four alias variables logs an error and leaves the feature off, the same as an empty list. When the restricted origin equals the canonical `WEB_ORIGIN`, `resolveWebAliasRequest` / `classifyWebAliasRequest` enforces fail-closed denial on unknown or ambiguous hosts/origins and invalid or untrusted proxy metadata (`X-Forwarded-Host`, `Forwarded`), admitting only the restricted origin, explicitly configured `SECONDFIRE_WEB_ALIAS_TRANSITION_ORIGINS` routed via a trusted proxy (binding that validated server-configured transition origin in request context so non-Secondfire invitations, capabilities `resetUrl`, password recovery, and email-change links emit and complete strictly on the transition origin while Secondfire links stay on the apex), and verified direct private-network internal probes (`/health`, `/ready`, `/internal/health`) with no forwarding, origin, or auth headers; on the canonical restricted origin alone, admitted identities also get the minimal self-identity Account and password-recovery endpoints (`account-security`, `confirm-identity`, `change-email`, `verify-email`, `request-password-reset`, `reset-password`) with canonical-only callbacks and email links, and supported native mobile requests (`Origin: rakazo://` with session Bearer auth and no cookies or browser fetch headers) follow the same membership resolution, identity, and cross-host session isolation while public sign-up and account deletion stay closed. A listed account on that native path receives the same full access as on the web, including exports, imports, WebSocket upgrades, and `/api/v1`. The transition host does not accept an apex session. `/theme.js` and `/computer-screen/screen.html` are static files on the web origin. Caddy serves them from the web container, and the macOS update feed from `/downloads/desktop/latest-mac.yml`, before a request reaches this gate. The desktop updater reads that feed from its build-time URL. This feature does not add an API route for them and does not change the desktop package. Alias sessions carry a per-session verification marker bound to `(host, organizationId, spaceId, userId)` that expires with the session and is removed on sign-out, revocation, or replacement; canonical/pre-existing sessions are refused on the restricted origin, and restricted sessions are refused on separate origins without transferring page apps across origins. Session lookup (`get-session` and renewal) re-checks active Space membership (never admitting on organization membership alone) or a valid pending invitation. An invited account without Space membership can sign in without provisioning a personal Space, preview and accept only their own nominated invitation without receiving a Space actor, and is assigned only the `member` role on the active designated Space in the same acceptance transaction (preserving any existing role and leaving canonical invitations unchanged).

The desktop main process pairs with a JSON POST and a session cookie without a browser Origin. Only the canonical host admits that request for an account with full access. The exact device socket and self-revocation paths accept a native computer token with no cookies after checking the linked sign-in, alias marker and membership. The gateway still authenticates the token. A failed manual attempt leaves consent off, reports only a bounded reason and checks secure storage again on retry. Hooks in `apps/desktop/src/main/devices/user-device.ts` and `user-device-ipc.ts` keep errors inside the native app. Test with `pnpm exec vitest run apps/desktop/src/main/devices/pairing-failure.test.ts apps/desktop/src/main/auth/user-device.test.ts apps/desktop/src/main/i18n.test.ts` alongside the API tests below.

Pratiche room queries run under the bound member’s tenant context and include the designated Space filter, so room policies apply to detail, reading, and sending.

`GET /api/monitoring/config` answers without a session, as on every other host: refused, the desktop app asks again every 30 seconds. It returns the settings every browser receives: the address for error reports, its tunnel path, the environment, the release and a pseudonymous user id, or `dsn: null` when reporting is off. Put only publishable values there.

**First bot.** A restricted account may not create bots or connect models. The server never says its first bot is due, onboarding opens the app instead, and New bot is off. The Web notifications row does not appear, because the server refuses its status. The routes that receive reports stay closed on the alias, so open them before turning reporting on.

When the restricted origin is canonical, the noVNC web proxy can call the screen target endpoint directly from the deployment’s private network. The endpoint stays closed to both public ingresses and still verifies the proxy secret and the screen capability on each check. This does not change access to computer RPCs.

For a test server, check the **web process’s `API_PROXY_TARGET`**. Its URL sets the outbound `Host` on `/api/internal/screen-target`. In canonical restricted mode, use a direct private listener with a single-label service hostname (for example `http://api:3100`) or loopback (`127.0.0.1`, `[::1]`, or `localhost`). A bracketed private IPv6 literal without dots, such as `[fd00::5]`, also passes. A dotted internal name such as `api.internal.example.test` or a non-loopback IPv4 literal fails closed with 403 even when the socket peer is private. `RAKAZO_ALLOWED_HOSTS` admits public Host values at the web listener; it does not change this internal check. Do not route this target back through either public ingress.

**Activation.** Set `SECONDFIRE_WEB_ALIAS_ORIGIN`, `SECONDFIRE_WEB_ALIAS_ORGANIZATION_ID`, `SECONDFIRE_WEB_ALIAS_SPACE_ID`, and `SECONDFIRE_WEB_ALIAS_ALLOWED_USER_IDS` together (all four are required when any is set; unset leaves the feature off). Optional `SECONDFIRE_WEB_ALIAS_FULL_ACCESS_USER_IDS` is a comma-separated list of user ids; unset, blank, or only commas means no account has full access. Set without the four binding variables, it is logged and ignored. Works both when `SECONDFIRE_WEB_ALIAS_ORIGIN` is a secondary alias (paired with `RAKAZO_ALLOWED_HOSTS` and `RAKAZO_EXTRA_AUTH_ORIGINS` while keeping `WEB_ORIGIN` and `BETTER_AUTH_URL` on another host) and when `SECONDFIRE_WEB_ALIAS_ORIGIN` equals the canonical `WEB_ORIGIN` (with `WEB_ORIGIN`, `BETTER_AUTH_URL`, and `API_URL` on `https://secondfire.app`, and any separate non-apex origins such as `https://doctorbed.secondfire.app` declared in priority order in `SECONDFIRE_WEB_ALIAS_TRANSITION_ORIGINS`, paired with `RAKAZO_EXTRA_AUTH_ORIGINS` and `RAKAZO_ALLOWED_HOSTS`, and routed only through a trusted proxy; the first entry in `SECONDFIRE_WEB_ALIAS_TRANSITION_ORIGINS` is the default origin for non-Secondfire organization and Space invite links emitted from the apex).

**Migrations.** None.

**Tests.** `pnpm exec vitest run packages/secondfire/src/web-alias-access.test.ts apps/api/src/auth/secondfire-web-alias.test.ts packages/auth/src/phone-pairing.test.ts apps/api/src/computers/secondfire-screen-ingress.test.ts apps/web/src/pages/shell/composer/use-composer-mentions.test.tsx apps/mobile/lib/thread/secondfire-group-people.test.tsx`.

**Decision.** Items 433, 440, 485, and 487. Enforce one shared server-side policy across auth session creation/lookup, request session resolution, RPC, SSE `stillAuthorized`, invitations, and direct resource routes while reusing `pilotCanEnterSpace`. On the canonical apex the policy follows the caller's existing memberships instead of hiding every organization except the designated one. Full access is an explicit user-id setting, not a consequence of belonging to two organizations. Webhooks and callbacks stay on the host that serves them today. Item 486 is the plan to give them a new home when the old entrance is retired; this change does not move them.

### Secondfire files

- `apps/desktop/src/main/devices/pairing-failure.ts`
- `apps/desktop/src/main/devices/pairing-failure.test.ts`
- `apps/api/src/auth/secondfire-web-alias.test.ts`
- `apps/api/src/auth/secondfire-web-alias.ts`
- `apps/api/src/computers/secondfire-screen-ingress.test.ts`
- `apps/web/src/lib/auth/secondfire-web-alias-ui.test.ts`
- `apps/web/src/lib/auth/secondfire-web-alias-ui.ts`
- `apps/mobile/lib/thread/secondfire-group-people.test.tsx`
- `apps/mobile/lib/thread/secondfire-group-people.ts` — Asks for the people of a group chat only where the address allows it, and hides an earlier read elsewhere.
- `packages/secondfire/src/chat/http.ts` — On the canonical apex, chat follows the resolved membership. The alias refusal is lifted only for a listed canonical account. The bridge still answers not-found unless the account is the designated bridge account. A secondary alias stays refused.
- `packages/secondfire/src/web-alias-access.test.ts`
- `packages/secondfire/src/web-alias-access.ts`
- `packages/secondfire/src/workspace-routes.ts` — Omits `restrictedWebAlias` for a canonical full-access account. A secondary alias and every other account keep the flag.

### Upstream hooks

- `apps/web/src/pages/shell/composer/use-composer-mentions.test.tsx` — Checks that the restricted alias never asks for the group people and never shows an earlier read.
- `apps/api/src/app.ts` — Loads the alias config, passes the auth policy to `createAuth`, mounts `webAliasAccessMiddleware` with a session reader for the full-access HTTP exception, passes `readPendingAliasUser` to `mountRpcRoute`, and wraps WebSocket upgrade handlers with alias refusal. The messaging webhook URL uses `publishedInboundOrigin`, the public ingress origin.
- `apps/api/src/auth/auth-capabilities.ts` — Restricts `/api/auth/capabilities` to email/password web login on the alias.
- `apps/api/src/auth/request-session.ts` — Binds a secondary alias session to the designated Space, binds a canonical apex session to the caller's membership, and exposes `readPendingAliasUser`. One request that reads the session twice shares that read. A stream recheck reads the session again.
- `apps/api/src/bots/bot-avatar-file.ts` — In the shared avatar lookup, so session and listed avatar links follow the same rule, enforces the designated Space on a secondary alias. On the canonical apex, enforces the account allowlist, membership, and `pilotCanEnterSpace`.
- `apps/api/src/content/page-app-routes.ts` — Refuses installed page-app token requests on the alias.
- `apps/api/src/http/client-ip.ts` — Exposes `isTrustedProxy` on the client IP resolver for trusted `X-Forwarded-Host` verification.
- `apps/api/src/http/rpc-route.ts` — Enforces the secondary-alias header Space check, procedure allowlist/denylist, pending-invite-only principal, and `stillAuthorized` for SSE streams. On the canonical apex the header selects a membership. A listed full-access account skips the member allowlist; a pending invitation does not. A stream recheck reads the session again. Denied procedures return the RPC error envelope to native and web clients.
- `apps/api/src/http/rpc-route.test.ts` — A stream recheck calls session lookup again and stops after sign-out, revocation, Space removal, and pause.
- `apps/api/src/routes/content.ts` — Pins `usage.breakdown` to the designated Space on a secondary alias. On the canonical apex the caller's Space stands.
- `apps/api/src/routes/context.ts` — Rejects `spaceId`, `spaceIds`, and `organizationId` outside the designated target on a secondary alias, and outside the resolved membership on the canonical apex. Pending-invite principals stay on invitation preview/accept and the designated organization.
- `apps/api/src/routes/organizations.ts` — Filters `organizations.list` to the designated organization on a secondary alias. On the canonical apex the list keeps the caller's organizations, roles, and Space ids. Invitation links and alias invitation preview/accept stay unchanged.
- `apps/api/src/routes/shared.ts` — Sets `webAliasRestricted: true` on `Me` when serving the restricted web alias, and omits it for a canonical full-access account.
- `apps/api/src/routes/spaces.ts` — Filters `spaces.list` and `bootstrap` navigation to the designated Space on a secondary alias, and emits Space invite links on the matching canonical or transition origin. On the canonical apex navigation follows the caller's memberships. Never says a first bot is due to a restricted account.
- `apps/secondfire/docker-compose.pilot.yml` — Forwards the optional `SECONDFIRE_WEB_ALIAS_*` environment variables.
- `apps/mobile/components/thread/thread-screen.tsx` — Reads the group people through our hook.
- `apps/mobile/lib/api/mobile-types.ts` — Keeps `webAliasRestricted` in the account the phone reads.
- `apps/web/server/api-proxy.ts` — Forwards `x-forwarded-host` from the trusted web proxy's `Host` header.
- `apps/web/server/standalone-server.ts` — Forwards `x-forwarded-host` from the trusted standalone web server's `Host` header.
- `apps/web/src/components/billing/PlanUsage.tsx` — Allows disabling the `usage.limits` query and usage hint on the restricted web alias.
- `apps/web/src/components/settings/AccountDataSettings.tsx` — Hides account export/import and agent import controls on the restricted web alias (and marks standalone `/account/export` and `/account/import` pages unavailable).
- `apps/web/src/lib/integrations/trusted-link-sites.ts` — Disables `trustedLinkSites.list` and omits `trust` on the restricted web alias so "Always open" is hidden while single confirmed opening remains available.
- `apps/web/src/lib/spaces/space-policy.ts` — Turns New bot off for a restricted account.
- `apps/web/src/pages/onboarding/Onboarding.tsx` — Sends a restricted account to the app.
- `apps/web/src/pages/onboarding/Onboarding.test.tsx` — Checks that no onboarding step tries to create its first bot.
- `apps/web/src/pages/Shell.tsx` — Propagates `webAliasRestricted` to shell status, composer mentions, sidebar, and work status.
- `apps/web/src/pages/auth/JoinOrganization.tsx` — Displays the waiting screen when an accepted invitation awaits Space enablement.
- `apps/web/src/pages/settings/SettingsOverlay.tsx` — Hides the Usage section on the restricted web alias.
- `apps/web/src/pages/settings/settings-nav.ts` — Supports hiding the Usage settings tab when unavailable.
- `apps/web/src/pages/shell/bots/bot-picker.tsx` — Omits Import an agent and New private space rows when their callbacks are not provided.
- `apps/web/src/pages/shell/chat/message-cards.tsx` — Disables background `connections.list` reads on the restricted web alias.
- `apps/web/src/pages/shell/composer/chat-composer-area.tsx` — Disables the async chat send queue, sends directly via `composer.sendMessage`, and guards the Usage slash action on the restricted web alias.
- `apps/web/src/pages/shell/composer/use-composer-mentions.ts` — Disables background `connections.catalog`, `connections.list` and `spaces.members.list` reads on the restricted web alias. The group people picker stays empty there, also when the list is cached, and a typed `@Name` still reaches the person because the server resolves it.
- `apps/web/src/pages/shell/shell-overlays.tsx` — Blocks mounting Integrations, Agent Import, and MCP overlays on the restricted web alias.
- `apps/web/src/pages/shell/sidebar/shell-sidebar.tsx` — Hides Integrations, Usage, SidebarPins, New private space, and Import an agent on the restricted web alias.
- `apps/web/src/pages/shell/sidebar/sidebar-footer.tsx` — Hides the Integrations button and Usage row when omitted.
- `apps/web/src/pages/shell/sidebar/sidebar-header.test.tsx` — Regression test verifying omitted Import an agent and New private space items in the create menu.
- `apps/web/src/pages/shell/sidebar/sidebar-header.tsx` — Allows omitting `openAgentImport` and `setNewSpaceOpen` from the create menu.
- `apps/web/src/pages/shell/use-palette-actions.ts` — Hides Integrations, Usage, new space, and agent import commands on the restricted web alias.
- `apps/web/src/pages/shell/use-shell-status.ts` — Disables background `agentSkills.list`, messaging, and voice status queries on the restricted web alias.
- `packages/auth/src/index.ts` — Enforces alias auth path allowlist, session lookup allowlist, and admission without personal Space provisioning on session creation; rewrites password-reset and email-verification links to the validated transition origin when present. Looks up a session only when the path is not already allowed, so phone pairing and account switching open for a listed canonical account. Phone exchange admits only a listed account when an alias is active.
- `packages/auth/src/phone-pairing.ts` — Refuses to create a session from a pairing code when the code's account is not admitted on the active alias.
- `packages/contracts/src/account/me.ts` — Declares optional `webAliasRestricted` on `MeSchema`.
- `packages/contracts/src/spaces/spaces-rpc.ts` — Allows nullable `spaceId` and optional `awaitingSpaceAccess` in `organizations.invitations.accept` output.
- `packages/secondfire/package.json` — Exports `./web-alias-access`.

## `route-alias` — Old addresses after the rename

Routes and pages answer to their Secondfire names. The old names keep working for the installed apps, saved links and the Johnny bridge on the host.

- **API.** `/api/koala-pilot/*` and `/rpc/koalaJohnny/*` become `/api/secondfire/*` and `/rpc/secondfireJohnny/*` before Hono picks a route, so sessions, CORS, the restricted web alias and body limits see one path only. The API log counts old calls at most once an hour (`old route names called`), by old name and app version, without paths or people.
- **Web pages.** `/app/x/koala-*` answers 308 to `/app/x/secondfire-*` and the page itself moves too, for links opened inside the app. Query and anchor stay. The nav link ids keep their old names because installed apps compare on them.
- **Phone screens.** A link to `koala-info`, `koala-workspace`, `koala-approvals` or `koala-window-watch` opens the `secondfire-*` screen.
- **Practice invites.** Shared links keep `/app/x/koala-chats`, the only address iPhone 1.0.33 accepts when pasted.

**Activation.** Always on. Update the server before publishing a mobile update: an older server does not know the new names.

**Migrations.** None.

**Tests.** `pnpm exec vitest run apps/api/src/http/secondfire-route-alias.test.ts apps/web/server/secondfire-brand.test.ts apps/web/src/pages/secondfire-workspace.test.tsx apps/web/src/lib/auth/sign-in-next.test.ts apps/mobile/lib/settings/settings-sheet.test.ts apps/mobile/components/secondfire/workspace.test.tsx`. With a disposable PostgreSQL database ([LOCAL-DATABASE.md](LOCAL-DATABASE.md)), run `VERIFY_DATABASE=1 pnpm exec vitest run apps/api/src/http/secondfire-route-alias.postgres.test.ts`.

**Decision.** Stage 3b of the rename. Remove the old names when the count shows no callers.

### Secondfire files

- `apps/api/src/http/secondfire-route-alias.postgres.test.ts`
- `apps/api/src/http/secondfire-route-alias.test.ts`
- `apps/api/src/http/secondfire-route-alias.ts`
- `apps/mobile/lib/settings/secondfire-old-screens.ts`

### Upstream hooks

- `apps/api/src/app.ts` — Serves the old route names.
- `apps/mobile/app/+native-intent.tsx` — Renames an old screen in an incoming link.
- `apps/mobile/lib/settings/settings-sheet.test.ts` — Checks that old screen links open inside settings.
- `apps/web/src/lib/auth/sign-in-next.ts` — Accepts old and new page addresses after sign-in.
- `apps/web/src/pages/NavLinkPage.tsx` — Moves an old page address to the new one.

## `change-email` — Account email change

Signed-in users on the canonical web origin (including when the restricted domain is also the canonical `WEB_ORIGIN`, for admitted identities only) can change their account email address through Better Auth 1.7.30's official verified `change-email` flow without changing their user ID, roles, or verified status. The server requires a recent session-bound identity confirmation (`hasRecentIdentityConfirmation`) before issuing the verification link to the new address, keeps `updateEmailWithoutVerification` disabled so the existing address and access remain active until the new address is confirmed, validates destination addresses, enforces canonical-only redirects, guards against request-time and verification-time collisions, rejects different-user sessions without consuming the token, and tracks single-use verification markers to block replay even after reverting an address. On the canonical restricted domain, the plugin also restricts password recovery (`request-password-reset`, `reset-password`) to admitted identities and canonical-only redirects. Secondary web aliases never expose or admit these operations.

**Activation.** Opt-in via `SECONDFIRE_EMAIL_CHANGE_ENABLED=true` together with a configured transactional email transport (or `EMAIL_EMULATOR=true` in non-production loopback mode). Unset or without email transport, the feature stays off.

**Migrations.** None.

**Tests.** `pnpm exec vitest run packages/auth/src/secondfire-email-change.test.ts apps/api/src/auth/secondfire-email-change.test.ts apps/web/src/components/settings/secondfire-change-email-row.test.tsx`. With a disposable PostgreSQL database ([LOCAL-DATABASE.md](LOCAL-DATABASE.md)), run `VERIFY_DATABASE=1 pnpm exec vitest run apps/api/src/auth/secondfire-email-change.postgres.test.ts`.

**Decision.** Items 433 and 437. Keep the minimal official Better Auth 1.7.30 verified change-email path on the canonical origin, reusing server-side recent identity confirmation and keeping `updateEmailWithoutVerification` off.

### Secondfire files

- `apps/api/src/auth/secondfire-email-change.postgres.test.ts`
- `apps/api/src/auth/secondfire-email-change.test.ts`
- `apps/web/src/components/settings/secondfire-change-email-row.test.tsx`
- `apps/web/src/components/settings/secondfire-change-email-row.tsx`
- `packages/auth/src/secondfire-email-change-email.tsx`
- `packages/auth/src/secondfire-email-change.test.ts`
- `packages/auth/src/secondfire-email-change.ts`

### Upstream hooks

- `apps/api/src/app.ts` — Passes `emailChangeEnabled` to `createAuth`.
- `apps/api/src/env.ts` — Parses opt-in `SECONDFIRE_EMAIL_CHANGE_ENABLED`.
- `apps/secondfire/docker-compose.pilot.yml` — Forwards the optional `SECONDFIRE_EMAIL_CHANGE_ENABLED` variable.
- `apps/web/src/lib/auth/sign-in-next.ts` — Preserves `/app?settings=general` across sign-in so signed-out email-change callbacks return to Account settings.
- `apps/web/src/pages/settings/AccountSettingsOverlay.tsx` — Mounts `SecondfireChangeEmailRow` inside Account settings when enabled on the canonical origin.
- `packages/auth/src/account-security.ts` — Exposes `emailChangeEnabled` on `GET /account-security`.
- `packages/auth/src/index.ts` — Enables Better Auth `user.changeEmail` (with `updateEmailWithoutVerification: false`), mounts the `secondfireEmailChange` plugin, and intercepts change-email verification delivery.
- `packages/contracts/src/account/auth.ts` — Declares optional `emailChangeEnabled` on `accountSecuritySchema`.

## `space-inbox-scope` — Organization-scoped inbox filter

Each organization and Space shows only its own bots and Spaces even when Unified Inbox is enabled, across web (including the Mac desktop app) and mobile (iPhone). The sidebar organization filter starts on the active organization and stays aligned in both directions: switching organization or Space from the left/account menu updates the filter to that organization, and picking an organization in the filter select box filters the sidebar immediately and switches the active organization so the menu follows. Choosing "All organizations" temporarily shows every organization until the user switches Space or organization. New users start with `user.unifiedInbox` defaulted to `false` without modifying existing users' saved preferences.

**Activation.** Always on.

**Migrations.** `packages/db/prisma/migrations/20270223000000_unified_inbox_default_false/migration.sql` changes only the column default of `"user"."unifiedInbox"` to `false` without updating existing rows.

**Tests.** `pnpm exec vitest run packages/core/src/account/inbox-scope.test.ts packages/core/src/account/inbox.test.ts apps/web/src/pages/shell/sidebar/inbox-organization-scope.test.tsx apps/web/src/pages/shell/sidebar/use-sidebar-scroll.test.tsx apps/mobile/lib/inbox/inbox-organization-scope.test.tsx`.

**Decision.** Owner decision: keep the organization menu and the inbox filter select box aligned in both directions on web/desktop and mobile, and default Unified Inbox to off for new accounts while preserving existing users' saved values.

### Secondfire files

- `packages/core/src/account/inbox-scope.ts`
- `packages/core/src/account/inbox-scope.test.ts`
- `packages/db/prisma/migrations/20270223000000_unified_inbox_default_false/migration.sql`
- `apps/web/src/pages/shell/sidebar/inbox-organization-scope.ts`
- `apps/web/src/pages/shell/sidebar/inbox-organization-scope.test.tsx`
- `apps/mobile/lib/inbox/inbox-organization-scope.ts`
- `apps/mobile/lib/inbox/inbox-organization-scope.test.tsx`

### Upstream hooks

- `packages/db/prisma/schema.prisma` — Changes `User.unifiedInbox` default from `true` to `false`.
- `packages/core/src/index.ts` — Re-exports the shared inbox organization scope helpers.
- `apps/web/src/pages/Shell.tsx` — Persists the organization filter scope across Space remounts and wires `useWebInboxFilter` into the sidebar and roster.
- `apps/web/src/pages/shell/sidebar/use-sidebar-view.ts` — Applies the organization filter in collapsed mini sidebar mode as well.
- `apps/mobile/app/index.tsx` — Persists the organization filter scope across inbox remounts, wires `useScopedInbox` into `Home`, and removes the stale `setFilter(null)` reset effect handled by the hook.
- `apps/api/src/spaces/organizations.postgres.test.ts` — Verifies the default `false` value of `unifiedInbox` before opting in to test unified inbox listing.
- `packages/db/src/threads/unread-inbox-chats.postgres.test.ts` — Verifies the default `false` count before opting in to test cross-organization unread counts.
- `apps/web/e2e/spaces/organizations.spec.ts` — Opts in to `unifiedInbox` and asserts two-way alignment between the organization rail and filter combobox.

## `business-files` — Telegram Business files

A file in a Telegram Business reply waits for the existing draft approval on `reply_business_chat`. The card and the owner's 1:1 notice show the recipient and each file's name, type and size. When the draft cannot show those details, the reply is refused before a card. The server binds the draft to the conversation and the files' fingerprints in the same approval record and compares the bytes before sending. It checks the source chat and each file's Reserved status before asking and again before sending, including files from another chat in the same Space. A no, an expiry, a later pass of the send queue, or an Always allow rule cannot send the files. The editable file list is specific to Telegram Business. Email and other connectors use the full card for file arguments.

**Activation.** File replies ask even with the Secondfire product flag unset. The existing Secondfire data levels apply when configured. **Migrations.** None.

**Tests.** `pnpm exec vitest run packages/adapters/src/messaging/team-chat/secondfire-business-files.test.ts packages/adapters/src/messaging/team-chat/team-chat-tools.test.ts packages/adapters/src/messaging/messaging-delivery.test.ts packages/adapters/src/runs/tools/secondfire-freefall-gate.test.ts packages/db/src/threads/outgoing-draft.test.ts packages/core/src/asks/chat-app-asks.test.ts apps/web/src/components/messages/secondfire-business-files-card.test.tsx`

### Secondfire files

- `packages/adapters/src/messaging/team-chat/secondfire-business-files.ts`
- `packages/adapters/src/messaging/team-chat/secondfire-business-files.prompt.ts`
- `packages/adapters/src/messaging/team-chat/secondfire-business-files.test.ts`
- `apps/web/src/components/messages/secondfire-business-files-card.test.tsx`

### Upstream hooks

- `packages/contracts/src/integrations/outgoing-draft.ts` — A message draft may be files, and the yes is tied to that list.
- `packages/adapters/src/messaging/team-chat/team-chat-tools.ts` — Sends the confirmed files only after the same reply call has checked them.
- `packages/adapters/src/messaging/team-chat/team-chat-tools.tool-definition.ts` — The reply tool accepts the file list on the existing draft.
- `packages/adapters/src/approvals/approval-ask.ts` — Only the Telegram Business draft accepts a file list in the editable layout.
- `packages/adapters/src/runs/tools/run-tool-gate.ts` — Prepares the file list and requires a fresh answer in every mode.
- `packages/adapters/src/messaging/messaging-delivery.ts` — A Business reply no longer queues its files.
- `packages/adapters/src/messaging/messaging-outbound-queue.ts` — A queued Business file is not sent on a later pass.
- `packages/db/src/threads/outgoing-draft.ts` — An answer that changes the file list is not that yes.
- `packages/core/src/asks/chat-app-asks.ts` — The owner's chat notice names each file.
- `apps/web/src/components/messages/OutgoingDraftCard.tsx` — The web card lists each file.
- `apps/mobile/components/cards/OutgoingDraftCard.tsx` — The phone card lists each file.

## `feed-depth` — Deep feeds stay on the linear scan

JSDOM's XML parser is superlinear in element depth. On a quiet machine, 4,000 nested elements took about 1.3 seconds and 8,000 took about 6.5 seconds. The same fixture passed once on GitHub in 2,368 ms and then failed twice, at 3,030 ms and 3,421 ms, against a 3 second budget. A recognized feed deeper than 256 elements uses the existing linear text fallback. Losing entry boundaries, links and CDATA in those unusually deep feeds is accepted. Shallower feeds keep the original structured reader and its original handling of malformed XML. The 3 second budget is unchanged.

**Activation.** Always on. **Migrations.** None.

**Tests.** `pnpm exec vitest run packages/adapters/src/providers/web/keyless-http/keyless-http-web.test.ts`

### Upstream hooks

- `packages/adapters/src/providers/web/keyless-http/keyless-http-web.ts` — Use the simple text fallback for recognized feeds past the depth limit.

## `dedicated-screen-lock` — Dedicated screen allocation

An allocator that skips a locked bot row returns busy before trying to lock the computer. The worker holding the bot row can then acquire the computer. A busy run uses the existing requeue path.

**Activation.** Always on. **Migrations.** None.

**Tests.** Run the dedicated screen lease cases in `packages/adapters/src/computers/computer-lifecycle.test.ts` and the dedicated screen fence case in `packages/testkit/src/product/executor-lifecycle.test.ts` with PostgreSQL.

### Upstream hooks

- `packages/adapters/src/computers/computer-execution-lease.ts` — Require the bot lock before asking for the computer lock.
- `packages/adapters/src/computers/computer-lifecycle.test.ts` — A skipped bot lock leaves the computer untouched.

## `dependency-audit` — Dependency versions fixed ahead of upstream

Mac packaging and iOS tooling still require an older major version of plist. The v0.49 import includes the upstream fixes for node-forge and tar. The dependency check also requires ws 8.23.4 and 7.5.16, and js-yaml 3.15.3 and 4.3.3. Pin those patch releases within each major until upstream includes them.

**Activation.** Workspace installation. **Migrations.** None.

**Tests.** `pnpm audit --audit-level high` and `node --test apps/*/check-desktop-package.test.mjs`.

### Upstream hooks

- `pnpm-workspace.yaml` — Limit the override for plist and select the patched releases of ws and js-yaml.
- `pnpm-lock.yaml` — Regenerate the workspace dependency graph.

## `chatgpt-app-access` — ChatGPT plans through OpenAI's access for apps

Both ChatGPT sign-ins keep a user-picked model or explain why it is unavailable. A new connection can replace an unavailable preset with the account recommendation and shows the model name. Older clients omit the choice flag. Their preset comes from the provider definition, while other choices and reconnections stay pinned.

People with ChatGPT Plus or Pro can connect it through OpenAI's documented sign-in for other apps (preview). It is a second provider, `openai-chatgpt`, beside the current ChatGPT sign-in (`openai-codex`), which does not change. Nobody is moved: the person chooses which connection to use.

**Activation.** Off until `SECONDFIRE_MODEL_SIGN_IN_HOST_ID` holds a random UUIDv4, the same on the API and the worker. It names the install to OpenAI and is not a secret. `RAKAZO_MODEL_PROVIDER_ALLOWLIST` still applies, so the pilot stack must also list `openai-chatgpt`. The live model list follows `RAKAZO_LIVE_MODEL_CATALOG`; when it is off the bundled models are offered. Outbound hosts are `auth.openai.com` and `api.openai.com`.

**Storage.** No migration. Access token, refresh token, expiry, granted scopes and the registration OpenAI gave this connection stay in one encrypted secret. The API and the worker refresh through the existing database lock. A connection that must sign in again keeps only its registration and account, never its tokens, so the next sign-in reuses them, also when OpenAI's answer leaves the registration out. An address that names it twice is refused. The ID token is checked and not stored.

**Tests.** `pnpm exec vitest run packages/adapters/src/providers/model/openai-chatgpt apps/api/src/models/secondfire-model-sign-in.test.ts apps/desktop/src/main/auth/secondfire-client-id.test.ts apps/web/src/lib/platform/secondfire-desktop-client-id.test.ts apps/web/src/components/models/SubscriptionSignInSteps.test.tsx packages/adapters/src/runs/tools/freefall/model-bridge.test.ts`. `pnpm test:integration --spec=secondfire-` checks the shared refresh, a disconnect during a refresh and Pilot's consent on PostgreSQL, as CI does. The service is a local fake built from the documentation. No test calls OpenAI.

**Decision.** Follow [OpenAI's guide for open source apps](https://developers.openai.com/siwc/token-sharing-open-source): each connection registers itself, so an install needs no registration by its owner. A paid or hosted offering needs OpenAI's approval first. The granted permission is read from the token answer, and a sign-in without plan use is refused and revoked. Requests send only fields on an allow-list. A withdrawn sign-in stops the turn and never falls back to the installation's key or credits. Disconnecting deletes the sign-in here in any case, then revokes it at OpenAI outside the transaction, and tells the person when OpenAI did not confirm or the saved sign-in could not be read. It first takes the refresh's lock, before any row, so the newest token is the one revoked. The button stays busy meanwhile. After 25 seconds it disconnects without the lock and says the access may still be open; the phone waits up to a minute for the answer.

**Limits.** OpenAI returns the browser to `127.0.0.1` on the computer that opened it. The desktop app receives that by itself. In a browser or on a phone the person pastes the last page's address into the connection screen, which OpenAI does not document for servers and which still has to be proven with a real account. Older desktop apps do not pass `client_id` on and must update to connect an account for the first time. No image generation, hosted file search, code interpreter or hosted MCP. Secondfire does not read the plan's remaining usage. Deleting an account, or replacing a sign-in, does not revoke the old one at OpenAI. Exact (the Rust app) is unchanged.

### Secondfire files

- `apps/api/src/models/secondfire-model-sign-in.postgres.test.ts`
- `apps/api/src/models/secondfire-model-sign-in.test.ts`
- `apps/api/src/models/secondfire-model-sign-in.ts`
- `apps/api/src/models/secondfire-model-renewal.ts`
- `apps/desktop/src/main/auth/secondfire-client-id.test.ts`
- `apps/mobile/lib/models/secondfire-sign-in-left-open.ts`
- `apps/web/src/lib/platform/secondfire-desktop-client-id.test.ts`
- `packages/adapters/src/models/secondfire-sign-in-again.ts`
- `packages/adapters/src/providers/model/openai-chatgpt/account-models.ts`
- `packages/adapters/src/providers/model/openai-chatgpt/definition.ts`
- `packages/adapters/src/providers/model/openai-chatgpt/fake-service.test-support.ts`
- `packages/adapters/src/providers/model/openai-chatgpt/installation.test.ts`
- `packages/adapters/src/providers/model/openai-chatgpt/model-provider.test.ts`
- `packages/adapters/src/providers/model/openai-chatgpt/model-provider.ts`
- `packages/adapters/src/providers/model/openai-chatgpt/provider-id.ts`
- `packages/adapters/src/providers/model/openai-chatgpt/request.test.ts`
- `packages/adapters/src/providers/model/openai-chatgpt/request.ts`
- `packages/adapters/src/providers/model/openai-chatgpt/secondfire-sign-in.postgres.test.ts`
- `packages/adapters/src/providers/model/openai-chatgpt/sign-in.test.ts`
- `packages/adapters/src/providers/model/openai-chatgpt/sign-in.ts`
- `packages/contracts/src/models/secondfire-model-sign-in.ts`
- `packages/i18n/src/secondfire/model-sign-in.ts`

### Upstream hooks

- `packages/adapters/src/models/model-provider-registry.ts`, `packages/adapters/src/runtime/pi/models/pi-builtin-models.ts`, `packages/core/src/models/model-providers.ts` and `packages/adapters/src/models/ai-consent.ts` — Add the provider, its place in the list and its privacy link.
- `packages/adapters/src/models/model-provider-allowlist.ts` and `packages/adapters/src/runtime/pi/models/pi-models.ts` — Keep it off, and out of the catalog, until the install is configured.
- `packages/adapters/src/runtime/pi/models/pi-oauth.ts` and `packages/adapters/src/runtime/pi/models/model-auth-resolution.ts` — Start and refresh its sign-in through the existing sessions and lock.
- `packages/adapters/src/models/model-secret.ts` — Keeps the registration for the next sign-in.
- `packages/adapters/src/models/model-credential-refresh.ts` — Exports the refresh's lock for the disconnect.
- `packages/contracts/src/models/model-connections.ts`, `apps/api/src/models/model-credentials.ts` and `packages/adapters/src/runtime/pi/models/pi-catalog-availability.ts` — Report the saved model or a translatable refusal. Renew access without replacing an unavailable saved choice.
- `apps/web/src/pages/onboarding/model-step.tsx`, `apps/web/src/pages/onboarding/use-onboarding-model.ts`, `apps/web/src/pages/model-settings/use-model-connection-form.ts`, `apps/web/src/pages/model-settings/connection-controls.tsx` and `apps/web/src/lib/models/use-model-oauth-signin.ts` — Track model picks and display the account recommendation.
- `apps/web/src/pages/onboarding/Onboarding.test.tsx` and `packages/adapters/src/runtime/pi/models/pi-oauth.test.ts` — Check presets and sign-in across processes.
- `packages/adapters/src/runtime/pi/models/pi-codex-catalog.ts` — Reads each ChatGPT account's models with that account's own sign-in.
- `packages/adapters/src/models/model-connect.ts`, `packages/adapters/src/models/model-selection.ts`, `packages/adapters/src/models/model-vision.ts`, `packages/adapters/src/runtime/pi/pi-runtime-models.ts`, `packages/adapters/src/runs/turn/run-model.ts`, `apps/api/src/models/model-credentials.ts`, `apps/api/src/routes/context.ts` and `apps/api/src/threads/thread-image-admission.ts` — Treat both ChatGPT sign-ins alike.
- `packages/adapters/src/runs/turn/secondfire-subscription-model.ts` (`auto-models`) — Refuses the installation's funding.
- `apps/api/src/routes/models.ts` and `packages/contracts/src/models/models-rpc.ts` — Reuse the registration, revoke on disconnect and report an unconfirmed one.
- `apps/desktop/src/main/auth/browser-auth.ts`, `apps/desktop/src/main/auth/oauth-callback.ts`, `packages/contracts/src/clients/desktop.ts` and `apps/web/src/lib/platform/desktop.ts` — Carry the registration's client id back to the server, and refuse a repeated one.
- `apps/web/src/components/models/SubscriptionSignInSteps.tsx`, `apps/web/src/pages/model-settings/use-model-settings.ts`, `apps/mobile/app/(settings)/model-connection.tsx`, `apps/mobile/app/(settings)/models.tsx` and `apps/mobile/lib/auth/use-subscription-sign-in.ts` — Ask for the last page's address, warn about an unconfirmed disconnect and give it time to finish.
- `packages/i18n/src/user-error.ts` and `packages/i18n/package.json` — Show the sign-in errors in the person's language.
- `apps/web/src/components/models/SubscriptionSignInSteps.test.tsx` — Covers the address step.
- `apps/web/src/pages/model-settings/ModelSettingsOverlay.test.tsx` — Covers the unconfirmed disconnect.
- `apps/mobile/lib/models/chat-model-picker.test.tsx` — Covers the time a disconnect may take.
- `packages/adapters/src/runtime/context/history-compaction.test.ts` — Covers chat summaries on a ChatGPT plan.
- `packages/adapters/src/models/model-provider-conformance.test.ts` and `packages/adapters/src/runtime/pi/models/pi-codex-catalog.test.ts` — Turn the provider on for the shared checks, and name the provider to refresh.
- `packages/adapters/src/index.ts`, `packages/adapters/package.json` and `packages/contracts/src/index.ts` — Exports, and `jose` for the ID token check.
- `infra/compose/docker-compose.yml`, `infra/compose/docker-compose.images.yml`, `infra/compose/docker-compose.prod.yml`, `infra/compose/docker-compose.standalone.yml`, `infra/compose/.env.images.example` and `.env.example` — Pass the setting to the API and the worker.

## `claude-5-6` — Claude Opus 5.6 and Sonnet 5.6 defaults

Switches Anthropic subscription sign-in defaults to `claude-opus-5-6` (with `low` effort), Anthropic API-key deployment defaults to `claude-sonnet-5-6`, and the internal catalog-translation and PR-screenshot Claude workflows to `claude-sonnet-5-6` (keeping `PR_SCREENSHOT_MODEL` as the override variable and pinning `@anthropic-ai/claude-code@2.1.355` so the CLI natively supports Claude 5.6). Pi has supplied both model cards since 1.11.0. Upstream v0.40 ships the same defaults and its own stand-in cards, which Pi's native cards now make unused. Haiku, Fable, saved user choices and other providers stay unchanged.

**Activation.** Always on.

**Migrations.** None.

**Tests.** `pnpm exec vitest run packages/adapters/src/runtime/pi/models/secondfire-catalog.test.ts packages/adapters/src/models/deployment-model.test.ts packages/adapters/src/models/model-selection.test.ts`.

**Decision.** Owner decision (item 567): move these four Anthropic defaults to Claude Opus 5.6 and Claude Sonnet 5.6 without changing Haiku, Fable, saved user selections or other providers.

### Upstream hooks

- `.github/scripts/translate-catalogs.sh` — Runs catalog translation with `--model claude-sonnet-5-6`.
- `.github/workflows/pr-screenshots.yml` — Uses `claude-sonnet-5-6` as the fallback for `PR_SCREENSHOT_MODEL`.
- `.github/scripts/install-claude-cli.sh` — Pins `@anthropic-ai/claude-code@2.1.355` for native Claude 5.6 support.

## `image-models` — Current OpenAI image models

OpenAI image models follow the deprecation page and the image cost table read on 2027-01-02. A saved id is not rewritten. Before its shutdown date the settings screen warns and names the two replacements. On that date, at 00:00 UTC, a request to OpenAI or OpenRouter is not sent, and the error names what to choose. An unsaved choice on a connection created before 10 February 2027 stays `gpt-image-2`. A connection created on or after that date, with nothing saved, starts on GPT Image 2.6 Sunburst (`openai/gpt-image-2.6-sunburst` on OpenRouter). After that date an older unsaved choice asks for a replacement. Known models on OpenAI's hosts send one of `1024x1024`, `1024x1536` or `1536x1024`, and the quality from that model's row: `medium` for GPT Image 2 and its snapshot, `high` for 2.5 and 2.6. OpenRouter's own hosts send `aspect_ratio` `1:1`, `2:3` or `3:2` with the same quality. The image guide maps those ratios onto the same three priced sizes, and the model cards list `aspect_ratio` rather than `size`. Compatible servers are neither blocked nor warned, and those fields are not sent to them. On an official host the hold is that model's 1024×1024 row plus the 4,000-character prompt cap. On any other address a current model holds 231000, because the omitted quality can bill the dearest published row. Each input picture adds 211000 micro-dollars. The server log warns an operator who configured a retiring model. No migration.

**Activation.** Always on. The dates are compared with the server clock.

**Migrations.** None.

**Tests.** `pnpm exec vitest run packages/adapters/src/media/secondfire-openai-image-retirement.test.ts packages/adapters/src/providers/media/openai/openai-media.test.ts packages/adapters/src/media/media-model-choices.test.ts packages/adapters/src/media/media-sources.test.ts`.

**Decision.** Keep the historical unsaved default for a connection that already exists. A new connection uses its creation date. Do not publish an input-image token maximum OpenAI does not publish. Count the 4,000-character prompt cap at one token per character. Hold the square output row, which covers the two cheaper rectangular sizes. OpenRouter uses `aspect_ratio` because its cards list that field and the documented pixels stay inside the square row. A non-official host holds 231000. A gateway does not use the table.

### Secondfire files

- `packages/contracts/src/models/secondfire-openai-image-retirement.ts`
- `packages/adapters/src/media/secondfire-openai-image-guard.ts`
- `packages/adapters/src/media/secondfire-openai-image-retirement.test.ts`
- `packages/i18n/src/secondfire/openai-image-retirement.ts`

### Upstream hooks

- `apps/api/src/routes/models-preferences-signal.test.ts` — Uses an offered model to test the account preference change signal.
- `packages/adapters/src/providers/media/openai/openai-media.ts` — Offers the current image models, sends the priced size and that model's quality on OpenAI's hosts, and holds 231000 on any other address.
- `packages/adapters/src/providers/media/openrouter/openrouter-media.ts` and `packages/adapters/src/providers/media/openrouter/openrouter-media-models.ts` — Send `aspect_ratio` and quality on OpenRouter's hosts, use the same ceiling there, hold 231000 on another address, and drop shutdown ids from the choices. The shared guard lives outside both provider folders.
- `packages/adapters/src/models/model-provider-registry.ts` — Keeps `gpt-image-2` as the list default. The creation date is applied when a connection has nothing saved.
- `packages/adapter-kit/src/media-generation.ts` — Adds an optional orientation and a separate input-picture price.
- `packages/adapters/src/tools/builtin-computer.tool-definition.ts` — `generate_image` can ask for a square, a portrait or a landscape.
- `packages/adapters/src/media/media-generation-tools.ts` — Passes that orientation and holds each input picture at its own quota.
- `packages/adapters/src/media/media-usage.ts` — Uses that quota when a hosted generation is priced.
- `packages/adapters/src/media/media-sources.ts` — Reads `createdAt` and starts a new OpenAI or OpenRouter connection on 2.6 Sunburst.
- `packages/adapters/src/media/media-model-choices.ts`, `apps/web/src/pages/model-settings/media-model-settings.tsx` and `apps/mobile/components/models/media-model-settings.tsx` — Show the warning from the official server only.
- `packages/adapters/src/media/media-generation-factory.ts` — Warns at startup when the configured model is retiring.
- `packages/adapters/src/media/images-api.ts` — Names the replacement when OpenAI answers that a listed model was not found.
- `packages/i18n/secondfire/messages.json` — Italian copy for the warning and the error.
- `docs/self-host-models.md`, `docs/zh-CN/self-host-models.md` and `docs/th-TH/self-host-models.md` — The examples use a current image model.

## `model-catalog` — Saved models and provider metadata

Direct OpenAI GPT-4o and GPT-4.1, including mini and the announced snapshots, stay available to saved runs until January 14, 2027 UTC. Settings show affected names separately from choices. Role, fallback, connection, bot and routine writes refuse new picks. Run resolution stops at shutdown before credential or backup selection, even for a bot without a key. Expired backups are excluded from startup and runtime retries. Bot profile edits remain available when the model and thinking level are unchanged. Azure and other routes keep their catalogs. Run `pnpm exec vitest run secondfire-openai-retirement.test.ts secondfire-catalog.test.ts`. No migration.

In `packages/adapters/src/models/deployment-model.ts`, an administrator’s saved default keeps its original connection and model even when that card retires. Only a saved card skips the hidden flag. The provider allowlist, credential and billing checks still apply. The picker for new defaults excludes those cards. Test the fallback path with `secondfire-catalog.test.ts` and `deployment-model.test.ts`.

Pi 1.12.0 supplies current chat models. Existing choices keep their model, endpoint and connection. New selections omit retired cards. An unresolved turn fails and offers a model change.

**Activation.** Always on. No background downloads.

**Migrations.** None.

**Tests.** `pnpm exec vitest run secondfire-catalog.test.ts secondfire-gemini-cache-write.test.ts secondfire-astra-input.test.ts pi-current-models.test.ts pi-model-compat.test.ts computer-model-settings.test.ts model-provider-conformance.test.ts run-error.test.ts`.

**Decision.** Keep 74 retired chat cards from Pi 1.7.0 and 1.11.0. Compare `dist/providers/data` by provider and ID with the new npm archive. Keep exact cards missing from the new version and remove any that return, including OpenRouter’s Particle 1 Free in 1.12.0. Retain the OpenAI API context window and supported Astra efforts. Google Flash and Robotics standard rates change on January 1, 2027. Count 3.5 Flash at the 3.6 Flash rate because Google routes the old ID there. Keep sending the saved ID. From January 12, 2027 at midnight UTC, our choice because Google names the day only, Gemini 4 Hydrogen, Helium, Neon, Carbon, and Argon on Google bill cache writes at 1.25× the standard input rate. On Vertex that rate applies only to Hydrogen, Helium, and Neon. Carbon and Argon on Vertex stay at the input rate. Reads stay at 0.05× and storage stays free. A prompt under 4,096 tokens, and the trailing 2,050 tokens of a longer prompt, stay at the input rate. The 2,050-token window is taken from the Gemini API guide. Those write tokens are removed from input, so they are counted once. The write rate is taken from the input rate when the call is counted, including a card copied before the boundary. Other models keep their prices. GPT-6.3 Astra on an OpenAI API key accepts 922,000 input tokens. The published window stays 1,050,000. Context is reduced once estimated input would pass 922,000, even when the caller reserves fewer than 128,000 output tokens. That figure is the maximum input on the OpenAI model page. ChatGPT sign-in and every other model keep their own window.

### Secondfire files

- `packages/contracts/src/models/secondfire-openai-retirement.ts`
- `packages/adapters/src/runs/turn/secondfire-openai-start.test.ts`
- `apps/api/src/models/secondfire-openai-retirement.ts`
- `apps/api/src/models/secondfire-openai-retirement.test.ts`

- `packages/adapters/src/runtime/pi/models/secondfire-catalog.ts`
- `packages/adapters/src/runtime/pi/models/secondfire-catalog.test.ts`
- `packages/adapters/src/runtime/pi/models/secondfire-gemini-cache-write.ts`
- `packages/adapters/src/runtime/pi/models/secondfire-gemini-cache-write.test.ts`
- `packages/adapters/src/runtime/pi/models/secondfire-astra-input.ts`
- `packages/adapters/src/runtime/pi/models/secondfire-astra-input.test.ts`
- `packages/adapters/src/runtime/pi/models/secondfire-saved-models.json`

### Upstream hooks

- `packages/adapters/src/runtime/pi/models/pi-model-compat.ts` and `packages/adapters/src/runtime/pi/models/pi-models.ts` — Share corrections between runtime and catalog and hide retired choices. `pi-model-compat.ts` also drops upstream's Claude 5.6 stand-in cards, because Pi 1.11.0 ships native ones, along with their test. It applies the Gemini 4 cache write rate after those copies.
- `packages/adapters/src/runtime/pi/usage/pi-usage.ts` — Count Gemini 4 cache writes once, from the uncached prompt, and reprice that call from the input rate, including the saved price snapshot.
- `packages/adapters/src/runtime/context/runtime-context.ts` — Keep GPT-6.3 Astra on an OpenAI API key inside 922,000 input tokens when choosing what to send. The completion limit sent to the provider is unchanged.
- `packages/adapters/src/models/model-provider-registry.ts` — Recommend the dated DeepSeek Flash card on Baseten.
- `packages/adapters/src/runtime/pi/pi-runtime.ts`, `packages/core/src/runs/run-error.ts` and `packages/i18n/src/run-error.ts` — Fail an unresolved request and translate its recovery message using the Italian translation overlay.
- `packages/adapters/src/runtime/pi/pi-runtime-history-wire.test.ts`, `packages/adapters/src/runtime/pi/pi-runtime-transcript.test.ts`, `packages/adapters/src/runtime/pi/tools/pi-runtime-computer-wire.test.ts` and `packages/adapters/src/runtime/pi/models/pi-model-compat.test.ts` — Use current protocol fixtures and check the native catalog.

## `phone-destinations` — Outbound calling countries

### Secondfire files

- `packages/adapters/src/phone-calls/secondfire-destinations.ts` keeps the default calling plan unless the operator lists countries. Only ordinary Italian geographic and mobile ranges pass the independent server policy and full number metadata. Recheck the approved number before voice preflight and line acquisition.
- `packages/adapters/src/phone-calls/secondfire-destinations.tool-definition.ts` and `packages/adapters/src/phone-calls/secondfire-destinations.test.ts` describe and test the policy.

### Upstream hooks

- `packages/adapters/src/phone-calls/phone-call-service.ts` validates before approval and again before acquiring a line. `packages/adapters/src/tools/builtin-work.tool-definition.ts` uses the enabled destinations.
- `packages/adapters/package.json` and `pnpm-lock.yaml` pin the server-only validator. The four Compose configurations under `infra/compose` and `docs/self-host-phone-calls.md` expose the installation setting.

## `auto-models` — Automatic subscription model updates

Users with a personal Claude (Anthropic) or Grok (xAI) subscription automatically see newly published compatible models in pickers, save them on bots, routines, and roles, and run them without reinstalling Secondfire. The server fetches only public `@earendil-works/pi-ai` data from the fixed `https://registry.npmjs.org` origin with redirects disabled every 6 hours, never sends credentials, account info, or saved model IDs, and never imports or executes downloaded code. When a process receives an unknown Anthropic or xAI model ID it looks on disk, then asks npm once: every caller shares one wait of at most 6 seconds, and the next unknown ID may ask again after 15 minutes, or after 2 minutes if npm did not answer.

**Pictures.** Which model must read a picture is known only inside the transaction that saves the message. A send that meets an unknown model there rolls back, looks the model up with no transaction open, and starts again from the first check of a send, once per model. While npm answers, the bot may be archived, deleted or restricted, the person may leave the Space, and the model may change or be disconnected: the send is then refused as if it came after the change, and saves nothing. The data level is read before each model call, so a picture that becomes reserved meanwhile reaches no outside model. If nothing describes the model afterwards and its capability cannot be told, the send is refused with "We could not check whether this model reads images. Try again in a few minutes or choose another model.", nothing is saved, and the clients keep the draft and offer to send the picture as a file.

**Activation.** Follows the existing `RAKAZO_LIVE_MODEL_CATALOG` switch (`off` makes zero network calls and reads nothing from disk). Google remains excluded until its tool-calling and `compat` requirements are verified.

**Storage.** No migrations or database objects. API and worker share the folder `secondfire-model-catalog` on the data volume (`DATA_DIR`), beside the bot homes. Bot computers mount only their own home, so they cannot write there; a desktop install runs commands as its owner, and there the verification below is the protection. Each release is one file holding the archive, npm signatures, and provenance exactly as served, written atomically and readable only by the server. A file is never trusted on its own: every process repeats the full verification before using it, and ignores a damaged, linked, or oversized one and asks npm again. At most 8 releases and 64 MB are kept, dropping first those that failed verification and those whose models a newer release also describes. A file that fails never hides a valid one or takes its place, whatever version it claims; one pass reads at most 32 new files, and the next goes on from there. A restart without npm therefore keeps its models, and so does a model that a later release dropped.

**Tests.** `pnpm exec vitest run packages/adapters/src/runtime/pi/models/secondfire- packages/adapters/src/runs/turn/secondfire-subscription-model.test.ts apps/api/src/models/secondfire-auto-models.test.ts`, and on PostgreSQL `pnpm test:integration --spec=/secondfire-image-model-lookup`. `node scripts/secondfire/check-server-boot.mjs` builds the API and worker as production does and loads them and the verification keys from `dist`, with the switch on and off; with `CI_POSTGRES_URL` it also starts and stops both in full with the `pi` runtime. Without it that part is reported as skipped, and on GitHub the check fails.

**Decision.** Accept only stable, non-deprecated versions within the installed major release, at or above the active version and at most `dist-tags.latest`, published at least 24 hours ago (checked against both npm `time[version]` and signed Rekor `integratedTime`). Before reading the tarball, verify SHA-512 integrity, SLSA v1 provenance via `@sigstore/verify` against pinned Sigstore Public Good trust roots from `@sigstore/tuf/seeds.json`, and the npm registry ECDSA signature against pinned TUF keys valid at the signed log time. Extract only `anthropic.json` and `xai.json` in memory under compressed/decompressed byte and entry caps, rejecting links, traversal, anomalous paths, and duplicates. Build new cards field by field from a closed schema anchored to the installed provider's host, protocol, and auth, discarding cards with unknown fields or requirements, non-ASCII IDs, or invisible characters in names. `allowedFallbackModels` is the one field accepted and left out: such a model answers or refuses itself, and no other model takes its place. Additions never alter existing cards, defaults, saved choices, company grants, organization connections, or deployment models; in-flight turns keep their resolved snapshot.

**Funding.** A model that arrives this way runs only on a person's own connection. It never uses the installation's key or hosted credits, even when a credit offering names it.

**Missing models.** A saved Claude or Grok model that no card describes stops the turn with "This model is unavailable. Choose another model." instead of running on guessed capabilities. This holds for Claude on a sign-in or an API key and for a Grok subscription. Grok on an API key is never stopped and its list is not read: aliases such as `-latest`, dated variants, and unlisted models run exactly as they did before this feature.

**Limits.** An open model menu shows a new model at its next read, because no existing signal reaches every space. If the API and worker do not share the data volume, one may know a new model up to 15 minutes before the other. If the saved folder is deleted while npm cannot be reached, the server cannot tell an automatic Grok model from an alias on an API key, so that model runs on inferred capabilities until npm answers; a normal restart keeps its verified card.

### Secondfire files

- `packages/adapters/src/runtime/pi/models/secondfire-tar.ts`
- `packages/adapters/src/runtime/pi/models/secondfire-npm-verify.ts`
- `packages/adapters/src/runtime/pi/models/secondfire-dynamic-schema.ts`
- `packages/adapters/src/runtime/pi/models/secondfire-catalog-package.ts`
- `packages/adapters/src/runtime/pi/models/secondfire-catalog-cache.ts`
- `packages/adapters/src/runtime/pi/models/secondfire-catalog-cache.test.ts`
- `packages/adapters/src/runtime/pi/models/secondfire-catalog-verification.test.ts`
- `packages/adapters/src/runtime/pi/models/secondfire-dynamic-catalog.ts`
- `packages/adapters/src/runtime/pi/models/secondfire-dynamic-catalog.test.ts`
- `packages/adapters/src/runtime/pi/models/secondfire-dynamic-catalog.test-support.ts`
- `packages/adapters/src/runs/turn/secondfire-subscription-model.ts`
- `packages/adapters/src/runs/turn/secondfire-subscription-model.test.ts`
- `apps/api/src/models/secondfire-auto-models.test.ts`
- `apps/api/src/threads/secondfire-image-model-lookup.ts`
- `apps/api/src/threads/secondfire-image-model-lookup.postgres.test.ts`
- `scripts/secondfire/check-server-boot.mjs`

### Upstream hooks

- `apps/api/src/threads/thread-send.ts` — Runs the whole send so that a model lookup happens with no transaction open and every check is made again after it.
- `packages/core/src/runs/run-error.ts` and `packages/i18n/src/user-error.ts` — Word the refusal of a picture whose model could not be checked.
- `packages/adapters/src/runtime/pi/models/pi-model-compat.ts` — Appends validated dynamic Anthropic and xAI cards after existing compatibility rules.
- `packages/adapters/src/runtime/pi/models/pi-models.ts` — Invalidates cached catalogs on dynamic catalog updates and never prices dynamic cards for credits.
- `packages/adapters/src/runtime/pi/pi-runtime-models.ts` and `packages/adapters/src/models/model-vision.ts` — Invalidate process-local model caches on dynamic catalog updates while preserving in-flight turn snapshots.
- `packages/adapters/src/models/model-selection.ts`, `apps/api/src/routes/context.ts`, and `apps/api/src/threads/thread-image-admission.ts` — Look up unknown Anthropic/xAI model IDs before saving them or admitting an image, refuse hosted credits for them, and name a missing pinned Claude model as unavailable. `packages/adapters/src/runs/assembly/secondfire-turn-choice.ts` does the lookup for pinned runs and routines.
- `packages/adapters/src/models/deployment-model.ts` — Keeps dynamic models out of the deployment model picker.
- `packages/adapters/src/runs/turn/run-model.ts` and `packages/adapters/src/messaging/team-chat/team-chat-judge.ts` — Look the model up before a run or a team chat decision, keep the installation's key and credits away from it, and stop a run whose model has no card.
- `packages/adapters/src/model-credits/funding.test.ts` — Uses a real Claude model, because one without a card no longer runs on a personal API key.
- `packages/adapters/src/index.ts`, `apps/api/src/index.ts`, and `apps/worker/src/index.ts` — Export and start the non-blocking 6-hour background refresh, which never keeps a stopping process alive.

## `phone-callbacks` — Requested callbacks

The server setting `SECONDFIRE_PHONE_CALLBACKS=1` enables per-call plans. Stop calls before rollback because earlier releases ignore Space blocks. All calls support suppression. See `docs/self-host-phone-calls.md` and the four Compose configurations under `infra/compose`.

### Secondfire files

- `packages/contracts/src/spaces/secondfire-blocked-numbers.ts` and `apps/api/src/routes/phone/secondfire-blocked-numbers.ts` expose Space-bound list and change operations.
- `packages/adapters/src/phone-calls/callback/blocked-numbers.ts` checks membership and reuses encrypted suppression. Run `packages/adapters/src/phone-calls/callback/secondfire-blocked-numbers.postgres.test.ts` with the disposable database.
- `packages/i18n/src/phone/secondfire-blocked-numbers.ts` and `packages/i18n/src/phone/secondfire-blocked-numbers.test.ts` share copy and search across settings pages.
- `apps/web/src/pages/settings/phone/SecondfireBlockedNumbers.tsx` provides the browser and desktop page.
- `packages/db/prisma/migrations/20270320000000_secondfire_phone_block_visibility/migration.sql` adds an optional call owner and a generated block version. Old writes omit both. The server filters private contacts before decryption, compares versions on removal and audits the origin without contact data. The immediate opt-out session test checks the audit write.
- `docs/secondfire/blocked-numbers/desktop-add.png`, `docs/secondfire/blocked-numbers/desktop-confirm.png`, `docs/secondfire/blocked-numbers/desktop-member.png`, `docs/secondfire/blocked-numbers/mobile-add.png`, `docs/secondfire/blocked-numbers/mobile-confirm.png` and `docs/secondfire/blocked-numbers/mobile-member.png` illustrate the form, warning and member view.
- `docs/secondfire/blocked-numbers/desktop-light.png`, `docs/secondfire/blocked-numbers/desktop-dark.png`, `docs/secondfire/blocked-numbers/mobile-light.png` and `docs/secondfire/blocked-numbers/mobile-dark.png` show local previews with invented contacts and simulated native chrome.
- `packages/testkit/src/screenshots/ios-screenshot-catalog.test.ts` points to those previews because the native catalog has no seeded blocks.
- `apps/mobile/components/settings/secondfire-block-link.tsx` opens `apps/mobile/app/(settings)/(secondfire)/secondfire-blocked-numbers.tsx` on iPhone and Android.
- `apps/mobile/lib/settings/settings-sheet.ts` recognizes the blocked numbers link. Links without a Space open the Space picker.
- `apps/api/src/cli/admin/secondfire-unblock.ts` and `apps/api/src/cli/admin/secondfire-unblock.test.ts` implement confirmed operator removal through the short hook in `apps/api/src/cli/admin/commands.ts`. Input comes from a pipe. The database holds an authenticated encrypted contact alongside the keyed lookup, origin and timestamp. Only clear requests block calls. A failed personal review adds a private warning after the line closes. An interrupted handover checks the stored transcript at terminal status. Removing a block records the Space and approver in the same transaction.
- `packages/db/src/encryption/secondfire-phone-blocks.ts` reseals contacts under current Space keys through the re-encryption hook in `packages/db/src/encryption/content-migration.ts`. Lookup fingerprints stay stable.
- `apps/api/src/cli/space-transfer/secondfire-transfer-tables.ts` stops transfers with upcoming claims. Blocks travel with their Space and its keys.
- `apps/api/src/phone-calls/secondfire-review.ts`, `apps/api/src/phone-calls/secondfire-review.prompt.ts` and `apps/api/src/phone-calls/secondfire-review.test.ts` isolate the chosen personal model from the voice decision. `packages/adapters/src/phone-calls/callback/review.ts` bounds its wait and measures more than 160 ms of loud speech in an 800 ms window against the caller’s recent level. A two-second quiet floor rejects steady background noise. Tests use synthetic syllables and pauses.
- `packages/adapters/src/providers/integration/composio/secondfire-rollback.ts` and `packages/adapters/src/providers/integration/composio/secondfire-rollback.test.ts` guard conditional withdrawal by event, version and call token.
- `packages/adapters/src/phone-calls/callback/plan.ts` validates at most five optional answers and six proposed times. A planned call keeps the approved plan, answers and booking outcome in the sealed facts column. Only the original shareable facts reach the voice briefing.
- `packages/adapters/src/phone-calls/callback/calendar.ts` resolves a writable personal calendar, binds it to the owner, Space and account, and rechecks access for each operation. Incomplete results fail closed. Device and organization calendars are excluded.
- `packages/adapters/src/phone-calls/callback/session.ts` verifies playback, the next speaker turn, the server transcript and a 15-second reply-start deadline. Stale turns are ignored. The tool has three seconds after transcription. A fragment wait, independent consent check and fresh availability read run together before a claim. A waiting line can be requested once after 1,200 ms of processing. Sustained caller audio without a transcript triggers doubt. After a successful write, one new question can verify that same event. Offers survive doubt until the claim. Two noisy readbacks or three unfinished questions record a request. Uncertain bookings require a stored review flag before announcing a referral. A delayed transcript can reverse only the newly written event awaiting confirmation. Only an approved standalone owner line for the specific situation may promise follow-up. Pending speech is reviewed in batches before releasing the call lease. A missing verdict flags the booking for review. Only verified withdrawals during creation or reconfirmation can undo a write. After confirmation, a change request stays on the call report and leaves the calendar untouched. Partial speech survives hangup. A second fragment can invalidate agreement. Divergent outcome text triggers a correction. One rephrasing is allowed per call. The voice model and a separate personal model must agree before booking. Live transcription and free speech outside the muted interval still need evaluation.
- `packages/adapters/src/phone-calls/callback/readback.prompt.ts` renders a single English or Italian question and compares spoken Italian dates and minute values against the slot. The exact instant stays on the server. Speak the zone for uncertain locations and ambiguous local clocks.
- `packages/adapters/src/phone-calls/callback/store.ts` and `packages/db/prisma/migrations/20270319000000_phone_callbacks/migration.sql` persist Space-wide keyed number suppression and serialize overlapping booking claims. A lost write reply leaves the claim uncertain. Check the calendar manually before following up. External edits can still race a provider's separate read and create operations.
- `packages/adapters/src/phone-calls/callback/callback.prompt.ts` and `packages/adapters/src/phone-calls/callback/callback.tool-definition.ts` describe the optional plan and limited voice actions. Only an entire line written by the owner in the current run is eligible for a follow-up promise.
- `packages/adapters/src/phone-calls/callback/clock.test.ts` checks five-minute slots and spoken time variations.
- `packages/adapters/src/voice/secondfire-held-reply.ts` and `packages/adapters/src/voice/secondfire-held-reply.test.ts` serialize the booking result from the waiting request onwards and release it on completion, error or a missing acknowledgement after five seconds. Keep the request ID across unsolicited response starts. A busy reply waits for completion unless the service declined a speculative retry. An untagged error allows one retry after 600 ms without a response start. Reconfirmation tracks each speech fragment by ID and start time.
- `packages/adapters/src/phone-calls/callback/session.test.ts` exercises simulated sessions and account isolation. `packages/adapters/src/phone-calls/callback/secondfire-callback.postgres.test.ts` covers encrypted state, overlapping claims and suppression using the phone emulator.

### Upstream hooks

- `packages/adapters/src/voice/realtime-ws.ts` and `packages/adapters/src/providers/voice/google/google-realtime.ts` release pending speech after the active reply.
- `apps/api/src/app.ts` and `apps/api/src/phone-calls/app-phone-calls.ts` pass the connector registry and review function into the server bridge.
- `packages/adapter-kit/src/personal-calendar.ts` and `packages/adapters/src/providers/integration/composio/calendar.ts` expose a conditional write reversal. `apps/api/src/cli/space-transfer/transfer-tables.ts` includes the Space block table.
- `infra/compose/docker-compose.yml`, `infra/compose/docker-compose.prod.yml`, `infra/compose/docker-compose.standalone.yml` and `infra/compose/docker-compose.images.yml` pass the optional flag.
- `packages/adapters/src/tools/builtin-work.tool-definition.ts` and `packages/adapters/src/runs/tools/run-tools-phone-calls.ts` offer the plan and extend the existing one-time approval. Reject plans that would truncate the card.
- `packages/adapters/src/phone-calls/phone-call-service.ts` enforces suppression and stores the approved plan. The bot reads typed results through the existing call report.
- `packages/adapters/src/phone-calls/phone-call-readers.ts`, `packages/adapters/src/phone-calls/call-agent.prompt.ts` and `packages/adapters/src/phone-calls/phone-call-bridge.ts` separate the approved briefing, observe interruptions and playback, and route callback tools.

## `web-push` — Web notifications

A signed-in browser or installed Home Screen site can receive and test private bot alerts when the tab is closed. [Setup and rollback](web-push.md) cover the VAPID pair, contact and separate push-only service worker. Nothing is enabled without all three settings. The additive migration `20270317000000_web_push` binds encrypted devices to a login and applies system-only row security. The 0.43.0 server ignores it.

### Secondfire files

- `apps/api/src/account/secondfire-web-push.ts`
- `apps/api/src/account/secondfire-web-push.postgres.test.ts`
- `apps/api/src/http/secondfire-web-push.test.ts`
- `apps/web/public/web-push/worker.js`
- `apps/web/src/lib/platform/secondfire-web-push.ts`
- `apps/web/src/pages/settings/SecondfireWebPush.tsx`
- `apps/web/src/pwa/secondfire-web-push.test.ts`
- `docs/secondfire/web-push.md`
- `docs/secondfire/web-push/desktop-dark.png`
- `docs/secondfire/web-push/desktop-light.png`
- `docs/secondfire/web-push/iphone-dark.png`
- `docs/secondfire/web-push/iphone-light.png`
- `packages/adapters/src/providers/notifications/web-push/secondfire-web-push.postgres.test.ts`
- `packages/adapters/src/providers/notifications/web-push/channel.ts`
- `packages/adapters/src/providers/notifications/web-push/transport.test.ts`
- `packages/adapters/src/providers/notifications/web-push/transport.ts`
- `packages/contracts/src/threads/secondfire-web-push.ts`
- `packages/db/prisma/migrations/20270317000000_web_push/migration.sql`
- `packages/i18n/src/secondfire-web-push.ts`
- `scripts/secondfire/web-push-keys.mjs`
- `packages/adapters/src/notifications/secondfire-web-alert.ts`
- `docs/secondfire/web-push/active-light.png`
- `docs/secondfire/web-push/active-dark.png`
- `docs/secondfire/web-push/denied-light.png`
- `docs/secondfire/web-push/denied-dark.png`

### Upstream hooks

- `apps/api/src/app.ts`, `apps/api/src/http/rpc-route.ts` and `apps/api/src/routes/context.ts` pass the browser login to the open-request check without selecting a default Space. The channel checks membership in the delivery’s own Space.
- `apps/api/src/account/account-status.ts` and `apps/api/src/cli/admin/account-password-reset.ts` remove registrations on administrative revocation, with fixtures in `apps/api/src/account/account-status.test.ts` and `apps/api/src/cli/admin/account-password-reset.test.ts`.
- `packages/db/src/threads/events.ts` marks the final reply so the page can still announce intermediate files and messages.
- `packages/adapter-kit/src/background-jobs.ts` and `packages/adapters/src/runs/wakeups/background-job-handlers.ts` carry the opaque delivery ID. The keyed job covers interruption and temporary failures. The fixtures in `packages/adapter-kit/src/background-jobs.test.ts`, `packages/adapters/src/runs/wakeups/wakeup-graphile-host.test-support.ts`, `packages/adapters/src/runs/wakeups/wakeup.postgres.test.ts` and `packages/adapters/src/runs/wakeups/wakeup.test.ts` include the handler.
- `packages/contracts/src/threads/thread.ts` and `packages/adapters/src/runs/lifecycle/run-notifications.ts` mark live alerts covered by Web Push. `packages/adapters/src/runs/lifecycle/run-notifications.test.ts` and `apps/web/src/pages/shell/use-browser-notifications.test.tsx` cover browser coexistence.
- `packages/contracts/src/threads/threads-rpc.ts` and `apps/api/src/routes/account.ts` expose authenticated controls. The Space transfer skip list omits browser devices.
- `packages/adapter-kit/src/notifications.ts`, `packages/adapters/src/runs/turn/run-turn-pause.ts`, `packages/adapters/src/runs/tools/run-tool-questions.ts`, `packages/adapters/src/runs/tools/run-tools-secrets.ts` and `packages/adapters/src/runs/tools/freefall/card.ts` identify the exact card to recheck without changing native payloads.
- `packages/adapters/src/notifications/push-token-store.ts` and `packages/adapters/src/notifications/expo-push.ts` share the existing API and worker delivery decisions. Without previews, `expo-push.ts` replaces the text for every channel in the recipient's language, which `packages/adapters/src/server/server-foundation.ts` reads from the account; the web channel reads the setting at each attempt, so a retry hides the bot's name too. The new channel generates VAPID headers and ciphertext with a lazy import and posts through the checked server transport.
- `apps/web/src/pages/settings/AccountSettingsOverlay.tsx`, `apps/web/src/pages/shell/use-browser-notifications.ts` and `apps/web/src/lib/auth/sign-in-next.ts` add the device controls, avoid duplicate browser alerts and preserve group destinations after login.
- `infra/updater/src/compose-env.test.ts` includes the three Web Push settings the transport reads by destructuring.
- The four Compose configurations under `infra/compose` pass server settings. `docs/self-host-clients.md` links the guide. The adapters and i18n manifests and lockfile register the library, types and catalog.

Run `pnpm exec vitest run packages/adapters/src/providers/notifications/web-push apps/web/src/pwa/secondfire-web-push.test.ts packages/adapters/src/notifications/expo-push.test.ts apps/web/src/pages/shell/use-browser-notifications.test.tsx` with the [local test database](LOCAL-DATABASE.md) and `VERIFY_DATABASE=1`. No test contacts a push service.

## `tool-calls-once` — A repeated tool call does its work once

A voice service can report the same tool call twice, with the same `callId`. The second one used to go to the bot as another request, or press the keys of a phone call again. `ToolCallLog` remembers the calls of one voice session and says what each one is, in live calls and in outbound phone calls:

- **New.** It is done. So is every call with a missing or empty id, each on its own.
- **At work.** The first is not finished, and its outcome answers both.
- **Done.** Nothing runs again. Where the session waits for a result each time it reports a call (`awaitsRepeatedCalls`, today Gemini Live), the model gets the same outcome again. Elsewhere it has it already, and would say it twice.
- **Failed.** The outcome is that it broke off and may have been done all the same. The model is told once, and a repeat gets that too, never a second try.
- **In conflict.** The id belongs to another tool or other arguments. It is not done and the log says so, without the arguments. Where the session waits, the model is asked for a new call.

**Always guaranteed** within one voice session: a call with an id runs at most once. **Not guaranteed:** a service that gives a repeat another id, or none, is taken for a new request; and a session that takes over numbers its calls afresh, so work it asks for again runs again. So does work asked for again after the server restarts.

What an earlier session's work ends with is never the outcome of a new call with the same id, because in a call the ids of a session that took over carry its number: a late result is told as news, and a late failure is not told.

An adapter that keeps its own list of calls it waits for asks `ToolCallLog.take` before it adds one, and tells it the outcome with `answered`. A repeat then never opens a wait that nothing will close.

A hand-over without a tool (`delegation`) was already safe: each thing the caller says is handed over at most once.

**Versions.** No migration or setting, and one optional field for voice adapters. The memory lives with the voice session, in the one process that has it, so older servers and apps are not affected.

**Tests.** `pnpm exec vitest run packages/adapters/src/voice/secondfire-tool-calls-once.test.ts`. With the [disposable database](LOCAL-DATABASE.md), `VERIFY_DATABASE=1 pnpm exec vitest run --maxWorkers=1 packages/adapters/src/calls/live-voice-bridge.postgres.test.ts packages/adapters/src/phone-calls/phone-call-bridge.postgres.test.ts`.

### Secondfire files

- `packages/adapters/src/voice/secondfire-tool-calls-once.ts`
- `packages/adapters/src/voice/secondfire-tool-calls-once.prompt.ts` — What the model reads of a failed or mistaken call.
- `packages/adapters/src/voice/secondfire-tool-calls-once.test.ts`

### Upstream hooks

- `packages/adapters/src/calls/live-voice-model.ts` and `packages/adapters/src/phone-calls/phone-call-bridge.ts` listen to a session through it and tell it each outcome. `packages/adapters/src/calls/live-voice-bridge.ts` reports a tool that failed. `packages/adapter-kit/src/voice.ts` and `packages/adapters/src/providers/voice/google/google-realtime.ts` say that Gemini Live waits for a repeated call. `packages/adapters/src/calls/live-voice-bridge.postgres.test.ts` and `packages/adapters/src/phone-calls/phone-call-bridge.postgres.test.ts` repeat a call.

## `phone-model` — Outbound voice selection

### Secondfire files

- `packages/adapters/src/phone-calls/secondfire-phone-model.ts` and `packages/adapters/src/phone-calls/secondfire-phone-model.test.ts` reject unavailable and app-only choices before line acquisition. An app-only provider requires switching providers.
- `apps/api/src/calls/voice-secondfire.test.ts` verifies the selected model reaches the live session.
- `packages/adapters/src/phone-calls/secondfire-phone-model.test-support.ts` checks the stored call card after a model refusal and verifies that a handover waits for pending booking changes.

### Upstream hooks

- `packages/adapters/src/voice/voice-provider-descriptor.ts`, `packages/adapters/src/providers/voice/openai/openai-voice.ts` and `packages/adapters/src/providers/voice/google/google-voice.ts` declare app-only models.
- `packages/adapters/src/phone-calls/phone-call-bridge.postgres.test.ts` runs the model outcome check with the phone emulator.
- `packages/adapters/src/runs/tools/run-tools-phone-calls.ts` checks before approval. `packages/adapters/src/phone-calls/phone-call-bridge.ts` preserves only the safe model refusal if the choice changes at answer or handover. `docs/voice-and-calls.md` lists compatible choices.
- `packages/adapters/src/phone-calls/phone-call-service.ts` checks the current choice after replay detection. `packages/adapters/src/phone-calls/phone-call.test-support.ts` seeds a compatible preference through the credential relation.
- `packages/adapters/src/index.ts` and `apps/api/src/phone-calls/phone-call-voice.ts` recheck the loaded connection and pass its model.
