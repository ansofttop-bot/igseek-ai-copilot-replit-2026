---
name: Interface change scope
description: User feedback on broad visual changes to IGseek
---

The user said the previous interface changes severely harmed the UI and asked to remove them. For subsequent feature work, preserve the established interface and limit visual changes to the feature's own surface unless the user explicitly requests a redesign.

**Why:** The user explicitly rejected the previous broad interface changes.

**How to apply:** Do not bundle global styling, chat-header redesigns or decorative visual effects into functional improvements. Use checkpoints for a requested rollback rather than overwriting unrelated changes.

New web features must not be silently excluded from APK mode just because the APK has a different shell.

**Why:** The user expects the APK to show website updates because it displays the same site, and reported the missing assistant as a bug.

**How to apply:** Keep new feature entry points and rendering available in both runtimes. Adapt mobile layout and report unsupported WebView capabilities explicitly instead of hiding the whole feature.
