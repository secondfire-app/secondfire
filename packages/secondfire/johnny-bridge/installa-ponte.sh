#!/bin/zsh
# Secondfire, Johnny (20/11/2026): installs the bridge as the user's launchd service.
#   installa-ponte.sh <origin> <space id> <direction terminal>
# Copies ponte.mjs, revisione.mjs, flusso.mjs, johnny-rispondi.sh, johnny-scrivi.sh, johnny-leggi.sh,
# johnny-revisione.sh, johnny-stato.sh and REGIA.md (the direction rules) into
# ~/.koala-manager/johnny/ (700), writes config.json and
# ~/Library/LaunchAgents/com.koalamanager.johnny-ponte.plist, then starts the service.
# The session (~/.koala-manager/johnny/sessione, 600) is placed separately: this script does not touch it.
set -euo pipefail
[[ $# -eq 3 ]] || { echo "Usage: installa-ponte.sh <origin> <space id> <operations terminal>" >&2; exit 2; }
HERE="${0:A:h}"
DIR="$HOME/.koala-manager/johnny"
LABEL="com.koalamanager.johnny-ponte"
PLIST="$HOME/Library/LaunchAgents/$LABEL.plist"
NODE="${SECONDFIRE_JOHNNY_NODE:-${KOALA_JOHNNY_NODE:-$(command -v node)}}"
ORCA="${SECONDFIRE_JOHNNY_ORCA:-${KOALA_JOHNNY_ORCA:-$(command -v orca)}}"
mkdir -p "$DIR" && chmod 700 "$DIR"
install -m 0600 "$HERE/ponte.mjs" "$DIR/ponte.mjs"
install -m 0600 "$HERE/revisione.mjs" "$DIR/revisione.mjs"
install -m 0600 "$HERE/flusso.mjs" "$DIR/flusso.mjs"
install -m 0700 "$HERE/johnny-rispondi.sh" "$DIR/johnny-rispondi.sh"
install -m 0700 "$HERE/johnny-scrivi.sh" "$DIR/johnny-scrivi.sh"
install -m 0700 "$HERE/johnny-leggi.sh" "$DIR/johnny-leggi.sh"
install -m 0700 "$HERE/johnny-revisione.sh" "$DIR/johnny-revisione.sh"
install -m 0700 "$HERE/johnny-stato.sh" "$DIR/johnny-stato.sh"
install -m 0600 "$HERE/REGIA.md" "$DIR/REGIA.md"
"$NODE" -e 'const [o,s,t,orca]=process.argv.slice(1);process.stdout.write(JSON.stringify({origin:new URL(o).origin,spaceId:s,terminal:t,orca},null,2)+"\n")' "$1" "$2" "$3" "$ORCA" > "$DIR/config.json"
chmod 600 "$DIR/config.json"
cat > "$PLIST" <<PL
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>Label</key><string>$LABEL</string>
  <key>ProgramArguments</key>
  <array><string>$NODE</string><string>$DIR/ponte.mjs</string></array>
  <key>EnvironmentVariables</key>
  <dict><key>SECONDFIRE_JOHNNY_DIR</key><string>$DIR</string><key>KOALA_JOHNNY_DIR</key><string>$DIR</string></dict>
  <key>RunAtLoad</key><true/>
  <key>KeepAlive</key><true/>
  <key>ThrottleInterval</key><integer>10</integer>
  <key>StandardOutPath</key><string>$DIR/ponte.log</string>
  <key>StandardErrorPath</key><string>$DIR/ponte.log</string>
</dict>
</plist>
PL
launchctl bootout "gui/$(id -u)/$LABEL" >/dev/null 2>&1 || true
# The old service stops asynchronously: wait until it is gone before starting it again.
for _ in {1..20}; do launchctl print "gui/$(id -u)/$LABEL" >/dev/null 2>&1 || break; sleep 0.5; done
launchctl bootstrap "gui/$(id -u)" "$PLIST"
echo "Bridge installed and started ($LABEL). Log: $DIR/ponte.log"
