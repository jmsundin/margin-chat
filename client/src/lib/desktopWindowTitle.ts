import { useEffect } from "react";
import { isDesktopApp } from "./platform";

/**
 * The desktop window's title, like Obsidian's: the open note, then the vault folder, so the title bar
 * (and the Dock's window list) always says which vault is open. The web keeps its own tab title.
 */
export function desktopWindowTitle(documentTitle: string | null | undefined, vaultName: string | null | undefined): string {
  return [documentTitle?.trim() || null, vaultName?.trim() || null, "Margin Chat"].filter(Boolean).join(" - ");
}

export function useDesktopWindowTitle(documentTitle: string | null | undefined, vaultName: string | null | undefined) {
  useEffect(() => {
    if (!isDesktopApp()) return;
    document.title = desktopWindowTitle(documentTitle, vaultName);
  }, [documentTitle, vaultName]);
}
