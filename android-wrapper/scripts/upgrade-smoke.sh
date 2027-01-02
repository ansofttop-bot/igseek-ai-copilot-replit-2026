#!/usr/bin/env bash
set -euo pipefail
[[ "$(adb shell getprop ro.kernel.qemu | tr -d '\r')" == 1 ]] || exit 1
pkg=com.igseek.app.stable
# Only test status + stock package names, never UI text or application logs.
adb logcat -d -s IGseekTestApps:I
# The previous, unrelated installation must survive the transition.
adb shell pm path com.igseek.app | grep 'package:'
adb install upgrade-test/before.apk
snapshot() {
  adb shell dumpsys package "$pkg" | tr -d '\r' > "upgrade-test/$1.txt"
  grep -F "versionCode=$2 " "upgrade-test/$1.txt"
  grep -E '^ *firstInstallTime=' "upgrade-test/$1.txt" > "upgrade-test/$1.install"
  adb shell pm list packages -U "$pkg" | grep -F "package:$pkg uid:" >> "upgrade-test/$1.install"
}
before="$(cat upgrade-test/before.version)"
[[ "$before" =~ ^[0-9]+$ && "$before" -lt "$1" ]]
snapshot before "$before"
if [[ -f upgrade-test/from244 ]]; then grep -F "versionName=2.4.4" upgrade-test/before.txt; fi
adb install -r upgrade-test/after.apk
snapshot after "$1"
if [[ -f upgrade-test/from244 ]]; then grep -F "versionName=2.4.5" upgrade-test/after.txt; fi
cmp upgrade-test/before.install upgrade-test/after.install
adb shell pm path com.igseek.app | grep 'package:'
echo 'Side-by-side install and in-place stable update kept original install time and UID.'
