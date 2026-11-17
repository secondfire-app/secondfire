#!/bin/sh
# Koala fork: draws the Mac app icon from the koala mark that is already in the repository
# (assets-koala/logo/segno), with the same black tile as the web icons. Needs ImageMagick.
# The mark's eyes and nose are holes; on the tile they are simply the tile's colour.
#   sh apps/desktop/scripts/koala-mac-icon.sh
set -eu
root=$(cd "$(dirname "$0")/../../.." && pwd)
mark="$root/assets-koala/logo/segno/koala-segno-su-scuro.svg"
out="$root/apps/desktop/assets/koala-icon-macos.png"
tile='#0B0B0B'
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT

/usr/bin/python3 - "$mark" "$work/mark.svg" "$tile" <<'PY'
import re, sys
source, target, tile = sys.argv[1:4]
svg = open(source).read()
holes = re.search(r"<rect[^>]*/>(.*?)</mask>", svg).group(1).replace('fill="#000"', f'fill="{tile}"')
svg = re.sub(r"<defs>.*?</defs>", "", svg).replace('<g mask="url(#fori)">', "<g>")
open(target, "w").write(svg.replace("</g></svg>", "</g>" + holes + "</svg>"))
PY

# Apple's grid: an 824-pixel tile on a 1024-pixel canvas, so the Dock shows it at the usual size.
magick -background none -density 1240 "$work/mark.svg" -resize 723x723 "$work/mark.png"
magick -size 1024x1024 xc:none -fill "$tile" -draw 'roundrectangle 100,100 923,923 185,185' \
  "$work/mark.png" -gravity center -composite "$out"
