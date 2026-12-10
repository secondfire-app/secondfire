#!/bin/zsh
# Koala fork, Johnny's status is visible (22/11/2026): direction says in one line what it is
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
  echo "Uso: johnny-stato.sh <id del caso> \"<nota>\"   oppure   johnny-stato.sh <id del caso> --chiudi" >&2
  exit 2
fi
DIR="${KOALA_JOHNNY_DIR:-$HOME/.koala-manager/johnny}"
NODE="${KOALA_JOHNNY_NODE:-$(command -v node)}"
"$NODE" - "$DIR" "$1" "$2" <<'JS'
const { readFileSync } = require("node:fs");
const { join } = require("node:path");
const [dir, id, text] = process.argv.slice(2);
const config = JSON.parse(readFileSync(join(dir, "config.json"), "utf8"));
const origin = new URL(config.origin).origin;
const cookie = readFileSync(join(dir, "sessione"), "utf8").trim();
const settle = text === "--chiudi";
fetch(`${origin}/rpc/koalaJohnny/${settle ? "settle" : "note"}`, {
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
      console.error(`Stato non scritto: HTTP ${response.status} ${(body.json ?? body).message ?? ""}`);
      process.exit(1);
    }
    if (settle) console.log(`Caso ${id} chiuso senza messaggio: l'indicatore sparisce dalla chat.`);
    else console.log(`Nota scritta per il caso ${id}: «${body.json.note}». Nessun messaggio in chat, nessun agente svegliato.`);
  })
  .catch((error) => {
    console.error(`Stato non scritto: ${error.message}`);
    process.exit(1);
  });
JS
