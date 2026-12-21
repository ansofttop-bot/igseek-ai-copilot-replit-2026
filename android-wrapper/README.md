# IGseek WebView

This is the active Android host for https://igseekai.vercel.app/. The APK in
`.migration-backup` predates live theme updates and microphone permissions.
The current app ID is `com.igseek.app`. Keep the original signing key for upgrades.

Use JDK 17, Gradle 8.5 and Android SDK 34. From the repository root run

```sh
gradle -p android-wrapper assembleDebug
gradle -p android-wrapper connectedDebugAndroidTest
```

CI also builds the branch frontend into the instrumentation APK. It opens Settings
and Wave in the Android 14 WebView with an isolated local test account and
checks the switch geometry, button color and system bars in both themes.
A separate bridge test checks the system bars after Activity recreation.
To include the frontend test locally, first copy the contents of
`artifacts/igseek/dist/public/` into `android-wrapper/app/src/androidTest/assets/site/`. Test microphone consent (allow, mute, hang up and deny) on a device
with a microphone. Only the configured HTTPS site may capture audio.

## Voice and notifications

Use the current APK together with the frontend in this branch. The Android host
exposes the IGseekDevice message channel only to the configured site. It uses
Android speech recognition and text-to-speech services when installed. The
language selector in Wave and Settings controls all dictation fields. Auto
follows the interface language. Android reminders use inexact alarms, so power
saving can delay them. Rebooting or force-stopping the app can cancel alarms.
The Web Push subscription in Assistant is separate and is used by supported
browsers for scheduled briefings.

For a device check, allow notifications in Settings, tap Test push, then schedule
a reminder and leave the app. Check the system notification tray. With the
keyboard and Android language set to English, select Russian in Wave, dictate
two turns, interrupt playback, then end the call. Type another question and
verify the answer plays without starting the mic. Repeat with permission denied.

## Save ZIP downloads in the Android app

ZIP downloads from supported IGseek chat artifact cards use a dedicated WebView
message bridge on the configured HTTPS site. Tap Download, confirm the ZIP name
in IGseek's native dialog, and select the location in Android's system document
picker. The picker may let you choose a new name. IGseek writes only the selected
document and reports success after its output stream closes. Cancellation does
not write bytes. The archive is not opened or extracted.

Both the updated site and APK are required. The bridge supports standard ZIP
archives up to 1 MiB, checks their container structure, and does not request
storage permissions. Older APKs without the bridge show an update instruction;
normal browsers keep their download path. A system document picker and a
supported Android System WebView are required.

For a physical-phone check, save an IGseek-generated ZIP to Downloads and
compare its bytes with the browser download. Repeat and cancel first at IGseek's
confirmation and then inside Android's system picker. The API 34 instrumentation
test simulates chooser results against a disposable, already materialized test
document; it does not exercise the vendor-specific picker screen.
