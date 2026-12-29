#!/bin/bash
set -euo pipefail
T=$RUNNER_TEMP
mkdir "$T/results"
exec > >(tee "$T/results/build.log") 2>&1
sw_vers

root=$PWD
S=$T/signing
trap 'if [ -d "$S" ]; then security delete-keychain "$S/secondfire-firma.keychain-db" || true; rm -r "$S"; fi' EXIT
bash trial/create.sh crea "$S" > /dev/null
export CSC_IDENTITY_AUTO_DISCOVERY=false SECONDFIRE_PILOT=1 KOALA_PILOT=1 RAKAZO_ALLOW_DEV_SECRETS=1
export SECONDFIRE_DESKTOP_CLOUD_URL=http://127.0.0.1:5181 SECONDFIRE_DESKTOP_UPDATE_URL=http://127.0.0.1:8361/
export SECONDFIRE_MAC_SIGNING_KEYCHAIN="$S/secondfire-firma.keychain-db"
export SECONDFIRE_MAC_SIGNING_IDENTITY="$(cat "$S/impronta-sha1")"
build() {
  version=$1
  echo "Building $version $(git rev-parse HEAD) $(date +%T)"
  cp "$root/trial/trial-control.ts" apps/desktop/src/main/
  python3 "$root/trial/connect.py" apps/desktop/src/main/main.ts
  node apps/secondfire/renderer-build.mjs >"$T/web.log" 2>&1
  pnpm --filter "$(node -p "require('./apps/desktop/package.json').name")" build >"$T/desktop.log" 2>&1
  bash "$root/trial/con-portachiavi.sh" "$SECONDFIRE_MAC_SIGNING_KEYCHAIN" node apps/secondfire/package-mac.mjs --config.npmRebuild=false --config.compression=store --config.directories.output="$T/out/$version" >"$T/package.log" 2>&1
  test -s "$T/out/$version/Secondfire-$version-arm64-mac.zip"
  echo "Packed $version $(date +%T)"
}
git worktree add --quiet --detach "$T/old" 1d61ff27219580487f1ab1297f651ddfb4c233d0
(
 cd "$T/old"
 pnpm install --frozen-lockfile >"$T/install.log" 2>&1
 build 0.44.1
)
git diff --exit-code d6ae667a86e519daaea6c72b517a5b7b776a0fe7 -- apps packages
build 0.47.0
cp trial/page.tsx apps/web/trial.tsx
cd apps/web
sed -i '' 's|/src/main.tsx|/trial.tsx|' index.html
pnpm exec vite build --outDir "$T/site" >"$T/site.log" 2>&1 || { grep -i 'error' "$T/site.log" | cut -c1-120 | head -5; exit 1; }
echo "Fixture ready $(date +%T)"
