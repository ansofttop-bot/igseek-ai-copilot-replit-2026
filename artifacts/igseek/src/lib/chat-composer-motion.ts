/** Native soft keyboards should insert a paragraph on the multiline Enter key.
 * Our Android WebView can report a fine pointer or no touch points while a
 * keyboard is active. Its runtime/UA are additional signals, not replacements
 * for the viewport and touch checks used on the web. */
function isNativeMobileEditor(field: HTMLTextAreaElement): boolean {
  const view = field.ownerDocument.defaultView;
  if (!view) return false;
  const root = field.ownerDocument.documentElement;
  const ua = view.navigator.userAgent;
  return root.dataset.runtime === "apk" ||
    root.hasAttribute("data-ig-keyboard-open") ||
    /Android|iPhone|iPad|iPod|IGseekAndroidApp|IGseekNative|IGseekAPK/i.test(ua) ||
    (/Macintosh/i.test(ua) && view.navigator.maxTouchPoints > 1) ||
    view.matchMedia("(pointer: coarse)").matches;
}

/** A browser/IME may signal a candidate-confirming Enter as legacy code 229. */
export function isComposingTextareaKey(event: KeyboardEvent, composing = false): boolean {
  return composing || event.isComposing || event.keyCode === 229;
}

/** Enter submits only on a desktop-style keyboard. Shift+Enter stays multiline,
 * and explicit Ctrl/Meta+Enter remains a hardware-keyboard shortcut on any host.
 * Let the native textarea handle line insertion; don't manually modify its
 * value or move the caret, especially during IME composition. */
export function shouldSubmitTextareaOnEnter(event: KeyboardEvent, field: HTMLTextAreaElement, composing = false): boolean {
  if (event.key !== "Enter" || event.shiftKey || event.altKey || isComposingTextareaKey(event, composing)) return false;
  if (event.ctrlKey || event.metaKey) return true;
  const view = field.ownerDocument.defaultView;
  return !!view && view.navigator.maxTouchPoints === 0 && !isNativeMobileEditor(field);
}

/** Called synchronously only after an explicit composer submission is accepted.
 * Never refocus/blur on later tokens: a reader may already be writing again. */
export function dismissChatKeyboard(field: HTMLTextAreaElement | null): void {
  if (!field || field.ownerDocument.activeElement !== field) return;
  // A touchscreen laptop with a fine primary pointer should retain ordinary
  // keyboard focus, unless the viewport actually reports an open soft keyboard.
  if (isNativeMobileEditor(field)) field.blur();
}
