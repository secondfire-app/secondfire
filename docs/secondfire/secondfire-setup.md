# Set up Secondfire

If the user already has a Secondfire workspace, open their installation and help them sign in. Use https://secondfire.app when that is their installation. Ask for the organization’s address if it runs its own server. Never ask for a password, token or API key in chat.

## Local installation

Use a Secondfire checkout supplied by the operator. Check for `apps/koala-pilot/deployment.sh` and `docs/secondfire/MAP.md` before proceeding. The upstream packages and installer alone do not include the Secondfire preset.

Read the repository instructions, `docs/secondfire/PRESET.md` and `docs/secondfire/CUTOVER.md`. Confirm the target and data location with the operator. Keep secrets outside the checkout and preserve existing settings. Use a separate database and file store for a trial. Follow `docs/secondfire/LOCAL-DATABASE.md` for local tests and `docs/secondfire/PHONES.md` for client builds.

Verify the result with `docs/secondfire/PRODUCT-CHECK.md`. Report the address, enabled capabilities and any checks still pending. Do not send a real message or call a paid model to verify a trial.

## Connect another agent

When Bot Access is enabled, use the installation’s `/api/mcp` endpoint or `/api/v1` for tasks. See the [API, MCP and CLI guide](https://secondfire.app/docs/bot-api.md). A program key restricted to one bot is separate from a personal API key.
