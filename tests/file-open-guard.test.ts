import { beforeEach, expect, test } from "bun:test";
import { beginFileOpen, fileOpenWasInterrupted, resetFileOpenGuard } from "../client/src/lib/fileOpenGuard";

function memoryStorage() {
  const values = new Map<string, string>();
  return { getItem: (key: string) => values.get(key) ?? null, setItem: (key: string, value: string) => { values.set(key, value); },
    removeItem: (key: string) => { values.delete(key); } };
}

beforeEach(() => resetFileOpenGuard());

test("a file that was being opened when the page closed without warning is not opened again by itself", () => {
  const storage = memoryStorage();
  expect(fileOpenWasInterrupted("Books/Large.pdf", storage)).toBe(false);
  beginFileOpen("Books/Large.pdf", storage);
  // The page is closed by the phone here: nothing ends the open. The next page starts.
  resetFileOpenGuard();
  expect(fileOpenWasInterrupted("Books/Large.pdf", storage)).toBe(true);
  expect(fileOpenWasInterrupted("Books/Other.pdf", storage)).toBe(false);
  // Asking for it opens it, and once it has opened the next start opens it as usual.
  const opened = beginFileOpen("Books/Large.pdf", storage);
  expect(fileOpenWasInterrupted("Books/Large.pdf", storage)).toBe(false);
  opened();
  resetFileOpenGuard();
  expect(fileOpenWasInterrupted("Books/Large.pdf", storage)).toBe(false);
});

test("a file that opened, failed or was left is opened as usual next time", () => {
  const storage = memoryStorage();
  const first = beginFileOpen("a.pdf", storage);
  const second = beginFileOpen("b.png", storage);
  first(); first();
  resetFileOpenGuard();
  expect(fileOpenWasInterrupted("a.pdf", storage)).toBe(false);
  expect(fileOpenWasInterrupted("b.png", storage)).toBe(true);
  second();
  expect(storage.getItem("margin-chat:file-opening")).toBeNull();
});

test("storage that can't be read never keeps a file from opening", () => {
  const broken = { getItem() { throw new Error("blocked"); }, setItem() { throw new Error("blocked"); }, removeItem() { throw new Error("blocked"); } };
  expect(fileOpenWasInterrupted("a.pdf", broken)).toBe(false);
  expect(() => beginFileOpen("a.pdf", broken)()).not.toThrow();
});
