#!/bin/sh
# Koala fork: the Mac app icon is drawn with the logo, the web icons and the phone icons by
# scripts/koala-icons.mts, from the one koala drawing in packages/core/src/koala-forms.ts
# (Apple's grid: an 824-pixel tile with 185-pixel corners on a transparent 1024-pixel canvas).
#   sh apps/desktop/scripts/koala-mac-icon.sh
set -eu
root=$(cd "$(dirname "$0")/../../.." && pwd)
cd "$root"
exec pnpm exec tsx scripts/koala-icons.mts "$@"
