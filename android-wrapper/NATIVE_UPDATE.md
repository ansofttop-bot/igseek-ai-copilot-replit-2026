# Native Android release channel

The stable Android app starts with application ID `com.igseek.mobile`
(version 2.2.2, code 7). The Java/Kotlin namespace and voice service classes
remain `com.igseek.app`. Android regards the earlier
`com.igseek.app` installation as a different app; installing the stable build
does not replace, delete or copy its data. Account sign-in/cloud sync is the
supported recovery path for cloud data. Local-only chats, login state, widgets,
alarm and permission state do not transfer across packages. If using the
default digital assistant, select the stable IGseek in Android's settings.

The native launcher alone checks a bounded, fixed HTTPS endpoint after its
launch screen and any biometric lock clear, no more than once per six hours.
Web deployments, WebView messages and model responses are not version signals.

`https://github.com/ansofttop-bot/igseek-ai-copilot-replit-2026/releases/latest/download/android-update.json`

The envelope has exactly two fields, canonical Base64 strings:

    {"payloadB64":"...","signatureB64":"..."}

The signature is SHA256withRSA over the exact UTF-8 bytes of
`IGseek Android update manifest v1\n` followed immediately by the decoded
payload bytes. Verify against the currently installed package's single RSA
signing certificate **before** accepting any payload data. The signed payload:

- schemaVersion (integer 1)
- packageName (`com.igseek.mobile`)
- versionCode (integer, greater than installed, at most 2100000000)
- versionName (2–4 nonempty dotted numeric components, at most 6 digits each)
- minSdk (integer, between 24 and device SDK)
- sha256 and signerSha256 (each 64 lowercase hex characters; signer digest must
  be the digest of the installed certificate)
- sizeBytes (integer, 1 through 100 MiB)
- apkUrl (exact repo release asset
  `/releases/download/android-v<versionName>-<versionCode>/IGseek-<versionName>-<versionCode>.apk`)
- releaseNotes (optional text, at most 1500 characters)

The versioned APK must agree on package name, version code and name, minSdk,
file size and certificate. The entire binary is verified against the signed
digest, including bytes copied into the installer. Multiple signers and
certificate rotation are intentionally unsupported by this first protocol.
A previously verified newer version prevents a signed rollback from being
advertised. A missing, incompatible, invalid or unsigned manifest is ignored.
The updater never accepts an APK or manifest endpoint supplied by JavaScript.
The WebView popup also never executes a parsed Android intent: ordinary
web authentication stays in its bridge-free window, mail/phone links use
new harmless system intents, and installer/settings/file/content links
are blocked. Only the native updater opens Android installation settings.

The only accepted redirects are exact versioned manifest aliases in the same
GitHub repository and HTTPS GitHub release asset hosts. Size, time, redirect
count and download progress are bounded. Downloads stay in private application
cache and are removed after cancellation/completion. Android's system installer
performs its own final cryptographic verification. A verified download is not
automatically installed. The user must choose Install; if necessary, open the
Android source-installation settings and choose Install again. Android shows
the system confirmation UI; abort, failed verification or a denied permission
leaves the installed application in place. Never uninstall an existing build
to bypass a signing mismatch.

## Verification

The instrumentation test `NativeUpdateTest` generates ephemeral RSA keys
in memory only, tests authenticated metadata and negative cases, strict
redirect validation, transfer size/digest checks, and separated native
package/receiver privacy. It never uses the production signer or release
endpoint.

For a **disposable Android emulator only**:

    gradle -p android-wrapper connectedDebugAndroidTest
    bash android-wrapper/scripts/assist-emulator-smoke.sh path/to/stable-debug.apk
    bash android-wrapper/scripts/native-update-emulator-smoke.sh legacy-debug.apk stable-v7-debug.apk stable-next-debug.apk

The migration smoke script checks both packages and distinct UIDs, the exact
same certificate for the two stable test builds, and preserved private marker
files and UIDs before/after updating the stable package. It does not exercise
the live release endpoint or system confirmation popup; on a real test device
additionally confirm unknown-source denial, approval, Cancel in Android's
dialog, and a successful same-signer in-place update using an authorized test
release. No scripts remove the legacy app from a personal phone. Do not
publish a release or signed metadata until the stable signing key and release
assets have been verified.
