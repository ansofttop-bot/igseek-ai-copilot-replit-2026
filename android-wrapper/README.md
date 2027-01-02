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

## IGseek Action in the Assistant (2.5.0)

In the signed-in Assistant choose **IGseek Action** or name an installed app
in a request such as “Открой приложение Заметки и найди яблоки”. The APK
resolves launcher labels locally and asks you to choose between ambiguous
matches. A launch-only request opens the app without inspecting its screen.
Enable **IGseek Action** in Android Accessibility to operate the app. Return
to the Assistant after setup and repeat the request. Browsers and PWAs
cannot enable device control.

* The service shares the goal, application label, sanitized visible elements
  and bounded progress with IGseek and the selected AI provider. Ordinary
  navigation runs automatically. Confirm important changes in the native
  panel. **Стоп** ends the session. Check the result in the Assistant.
* For supported text fields, request the exact text to enter. An explicit
  conversation request in a supported AI app allows generated messages.
  Each exchange requires a verified echo and a new reply. Uncertain delivery
  stops automatic resubmission.
* On Android 14 and later, ask for visual mode or a swipe in the selected app.
  A screen with no accessible controls can also offer this mode. Approve a
  single window for this task. Captured pixels stay on the device. The model
  receives recognized labels, color regions, normalized boxes and movement
  hints. Avoid confidential screens. Recognition works best with Latin
  text and distinct colors. A color region alone gives no reliable indication
  of what a control does.
* The visual planner can propose one tap, hold, linear swipe or pair of
  simultaneous contacts per observation. Each contact lasts 45–1500 ms.
  Coordinates use thousandths of the window from the top left, with a
  2.5% inset. The host checks the window, target and overlays again.
  Ambiguous gestures require one-time approval. Automatic game controls
  require a game classified by Android, an explicit game task and a
  recognized control. There is no continuous controller or guarantee
  of real-time combat. Some apps do not expose a usable window or permit
  injected gestures. Protected windows remain unavailable.
* The planner can forecast up to six dependent checkpoints. Only a
  matching Android action receipt followed by new visible evidence advances
  a checkpoint. Changed targets, missing controls or unexpected screens
  trigger a fresh decision. Earlier APKs keep the accessibility protocol.
* Daily active server planning limits are **Free 10 minutes**, **Pro 3 hours**
  and **Ultra unlimited**. Days reset at 00:00 UTC. The server meters each
  decision, including queued transitions. Local capture, user review and
  waiting for the next screen are excluded. See [metering](../docs/action-time-quotas.md).
* A session expires after ten minutes. Locking the device, leaving the
  selected app or closing the requesting document ends the session.
  Disable the service in Accessibility to revoke access. Review applicable
  distribution policies and accessibility declarations before release.

Use disposable accounts and synthetic data for manual checks. Switch apps
before approving a proposal, cancel during analysis and verify no delayed
gesture runs. The Android 14 workflow exercises a separate test-only app via
the WebView bridge and an unlabeled Canvas via real touch events. Browser
tests exercise the Assistant and compiled API with synthetic model and
device responses. Neither test uses a live game or external chat account.
