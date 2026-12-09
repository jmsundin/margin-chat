import { describe, expect, test } from "bun:test";
import { desktopWindowTitle } from "../client/src/lib/desktopWindowTitle";

describe("desktop window title", () => {
  test("names the open note and the vault folder, like Obsidian", () => {
    expect(desktopWindowTitle("Hallmarks of aging", "Longevity")).toBe("Hallmarks of aging - Longevity - Margin Chat");
  });
  test("leaves out what isn't there", () => {
    expect(desktopWindowTitle("Notes", null)).toBe("Notes - Margin Chat");
    expect(desktopWindowTitle("  ", "Vault")).toBe("Vault - Margin Chat");
    expect(desktopWindowTitle(null, undefined)).toBe("Margin Chat");
  });
});
