# Cutover to Koala Team

## Before you install

1. Wait for the owner to approve the host and the trial window. The Server bot installs the candidate with invented data and with its own Compose project, database, volumes, address and credentials. Use the acceptance list in the map for the features that must keep working.
2. Choose the Koala commit and record it with the image digests, the Docker Compose version, the PostgreSQL major version and the free disk space. Start from a clean checkout. You need Docker Engine with the bridge mode `isolated`, BuildKit, Compose with support for `!reset` and `!override`, Node, PostgreSQL 18 in the container, and Caddy for HTTPS. Check free space on the Docker filesystem and on the backup filesystem. The Mac trial needed at least 15 GB free before each build.
3. Inventory the Koala install that is in service today, separately. Record the Compose project, images, volumes, database, file store, encryption keys, address, proxy, DNS, scheduled jobs, webhooks and integrations. Save a verified backup. The path below creates a new database. Data from the old Koala needs a decision to keep it, a dedicated transfer, and a trial of that same transfer on invented data.

## Install

1. Prepare an environment file for this install, mode `0600`, outside the public checkout. Start from the [preset](../../apps/koala-pilot/deployment.sh). Set the image name the owner controls, a tag equal to the commit, the domain, `WEB_ORIGIN`, `BETTER_AUTH_URL`, session and proxy secrets, encryption keys, and distinct PostgreSQL passwords for migrations and for the application login. Leave sign-up closed and integrations off. Use a trial model that only the process loopback can reach. Set `RAKAZO_MODEL_PROVIDER_ALLOWLIST=local`, `RAKAZO_LOCAL_MODELS` and `RAKAZO_LOCAL_MODELS_URL=http://127.0.0.1:<port>/v1`. A process must listen in the network namespace of each container that runs turns, the API and the worker. For a real provider, install and check the Gateway and its local link before you enable the model. Keep hosted agents, messaging, computers, telemetry, payments and mail off until the owner decides.
2. From the root of the commit, build the Koala image locally. The generator uses the Rakazo production stages, adds the Koala manifests, includes the Koala migrations and loads the preset during the web build.

   ```sh
   set -o pipefail
   df -h .
   revision=$(git rev-parse HEAD)
   node apps/koala-pilot/server-dockerfile.mjs |
     docker buildx build --load --file - --build-arg "GIT_SHA=$revision" \
       --tag "koala/app:$revision" .
   ```

3. Set `RAKAZO_IMAGE=koala/app` and `RAKAZO_IMAGE_TAG` to the commit in the environment file. Pull the pinned public base images from Compose, then start only PostgreSQL, migrations, the API, the worker, web and Caddy. Before start, run `config --images` and check that every Koala service points at the local tag. Optional profiles for automatic updates, ingress and continuous backup need their own choices.

   ```sh
   koala() {
     docker compose --project-name koala-team --env-file "$KOALA_ENV_FILE" \
       -f infra/compose/docker-compose.prod.yml \
       -f apps/koala-pilot/docker-compose.pilot.yml "$@"
   }
   koala config --images
   koala pull postgres caddy
   koala up -d --no-build --pull never --wait postgres migrate api worker web caddy
   koala logs migrate
   ```

4. Check that the application login is a member of `rakazo_app`, with `rolsuper=false` and `rolbypassrls=false`. Create the first owner with the install command. Pass the address and password through one-time environment variables, then remove them. Use the production image path and the application role.

   ```sh
   koala run --rm --no-deps -e OWNER_EMAIL -e OWNER_PASSWORD api \
     node dist/cli/bootstrap-owner.js
   ```

5. Open the web app on the dedicated domain. Create a trial company and check closed access without an invite, roles, a practice shared with an outsider, isolation of Reserved documents, memory in the right space, and a model granted to the person and to the agent. Check `/internal/health` from the API, egress and DNS of the API and the worker, and the destinations the Gateway allows. Check the HTTPS proxy with the chosen domain. Repeat on a signed desktop build and on the phones before you open the service. The walkthrough is [PRODUCT-CHECK.md](PRODUCT-CHECK.md). A disposable database for the product suites is [LOCAL-DATABASE.md](LOCAL-DATABASE.md).

## Close egress on an install that already exists

