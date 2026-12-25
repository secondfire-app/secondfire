#!/bin/bash
# Packages the Mac app with a throwaway certificate and checks that the keychain search list is the
# same after a signed package, a failed signature and an interruption. It changes the search list of
# the user who runs it, so it runs only on GitHub's disposable Macs.
set -euo pipefail
[ "${GITHUB_ACTIONS:-}" = true ] && [ "$(uname)" = Darwin ] || { echo "Run this on a GitHub Mac only." >&2; exit 1; }
umask 077

dir=$(mktemp -d "$RUNNER_TEMP/mac-signing.XXXXXX")
keychain="$dir/signing.keychain-db"
password=$(/usr/bin/openssl rand -hex 32)
printf '%s\n' "$password" > "$dir/keychain-password"
cat > "$dir/request.cnf" <<'CNF'
[req]
prompt = no
distinguished_name = dn
x509_extensions = ext
[dn]
CN = Secondfire signing check
[ext]
basicConstraints = critical,CA:FALSE
keyUsage = critical,digitalSignature
extendedKeyUsage = critical,codeSigning
CNF
/usr/bin/openssl req -x509 -newkey rsa:2048 -sha256 -nodes -days 2 -config "$dir/request.cnf" \
  -keyout "$dir/key.pem" -out "$dir/certificate.pem" 2>/dev/null
/usr/bin/openssl pkcs12 -export -name "Secondfire signing check" -inkey "$dir/key.pem" \
  -in "$dir/certificate.pem" -out "$dir/identity.p12" -passout "file:$dir/keychain-password" 2>/dev/null
before=$(security list-keychains -d user)
security -i > /dev/null 2>&1 <<COMMANDS
create-keychain -p "$password" "$keychain"
unlock-keychain -p "$password" "$keychain"
import "$dir/identity.p12" -k "$keychain" -f pkcs12 -P "$password" -T /usr/bin/codesign
set-key-partition-list -S apple-tool:,apple: -s -k "$password" "$keychain"
COMMANDS
fingerprint=$(/usr/bin/openssl x509 -in "$dir/certificate.pem" -noout -fingerprint -sha1 | sed 's/.*=//; s/://g')
security find-identity -p codesigning "$keychain" | grep -q "$fingerprint" || { echo "The test identity is missing." >&2; exit 1; }

same_list() {
  [ "$(security list-keychains -d user)" = "$before" ] || { echo "The search list changed after $1." >&2; exit 1; }
  echo "Search list unchanged after $1."
}
package() {
  SECONDFIRE_MAC_SIGNING_KEYCHAIN="$keychain" SECONDFIRE_MAC_SIGNING_IDENTITY="$1" \
    CSC_IDENTITY_AUTO_DISCOVERY=false exec node apps/secondfire/package-mac.mjs \
    --config.npmRebuild=false --config.compression=store
}
same_list "creating the certificate"

cp /usr/bin/true "$dir/probe"
if codesign --force --sign "$fingerprint" --keychain "$keychain" --timestamp=none "$dir/probe" 2> /dev/null; then
  echo "codesign now signs from an unlisted keychain: the search list change is no longer needed." >&2
  exit 1
fi

(package "$fingerprint") > "$dir/interrupted.log" 2>&1 &
child=$!
for _ in $(seq 300); do
  security list-keychains -d user | grep -q signing.keychain-db && break
  kill -0 "$child" 2>/dev/null || break
  sleep 0.1
done
security list-keychains -d user | grep -q signing.keychain-db || { echo "The keychain never joined the list." >&2; tail -20 "$dir/interrupted.log"; exit 1; }
kill -TERM "$child"
if wait "$child"; then echo "An interrupted package succeeded." >&2; exit 1; fi
same_list "an interruption"

if (package 0000000000000000000000000000000000000000) > "$dir/refused.log" 2>&1; then
  echo "A package signed without a certificate." >&2
  exit 1
fi
grep -q "no identity found" "$dir/refused.log" || { tail -40 "$dir/refused.log"; exit 1; }
same_list "a failed signature"

(package "$fingerprint")
same_list "a signed package"
app=$(find apps/desktop/out -maxdepth 2 -name Secondfire.app -print -quit)
codesign --verify --deep --strict "$app"
codesign -dvv "$app" 2>&1 | grep -q "Authority=Secondfire signing check"
echo "Signed with the throwaway certificate."
