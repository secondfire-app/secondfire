#!/bin/sh
# Runs only in the bot computer image, before the final package security check.
set -eu
cd "$(dirname "$0")"
case "$1" in
  amd64) target=linux-x64 ;;
  arm64) target=linux-arm64 ;;
  *) echo "Unsupported computer architecture" >&2; exit 1 ;;
esac
apt-get update
apt-get install -y --no-install-recommends at-spi2-core gir1.2-atspi-2.0 python3-gi python3-xlib xinput
rm -rf /var/lib/apt/lists/*
destination=/opt/secondfire-freefall
python3 -I -B stage.py "$destination" "$target"
cp bridge.py continuous.py pilot_work.py input_guard.py page_host.py pilot_client.py pilot_draft.py pilot_end.py pilot_gate.py pilot_guard.py pilot_hand.py pilot_hold.py pilot_kept.py pilot_lines.py pilot_opened.py pilot_own.py pilot_page.py pilot_passage.py pilot_send.py pilot.js pilot_draft.js screen.js navigation.js login.js target.js "$destination/"
chmod -R a+rX "$destination"
# The desktop installer names the helper before this step and links its former name to it. Pin
# the one root-owned executable during the build so the supervisor needs no image-specific alias.
set -- $(find /usr/local/bin -maxdepth 1 -name '*-page-browser' ! -type l)
if [ "$#" -ne 1 ] || [ ! -f "$1" ] || [ ! -x "$1" ] || [ "$(stat -c %u "$1")" != 0 ]; then
  echo "Expected one installed browser helper" >&2
  exit 1
fi
ln -s "$1" "$destination/page-browser"
cd "$destination"
python3 -I -S -B -c 'import sys; sys.path.insert(0,"."); import bridge, continuous, freefall.server; bridge.check_version()'
