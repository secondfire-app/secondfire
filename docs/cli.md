# CLI

<!-- SECONDFIRE: brand -->
The Secondfire CLI lets you chat with bots and delegate tasks from your terminal.

## Install

Install
[`@rakazo/cli` from npm](https://www.npmjs.com/package/@rakazo/cli) with Node.js 24.24.0 or newer in the 24.x line, or Node.js 26.15.1 or newer.

```sh
npm install --global @rakazo/cli
```

## Sign in

<!-- SECONDFIRE: brand -->
[Create an API key](./bot-api.md#api-keys), then enter it when prompted. The CLI saves
your URL and key. Replace `https://secondfire.app` with the address you open Secondfire at.

```sh
rakazo login --url https://secondfire.app
rakazo bots
```

## Chat and run tasks

Replace `Research` with a bot name or ID from `rakazo bots`.

```sh
rakazo chat Research "What changed on our pricing page this week?"
rakazo task create Research "Watch for new model releases and report daily" --wait
rakazo task wait TASK_ID
rakazo task send TASK_ID "Yes, post it"
```

Replace `TASK_ID` with the ID returned by `rakazo task create`.

`RAKAZO_URL` and `RAKAZO_API_KEY` override the saved login. Add `--json` for machine-readable
output.

## Build from source

From a checkout of the repository, run:

```sh
pnpm install
pnpm --filter @rakazo/cli build
alias rakazo="node $PWD/apps/cli/dist/rakazo.js"
```
