/**
 * A phone closes a page that runs out of memory, without warning, and the app then starts again on the document
 * it had open. When that document is a file too large for the device, every start ended the same way and the app
 * could not be used at all. The file being opened is written down until it has been open for a moment; finding
 * that record at the next start means the page never got that far, so the file waits to be asked for.
 */
const KEY = "margin-chat:file-opening";
/** A file that has stayed open this long has opened. */
export const FILE_OPEN_SETTLE_MS = 12000;

type Storage = Pick<globalThis.Storage, "getItem" | "setItem" | "removeItem">;
const storage = (): Storage | null => { try { return window.localStorage; } catch { return null; } };

function recorded(store: Storage | null): string[] {
  try {
    const value = JSON.parse(store?.getItem(KEY) ?? "[]");
    return Array.isArray(value) ? value.filter((path): path is string => typeof path === "string") : [];
  } catch { return []; }
}

function record(store: Storage | null, paths: string[]) {
  try {
    if (paths.length) store?.setItem(KEY, JSON.stringify(paths.slice(-20)));
    else store?.removeItem(KEY);
  } catch { /* Without storage the file simply opens every time. */ }
}

/** The files an earlier page was opening when it closed without warning, read once as this page starts. */
let interrupted: Set<string> | null = null;
function interruptedFiles(store: Storage | null) {
  if (!interrupted) {
    interrupted = new Set(recorded(store));
    // A page put away in the ordinary way opened its files fine.
    try { window.addEventListener("pagehide", () => record(storage(), [])); } catch { /* no window */ }
  }
  return interrupted;
}

/** Whether the page closed without warning the last time this file was being opened here. */
export function fileOpenWasInterrupted(path: string, store: Storage | null = storage()) {
  return interruptedFiles(store).has(path);
}

/** Notes that this file is being opened. Call the result once it has opened, failed, or been left. */
export function beginFileOpen(path: string, store: Storage | null = storage()): () => void {
  interruptedFiles(store).delete(path);
  record(store, [...recorded(store).filter((other) => other !== path), path]);
  let ended = false;
  return () => {
    if (ended) return;
    ended = true;
    record(store, recorded(store).filter((other) => other !== path));
  };
}

/** For tests: forget what this page read at its start. */
export function resetFileOpenGuard() { interrupted = null; }