1. The Server bot checks the Docker and Compose versions and keeps the current checkout, tag and configuration for a return. The [Koala preset](../../apps/koala-pilot/docker-compose.pilot.yml) needs Compose with `!override` and Docker Engine with bridge mode `isolated`. Check that support on a separate project with invented data. [Docker bridge modes](https://docs.docker.com/engine/network/port-publishing/#gateway-modes)
2. On the candidate checkout, run `koala config --quiet` and `koala config --images`, and inspect the networks in the output of `koala config`. Do not store that output: it contains credentials. The API and the worker must have only internal networks and no published ports. PostgreSQL stays on `data`, web on `app`, and Caddy on `app` and `edge`. The networks `app`, `control` and `data` must be `internal: true`, with IPv4 mode `isolated` and IPv6 disabled. Leave extra profiles, egress proxies and integrations disabled.
3. In the agreed window, close ingress and wait for running jobs to finish. Using the current version's project name and file, run `koala down` **without `--volumes`**. That removes the containers and the previous bridges. The bridges must be recreated to change their mode. Keep the PostgreSQL, application and Caddy volumes, and check that the candidate project refers to the same dedicated volumes.
4. Use the candidate checkout and image and start `koala up -d --no-build --pull never --wait postgres migrate api worker web caddy`. Start the trial model on `127.0.0.1` in the network namespace of each API and worker. Run the check from every replica. The check verifies that PostgreSQL and the model answer over TCP, that internal DNS resolves PostgreSQL, and that public DNS and direct IPv4 and IPv6 connections are blocked.

   ```sh
   for service in api worker; do
     for container in $(koala ps -q "$service"); do
       docker exec -i "$container" node --input-type=module - < apps/koala-pilot/check-egress.mjs || exit 1
     done
   done
   ```

5. Through Caddy, check HTTPS, the first sign-in page in a private session, and the reduced scenario with invented data. Try a call to the local model and the block of a Reserved document. If the trial fails, keep ingress closed, run `koala down` with the candidate configuration, and recreate the networks and containers with the previous configuration and the existing volumes. If the candidate migrated the database, also follow the return procedure below.

Today the model stays on the container loopback. When the Gateway is enabled, keep the API and the worker on the internal bridges and connect their local endpoint only to the Gateway through a dedicated relay. The Gateway is the only process on the model path with external egress. Limit its network destinations to the approved HTTPS origins, including the resolvers and ports it needs. Check authentication, allowed destinations and refusal of every other destination before you enable it. Caddy keeps a separate egress path for its TLS work.

## Turning upstream features on

The preset starts with the API and worker networks isolated. Before enabling each external service, the operator configures an egress path limited to its approved destinations. Verify that the required destinations are reachable and other destinations stay blocked, then enable the service. Apply the settings to that one install, and pass each process only the settings it uses. A network change requires recreating the bridges. Credentials stay outside the checkout. [Rakazo configuration](../self-host-configuration.md)

What the preset leaves on or off is in [PRESET.md](PRESET.md).

| Feature | Setting and connection | Data and cost to weigh |
| --- | --- | --- |
| Personal models, catalogs, OAuth, keys and fallbacks | Add the chosen providers to `RAKAZO_MODEL_PROVIDER_ALLOWLIST`. For the live catalog, remove `RAKAZO_LIVE_MODEL_CATALOG=off`. Connect the account or the key from **Modelli** and choose fallbacks in settings. The owner governs use in **Modelli aziendali**, which is on by default. | Credentials, allowed requests and attachments. Subscriptions and usage. |
| Install model and company models | For the install model use `PI_DEFAULT_PROVIDER`, `PI_DEFAULT_MODEL` and the expected credential. For Koala grants, configure the local Gateway with `KOALA_GATEWAY_MODELS`, `RAKAZO_LOCAL_MODELS_URL` and `RAKAZO_LOCAL_MODELS_API_KEY`. | Allowed requests, tokens and runtime. |
| Space, bot and member computers | Choose `SANDBOX_PROVIDER` and provide the provider images, resources and access. For private chat, turn the computer on in the bot settings. | Computer files and sessions, compute hours and storage. |
| Hosted code agents | Set `CLOUD_AGENT_PROVIDER` and its access, or authorize the agent MCP connection in integrations. | Instructions, authorized repositories and runtime. |
| Messaging and the group judge | Set `MESSAGING_ENABLED=true`, configure the transport of the chosen app and connect it to the bot as the Rakazo instructions say. `TEAM_CHAT_JUDGE_PROVIDER` and `TEAM_CHAT_JUDGE_MODEL` are optional when you want a different judge. Leave `MESSAGING_OPEN_SIGNUP=false` so invites stay required. | Messages, identifiers, transport cost and judge cost. |
| Mail, reset, notifications and bot mail | Set `EMAIL_PROVIDER` with credentials or `SMTP_URL`. For bots, configure `BOT_EMAIL_SMTP_URL` and `INBOUND_EMAIL_DOMAIN` with the inbound secret. Marketing routes turn on with `MARKETING_EMAIL_ROUTES_ENABLED=true`. | Senders, recipients, content, delivery and relay cost. |
| Bot access from programs, inbound MCP and MCP OAuth | Set `BOT_ACCESS_ENABLED=true`. Use HTTPS with `WEB_ORIGIN` and `BETTER_AUTH_URL` origins that work with OAuth. Generate generic keys from settings. | Bot data that the granted authorizations can reach. |
| Apps, connectors, plugins, outbound MCP | Use **Connetti app** and register the chosen connection. For local MCP, `MCP_STDIO_ENABLED=true` with `MCP_STDIO_ALLOWED_COMMANDS` limits the allowed commands. Outbound service OAuth is configured on the connection or with `MCP_OAUTH_DEFAULT_CLIENTS`. | Credentials, allowed arguments and results, API licenses. |
| Public MCP directory search (`find_tool`) | Set `INTEGRATIONS_CATALOG_URL` to the directory base URL (for example `https://integrations.sh` or a hosted mirror) after enabling limited egress to that host. Leaving it empty or setting `off` keeps automatic directory search disabled in the pilot. Reserved turns always skip it. | Search query text written by the agent when no local tool or catalog app matches. |
| Web search and routines that watch sources | Decide on web egress. With `WEB_PROVIDER` empty, HTTP search without a key is used, and the preset still has no Internet access. To choose another vendor, set `WEB_PROVIDER` and, if needed, `WEB_SEARCH_API_KEY`. Configure **Routine** with the chosen trigger and source. | Queries, URLs, run frequency and vendor cost. |
| Upstream external memory | Add the provider and credentials in the space settings after the operator verifies limited egress to that service. The Koala **Memory** panel and its routes remain disabled. Test its search, writing and Arkbrain when those features are enabled. | Extracts, queries, metadata and index storage. |
| Voice, transcription, phone calls | Connect the vendor from **Voce** or configure `DEPLOYMENT_VOICE`. For the summary, choose a model and set `VOICE_SUMMARY_MIN_CHARS` with a runtime other than `scripted`. The preset enables the web microphone and the handset with `PHONE_CALLS_ENABLED=true`. On web and desktop, without a ready voice, the handset opens **Voce** and the browser can read replies manually in the app language. In Reserved threads, or threads of unknown level, composer and bot-call dictation and browser reading use only the device. Dictation checks the level again each time the microphone opens. Phone calls also need `TELEPHONY_PROVIDER` and its credentials. The pilot refuses threads with Reserved attachments before synthesis, summary, transcription (including inbound voice notes) and opening the voice session of a phone call. With the pilot on, the preview uses a server sample in Italian or English. With the pilot off, the sample stays the one the client translated. See [step 14.5](PRODUCT-CHECK.md#14--labs-integrations-and-personal-subscriptions) for the trial. | Voice, text, numbers, fees and minutes. |
| Meetings, calendar and questions about the minutes | Set `MEETING_PROVIDER` with its credentials. Choose the calendar (`MEETING_CALENDAR_CLIENT_ID` and secrets) and an allowed model for questions. The pilot blocks model questions on shared minutes classified Reserved. | Participants, audio, minutes, calendar access and minutes of use. |
| Images, video and avatars from a model | Set `MEDIA_GENERATION_PROVIDER` and its credentials, or authorize a personal connection with media capability and choose it in **Modelli**. | Allowed prompts and files, credits and cost per generation. |
| Payments, credit, reconciliation and affiliation | Configure Stripe (`STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET`), enable credit purchase in the install settings and configure the expected offers and credentials. `DUB_API_KEY` configures affiliation. | Amounts, billing identifiers, provider fees. |
| Analytics and telemetry | Choose `ANALYTICS_PROVIDER` and configure the allowed collector. Configure Sentry or OTLP separately. | Events, collection cost and retention. |
| SSO, SCIM, passkeys, push | Configure identity with `OIDC_CLIENT_ID` and the related settings, the directory in admin settings, and the signed clients for passkeys and notifications. | Identities, groups, push tokens and device management. |
| Desktop stack, ingress, backup, updates | Provide images and templates in `KOALA_DESKTOP_STACK_DIR` for the local Docker stack. Use the origin and feed of your own distribution. For the native stack provide `RAKAZO_SERVER_BUNDLE` and `RAKAZO_COMPUTER_IMAGE`. For Electron updates set `KOALA_DESKTOP_UPDATE_URL`. On the phone you can set the distribution link `EXPO_PUBLIC_KOALA_UPDATE_URL` and the support link `EXPO_PUBLIC_KOALA_SUPPORT_URL`. Turn on the upstream Compose profiles for ingress, backup and updates when you need them. Phone packages are in [PHONES.md](PHONES.md). | Host resources, copy transfer and distribution cost. |

## Known limits

- Auxiliary jobs for voice summaries, meeting audio and questions, and page reviews use the upstream resolver `resolveRunModel`. A Koala company grant by itself does not configure the model for these jobs. Allowed personal connections and the configured install model still apply. Without a suitable model, voice reading uses the whole reply. To carry grants into these paths, check connection precedence, space constraints and charging, including reviews that have no agent.
- Exact and the Apple Watch extension are outside this cutover. The pilot refuses voice requests from clients that do not send the thread. Operating-system voice and dictation stay available where they are supported.
- Classification is checked before opening or reconnecting the voice of a phone call. If an attachment becomes Reserved during the call, the connection that is already open continues and can still send a sentence typed by hand on the call card.

## Update and return

1. While the service is still running, build and record the next tag. Keep the current tag and a copy of the configuration. Before you migrate, close traffic and stop the API and the worker after in-flight jobs finish.
2. Dump with the migration role. Keep PostgreSQL passwords and roles, encryption keys, application volume data and any object store together with the dump reference. Restore into an empty, separate database. Check access, the migration count, contents and attachments. Keep the current database intact until the trial ends.

   ```sh
   koala exec -T postgres pg_dump -U "$MIGRATION_USER" -d "$SOURCE_DB" -Fc > "$BACKUP_FILE"
   koala exec -T postgres createdb -U "$MIGRATION_USER" -T template0 "$RESTORE_DB"
   koala exec -T postgres pg_restore -U "$MIGRATION_USER" -d "$RESTORE_DB" --exit-on-error < "$BACKUP_FILE"
   ```

3. Set `POSTGRES_DB` to the restored database and `RAKAZO_IMAGE_TAG` to the new tag. With PostgreSQL already running, apply migrations on the copy and start the candidate services. Repeat the acceptance scenario. Record timings, schema and digests. Open access only when the result is good.

   ```sh
   koala up --no-deps --no-build --pull never --exit-code-from migrate migrate
   koala up -d --no-deps --no-build --pull never --wait api worker web caddy
   ```

4. If the update fails, close writes, stop the candidate and return the tag, database, application data and keys to the previous verified pair. If needed, restore into an empty database from the same backup. If people have already written in the new environment, save that new state first and let the owner decide how to recover those writes. To return to today's Koala, turn its deployment back on and point the proxy or DNS at its address. Check access and reading again before you reopen.

## After the cutover

After acceptance, turn off the API, web, worker and scheduled jobs of today's Koala. Disable its webhooks, forwards, renewals and credentials that belong only to the old install. Move or remove the old ingress from the proxy, and retire the previous client packages when users have the replacement. Keep the database, files, backups, configuration, keys and images for the return window the owner sets. When that window ends, and only with the owner's authorization, remove only the inventoried resources of the old project.

## Owner decisions

- Final domain, DNS access, TLS and the window for sending traffic back.
- Apple team, Developer ID certificate, signing, notarization and a Gatekeeper check on a clean Mac.
- Real vendors, accounts, costs and allowed data types. A separate authorization for each connection, and a Gateway trial if one is wanted.
- A trial on the owner's iPhone and Android for access, roles, practices, Memory and Appearance.
- Cutover day, whether to keep today's Koala data, any transfer that is required, and how long the return window lasts.

## Arkbrain server settings

Keep the Arkbrain defaults for event purge.

- `MEMORY_EVENT_PURGE_BATCH_SIZE` defaults to 4,000 events and accepts 1–50,000.
- `MEMORY_EVENT_PURGE_BUDGET_MS` defaults to 2,500 ms and accepts 100–8,000.

The budget limits when Arkbrain starts another batch in the same request. Koala repeats the request while the response reports events remaining.
