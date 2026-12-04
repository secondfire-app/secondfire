#!/usr/bin/env bash
# Verify that this fork cannot publish images to the upstream mirror through GitHub Actions.
set -euo pipefail
shopt -s nullglob
root="$(cd "$(dirname "$0")/../.." && pwd)"
fail() { echo "FAIL: $*" >&2; exit 1; }

action="$root/.github/actions/publish-image"
mirror="$action/mirror.sh"
[[ ! -e "$mirror" && ! -L "$mirror" ]] || fail 'the upstream mirror script was restored'

files=("$action/action.yml" "$root"/.github/workflows/*.yml "$root"/.github/workflows/*.yaml)
if grep -nE 'mirror\.sh|MIRROR_IMAGE|MIRROR_TOKEN' "${files[@]}"; then
  fail 'a GitHub Actions configuration can publish to the upstream mirror'
elif [[ $? != 1 ]]; then
  fail 'could not check GitHub Actions configuration'
fi
echo 'Image mirror exclusion smoke passed.'
