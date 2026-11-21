#!/bin/zsh
# Koala fork, Johnny (20/11/2026): la regia risponde a un caso come Johnny, nella chat del caso,
# e lo chiude. Il messaggio sveglia l'agente della chat come quello di ogni persona (l'agente legge,
# risponde se serve e impara); se l'account di Johnny non ha un modello per avviare un turno, il
# messaggio resta in chat senza svegliarlo.
# In un gruppo (21/11/2026) la risposta è silenziosa come gli avvisi: non sveglia nessun agente, che
# la legge nella storia della chat al suo prossimo turno. Sveglia il gruppo solo se il caso l'ha
# aperto un agente, che aspetta la risposta.
#   johnny-rispondi.sh <id del caso> "<testo>"
# Usa la sessione e la configurazione del ponte in ~/.koala-manager/johnny/. Non stampa segreti.
set -euo pipefail
if [[ $# -ne 2 || -z "$1" || -z "$2" ]]; then
  echo "Uso: johnny-rispondi.sh <id del caso> \"<testo>\"" >&2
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
fetch(`${origin}/rpc/koalaJohnny/answer`, {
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
      console.error(`Risposta non scritta: HTTP ${response.status} ${(body.json ?? body).message ?? ""}`);
      process.exit(1);
    }
    const woke = body.json.woke ? "agente svegliato" : "nessun agente svegliato (risposta silenziosa in un gruppo, oppure nessun modello per l'account di Johnny)";
    console.log(`Risposta scritta nella chat (messaggio ${body.json.messageId}, ${woke}); caso ${id} chiuso.`);
  })
  .catch((error) => {
    console.error(`Risposta non scritta: ${error.message}`);
    process.exit(1);
  });
JS
