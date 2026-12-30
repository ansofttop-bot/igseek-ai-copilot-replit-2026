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

## Fullscreen on phones

The launcher hides the status bar and bottom navigation while you are inside IGseek,
on every web route and in both themes. Swipe from the system edge to reveal
Android controls temporarily; Back and Home still work. The composer stays
above the keyboard. Keyboard-owned controls, permission prompts, external sign-in
windows and the assistant sheet over other apps keep their platform behavior.
The website by itself cannot hide a browser’s or phone’s system controls.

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

## System digital assistant (Android)

The normal launcher still opens the WebView. Select IGseek under Android Settings
→ Apps → Default apps → Digital assistant app / Assist app. If upgrading an APK
that registered MainActivity as ACTION_ASSIST, select another assistant and then
IGseek again so Android refreshes its registered component. Use the existing
system assistant gesture/Home shortcut. A supported OS opens the native
VoiceInteractionSession sheet over the previous app; on an OEM using the old
ACTION_ASSIST activity, the same native sheet appears but screen access is
unavailable.

Type a question, or tap Voice and grant the microphone permission if prompted.
For the first permission request in the system session, dismiss/reinvoke the
assistant after the permission dialog and then tap Voice again. Android's
installed recognition service transcribes into an editable text field; the
transcript is not sent until Ask is tapped. Read aloud and Copy operate only on
complete replies. The compact panel is a guest interaction, not signed-in chat
history: Open IGseek starts the normal authenticated application. It has no
session token bridge or authority to act on an account.

Describe screen uses the screenshot explicitly delivered by Android to the
current voice session. It first shows a thumbnail and asks whether to send it.
Android may deliver assist hierarchy metadata together with its screenshot;
the session ignores it. No data is collected via Accessibility or MediaProjection.
Protected/disabled screenshots and legacy activity-only invocations cannot be
described. Pixel data is retained in process memory until submission or dismissal,
not in local files; the explicitly confirmed image is sent to the same published
IGseek chat endpoint as a visual question. Screen processing depends on server
model support. No automatic microphone or screenshot submission takes place.

The Android instrumentation suite verifies launcher versus assist resolution,
service binding protection, native activity fallback, explicit screen review,
missing-capture behavior, and completion-checked SSE parsing. Test the actual
system gesture, capture from an app allowing it versus a secure app, voice
permission denied/granted, and speaking on a physical supported Android device;
the fallback tests do not emulate the device/OEM voice manager or microphone.

For a disposable emulator (not a personal device), an optional real system
role/session smoke test is also provided:

```sh
cd android-wrapper
gradle assembleDebug
bash scripts/assist-emulator-smoke.sh app/build/outputs/apk/debug/app-debug.apk
```

It selects IGseek temporarily only on an emulator and invokes Android's voice
session service, then checks the native sheet's visible controls. It does not
submit a question, record or upload any screen content.

Version 2.2.3 (code 8) adds immersive system chrome to the existing native assistant fix. Use the same APK signing key
as the installed app for an in-place update. The existing CI artifact is a
debug build; an APK signed with a different key cannot update the installed
copy. Do not uninstall the existing app unless the user understands that local
WebView data may be removed; a web deployment alone cannot install this feature.

## Phone apps in the Assistant (2.3.0, code 9)

In the signed-in Assistant open **Приложения телефона / Phone apps** or ask
“Открой приложение Заметки и найди яблоки”. For uncommon app names use the
menu or start with “На телефоне:”. Browsers and installed PWAs show an
Android-only notice. A shell preview flag does not enable device control.

* Android matches launcher labels locally and asks you to confirm the app and
  package. **Открыть** launches it without sharing its screen. **С ассистентом**
  requires enabling **IGseek · Приложения телефона** in Android Accessibility.
  After first-time setup return to the Assistant and repeat the request.
* Tap **Проверить экран** on the floating panel. Inspect the preview. Only
  **Отправить модели** shares the app label, request, last accepted step and
  up to 64 visible accessibility rows with IGseek and the selected AI provider.
  No screenshots, coordinates, editable values or installed-app inventory go
  to the planner. Some apps expose few labels. Do not share confidential data.
* Check each proposed button, field replacement or scroll and press **Выполнить**
  to apply that one step. Review again for the next step or answer. Input must
  be literal text from the request. **Стоп** ends the session at any time.
  An accepted Android action does not guarantee that the app completed a task.
  Use **В IGseek** to bring an answer back to the conversation. Phone turns
  are excluded from normal history, memory and background replay.
* Sessions end after four minutes, at six accepted steps, on screen lock,
  or on closure of the requesting document. Disable the service in Accessibility
  to revoke access. This tool is separate from the system voice assistant.
  Verify applicable store declarations and accessibility policies before distribution.

For a manual check, use a test account and a notes app containing synthetic
data. Test an open-only request first with Accessibility off. Then enable the
service, inspect a list, ask to search for a word, check the exact field and
confirm. Change screens before confirming a second proposal and verify it is
rejected. Cancel during analysis and confirm that no delayed action occurs.
Run the matching site/API revision with this APK. The production shell still
loads the configured HTTPS host.
