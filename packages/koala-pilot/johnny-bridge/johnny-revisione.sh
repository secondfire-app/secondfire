#!/bin/zsh
# Koala fork, Johnny revisore (21/11/2026), sperimentale: la revisione del giorno a mano, subito
# (per esempio dopo un'installazione, per la prova). Di solito la fa il ponte alle 07:00.
#   johnny-revisione.sh [--stampa] [--ore N]
#     --stampa  stampa il rapporto qui, senza consegnarlo alla regia e senza confermarlo
#     --ore N   copre le ultime N ore (da 1 a 72; di solito 24)
# Funziona solo con l'interruttore «Johnny legge le chat per trovare errori» acceso nello spazio.
# Usa la sessione e la configurazione del ponte in ~/.koala-manager/johnny/. Non stampa segreti.
set -euo pipefail
DIR="${KOALA_JOHNNY_DIR:-$HOME/.koala-manager/johnny}"
NODE="${KOALA_JOHNNY_NODE:-$(command -v node)}"
KOALA_JOHNNY_DIR="$DIR" exec "$NODE" "$DIR/revisione.mjs" "$@"
