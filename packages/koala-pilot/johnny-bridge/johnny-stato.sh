#!/bin/zsh
# Koala fork, lo stato di Johnny si vede (22/11/2026): la regia dice in una riga che cosa sta
# facendo con un caso. Chi legge la chat del caso vede «Johnny: <nota>» al posto di «Johnny sta
# lavorando…», nel posto dell'indicatore degli agenti. La nota non scrive un messaggio in chat e non
# sveglia nessun agente; segna anche l'ultima attività del caso (dopo 15 minuti senza nota né
# risposta la chat dice «Johnny non ha ancora risposto»).
#   johnny-stato.sh <id del caso> "<nota>"     testo semplice, al massimo 80 caratteri
#   johnny-stato.sh <id del caso> --chiudi     niente da rispondere: il caso si chiude senza messaggio
# La nota si ripulisce sul server come gli altri testi di Johnny (una riga sola, niente caratteri
# di controllo) e oltre gli 80 caratteri si tronca.
# Usa la sessione e la configurazione del ponte in ~/.koala-manager/johnny/. Non stampa segreti.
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
