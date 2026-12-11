# Preset: what stays on

The reference configuration is the local preset with isolated networks and a fake model. The files are [apps/koala-pilot/deployment.sh](../../apps/koala-pilot/deployment.sh) and [apps/koala-pilot/docker-compose.pilot.yml](../../apps/koala-pilot/docker-compose.pilot.yml). How to turn a service on, and which data it touches, is in [CUTOVER.md](CUTOVER.md#turning-upstream-features-on).

A local install used Docker Compose, an empty PostgreSQL, and Chromium. External DNS, IPv4 and IPv6 were blocked for the API and the worker. The database and the fake model were reachable. API checks reported analytics, affiliation and messaging off, with no integration and no hosted-agent, billing or mail provider.

## What the product keeps

| Where | Upstream | Koala pilot |
| --- | --- | --- |
| Sign-in and profile | Password, sessions, profile, language, theme, export | Sign-in with a prepared account. The title and the initial theme are Koala. **Appearance** adds the drawing choice. |
| **Organization**, **Spaces**, people | Companies, spaces, roles, invites, isolation, per-space preferences | Kept. Model grants, levels and practices add their own rules. A space invite gives access to the whole space. A practice invite is narrower. |
| **Bots**, chat, groups | Creation, messages, quotes, files, groups and private chats per member | Original paths kept. The model and the levels decide whether a turn can start. Johnny can follow or take messages when the operator configures him. |
| **Routines** | Manual creation, schedules, manual start, history | Text turns use the granted model. External events need the connections in the table below. |
| Files, **Pages**, notes, bot memory | Attachments, pages and artifacts already produced, space visibility. Upstream also adds private memory, notes, chat and routines per member | Attachments and reading kept. Internal members can open base notes from the bot settings. Guest access filters those notes. Generation that uses the computer or a tool needs the configuration below. |
| **Approvals**, **Vault**, **Usage** | Rules, saved access data, usage reports | The settings remain. A tool that would use a credential must be available and authorized. **Levels and approvals** adds the Koala controls. |
| Koala pages | — | **Company models**, **Levels and approvals**, **Projects**, **Practices**, **Teams**, **Appearance**, **Guide**, **News**, **Workshop** when Johnny is on. The Koala **Memory** panel is hidden and its routes are disabled. |

## On or off in the preset

| Upstream feature | Preset state |
| --- | --- |
| Company models | **On** for models configured and granted to the person and the agent. |
| Personal models, live catalogs, OAuth, keys and fallbacks on external providers | **Off by configuration.** The install allows the local provider and turns the live catalog off. The owner can turn off personal subscriptions and keys for the company. |
| Space, bot and member computers | **Off by configuration.** `SANDBOX_PROVIDER=none`. |
| Hosted code agents | **Off by configuration.** No provider and no external connection configured. |
| Messaging and the group-chat judge | **Off by configuration.** `MESSAGING_ENABLED=false` and no transport configured. Internal chats and groups are on. |
| Mail, reset, email notifications, bot email address and mail-triggered routines | **Off by configuration.** No relay or inbound domain. Invite links stay copyable. |
| Marketing email routes | **Off by configuration.** `MARKETING_EMAIL_ROUTES_ENABLED=false`. |
| Apps, connectors, plugins, outbound MCP, web search and routines that watch sources | **Off by configuration.** No connection, and API and worker networks have no egress. Scheduled and manual routines are on. |
| Bot access, public API, inbound MCP, MCP OAuth | **Off by configuration.** `BOT_ACCESS_ENABLED=false`. |
| Upstream external memory | **Off in the preset.** The operator configures and verifies limited egress before connecting the chosen provider. Threads with Reserved attachments are excluded from automatic keep and recall. Test Koala **Memory** search, writing and Arkbrain when those features are enabled. |
| Provider speech and transcription, voice summary, phone calls | **Off in the preset.** No voice or telephony provider and no summary threshold. On the phone, device reading and dictation are the default. The preset turns the browser microphone and the handset on with `PHONE_CALLS_ENABLED=true`. Without a ready voice the handset opens **Voice** and **Read aloud** uses a browser voice in the app language. In threads with Reserved attachments, or an unknown level, the composer and bot-call microphone uses only device recognition on web, desktop and mobile. If the language is not supported, it does not record. In those threads browser reading uses only local voices. A build without the pilot follows the original paths. A Koala build pointed at a server without the pilot treats every thread level as unknown. With the pilot, the server checks the thread for speech, summary, transcription, inbound voice notes and opening the voice in a phone call. It refuses threads with Reserved attachments and uses its own preview sentence. With the pilot on it also refuses voice requests from Exact and Apple Watch that arrive without a thread, even when the thread has no Reserved attachments. Exact is alpha and its system dictation follows the original recognizer. |
| Meetings, remote calendar, questions about the minutes, images, video and avatars from a model | **Off by configuration.** No meeting transport or media model configured. With the pilot on, questions about shared minutes that became Reserved are blocked before the model. Appearance drawings are on. |
| Payments, credit, reconciliation, affiliation and analytics | **Off by configuration.** Services and credentials absent. |
| SSO, SCIM, passkeys on native clients and push | **Off by configuration.** A trial password and no external service. iOS package requirements are in [PHONES.md](PHONES.md). |
| Desktop stack **This computer**, ingress, continuous backup and updates | **Off by configuration.** The demo package uses the connected server. The local stack needs a configured bundle and images. |
| Server updates from **/admin** and the updater sidecar | **Off by configuration.** The updater installs upstream images, so the preset passes an empty `RAKAZO_UPDATER_URL` and `RAKAZO_UPDATER_TOKEN` and never enables the `updater` Compose profile. Koala updates follow [CUTOVER.md](CUTOVER.md). |
| Bots shared as templates | **On.** A server admin reviews each request before the template is listed. Guests cannot send a bot. A shared template carries the name, description, instructions, recurring routines and the owner's own skills, never memory, chats, files, keys or models. Creating a bot from a template that adds skills follows the guest rule for skills. |
| **Labs**, **Tasks**, **Short messages**, **Connect apps** | **On** for navigation, shared tasks, the preference and the integrations catalog. Connections need the configuration above. |

Koala rules for levels, grants and access also apply to the original paths. Phone trial packages have the signing and distribution limits in [PHONES.md](PHONES.md).
