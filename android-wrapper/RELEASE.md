# Permanent native Android releases (owner-controlled)

The existing Android WebView workflow remains **debug/test-only**. Do not send a
debug artifact as an in-place update. The new permanent application ID
`com.igseek.mobile` starts with 2.2.2, code 7. The old `com.igseek.app` can stay
installed beside the new app. Do not overwrite or uninstall it, and do not
promise that isolated, unsynced legacy data migrates automatically.

Both new workflows are manual-only, explicit authorization on main, and never
create a release, push code, attach an asset or publish. Actions are pinned to
official exact commits. The unsigned Gradle build runs on its own hosted VM
without the protected environment or release secrets; signing uses a fresh VM
with no build dependencies. It verifies the immutable artifact ID, checksums,
source commit/run, package, version, minimum SDK and absence of an existing
signature or debug flag before alignment or exposure of signing secrets.
The signing script checks the exact aligned bytes again, then verifies the
signed APK's actual SHA-256, package, version, minimum SDK, alignment, one RSA
non-debug signer and v2 signature.

## Protected configuration

The owner separately sets up the permanent authorized RSA key and configures
the `android-release` GitHub environment: required owner reviewers, main-only
deployment branches, no self-approval where supported. The following
configuration belongs **only** in that protected environment (never
repository-level secrets, code, chats or artifacts):

Variables:

- `IGSEEK_ANDROID_RELEASE_PREVIOUS_VERSION_CODE`: verified highest previously
  distributed native code. Initial migration baseline is verified legacy 6;
  increase it after each permanent release and never decrease it.
- `IGSEEK_ANDROID_RELEASE_SIGNER_SHA256`: authorized permanent signing
  certificate pin. After the first release independently compare against its
  installed/distributed APK certificate.

Secrets (configured separately through authorized secret management):

- `IGSEEK_ANDROID_RELEASE_KEYSTORE_BASE64`
- `IGSEEK_ANDROID_RELEASE_STORE_PASSWORD`
- `IGSEEK_ANDROID_RELEASE_KEY_ALIAS`
- `IGSEEK_ANDROID_RELEASE_KEY_PASSWORD`

No workflow generates keys, exports private keys, retrieves credentials into
chat, uses debug signing, or silently changes identity. If the permanent key
is missing or its fingerprint differs, stop. A public repo's CI artifacts may
be accessible to repository readers; signing a candidate is a distribution
decision. Do not treat it as a private file.

## Deliberate build, draft verification, promotion

1. Review the intended native commit and bump versionCode/versionName.
   Dispatch **IGseek signed Android release candidate** with exact versions.
   Its read-only history check rejects stale code or protected baseline
   against all published `android-v<versionName>-<versionCode>` tags. Once a
   native stable channel exists, newest stable native release must be GitHub
   latest; web-only publishes must NOT take over latest. If inconsistent,
   stop and have the owner separately repair release metadata.
2. Before approving the protected signing VM, review the exact source SHA
   and immutable unsigned APK/receipt in the completed build job. After
   signing, review the resulting `IGseek-<versionName>-<versionCode>.apk` and
   candidate-only `candidate.json` (includes sourceCommit/sourceRunId and SHA).
   These are not an update manifest and the CI job does not create a release.
3. Separately authorize the owner to prepare an unpublished stable draft
   in this repository tagged `android-v<versionName>-<versionCode>`, with
   target_commitish exactly the reviewed candidate commit SHA (not "main").
   Attach exactly one asset: the reviewed APK. No other uploaded assets,
   including extra APKs, archives, notes files, or a manifest.
4. Dispatch **IGseek draft Android update manifest** using the draft numeric
   ID and versionName/versionCode, signed APK SHA-256, sourceCommit and
   sourceRunId from the independently reviewed CI receipt. The owner provides
   these values from that receipt; the workflow checks the successful source
   run but does not independently retrieve the CI receipt to establish the
   provided digest. The owner must compare these inputs with the actual
   reviewed artifact, not with an unreviewed download. The workflow verifies
   the intended release draft, existing tag target if present, exactly one
   attached asset (the expected APK), and downloads it with repository read
   authority. It rechecks Android
   package/version/minSdk/size/signer/hash before passing the exact derived
   JSON payload to the protected Java signer, which validates its
   certificate pin and verifies the signature before staging the envelope.
   If a read-only token cannot access the draft, stop; no guessed asset or
   write-token escalation.
5. The separately authorized operator attaches that exact generated
   `android-update.json` to the still-unpublished draft. Immediately before
   publication, confirm that this draft ID, reviewed target commit and tag
   are unchanged and there are exactly two uploaded assets: the canonical
   versioned APK and `android-update.json`. (GitHub's automatic source archive
   links are not uploaded assets.) Download both and compare both SHA-256
   values byte-for-byte with the reviewed CI artifacts, inspect decoded
   payload package/version/minSdk/size/hash, canonical URL, and signer. The CI signature was checked against the
   authorized APK certificate. Never replace an APK or edit a signed payload;
   if either asset changes, restart review. Use one serialized release at a
   time.
6. Only after both exact assets are present and checked may a separately
   authorized operator publish the draft as latest. Confirm GitHub's latest
   release is this exact reviewed native ID and tag, not a web or older release,
   and verify both downloadable assets match the reviewed SHA-256 values.
   Then raise the protected previous-version baseline. The former latest release remains
   available while the draft is prepared. Never replace assets in an already
   published version.

Future permanent-to-permanent updates preserve the same signer, require a
larger code and Android's own installation consent. A controlled physical-device
upgrade and data-preservation check are still required before promising that
experience.

## Manifest protocol

Fixed manifest endpoint: the repository's `/releases/latest/download/android-update.json`.
Envelope fields `payloadB64`, `signatureB64` contain standard Base64 of the
exact UTF-8 payload and RSA PKCS#1 v1.5 SHA-256 signature. Signature covers
literal `IGseek Android update manifest v1\n` (single newline) followed by the
unmodified UTF-8 payload. Payload schemaVersion 1 has packageName, versionCode,
versionName, minSdk, sizeBytes, sha256, signerSha256, apkUrl.
Canonical APK URL is the repository's versioned
`/releases/download/android-v<versionName>-<versionCode>/IGseek-<versionName>-<versionCode>.apk`.
These are protocol templates, not an assurance any release is published.

Offline gate test (no network, production APK or keys):

`python3 -m unittest discover -s android-wrapper/scripts -p test_release_candidate.py`
