/** Called synchronously only after an explicit composer submission is accepted.
 * Never refocus/blur on later tokens: a reader may already be writing again. */
export function dismissChatKeyboard(field: HTMLTextAreaElement | null): void {
  if (!field || field.ownerDocument.activeElement !== field) return;
  const view = field.ownerDocument.defaultView;
  if (!view) return;
  // A touchscreen laptop with a fine primary pointer should retain ordinary
  // keyboard focus, unless the viewport actually reports an open soft keyboard.
  if (view.matchMedia("(pointer: coarse)").matches ||
      (view.navigator.maxTouchPoints > 0 && field.ownerDocument.documentElement.hasAttribute("data-ig-keyboard-open"))) {
    field.blur();
  }
}
