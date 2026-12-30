# IGseek WebView

This is the active Android host for https://igseekai.vercel.app/. The APK in
`.migration-backup` predates live theme updates and microphone permissions.
The public **IGseek AI** release uses `com.igseek.app.stable`. The old
`com.igseek.app` package is reserved for debug builds. Earlier GitHub runners
signed those with different temporary keys. Keep an existing legacy installation
while signing into the new one. Local WebView data, widgets, the system assistant
role and Accessibility grants belong to each installation separately.

## Release updates

Use the **IGseek Android WebView** workflow on `main`. It assigns version code
`100000 + GITHUB_RUN_NUMBER`. A fresh workflow run advances the code. A web-only
deployment requires no APK update. Do not reset the workflow counter, change
the release application ID or replace the key. The only valid release signing
certificate SHA-256 is
`0d225e204acf044e5ff39699d073e9bd5ef8dab988afb8eea016122cd01c10f8`.

The emulator installs a test copy alongside the legacy build, applies the next
version with `adb install -r` and checks the package UID and first install time.
Its temporary key is only used on that emulator. Do not distribute test APKs.

### Offline signing

Download `IGseek-offline-signing-input` from a successful run on the trusted
branch, check its GitHub archive digest, and extract to a clean directory.
Check the version in `output-metadata.json` against the last published release.
Keep private files outside the checkout and never upload them as artifacts.
The private backup consists of `IGseek-Android.p12` (alias `igseek`) and
`IGseek-Android-Password.txt`. Retain protected copies in separate locations.
With JDK 17 or newer, OpenSSL and Bash, run inside the extracted folder

```sh
sha256sum -c SHA256SUMS
bash sign-release.sh apksigner.jar IGseek.unsigned \
  /private/IGseek-Android.p12 /secure/IGseek-Android-Password.txt IGseek-AI.apk
```

The signing script checks the keystore and verifies the signed APK against the
same pinned certificate. Share only the resulting `IGseek-AI.apk`.

### Optional signing on GitHub

For automatic signing, the repository owner can use GitHub Actions secrets
`IGSEEK_ANDROID_KEYSTORE_B64` (base64 of the PKCS12 file) and
`IGSEEK_ANDROID_STORE_PASSWORD` (the password). Configure both only in a
trusted repository whose release branch and workflows are protected. Never
commit either value. The separate signing job runs only on `main` after tests.
When these secrets are absent, sign offline. The workflow never publishes a
debug APK as a fallback.

## Local development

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
the session ignores it. This voice sheet does not use Accessibility or MediaProjection.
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

## IGseek Action in the Assistant (2.4.0)

In the signed-in Assistant open **IGseek Action** or ask
“Открой приложение Заметки и найди яблоки”. For uncommon app names use the
menu or start with “На телефоне:”. Browsers and installed PWAs show an
Android-only notice. A shell preview flag does not enable device control.

* Android matches launcher labels locally and asks you to confirm the app and
  package. **Открыть** launches it without sharing its screen. **С ассистентом**
  requires enabling **IGseek Action** in Android Accessibility.
  After first-time setup return to the Assistant and repeat the request.
* Daily active analysis time (UTC): **Free 10 minutes**, **Pro 3 hours**, **Ultra unlimited**. Only approved model processing is metered by the server, not app selection, local launch, reading or confirming a step. Remaining time is the server snapshot after the latest analyzed screen, not a countdown. Older supported APKs also receive server quota enforcement and the result in the Assistant.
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
