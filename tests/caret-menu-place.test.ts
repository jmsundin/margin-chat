import { describe, expect, test } from "bun:test";
import { CARET_MENU_HEIGHT, placeCaretMenu } from "../client/src/lib/typingArea";

describe("a menu at the caret opens where it has room", () => {
  test("under the line when it fits there whole", () => {
    expect(placeCaretMenu({ lineTop: 100, lineBottom: 124, visibleTop: 0, visibleBottom: 600 })).toEqual({ above: false, maxHeight: CARET_MENU_HEIGHT });
  });
  test("over the line when the keyboard leaves more room there", () => {
    expect(placeCaretMenu({ lineTop: 330, lineBottom: 354, visibleTop: 50, visibleBottom: 409 })).toEqual({ above: true, maxHeight: CARET_MENU_HEIGHT });
  });
  test("under a line near the top even when it doesn't fit whole, and only as tall as the room", () => {
    // Jon's iPhone 12-17: the line sat 240px down with the screen's top just above it; the list opened over it and was cut off.
    const placed = placeCaretMenu({ lineTop: 215, lineBottom: 239, visibleTop: 140, visibleBottom: 409 });
    expect(placed).toEqual({ above: false, maxHeight: 162 });
  });
  test("never taller than the side it opens on", () => {
    expect(placeCaretMenu({ lineTop: 300, lineBottom: 324, visibleTop: 100, visibleBottom: 409 })).toEqual({ above: true, maxHeight: 192 });
  });
});
