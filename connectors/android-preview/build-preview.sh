#!/usr/bin/env bash
# Build the temporary, independently signed Android receiver launcher.
# Caller supplies reviewed Android SDK 34 and a local Eclipse ECJ jar.
set -euo pipefail
if (( $# != 4 )); then
  printf 'Usage: %s <android.jar> <build-tools-dir> <ecj.jar> <output.apk>\n' "$0" >&2
  exit 2
fi
platform="$(realpath "$1")"
tools="$(realpath "$2")"
ecj="$(realpath "$3")"
output="$(realpath -m "$4")"
src="$(cd "$(dirname "$0")" && pwd)"
work="$(mktemp -d)"
trap 'rm -rf -- "$work"' EXIT
umask 077
mkdir -p "$work/classes" "$work/dex"
sources="$src/src/com/igseek/connector/preview"
compiled="$work/classes/com/igseek/connector/preview"

"$tools/aapt2" compile --dir "$src/res" -o "$work/resources.zip"
"$tools/aapt2" link -I "$platform" --manifest "$src/AndroidManifest.xml" -o "$work/unsigned.apk" "$work/resources.zip"
java -jar "$ecj" -encoding UTF-8 -source 8 -target 8 -proc:none -bootclasspath "$platform" \
  -d "$work/classes" "$sources/"*.java
java -cp "$work/classes" com.igseek.connector.preview.VerifiedOriginTest
"$tools/d8" --lib "$platform" --min-api 24 --output "$work/dex" \
  "$compiled/VerifiedOrigin.class" "$compiled/ConnectorActivity"*.class
zip -q -j "$work/unsigned.apk" "$work/dex/classes.dex"
"$tools/zipalign" -f -p 4 "$work/unsigned.apk" "$work/aligned.apk"
openssl rand -hex 24 > "$work/pass"
keytool -genkeypair -storetype PKCS12 -keystore "$work/local-preview.p12" -storepass:file "$work/pass" \
  -alias local-test -keyalg RSA -keysize 3072 -validity 3650 -dname "CN=IGseek Connector Preview,O=Local Test Build"
"$tools/apksigner" sign --ks "$work/local-preview.p12" --ks-key-alias local-test --ks-pass "file:$work/pass" \
  --min-sdk-version 24 --v4-signing-enabled false --out "$work/signed.apk" "$work/aligned.apk"
"$tools/apksigner" verify --verbose --print-certs "$work/signed.apk"
"$tools/zipalign" -c -p 4 "$work/signed.apk"
permissions="$("$tools/aapt" dump permissions "$work/signed.apk")"
printf '%s\n' "$permissions"
if grep -q '^uses-permission' <<< "$permissions"; then
  printf 'Unexpected permission request in APK. Not publishing the local artifact.\n' >&2
  exit 1
fi
"$tools/aapt" dump badging "$work/signed.apk" | sed -n '1,12p'
unzip -tqq "$work/signed.apk"
install -m 0644 "$work/signed.apk" "$output"
sha256sum "$output"
