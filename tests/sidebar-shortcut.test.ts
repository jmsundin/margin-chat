import { expect, test } from "bun:test";
import { isSidebarShortcut, SIDEBAR_ARIA_SHORTCUT, sidebarShortcutLabel } from "../client/src/lib/sidebarShortcut";

const press = (key: string, mods: Partial<Record<"metaKey" | "ctrlKey" | "altKey" | "shiftKey" | "isComposing", boolean>> = {}) =>
  isSidebarShortcut({ key, metaKey: false, ctrlKey: false, altKey: false, shiftKey: false, isComposing: false, ...mods });

test("Cmd+Shift+B or Ctrl+Shift+B is the sidebar shortcut", () => {
  expect(press("B", { metaKey: true, shiftKey: true })).toBe(true);
  expect(press("B", { ctrlKey: true, shiftKey: true })).toBe(true);
  // Chrome on a Mac reports the lower-case letter while Cmd is held.
  expect(press("b", { metaKey: true, shiftKey: true })).toBe(true);
});

test("plain Cmd+B and Ctrl+B are left to the editor's bold", () => {
  expect(press("b", { metaKey: true })).toBe(false);
  expect(press("b", { ctrlKey: true })).toBe(false);
});

test("other combinations are left alone", () => {
  expect(press("b")).toBe(false);
  expect(press("B", { shiftKey: true }), "typing a capital B").toBe(false);
  expect(press("B", { metaKey: true, shiftKey: true, altKey: true })).toBe(false);
  expect(press("B", { ctrlKey: true, shiftKey: true, isComposing: true })).toBe(false);
  expect(press("N", { metaKey: true, shiftKey: true })).toBe(false);
});

test("the label follows the platform and the aria value covers both", () => {
  expect(sidebarShortcutLabel(true)).toBe("⌘⇧B");
  expect(sidebarShortcutLabel(false)).toBe("Ctrl+Shift+B");
  expect(SIDEBAR_ARIA_SHORTCUT).toBe("Meta+Shift+B Control+Shift+B");
});
