import type { PdfOutlineEntry } from "./pdfOutline";

/**
 * Contents found in a PDF's printed table of contents (for a scan with no bookmarks) are saved with
 * the vault, in a small file beside the vault's other housekeeping, so every device shows them
 * without finding them again (and without asking AI again). This device also keeps a copy so the
 * Contents tab fills at once and works offline.
 *
 * Each copy remembers the PDF's size: a different file saved under the same name has different
 * pages, so its old contents are not shown for it.
 */
export interface PdfFoundContents { size: number; savedAt: number; entries: PdfOutlineEntry[] }

/** Where a PDF's found contents live in the vault. It follows the PDF's path, so every device finds the same file. */
export function pdfFoundContentsPath(pdfPath: string) {
  return `.margin-chat/pdf-contents/${pdfPath.normalize("NFC")}.json`;
}

export function encodePdfFoundContents(value: PdfFoundContents) {
  return JSON.stringify({ version: 1, size: value.size, savedAt: value.savedAt, entries: value.entries });
}

const MAX_ENTRIES = 5_000;

function readEntries(raw: unknown, counted: { n: number }, depth = 0): PdfOutlineEntry[] | null {
  if (!Array.isArray(raw) || depth > 8) return null;
  const entries: PdfOutlineEntry[] = [];
  for (const item of raw) {
    if (!item || typeof item !== "object" || ++counted.n > MAX_ENTRIES) return null;
    const entry = item as Record<string, unknown>;
    if (typeof entry.title !== "string") return null;
    const page = typeof entry.page === "number" && Number.isFinite(entry.page) ? entry.page : null;
    const top = typeof entry.top === "number" && Number.isFinite(entry.top) ? entry.top : null;
    const items = entry.items === undefined ? [] : readEntries(entry.items, counted, depth + 1);
    if (!items) return null;
    entries.push({ id: typeof entry.id === "string" ? entry.id : `found-${counted.n}`, title: entry.title, page, top,
      bold: entry.bold === true, italic: entry.italic === true, items });
  }
  return entries;
}

/** Reads a saved copy; anything malformed is treated as no copy. */
export function decodePdfFoundContents(text: string | null | undefined): PdfFoundContents | null {
  if (!text) return null;
  let parsed: unknown;
  try { parsed = JSON.parse(text); } catch { return null; }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return null;
  const value = parsed as Record<string, unknown>;
  if (value.version !== 1 || typeof value.size !== "number") return null;
  const entries = readEntries(value.entries, { n: 0 });
  if (!entries?.length) return null;
  const savedAt = Number(value.savedAt);
  return { size: value.size, savedAt: Number.isFinite(savedAt) && savedAt > 0 ? savedAt : 0, entries };
}

/** The copy that fits this PDF and was saved last; this device's own wins a tie. */
export function pickPdfFoundContents(size: number, local: PdfFoundContents | null, vault: PdfFoundContents | null): PdfFoundContents | null {
  const fits = (copy: PdfFoundContents | null) => copy && copy.size === size ? copy : null;
  const mine = fits(local), theirs = fits(vault);
  if (!mine) return theirs;
  if (!theirs) return mine;
  return theirs.savedAt > mine.savedAt ? theirs : mine;
}

const localKey = (pdfPath: string, size: number) => `margin-chat:pdf-found-contents:${pdfPath}:${size}`;

/** This device's copy. Before contents synced it was a bare list of entries under the same name. */
export function loadLocalPdfFoundContents(pdfPath: string, size: number): PdfFoundContents | null {
  let text: string | null;
  try { text = localStorage.getItem(localKey(pdfPath, size)); } catch { return null; }
  if (!text) return null;
  const wrapped = decodePdfFoundContents(text);
  if (wrapped) return wrapped;
  try {
    const entries = readEntries(JSON.parse(text), { n: 0 });
    return entries?.length ? { size, savedAt: 0, entries } : null;
  } catch { return null; }
}

export function saveLocalPdfFoundContents(pdfPath: string, value: PdfFoundContents) {
  try { localStorage.setItem(localKey(pdfPath, value.size), encodePdfFoundContents(value)); }
  catch { /* Without room here the vault's copy still holds it. */ }
}
