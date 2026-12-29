#!/bin/bash
# con-portachiavi.sh <keychain> <command…>: codesign finds an identity only in the search list,
# so the keychain joins the list while the command runs, then the list goes back as it was.
set -euo pipefail
kc=$1; shift
[ -f "$kc" ] || { echo "FERMO: manca $kc" >&2; exit 1; }
prima=()
while IFS= read -r l; do l=${l#*\"}; l=${l%\"*}; [ -z "$l" ] || prima+=("$l"); done < <(security list-keychains -d user)
[ ${#prima[@]} -gt 0 ] || { echo "FERMO: elenco dei portachiavi vuoto" >&2; exit 1; }
rimetti() { security list-keychains -d user -s "${prima[@]}"; }
trap rimetti EXIT
trap 'exit 130' INT TERM HUP
security list-keychains -d user -s "${prima[@]}" "$kc"
"$@"
