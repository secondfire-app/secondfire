#!/bin/zsh
# Secondfire, Johnny's status is visible (22/11/2026): direction says in one line what it is
# doing with a case. The case chat shows "Johnny: <note>" instead of "Johnny sta
# lavorando…", in the agent-indicator slot. The note does not write a chat message and does not
# wake any agent; it also marks the case's last activity (after 15 minutes with no note and no
# reply the chat says "Johnny non ha ancora risposto").
#   johnny-stato.sh <case id> "<note>"     plain text, at most 80 characters
#   johnny-stato.sh <case id> --chiudi     nothing to answer: the case closes with no message
# The server cleans the note like Johnny's other text (one line, no control characters)
# and truncates it past 80 characters.
# Uses the bridge session and configuration in ~/.koala-manager/johnny/. Does not print secrets.
set -euo pipefail
if [[ $# -ne 2 || -z "$1" || -z "$2" ]]; then
  echo "Usage: johnny-stato.sh <case id> \"<note>\"   or   johnny-stato.sh <case id> --chiudi" >&2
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
const settle = text === "--chiudi";
fetch(`${origin}/rpc/secondfireJohnny/${settle ? "settle" : "note"}`, {
  method: "POST",
  headers: {
    origin,
    "content-type": "application/json",
    cookie,
    "x-rakazo-space-id": String(config.spaceId),
  },
  body: JSON.stringify({ json: settle ? { id } : { id, note: text } }),
  signal: AbortSignal.timeout(20_000),
})
  .then(async (response) => {
    const body = await response.json().catch(() => ({}));
    if (!response.ok) {
      console.error(`Could not update the status: HTTP ${response.status} ${(body.json ?? body).message ?? ""}`);
      process.exit(1);
    }
    if (settle) console.log(`Case ${id} closed without a message. The indicator disappears from the chat.`);
    else console.log(`Note posted for case ${id}: «${body.json.note}». No chat message posted or agent woken.`);
  })
  .catch((error) => {
    console.error(`Could not update the status: ${error.message}`);
    process.exit(1);
  });
JS
