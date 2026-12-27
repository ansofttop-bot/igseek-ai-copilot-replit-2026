#!/usr/bin/env bash
set -euo pipefail
set +x
umask 077
[[ $# == 2 && -f "$1" && ! -e "$2" && ! -L "$2" ]] || exit 2
required=(IGSEEK_ANDROID_RELEASE_KEYSTORE_BASE64 IGSEEK_ANDROID_RELEASE_STORE_PASSWORD IGSEEK_ANDROID_RELEASE_KEY_ALIAS IGSEEK_ANDROID_RELEASE_KEY_PASSWORD IGSEEK_ANDROID_RELEASE_SIGNER_SHA256)
for variable in "${required[@]}"; do
  [[ -n "${!variable:-}" ]] || { echo "Missing authorized signing configuration: $variable" >&2; exit 1; }
done
script_dir="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
work="$(mktemp -d)"
trap 'rm -rf -- "$work"' EXIT
printf '%s' "$IGSEEK_ANDROID_RELEASE_KEYSTORE_BASE64" | base64 --decode > "$work/keystore"
unset IGSEEK_ANDROID_RELEASE_KEYSTORE_BASE64
[[ -s "$work/keystore" ]] || exit 1
java "$script_dir/ManifestSigner.java" "$work/keystore" "$1" "$work/android-update.json"
unset IGSEEK_ANDROID_RELEASE_KEY_ALIAS IGSEEK_ANDROID_RELEASE_STORE_PASSWORD IGSEEK_ANDROID_RELEASE_KEY_PASSWORD
rm -f -- "$work/keystore"
cp --no-clobber "$work/android-update.json" "$2"
