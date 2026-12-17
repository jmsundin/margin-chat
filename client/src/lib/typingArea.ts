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

/** The tallest a menu at the caret gets, and the least room it is squeezed into. */
export const CARET_MENU_HEIGHT = 264;
const CARET_MENU_LEAST = 96;
const CARET_MENU_GAP = 8;

/**
 * Whether a menu at the caret (the `/` commands, the `[[` links) opens under its line or over it, and
 * how tall it may be: under the line when it fits there whole, otherwise on whichever side has more
 * room, and never taller than that room, so the screen's edge or the keyboard never cuts it off.
 * `visibleTop` and `visibleBottom` bound the part of the page the writer can see.
 */
export function placeCaretMenu({ lineTop, lineBottom, visibleTop, visibleBottom, wanted = CARET_MENU_HEIGHT }:
  { lineTop: number; lineBottom: number; visibleTop: number; visibleBottom: number; wanted?: number }) {
  const below = visibleBottom - lineBottom - CARET_MENU_GAP;
  const over = lineTop - visibleTop - CARET_MENU_GAP;
  const above = below < wanted && over > below;
  return { above, maxHeight: Math.round(Math.min(wanted, Math.max(CARET_MENU_LEAST, above ? over : below))) };
}
