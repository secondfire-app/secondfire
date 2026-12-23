# compat-shim(after v0.40.0): a server from before the rename keeps its files under the former name.
# One folder answers to both, as in packages/core/src/node/secondfire-desktop-root.ts.
desktop_root=/tmp/secondfire-desktop
desktop_former="${desktop_root%/*}/koala-desktop"
if [ ! -e "$desktop_root" ] && [ -d "$desktop_former" ] && [ ! -L "$desktop_former" ]; then
  ln -sn "$desktop_former" "$desktop_root" 2>/dev/null || true
fi
mkdir -p "$desktop_root"
if [ ! -e "$desktop_former" ]; then ln -sn "$desktop_root" "$desktop_former" 2>/dev/null || true; fi
