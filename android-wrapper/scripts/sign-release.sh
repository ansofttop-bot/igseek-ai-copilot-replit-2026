#!/usr/bin/env bash
# Requires the original private keystore. Never replace a missing release key with a debug key.
set -euo pipefail
umask 077
[[ $# == 5 ]] || { echo "Usage: bash sign-release.sh apksigner.jar input.unsigned keystore.p12 password-file output.apk" >&2; exit 2; }
jar="$1"; input="$2"; store="$3"; pass="$4"; out="$5"
expected=0d225e204acf044e5ff39699d073e9bd5ef8dab988afb8eea016122cd01c10f8
[[ -s "$jar" && -s "$input" && -s "$store" && -s "$pass" && ! -e "$out" ]] || {
  echo "Missing signing input or output already exists." >&2; exit 1; }
scratch="$(mktemp -d)"
trap 'rm -rf "$scratch"' EXIT
keytool -exportcert -alias igseek -keystore "$store" -storetype PKCS12 \
  -storepass:file "$pass" -file "$scratch/cert.der"
actual="$(openssl dgst -sha256 -r "$scratch/cert.der" | cut -d' ' -f1)"
[[ "$actual" == "$expected" ]] || { echo "Wrong IGseek signing certificate." >&2; exit 1; }
java -jar "$jar" sign --ks "$store" --ks-type PKCS12 --ks-key-alias igseek \
  --ks-pass "file:$pass" --key-pass "file:$pass" --v4-signing-enabled false \
  --out "$scratch/release.apk" "$input"
java -jar "$jar" verify --verbose --print-certs "$scratch/release.apk" | tee "$scratch/verification"
grep -Fxq "Signer #1 certificate SHA-256 digest: $expected" "$scratch/verification"
grep -Fxq "Number of signers: 1" "$scratch/verification"
mv "$scratch/release.apk" "$out"
