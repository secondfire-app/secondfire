#!/bin/zsh
# Koala fork, Johnny (20/11/2026): la regia scrive come Johnny in una chat, senza un caso aperto
# (per esempio per presentare Johnny). Il messaggio sveglia l'agente della chat come quello di ogni
# persona; se l'account di Johnny non ha un modello per avviare un turno, resta in chat senza
# svegliarlo.
#   johnny-scrivi.sh <id della chat> "<testo>"
# <id della chat>: l'id dell'agente (la sua chat principale), di un gruppo o di una chat.
# Usa la sessione e la configurazione del ponte in ~/.koala-manager/johnny/. Non stampa segreti.
set -euo pipefail
if [[ $# -ne 2 || -z "$1" || -z "$2" ]]; then
  echo "Uso: johnny-scrivi.sh <id della chat> \"<testo>\"" >&2
  exit 2
fi
DIR="${KOALA_JOHNNY_DIR:-$HOME/.koala-manager/johnny}"
NODE="${KOALA_JOHNNY_NODE:-$(command -v node)}"
"$NODE" - "$DIR" "$1" "$2" <<'JS'
const { readFileSync } = require("node:fs");
const { join } = require("node:path");
const [dir, chatId, text] = process.argv.slice(2);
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
  body: JSON.stringify({ json: { chatId, text } }),
})
  .then(async (response) => {
    const body = await response.json().catch(() => ({}));
    if (!response.ok) {
      console.error(`Messaggio non scritto: HTTP ${response.status} ${(body.json ?? body).message ?? ""}`);
      process.exit(1);
    }
    const woke = body.json.woke ? "agente svegliato" : "agente non svegliato (nessun modello per l'account di Johnny)";
    console.log(`Messaggio scritto nella chat (messaggio ${body.json.messageId}, ${woke}).`);
  })
  .catch((error) => {
    console.error(`Messaggio non scritto: ${error.message}`);
    process.exit(1);
  });
JS
