#!/usr/bin/env bash
# Test-only side-by-side migration and same-signer upgrade on a throwaway emulator.
# This verifies package separation and Android upgrade semantics, NOT the release
# endpoint or the native system-confirmation UI. Pass three sandbox debug APKs:
# legacy com.igseek.app code 6, stable com.igseek.mobile code N>=7, stable N+1 signed by the
# same sandbox cert. No production key is generated, copied or used here.
set -euo pipefail
test "$(adb shell getprop ro.kernel.qemu | tr -d '\r')" = 1 || {
  echo "This smoke test is restricted to a disposable Android emulator." >&2; exit 1; }
test "$#" -eq 3 || { echo "Usage: $0 legacy-debug.apk stable-current-debug.apk stable-next-debug.apk" >&2; exit 2; }
legacy="$1"; initial="$2"; next="$3"
tools="${ANDROID_SDK_ROOT:-${ANDROID_HOME:-}}/build-tools/34.0.0"
aapt2="${AAPT2:-$tools/aapt2}"
apksigner="${APKSIGNER:-$tools/apksigner}"
package_of() { "$aapt2" dump badging "$1" | sed -n "s/^package: name='\([^']*\)'.*/\1/p"; }
code_of() { "$aapt2" dump badging "$1" | sed -n "s/^package: .*versionCode='\([^']*\)'.*/\1/p"; }
name_of() { "$aapt2" dump badging "$1" | sed -n "s/^package: .*versionName='\([^']*\)'.*/\1/p"; }
cert_of() {
  local digest
  digest="$("$apksigner" verify --print-certs "$1" | sed -n 's/^Signer #[0-9][0-9]* certificate SHA-256 digest: //p')"
  [[ "$digest" =~ ^[a-f0-9]{64}$ ]] || { echo "Expected exactly one SHA-256 signer digest" >&2; return 1; }
  printf '%s\n' "$digest"
}
for apk in "$legacy" "$initial" "$next"; do
  test -f "$apk"
  badging="$("$aapt2" dump badging "$apk")"
  grep -q '^application-debuggable' <<<"$badging"
  "$apksigner" verify "$apk"
done
test "$(package_of "$legacy")" = com.igseek.app
test "$(package_of "$initial")" = com.igseek.mobile
test "$(package_of "$next")" = com.igseek.mobile
test "$(code_of "$legacy")" = 6
initial_code="$(code_of "$initial")"
next_code="$(code_of "$next")"
[[ "$initial_code" =~ ^[1-9][0-9]{0,9}$ && "$next_code" =~ ^[1-9][0-9]{0,9}$ ]]
(( initial_code >= 7 && initial_code < 2100000000 && next_code == initial_code + 1 ))
initial_name="$(name_of "$initial")"
next_name="$(name_of "$next")"
version_pattern='^[0-9]{1,6}(\.[0-9]{1,6}){1,3}$'
[[ "$initial_name" =~ $version_pattern && "$next_name" =~ $version_pattern && "$initial_name" != "$next_name" ]]
initial_cert="$(cert_of "$initial")"
next_cert="$(cert_of "$next")"
test "$initial_cert" = "$next_cert"
uid_of() {
  adb shell cmd package list packages -U | tr -d '\r' | awk -v p="package:$1" '$1 == p {sub(/^uid:/,"",$2); print $2}'
}
marker_write() {
  adb shell "run-as $1 sh -c 'mkdir -p files && echo $2 > files/native-update-smoke-marker'"
}
marker_expect() {
  test "$(adb shell "run-as $1 cat files/native-update-smoke-marker" | tr -d '\r')" = "$2"
}
adb install -r "$legacy"
legacy_uid="$(uid_of com.igseek.app)"
test -n "$legacy_uid"
marker_write com.igseek.app legacy-local-only
adb install -r "$initial"
stable_uid="$(uid_of com.igseek.mobile)"
test -n "$stable_uid"
test "$legacy_uid" != "$stable_uid"
marker_expect com.igseek.app legacy-local-only
marker_write com.igseek.mobile new-app-local-only
adb install -r "$next"
test "$(uid_of com.igseek.app)" = "$legacy_uid"
test "$(uid_of com.igseek.mobile)" = "$stable_uid"
marker_expect com.igseek.app legacy-local-only
marker_expect com.igseek.mobile new-app-local-only
echo "Legacy and stable package coexist; legacy and stable UIDs and both local markers retained after stable update."
