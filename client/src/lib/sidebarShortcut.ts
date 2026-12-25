import { isApplePlatform } from "./workspaceViewShortcuts";

type ShortcutEvent = Pick<KeyboardEvent, "key" | "metaKey" | "ctrlKey" | "altKey" | "shiftKey" | "isComposing">;

/**
 * ⌘⇧B (Ctrl+Shift+B) shows or hides the left sidebar. Plain ⌘B / Ctrl+B is not ours:
 * it belongs to the editor, where it makes the selected text bold.
 */
export function isSidebarShortcut(event: ShortcutEvent): boolean {
  if (!(event.metaKey || event.ctrlKey) || !event.shiftKey || event.altKey || event.isComposing) return false;
  return event.key.toLowerCase() === "b";
}

/** "⌘⇧B" on Apple platforms, "Ctrl+Shift+B" elsewhere. */
export function sidebarShortcutLabel(apple = isApplePlatform()): string {
  return apple ? "⌘⇧B" : "Ctrl+Shift+B";
}

/** The value for aria-keyshortcuts, covering both platforms. */
export const SIDEBAR_ARIA_SHORTCUT = "Meta+Shift+B Control+Shift+B";
