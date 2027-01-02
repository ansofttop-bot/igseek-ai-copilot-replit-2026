#!/usr/bin/env bash
# Build the release and its upgrade-test predecessor without bringing a private key into Gradle.
set -euo pipefail
version="$1"
[[ "$version" =~ ^[0-9]+$ && "$version" -gt 10 ]]
sdk="$ANDROID_HOME/build-tools/34.0.0"
mkdir -p offline upgrade-test
jar="$sdk/lib/apksigner.jar"
java -jar "$jar" version
build() {
  local project="$3"
  local apk="$project/app/build/outputs/apk/release/app-release-unsigned.apk"
  gradle -p "$project" -PigseekVersionCode="$1" assembleRelease
  "$sdk/aapt" dump badging "$apk" > upgrade-test/badging.txt
  grep -F "package: name='com.igseek.app.stable' versionCode='$1'" upgrade-test/badging.txt
  if grep -q '^application-debuggable' upgrade-test/badging.txt; then exit 1; fi
  "$sdk/zipalign" -c 4 "$apk"
  cp "$apk" "$2"
}
# Exercise the actual last published host instead of rebuilding this
# checkout twice with two version codes. Both test APKs still use only
# the same ephemeral emulator key. Never import a published private key.
before="$((version - 1))"
before_project=android-wrapper
if [[ "$version" -gt 100048 ]] && grep -Fq 'versionName "2.5.0"' android-wrapper/app/build.gradle; then
  baseline=f5b2665bcc806a2f9272dc23fb34df063264a705
  before=100048
  if ! git cat-file -e "$baseline^{commit}" 2>/dev/null; then
    git fetch --no-tags --depth=1 origin "$baseline"
  fi
  before_project=upgrade-test/prior/android-wrapper
  mkdir -p upgrade-test/prior
  git archive "$baseline" android-wrapper | tar -x -C upgrade-test/prior
fi
build "$before" upgrade-test/before.unsigned "$before_project"
if [[ "$before" == 100048 ]]; then grep -F "versionName='2.4.4'" upgrade-test/badging.txt; fi
echo "$before" > upgrade-test/before.version
build "$version" offline/IGseek.unsigned android-wrapper
# Bundle the command-line signer and its notices for offline signing without Android Studio.
cp "$jar" offline/apksigner.jar
cp "$sdk/NOTICE.txt" offline/NOTICE.txt
cp android-wrapper/scripts/sign-release.sh offline/
cp android-wrapper/app/build/outputs/apk/release/output-metadata.json offline/
(cd offline && sha256sum IGseek.unsigned apksigner.jar sign-release.sh | tee SHA256SUMS)
# A disposable test-only key exercises the same package on the emulator. Never distribute it.
test_dir="$(mktemp -d)"
trap 'rm -rf "$test_dir"' EXIT
keytool -genkeypair -keystore "$test_dir/test.p12" -storetype PKCS12 -storepass android \
  -keyalg RSA -keysize 2048 -validity 2 -alias emulator -dname "CN=Disposable emulator test"
for stage in before after; do
  file=upgrade-test/before.unsigned
  if [[ "$stage" == after ]]; then file=offline/IGseek.unsigned; fi
  java -jar "$jar" sign --ks "$test_dir/test.p12" --ks-key-alias emulator \
    --ks-pass pass:android --key-pass pass:android --out "upgrade-test/$stage.apk" "$file"
done
