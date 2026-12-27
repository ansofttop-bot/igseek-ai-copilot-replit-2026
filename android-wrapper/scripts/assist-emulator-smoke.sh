#!/usr/bin/env bash
# Optional end-to-end system invocation smoke test. Never changes the default
# assistant on a physical user's device; this is for a disposable emulator.
set -euo pipefail
test "$(adb shell getprop ro.kernel.qemu | tr -d '\r')" = 1 || {
  echo "This smoke test is restricted to a disposable Android emulator." >&2; exit 1; }
apk="${1:-app/build/outputs/apk/debug/app-debug.apk}"
test -f "$apk"
aapt2="${AAPT2:-${ANDROID_SDK_ROOT:-${ANDROID_HOME:-}}/build-tools/34.0.0/aapt2}"
package_id="$("$aapt2" dump badging "$apk" | sed -n "s/^package: name='\([^']*\)'.*/\1/p")"
[[ "$package_id" = com.igseek.mobile ]] || { echo "Expected the stable IGseek package" >&2; exit 1; }
adb install -r "$apk"
adb shell input keyevent KEYCODE_WAKEUP
adb shell wm dismiss-keyguard
cleanup() {
  adb shell input keyevent KEYCODE_BACK >/dev/null 2>&1 || true
  adb shell cmd role remove-role-holder --user 0 android.app.role.ASSISTANT "$package_id" >/dev/null 2>&1 || true
  adb shell rm -f /data/local/tmp/igseek-assist-smoke.xml >/dev/null 2>&1 || true
}
trap cleanup EXIT
adb shell cmd role add-role-holder --user 0 android.app.role.ASSISTANT "$package_id"
active=""
for _ in $(seq 1 12); do
  active="$(adb shell settings get secure voice_interaction_service | tr -d '\r')"
  [[ "$active" = "$package_id/com.igseek.app.IGseekVoiceService" ]] && break
  sleep 1
done
[[ "$active" = "$package_id/com.igseek.app.IGseekVoiceService" ]]
# Invoke the assistant through the system input event, as a device assist key.
# The privileged voiceinteraction shell command is not permitted for this UID.
adb shell input keyevent KEYCODE_ASSIST
for _ in $(seq 1 8); do
  adb shell uiautomator dump /data/local/tmp/igseek-assist-smoke.xml >/dev/null 2>&1 || true
  tree="$(adb shell cat /data/local/tmp/igseek-assist-smoke.xml 2>/dev/null || true)"
  if grep -Eq 'Ask IGseek|Спросить IGseek' <<<"$tree" &&
     grep -Eq 'Describe screen|Описать экран' <<<"$tree" &&
     grep -Eq 'Open IGseek|Открыть IGseek' <<<"$tree"; then
    echo "Real system voice session opened native quick-assist sheet"; exit 0
  fi
  sleep 1
done
echo "No native quick-assist sheet observed" >&2
exit 1
