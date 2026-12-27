#!/usr/bin/env bash
set -euo pipefail
set +x
umask 077
[[ $# == 4 ]] || exit 2
required=(IGSEEK_ANDROID_RELEASE_KEYSTORE_BASE64 IGSEEK_ANDROID_RELEASE_STORE_PASSWORD IGSEEK_ANDROID_RELEASE_KEY_ALIAS IGSEEK_ANDROID_RELEASE_KEY_PASSWORD)
for variable in "${required[@]}"; do
  [[ -n "${!variable:-}" ]] || { echo "Missing authorized signing configuration: $variable" >&2; exit 1; }
done
unsigned="$1"; tools="$2"; output="$3"; aligned="$4"
script_dir="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
python3 "$script_dir/release_candidate.py" preflight
[[ ! -e "$output" && ! -L "$output" ]] || exit 1
compare_hash() {
  local file="$1" expected="$2" actual
  [[ -f "$file" && ! -L "$file" && "$expected" =~ ^[0-9a-f]{64}$ ]] || { echo 'Missing verified candidate bytes' >&2; exit 1; }
  actual="$(sha256sum "$file" | cut -d' ' -f1)"
  [[ "$actual" == "$expected" ]] || { echo 'Verified candidate bytes changed' >&2; exit 1; }
}
# APK parsing, package checks and alignment happened on a secret-free step.
# Before opening the key, check those exact immutable bytes.
compare_hash "$unsigned/unsigned.apk" "${IGSEEK_UNSIGNED_APK_SHA256:-}"
compare_hash "$unsigned/unsigned-receipt.json" "${IGSEEK_UNSIGNED_RECEIPT_SHA256:-}"
compare_hash "$aligned" "${IGSEEK_ALIGNED_APK_SHA256:-}"
work="$(mktemp -d)"
trap 'rm -rf -- "$work"' EXIT
printf '%s' "$IGSEEK_ANDROID_RELEASE_KEYSTORE_BASE64" | base64 --decode > "$work/keystore"
unset IGSEEK_ANDROID_RELEASE_KEYSTORE_BASE64
[[ -s "$work/keystore" ]] || exit 1
"$tools/apksigner" sign --ks "$work/keystore" --ks-key-alias "$IGSEEK_ANDROID_RELEASE_KEY_ALIAS" \
  --ks-pass env:IGSEEK_ANDROID_RELEASE_STORE_PASSWORD --key-pass env:IGSEEK_ANDROID_RELEASE_KEY_PASSWORD \
  --v1-signing-enabled true --v2-signing-enabled true --out "$work/signed.apk" "$aligned"
unset IGSEEK_ANDROID_RELEASE_KEY_ALIAS IGSEEK_ANDROID_RELEASE_STORE_PASSWORD IGSEEK_ANDROID_RELEASE_KEY_PASSWORD
rm -f -- "$work/keystore"
python3 "$script_dir/release_candidate.py" verify --apk "$work/signed.apk" --tools "$tools" --output "$output" --unsigned-dir "$unsigned"
