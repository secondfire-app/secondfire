# Kept in step with packages/core/src/node/secondfire-desktop-root.ts by its test.
# compat-shim(after v0.40.0): older images and servers use the former name and create that folder
# with `mkdir -p` at any moment. So the former name is the real folder and the current one is always
# a link to it: no order of start can split them. Nothing found here is ever removed or replaced.
desktop_root=/tmp/secondfire-desktop
desktop_former="${desktop_root%/*}/koala-desktop"
desktop_refuse() {
  echo "$1 is not this computer's own desktop folder. Its files were left as found. Recreate the computer: a restart keeps this folder" >&2
  exit 1
}
mkdir -m 700 "$desktop_former" 2>/dev/null || [ -d "$desktop_former" ] || desktop_refuse "$desktop_former"
[ -n "$(find "$desktop_former" -prune -type d -user "$(id -u)")" ] || desktop_refuse "$desktop_former"
# os.symlink never follows or enters what is already there, unlike ln.
[ -L "$desktop_root" ] || python3 -I -c 'import os, sys
try: os.symlink(sys.argv[1], sys.argv[2])
except FileExistsError: pass' "$desktop_former" "$desktop_root" || desktop_refuse "$desktop_root"
[ -n "$(find "$desktop_root" -prune -type l -user "$(id -u)")" ] || desktop_refuse "$desktop_root"
[ "$(readlink "$desktop_root")" = "$desktop_former" ] || desktop_refuse "$desktop_root"
chmod 700 "$desktop_former" || desktop_refuse "$desktop_former"
