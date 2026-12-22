import type { PDFDocumentProxy } from "pdfjs-dist";
import { pdfPageText } from "./vaultFileDocuments";

type Pdfjs = typeof import("pdfjs-dist");

let pdfjs: Promise<Pdfjs> | null = null;

/**
 * pdf.js loads the first time a PDF opens, with its worker beside it. The
 * legacy build carries polyfills for browser features newer than Safari and
 * the desktop app's Chromium (such as Map.getOrInsertComputed).
 */
export function loadPdfjs(): Promise<Pdfjs> {
  pdfjs ??= Promise.all([import("pdfjs-dist/legacy/build/pdf.mjs") as Promise<Pdfjs>, import("pdfjs-dist/legacy/build/pdf.worker.min.mjs?url")]).then(([module, worker]) => {
    module.GlobalWorkerOptions.workerSrc = worker.default;
    return module;
  }).catch((error) => {
    pdfjs = null;
    throw error;
  });
  return pdfjs;
}

export interface OpenedPdf {
  pdf: PDFDocumentProxy;
  /** Frees the document and its worker. */
  close(): void;
}

export async function openPdf(blob: Blob): Promise<OpenedPdf> {
  const module = await loadPdfjs();
  const task = module.getDocument({ data: new Uint8Array(await blob.arrayBuffer()) });
  try {
    return { pdf: await task.promise, close: () => void task.destroy() };
  } catch (error) {
    void task.destroy();
    throw error;
  }
}

const textCache = new Map<string, Promise<string[]>>();
const TEXT_CACHE_LIMIT = 8;

/** PDFs a viewer has open right now, by vault path. */
const openDocuments = new Map<string, PDFDocumentProxy>();

/**
 * The viewer lends its open PDF, so its text is read from that one instead of loading the whole file a second
 * time. A large book opened twice is more than a phone's browser will hold: the page is closed and reloaded.
 * Returns what to call when the viewer lets the PDF go.
 */
export function shareOpenPdf(key: string, pdf: PDFDocumentProxy): () => void {
  openDocuments.set(key, pdf);
  return () => { if (openDocuments.get(key) === pdf) openDocuments.delete(key); };
}

async function pageTexts(pdf: PDFDocumentProxy): Promise<string[]> {
  const texts: string[] = [];
  for (let number = 1; number <= pdf.numPages; number += 1) {
    const page = await pdf.getPage(number);
    texts.push(pdfPageText((await page.getTextContent()).items as Array<{ str?: string; hasEOL?: boolean }>));
    // The viewer cleans up the pages it draws itself; a page being drawn refuses, and is left to it.
    try { page.cleanup(); } catch { /* still drawing */ }
  }
  return texts;
}

function cached(cacheKey: string, read: () => Promise<string[]>): Promise<string[]> {
  let pages = textCache.get(cacheKey);
  if (!pages) {
    pages = read();
    pages.catch(() => textCache.delete(cacheKey));
    textCache.set(cacheKey, pages);
    while (textCache.size > TEXT_CACHE_LIMIT) textCache.delete(textCache.keys().next().value!);
  }
  return pages;
}

/**
 * Each page's text of a PDF that is open in a viewer, read from the viewer's own copy; null when it isn't open.
 * Nothing is loaded from the vault for it.
 */
export function readOpenPdfPages(key: string): Promise<string[]> | null {
  const pdf = openDocuments.get(key);
  if (!pdf) return null;
  return cached(`${key}\0open:${pdf.fingerprints[0] ?? ""}:${pdf.numPages}`, () => pageTexts(pdf));
}

/** Each page's text, as the viewer's text layer shows it. Kept for the last few files read. */
export function readPdfPages(key: string, blob: Blob): Promise<string[]> {
  const read = () => cached(`${key}\0${blob.size}`, async () => {
    const { pdf, close } = await openPdf(blob);
    try {
      return await pageTexts(pdf);
    } finally {
      close();
    }
  });
  // The viewer may close its copy part-way through; the file itself is read then.
  return readOpenPdfPages(key)?.catch(read) ?? read();
}
