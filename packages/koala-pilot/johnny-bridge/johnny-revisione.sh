#!/bin/zsh
# Koala fork, Johnny reviewer (21/11/2026), experimental: run the daily review by hand, now
# (for example after an install, for a trial). The bridge usually does it at 07:00.
#   johnny-revisione.sh [--stampa] [--ore N]
#     --stampa  prints the report here, without delivering it to direction and without confirming it
#     --ore N   covers the last N hours (1 to 72; usually 24)
# Works only with the "Johnny legge le chat per trovare errori" switch on in the space.
# Uses the bridge session and configuration in ~/.koala-manager/johnny/. Does not print secrets.
set -euo pipefail
DIR="${SECONDFIRE_JOHNNY_DIR:-${KOALA_JOHNNY_DIR:-$HOME/.koala-manager/johnny}}"
NODE="${SECONDFIRE_JOHNNY_NODE:-${KOALA_JOHNNY_NODE:-$(command -v node)}}"
SECONDFIRE_JOHNNY_DIR="$DIR" KOALA_JOHNNY_DIR="$DIR" exec "$NODE" "$DIR/revisione.mjs" "$@"
