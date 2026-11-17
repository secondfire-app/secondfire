#!/bin/sh
# Koala fork: the .dmg window's background, a plain light tint with the arrow from the app to
# Applications and nothing else. Needs ImageMagick. The icons sit at x=170 and x=490, y=175.
#   sh apps/desktop/scripts/koala-dmg-background.sh
set -eu
assets=$(cd "$(dirname "$0")/../assets" && pwd)
magick -size 1320x800 xc:'#F4F4F4' -stroke '#8A8A8A' -strokewidth 5 -fill none \
  -draw 'stroke-linecap round stroke-linejoin round path "M 592,350 L 724,350 M 690,318 L 726,350 L 690,382"' \
  "$assets/koala-dmg-background@2x.png"
magick "$assets/koala-dmg-background@2x.png" -resize 660x400 "$assets/koala-dmg-background.png"
