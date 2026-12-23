#!/bin/zsh
# Koala fork, Johnny (20/11/2026): direction answers a case as Johnny, in the case chat,
# and closes it. The message wakes the chat's agent the way any person's message does (the agent reads,
# answers if needed, and learns); if Johnny's account has no model to start a turn, the
# message stays in the chat without waking the agent.
# In a group (21/11/2026) the reply is silent like the notices: it wakes no agent, which
# reads it in the chat history on its next turn. It wakes the group only if an agent opened
# the case and is waiting for the reply.
#   johnny-rispondi.sh <case id> "<text>"
# Uses the bridge session and configuration in ~/.koala-manager/johnny/. Does not print secrets.
set -euo pipefail
if [[ $# -ne 2 || -z "$1" || -z "$2" ]]; then
  echo "Usage: johnny-rispondi.sh <case id> \"<text>\"" >&2
  exit 2
fi
DIR="${SECONDFIRE_JOHNNY_DIR:-${KOALA_JOHNNY_DIR:-$HOME/.koala-manager/johnny}}"
NODE="${SECONDFIRE_JOHNNY_NODE:-${KOALA_JOHNNY_NODE:-$(command -v node)}}"
"$NODE" - "$DIR" "$1" "$2" <<'JS'
const { readFileSync } = require("node:fs");
const { join } = require("node:path");
const [dir, id, text] = process.argv.slice(2);
const config = JSON.parse(readFileSync(join(dir, "config.json"), "utf8"));
const origin = new URL(config.origin).origin;
const cookie = readFileSync(join(dir, "sessione"), "utf8").trim();
fetch(`${origin}/rpc/secondfireJohnny/answer`, {
  method: "POST",
  headers: {
    origin,
    "content-type": "application/json",
    cookie,
    "x-rakazo-space-id": String(config.spaceId),
  },
  body: JSON.stringify({ json: { id, text } }),
})
  .then(async (response) => {
    const body = await response.json().catch(() => ({}));
    if (!response.ok) {
      console.error(`Could not post the reply: HTTP ${response.status} ${(body.json ?? body).message ?? ""}`);
      process.exit(1);
    }
    const woke = body.json.woke ? "agent woken" : "no agent woken (quiet group reply or no model for Johnny's account)";
    console.log(`Reply posted to the chat (message ${body.json.messageId}, ${woke}). Case ${id} closed.`);
  })
  .catch((error) => {
    console.error(`Could not post the reply: ${error.message}`);
    process.exit(1);
  });
JS
