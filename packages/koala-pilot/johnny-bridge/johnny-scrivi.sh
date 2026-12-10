#!/bin/zsh
# Direction writes as Johnny in a followed chat, without opening a case.
# In a direct chat the message starts a turn if the agent's owner has a granted model.
#   johnny-scrivi.sh [--quiet] <chat id> "<text>"
# <chat id>: the id of the followed group or the followed chat.
# --quiet leaves the message in the chat without starting a turn.
# Uses the bridge session and configuration in ~/.koala-manager/johnny/. Does not print secrets.
set -euo pipefail
QUIET=false
if [[ "${1:-}" == "--quiet" ]]; then QUIET=true; shift; fi
if [[ $# -ne 2 || -z "$1" || -z "$2" ]]; then
  echo "Uso: johnny-scrivi.sh [--quiet] <id della chat> \"<testo>\"" >&2
  exit 2
fi
DIR="${KOALA_JOHNNY_DIR:-$HOME/.koala-manager/johnny}"
NODE="${KOALA_JOHNNY_NODE:-$(command -v node)}"
"$NODE" - "$DIR" "$1" "$2" "$QUIET" <<'JS'
const { readFileSync } = require("node:fs");
const { join } = require("node:path");
const [dir, chatId, text, quietArg] = process.argv.slice(2);
const quiet = quietArg === "true";
const config = JSON.parse(readFileSync(join(dir, "config.json"), "utf8"));
const origin = new URL(config.origin).origin;
const cookie = readFileSync(join(dir, "sessione"), "utf8").trim();
fetch(`${origin}/rpc/koalaJohnny/write`, {
  method: "POST",
  headers: {
    origin,
    "content-type": "application/json",
    cookie,
    "x-rakazo-space-id": String(config.spaceId),
  },
  body: JSON.stringify({ json: quiet ? { chatId, text, quiet: true } : { chatId, text } }),
})
  .then(async (response) => {
    const body = await response.json().catch(() => ({}));
    if (!response.ok) {
      console.error(`Messaggio non scritto: HTTP ${response.status} ${(body.json ?? body).message ?? ""}`);
      process.exit(1);
    }
    if (quiet && body.json.woke) {
      console.error("Attenzione: il server non conosce ancora --quiet e ha svegliato gli agenti.");
      process.exit(1);
    }
    const outcome = body.json.woke ? "agente svegliato" : "nessun turno avviato";
    console.log(`Messaggio scritto nella chat (messaggio ${body.json.messageId}, ${outcome}).`);
  })
  .catch((error) => {
    console.error(`Messaggio non scritto: ${error.message}`);
    process.exit(1);
  });
JS
