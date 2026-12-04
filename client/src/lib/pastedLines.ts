/**
 * Lines pasted from the clipboard, so line authorship credits them to "Pasted"
 * rather than to the member: pasting is how they bring in text they didn't
 * write. The editor notes each paste here; every cloud save sends the hashes of
 * the lines pasted into each document, and the server credits a new line to
 * "Pasted" only when its whole text is one of them. A line the member then
 * edits no longer matches, so it becomes theirs.
 *
 * Text copied or cut inside Margin Chat's own document editors and pasted back
 * is the member moving their own text around, so it isn't noted.
 *
 * Only hashes are kept (in this browser, for a few days), never the text. If
 * they're lost before a save reaches the server, the lines are the member's,
 * which protects them from connected apps: the safe direction.
 */

const STORAGE_KEY = "margin-chat:pasted-lines";
/** Long enough for a save made offline to reach the server; after that a line typed to match isn't a paste. */
const KEEP_MS = 3 * 24 * 60 * 60 * 1000;
const MAX_LINES = 1000;
const EDITOR_SELECTOR = ".cm-editor, .ProseMirror";

type Entry = [documentId: string, hash: string, at: number];

let entries: Entry[] | null = null;
let copiedHere: string | null = null;
/** Pastes still being hashed: a save waits for them, so a paste and the save right after it agree. */
let pending: Promise<unknown> = Promise.resolve();
const listeners = new Set<() => void>();

const normalize = (text: string) => text.replace(/\r\n?/gu, "\n").trim();

function load(): Entry[] {
  if (entries) return entries;
  entries = [];
  try {
    const stored = JSON.parse(window.localStorage.getItem(STORAGE_KEY) ?? "[]");
    if (Array.isArray(stored)) {
      entries = stored.filter((entry): entry is Entry => Array.isArray(entry) && typeof entry[0] === "string"
        && typeof entry[1] === "string" && /^[a-f0-9]{64}$/u.test(entry[1]) && Number.isFinite(entry[2]));
    }
  } catch { /* nothing remembered: pastes before this visit count as the member's */ }
  return entries;
}

function prune(now = Date.now()) {
  const kept = load().filter((entry) => now - entry[2] < KEEP_MS);
  entries = kept.slice(-MAX_LINES);
}

function save() {
  try { window.localStorage.setItem(STORAGE_KEY, JSON.stringify(entries ?? [])); } catch { /* kept for this visit */ }
}

async function sha256Hex(text: string) {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}

/** The lines of pasted text, as the server splits a block's Markdown; blank lines aren't anyone's. */
export function pastedLineTexts(text: string) {
  return text.split("\n").map((line) => line.endsWith("\r") ? line.slice(0, -1) : line).filter((line) => line.trim());
}

/**
 * The member pasted `text` into a document. Text they copied or cut inside a
 * Margin Chat document is their own text moving, so it's left as theirs.
 */
export function notePaste(documentId: string, text: string): Promise<void> {
  if (!documentId || !text || (copiedHere !== null && normalize(text) === copiedHere)) return Promise.resolve();
  const work = recordPaste(documentId, text).catch(() => undefined);
  pending = Promise.all([pending, work]);
  return work;
}

async function recordPaste(documentId: string, text: string) {
  const lines = pastedLineTexts(text);
  if (!lines.length || !globalThis.crypto?.subtle) return;
  const hashes = await Promise.all([...new Set(lines)].map(sha256Hex));
  prune();
  const now = Date.now();
  const list = load();
  for (const hash of hashes) {
    const index = list.findIndex((entry) => entry[0] === documentId && entry[1] === hash);
    if (index >= 0) list.splice(index, 1);
    list.push([documentId, hash, now]);
  }
  entries = list.slice(-MAX_LINES);
  save();
  listeners.forEach((listener) => listener());
}

/** The member copied or cut `text` inside a Margin Chat document. */
export function noteCopiedHere(text: string) {
  const normalized = normalize(text);
  copiedHere = normalized || null;
}

/** Copies and cuts in either document editor, from the keyboard, the browser menu or the app's own menu. */
let installed = false;
export function watchEditorCopies() {
  if (installed || typeof document === "undefined") return;
  installed = true;
  const onCopy = (event: ClipboardEvent) => {
    const target = event.target instanceof Node ? (event.target instanceof Element ? event.target : event.target.parentElement) : null;
    if (!target?.closest(EDITOR_SELECTOR)) {
      // Copied anywhere else (an AI answer, another app's page): a paste of it is pasted text.
      copiedHere = null;
      return;
    }
    const text = event.clipboardData?.getData("text/plain") || window.getSelection()?.toString() || "";
    noteCopiedHere(text);
  };
  document.addEventListener("copy", onCopy);
  document.addEventListener("cut", onCopy);
}

/** Hashes of lines pasted into each document recently, sent with every cloud save. */
export async function pastedLinesForSave(): Promise<Record<string, string[]> | null> {
  await pending;
  prune();
  const list = load();
  if (!list.length) return null;
  const byDocument: Record<string, string[]> = {};
  for (const [documentId, hash] of list) (byDocument[documentId] ??= []).push(hash);
  return byDocument;
}

/** Whether a line (by the first characters of its SHA-256) was pasted into this document recently. */
export function isPastedLine(documentId: string, shortHash: string) {
  if (!shortHash) return false;
  return load().some((entry) => entry[0] === documentId && entry[1].startsWith(shortHash) && Date.now() - entry[2] < KEEP_MS);
}

export function subscribePastedLines(listener: () => void) {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

/** For tests. */
export function resetPastedLines() {
  entries = [];
  copiedHere = null;
  save();
}
