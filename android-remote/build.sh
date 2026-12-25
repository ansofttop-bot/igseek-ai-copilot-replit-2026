#!/usr/bin/env bash
# Self-contained SDK build. No third-party dependencies or signing keys in source.
set -euo pipefail
cd "$(dirname "$0")"
sdk="${ANDROID_HOME:-${ANDROID_SDK_ROOT:-}}"
bt="$sdk/build-tools/35.0.0"
platform="$sdk/platforms/android-35/android.jar"
[[ -x "$bt/d8" && -f "$platform" ]] || { echo 'Set ANDROID_HOME and install Android SDK 35 + Build Tools 35.0.0'; exit 1; }
compile_java() { java -m jdk.compiler/com.sun.tools.javac.Main -encoding UTF-8 "$@"; }

mkdir -p build/{tests,apks}
compile_java -d build/tests sender/src/Delay.java shared/src/Wire.java receiver/src/{ChatFlow,ChatMap,Labels}.java tests/*.java
java -ea -cp build/tests io.igseek.remote.Checks

if [[ ! -e build/debug.jks ]]; then
  keytool -genkeypair -keystore build/debug.jks -storepass android -keypass android \
    -alias androiddebugkey -keyalg RSA -keysize 2048 -validity 10000 \
    -dname 'CN=Android Debug,O=Android,C=US' >/dev/null
fi
for app in sender receiver; do
  # The controller only needs paired Bluetooth. MediaStore capture on the receiver requires API 29.
  case "$app" in
    sender)   min_api=24; version_code=11; version_name=1.10 ;;
    receiver) min_api=29; version_code=11; version_name=1.10 ;;
  esac
  out="build/$app"
  rm -rf "$out"
  mkdir -p "$out"/{classes,dex,gen}
  "$bt/aapt2" compile --dir "$app/res" -o "$out/res.zip"
  "$bt/aapt2" link -I "$platform" --manifest "$app/AndroidManifest.xml" \
    --min-sdk-version "$min_api" --target-sdk-version 35 --java "$out/gen" \
    --version-code "$version_code" --version-name "$version_name" -o "$out/raw.apk" "$out/res.zip"
  compile_java -source 8 -target 8 -Xlint:-options -bootclasspath "$platform:$bt/core-lambda-stubs.jar" \
    -d "$out/classes" shared/src/*.java "$app"/src/*.java "$out"/gen/io/igseek/"$app"/R.java
  (cd "$out/classes" && zip -q -r ../app.jar .)
  "$bt/d8" --min-api "$min_api" --lib "$platform" --output "$out/dex" "$out/app.jar"
  zip -q -j "$out/raw.apk" "$out"/dex/*.dex
  "$bt/zipalign" -f 4 "$out/raw.apk" "$out/aligned.apk"
  apk="build/apks/$app.apk"
  "$bt/apksigner" sign --ks build/debug.jks --ks-pass pass:android --key-pass pass:android \
    --v4-signing-enabled false --out "$apk" "$out/aligned.apk"
  "$bt/apksigner" verify --verbose "$apk"
  "$bt/zipalign" -c 4 "$apk"
  "$bt/aapt2" dump badging "$apk" > "$out/badging.txt"
  grep -Fx "minSdkVersion:'$min_api'" "$out/badging.txt"
  if [[ "$app" == sender ]]; then
    # Nougat checks the APK v2 signature, unlike the API 29+ receiver.
    "$bt/apksigner" verify --min-sdk-version 24 --max-sdk-version 24 --verbose "$apk"
  fi
  "$bt/aapt2" dump permissions "$apk" | tee "$out/permissions.txt"
  if grep -Eq 'INTERNET|RECORD_AUDIO|ACCESS_WIFI_STATE|READ_MEDIA|READ_EXTERNAL_STORAGE' "$out/permissions.txt"; then
    echo 'Unexpected permission'; exit 1
  fi
  if [[ "$app" == sender ]] && grep -q 'CAMERA' "$out/permissions.txt"; then exit 1; fi
done
(cd build/apks && sha256sum sender.apk receiver.apk | tee SHA256SUMS)

# This instrumentation package stays outside build/apks and is never distributed.
if [[ "${1:-}" == "--device-tests" ]]; then
  for suite in device timer; do
    case "$suite" in
      device) target=receiver; api=29 ;;
      timer) target=sender; api=24 ;;
    esac
    out=build/$suite
    rm -rf "$out"
    mkdir -p "$out"/{classes,dex}
    "$bt/aapt2" link -I "$platform" --manifest "tests/$suite/AndroidManifest.xml" \
      --min-sdk-version "$api" --target-sdk-version 35 -o "$out/raw.apk"
    compile_java -source 8 -target 8 -Xlint:-options -bootclasspath "$platform:$bt/core-lambda-stubs.jar" \
      -classpath "build/$target/classes" -d "$out/classes" "tests/$suite/"*.java
    (cd "$out/classes" && zip -q -r ../tests.jar .)
    "$bt/d8" --min-api "$api" --lib "$platform" --classpath "build/$target/app.jar" --output "$out/dex" "$out/tests.jar"
    zip -q -j "$out/raw.apk" "$out"/dex/*.dex
    "$bt/zipalign" -f 4 "$out/raw.apk" "$out/aligned.apk"
    "$bt/apksigner" sign --ks build/debug.jks --ks-pass pass:android --key-pass pass:android \
      --out "$out/checks.apk" "$out/aligned.apk"
  done
fi
