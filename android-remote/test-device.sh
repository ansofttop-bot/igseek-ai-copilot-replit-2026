#!/usr/bin/env bash
# For a fresh, disposable Android CI emulator only. Run after build.sh.
set -euo pipefail
cd "$(dirname "$0")"
[[ "$(adb shell getprop ro.kernel.qemu | tr -d '\r')" == 1 ]] || { echo 'Emulator required'; exit 1; }
api=$(adb shell getprop ro.build.version.sdk | tr -d '\r')
echo "Testing sender on API $api"
if [[ "${1:-}" == --sender-only ]]; then
  [[ "$api" == 24 ]] || { echo 'Android 7.0 (API 24) required'; exit 1; }
fi
adb install -g build/apks/sender.apk
adb shell am start -W -n io.igseek.sender/io.igseek.remote.Sender
adb shell uiautomator dump /data/local/tmp/remote.xml
adb exec-out cat /data/local/tmp/remote.xml > build/sender.xml
grep -q 'Сделать фото' build/sender.xml
grep -q 'Открыть DeepSeek' build/sender.xml
grep -q 'Сбросить цикл' build/sender.xml
adb shell am force-stop io.igseek.sender
adb install build/timer/checks.apk
adb shell am instrument -w io.igseek.timerchecks/io.igseek.remote.TimerSmoke | tee build/timer/result.txt
grep -q TIMER_DIALOG_OK build/timer/result.txt
echo "Sender launched with both commands and reset on API $api"
if [[ "${1:-}" == --sender-only ]]; then exit 0; fi
adb install -g build/apks/receiver.apk
adb install build/device/checks.apk
adb shell am instrument -w io.igseek.checks/io.igseek.remote.Smoke | tee build/device/result.txt
grep -q REMOTE_SMOKE_OK build/device/result.txt || {
  adb logcat -d -t 180 AndroidRuntime:E CameraService:W CameraDevice-JV-0:W '*:S'
  exit 1
}
