#!/bin/bash
# Creates a self-signed code-signing certificate in its own keychain, or restores it from the backup.
#   crea-certificato.sh crea <new folder>
#   crea-certificato.sh ripristina <backup folder> <new folder>
# It never marks the certificate as trusted, never touches the login keychain and never prints a secret.
set -euo pipefail
umask 077

fail() { echo "FERMO: $1" >&2; exit 1; }
mode=${1:-}
case "$mode" in
  crea) [ $# -eq 2 ] || fail "uso: crea <cartella nuova>"; dir=$2 ;;
  ripristina) [ $# -eq 3 ] || fail "uso: ripristina <cartella della copia> <cartella nuova>"; backup=$2; dir=$3 ;;
  *) fail "uso: crea <cartella nuova> | ripristina <cartella della copia> <cartella nuova>" ;;
esac
case "$dir" in /*) ;; *) fail "serve un percorso completo, che comincia con /" ;; esac
case "$dir" in *[\"\\]*) fail "il percorso contiene caratteri non ammessi" ;; esac
[ ! -e "$dir" ] || fail "$dir esiste già: non tocco niente"
if [ "$mode" = ripristina ]; then
  for f in secondfire-firma.p12 keychain-password certificato.pem; do
    [ -s "$backup/$f" ] || fail "nella copia manca $f"
  done
fi

ssl=/usr/bin/openssl
here=$(cd "$(dirname "$0")" && pwd)
before=$(security list-keychains -d user)
mkdir -p "$(dirname "$dir")"
mkdir "$dir"
kc="$dir/secondfire-firma.keychain-db"
pw="$dir/keychain-password"

if [ "$mode" = crea ]; then
  work=$(mktemp -d "$dir/lavoro.XXXXXX")
  trap 'rm -rf "$work"' EXIT
  "$ssl" rand -hex 32 > "$pw"
  cat > "$work/req.cnf" <<'CNF'
[req]
prompt = no
distinguished_name = dn
x509_extensions = ext
[dn]
CN = Secondfire
[ext]
basicConstraints = critical,CA:FALSE
keyUsage = critical,digitalSignature
extendedKeyUsage = critical,codeSigning
subjectKeyIdentifier = hash
CNF
  "$ssl" req -x509 -newkey rsa:3072 -sha256 -nodes -days 1 -config "$work/req.cnf" \
    -keyout "$work/key.pem" -out "$dir/certificato.pem" 2>/dev/null || fail "certificato non creato"
  "$ssl" pkcs12 -export -name Secondfire -inkey "$work/key.pem" -in "$dir/certificato.pem" \
    -out "$dir/secondfire-firma.p12" -passout "file:$pw" 2>/dev/null || fail "copia della chiave non creata"
else
  cp "$backup/secondfire-firma.p12" "$backup/keychain-password" "$backup/certificato.pem" "$dir/"
fi

# The commands reach `security` through its input, so the password never shows up in a process list.
secret=$(cat "$pw")
kc_cmd() { printf '%s\n' "$1" | security -i >/dev/null 2>&1 || fail "$2"; }
kc_cmd "create-keychain -p \"$secret\" \"$kc\"" "portachiavi non creato"
kc_cmd "unlock-keychain -p \"$secret\" \"$kc\"" "portachiavi non aperto"
security set-keychain-settings "$kc"
kc_cmd "import \"$dir/secondfire-firma.p12\" -k \"$kc\" -f pkcs12 -P \"$secret\" -T /usr/bin/codesign" "chiave non importata"
kc_cmd "set-key-partition-list -S apple-tool:,apple: -s -k \"$secret\" \"$kc\"" "permesso a codesign non dato"
unset secret

sha=$("$ssl" x509 -in "$dir/certificato.pem" -noout -fingerprint -sha1 | sed 's/.*=//; s/://g')
security find-identity -p codesigning "$kc" | grep -q "$sha" || fail "identità assente dal portachiavi"
probe="$dir/prova-firma"
cp /usr/bin/true "$probe"
bash "$here/con-portachiavi.sh" "$kc" codesign --force --sign "$sha" --keychain "$kc" --timestamp=none \
  --identifier app.secondfire.prova "$probe" 2>/dev/null \
  || fail "codesign non riesce a firmare"
codesign --verify --strict "$probe" || fail "firma di prova non valida"
rm -f "$probe"
[ "$(security list-keychains -d user)" = "$before" ] || echo "ATTENZIONE: è cambiata la lista dei portachiavi" >&2
security lock-keychain "$kc"
echo "$sha" > "$dir/impronta-sha1"
echo "Fatto. Impronta del certificato: $sha"
"$ssl" x509 -in "$dir/certificato.pem" -noout -subject -enddate
