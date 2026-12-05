#!/usr/bin/env bash
# Apply queued patches (patches/*.patch) to the working tree before the Vercel
# build. src/routes/app.tsx is a ~628 KB blob that the assistant's GitHub API
# tooling cannot push in one payload, so targeted changes travel as small
# unified diffs in patches/ and are applied HERE, at build time, in lexical
# order (001, 002, ...). The repo's app.tsx blob stays untouched; the DEPLOYED
# bundle always contains the queued changes.
#
# Safety: every patch is checked first (git apply --check); one that no longer
# applies (already squashed into the blob by a maintainer, or conflicting with
# a newer direct edit) is skipped with a build-log warning and never fails the
# deploy. The script always exits 0.

set -uo pipefail

shopt -s nullglob
patches=(patches/*.patch)

if [ ${#patches[@]} -eq 0 ]; then
  echo "[apply-queued-patches] no queued patches — nothing to do"
  exit 0
fi

for p in "${patches[@]}"; do
  if command -v git >/dev/null 2>&1 && git rev-parse --is-inside-work-tree >/dev/null 2>&1; then
    if git apply --check "$p" 2>/dev/null; then
      if git apply "$p"; then
        echo "[apply-queued-patches] applied $p"
        continue
      fi
      echo "[apply-queued-patches] WARNING: git apply failed for $p — skipping"
    else
      echo "[apply-queued-patches] WARNING: $p does not apply (already applied or conflict) — skipping"
    fi
  fi
  # Fallback for build environments without git metadata.
  if command -v patch >/dev/null 2>&1; then
    if patch -p1 --dry-run --silent < "$p" >/dev/null 2>&1; then
      if patch -p1 < "$p" >/dev/null; then
        echo "[apply-queued-patches] applied $p (patch(1) fallback)"
        continue
      fi
    fi
    echo "[apply-queued-patches] WARNING: $p not applicable via patch(1) either — skipping"
  fi
done


# ---------------------------------------------------------------------------
# Structural transforms. The chat-handler hardening (tool-call argument
# repair + error-stream fixes) travels as a verified transformer, not a
# unified diff: chat.ts is a ~180 KB source that cannot be pushed in one
# payload, and a diff's context lines proved too fragile (a single drifted
# space made the patch warn-skip silently). The transformer checks every
# replacement count and fails the build loudly on drift, so a half-patched
# chat handler can never ship. It is idempotent and safe to re-run.
if [ -f scripts/apply-chat-hardening.mjs ]; then
  if command -v node >/dev/null 2>&1; then
    node scripts/apply-chat-hardening.mjs || exit 1
  else
    echo "[apply-queued-patches] WARNING: node not found — skipping chat hardening transformer"
  fi
fi

# ---------------------------------------------------------------------------
# Stage 14 transformer (welcome chips removal, hero composer tuning, plus
# launcher unification in the active chat, welcomeCards preference drop) —
# same verified transformer contract as the chat hardening above: sha256-
# checked before/after states, exact occurrence counts, idempotent, loud on
# drift. The unified-diff delivery of these UI edits kept losing single
# context-row marker spaces in transit, so the changes ride the transformer
# pipeline instead.
if [ -f scripts/apply-stage14.mjs ]; then
  if command -v node >/dev/null 2>&1; then
    node scripts/apply-stage14.mjs || exit 1
  else
    echo "[apply-queued-patches] WARNING: node not found — skipping stage 14 transformer"
  fi
fi

# ---------------------------------------------------------------------------
# Stage 15 transformer (modest welcome starter chips are back: one centered
# row of compact pills under the hero composer, fill-and-focus on click,
# caption + web keyboard hint; BUILD_ID bump for cache purge) — same
# verified transformer contract as above: sha256-checked before/after
# states, exact occurrence counts, idempotent, loud on drift.
if [ -f scripts/apply-stage15.mjs ]; then
  if command -v node >/dev/null 2>&1; then
    node scripts/apply-stage15.mjs || exit 1
  else
    echo "[apply-queued-patches] WARNING: node not found — skipping stage 15 transformer"
  fi
fi

exit 0
