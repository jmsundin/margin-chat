/**
 * The lowest point of the page a writer can still see while typing on a phone: the visible
 * viewport's bottom (the software keyboard covers the rest), or the top of our own bars that ride
 * on the keyboard (the writing bar, the programming keys), whichever is higher.
 */
export function typingAreaBottom(win: Window = window) {
  const viewport = win.visualViewport;
  let bottom = viewport ? viewport.offsetTop + viewport.height : win.innerHeight;
  for (const bar of win.document.querySelectorAll<HTMLElement>("[data-mobile-keyboard-bar], [data-code-key-bar]")) {
    const rect = bar.getBoundingClientRect();
    if (rect.height > 0 && rect.top < bottom) bottom = rect.top;
  }
  return bottom;
}

/** The highest visible point: the top of the visible viewport (iOS can scroll the window under the keyboard). */
export function typingAreaTop(win: Window = window) {
  return Math.max(0, win.visualViewport?.offsetTop ?? 0);
}
