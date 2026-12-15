import type { PdfOutlineEntry } from "./pdfOutline";

/**
 * Contents for a PDF that has no bookmarks of its own: the table of contents printed on its
 * first pages, read line by line, with each entry's printed page number turned into the PDF
 * page it is really on (a scanned book's page 1 is rarely the file's page 1).
 */

/** One line of a printed table of contents. */
export interface PrintedContentsEntry {
  title: string;
  /** The page number as printed: "5", or "xi" for front matter. */
  printed: string;
  /** 1 for a chapter or part, 2 for its sections, and so on. */
  level: number;
}

/** Where to look for a printed table of contents. */
export const PRINTED_CONTENTS_SEARCH_PAGES = 30;

const ROMAN = /^[ivxlcdm]{1,7}$/iu;
// "Title ........ 12", "Title . . . 12", "Title 12", "1.2 Title xi"
const LINE = /^(.*?\p{L}.*?)(?:\s*(?:[.·•…_]\s*){2,}\s*|\s+)(\d{1,4}|[ivxlcdm]{1,7})\s*$/iu;
const NUMBERED = /^(?:(?:chapter|part|appendix|section|lesson|unit)\s+[\dA-Z]+\b|(?:\d+|[A-Z])(?:\.\d+)+\.?\s|\d+\.?\s+\p{L})/iu;

function romanValue(text: string) {
  const values: Record<string, number> = { i: 1, v: 5, x: 10, l: 50, c: 100, d: 500, m: 1000 };
  let total = 0;
  const letters = text.toLowerCase();
  for (let index = 0; index < letters.length; index += 1) {
    const value = values[letters[index]];
    const next = values[letters[index + 1]] ?? 0;
    total += value < next ? -value : value;
  }
  return total;
}

function levelOfNumbering(title: string) {
  if (/^(?:part)\s/iu.test(title)) return 1;
  if (/^(?:chapter|appendix|lesson|unit)\s/iu.test(title)) return 1;
  const dotted = /^(?:\d+|[A-Z])((?:\.\d+)+)\.?\s/u.exec(title);
  if (dotted) return 1 + (dotted[1].match(/\./gu)?.length ?? 0);
  return 1;
}

/**
 * The entries of a printed table of contents, in order. Indented lines (as AI writes them,
 * or a text layer that keeps the indent) nest by indent; otherwise by numbering, so "1.2" sits
 * inside "Chapter 1". A numbered title that wraps onto a second line is joined back up.
 */
export function parsePrintedContents(text: string): PrintedContentsEntry[] {
  const raw = text.split(/\r?\n/u).map((line) => line.replace(/\t/gu, "    ").replace(/\s+$/u, ""));
  const found: Array<{ indent: number; title: string; printed: string }> = [];
  let carry: { indent: number; text: string } | null = null;
  for (const original of raw) {
    const listed = /^(\s*)(?:[-*+]\s+)?(.*)$/u.exec(original)!;
    const indent = listed[1].length;
    const body = listed[2].replace(/\s+/gu, " ").trim();
    if (!body) { carry = null; continue; }
    const joined = carry && !NUMBERED.test(body) ? `${carry.text} ${body}` : body;
    const match = LINE.exec(joined);
    const title = match?.[1].replace(/[\s.·•…_:-]+$/u, "").trim() ?? "";
    if (match && title.length >= 2 && title.length <= 200 && /\p{L}{2}/u.test(title)) {
      found.push({ indent: carry && joined !== body ? carry.indent : indent, title, printed: match[2].toLowerCase() });
      carry = null;
      continue;
    }
    // A numbered heading with no page yet may be the first half of a wrapped line.
    carry = NUMBERED.test(body) && body.length < 160 ? { indent, text: body } : null;
  }
  const indents = [...new Set(found.map((item) => item.indent))].sort((a, b) => a - b);
  const byIndent = indents.length > 1;
  return found.map((item) => ({ title: item.title, printed: item.printed,
    level: byIndent ? indents.indexOf(item.indent) + 1 : levelOfNumbering(item.title) }));
}

/**
 * The printed table of contents found on a PDF's first pages: the pages that hold several
 * contents lines in a row, read together. Null when no page looks like one.
 */
export function findPrintedContents(pages: string[]): { entries: PrintedContentsEntry[]; pages: number[] } | null {
  const limit = Math.min(pages.length, PRINTED_CONTENTS_SEARCH_PAGES);
  // A contents page is mostly contents lines, with page numbers the book could have; prose that ends in a year is not.
  const parsed = pages.slice(0, limit).map((text) => {
    const lines = text.split(/\n/u).filter((line) => line.trim()).length;
    const entries = parsePrintedContents(text).filter((entry) => ROMAN.test(entry.printed) || Number(entry.printed) <= pages.length + 60);
    return entries.length >= lines * 0.3 ? entries : [];
  });
  let best: { start: number; end: number; count: number } | null = null;
  for (let start = 0; start < limit; start += 1) {
    if (parsed[start].length < 4) continue;
    let end = start;
    // A contents page may run on with a shorter last page.
    while (end + 1 < limit && parsed[end + 1].length >= 2) end += 1;
    const count = parsed.slice(start, end + 1).reduce((sum, list) => sum + list.length, 0);
    if (!best || count > best.count) best = { start, end, count };
    start = end;
  }
  if (!best) return null;
  const entries = tidy(parsed.slice(best.start, best.end + 1).flat());
  return entries.length >= 3 ? { entries, pages: Array.from({ length: best.end - best.start + 1 }, (_, index) => best!.start + index + 1) } : null;
}

/** Leaves out lines whose page number runs backwards: page numbers in a contents list only go up. */
function tidy(entries: PrintedContentsEntry[]) {
  let lastArabic = 0;
  let lastRoman = 0;
  return entries.filter((entry) => {
    if (ROMAN.test(entry.printed)) {
      if (lastArabic > 0) return false;
      const value = romanValue(entry.printed);
      if (value < lastRoman) return false;
      lastRoman = value;
      return true;
    }
    const value = Number(entry.printed);
    if (value < lastArabic) return false;
    lastArabic = value;
    return true;
  });
}

const squash = (text: string) => text.toLowerCase().normalize("NFKD").replace(/[^\p{L}\p{N}]+/gu, "");

/** What to look for on a page to know a heading starts there: its words without the numbering. */
function headingKey(title: string) {
  const bare = title.replace(/^(?:(?:chapter|part|appendix|section|lesson|unit)\s+[\dA-Z]+[.:]?\s*|(?:\d+|[A-Z])(?:\.\d+)*\.?\s+)/iu, "");
  const key = squash(bare).slice(0, 28);
  return key.length >= 4 ? key : squash(title).slice(0, 28);
}

interface LocateOptions {
  /** The page labels the PDF carries, when it has its own. */
  labels?: string[] | null;
  /** Pages the contents list itself is printed on, which name every heading but start none. */
  contentsPages?: number[];
}

/**
 * The PDF contents for a printed table of contents: each entry on the PDF page where its
 * heading is printed. The gap between printed and PDF page numbers is worked out from where
 * the headings are found, then each entry is checked a page either side. Null when the
 * headings can't be found in the text, as with a scan that has no text layer.
 */
export function locatePrintedContents(entries: PrintedContentsEntry[], pages: string[], options: LocateOptions = {}): PdfOutlineEntry[] | null {
  if (!entries.length || !pages.length) return null;
  const count = pages.length;
  const squashed = pages.map(squash);
  const keys = entries.map((entry) => headingKey(entry.title));
  const skip = new Set(options.contentsPages ?? []);
  // A page naming many of the headings is the contents list itself (or an index), wherever it was found.
  const many = Math.max(3, Math.ceil(keys.length * 0.3));
  squashed.forEach((text, index) => { if (keys.filter((key) => text.includes(key)).length >= many) skip.add(index + 1); });
  const on = (index: number, page: number) => page >= 1 && page <= count && !skip.has(page) && squashed[page - 1].includes(keys[index]);

  const value = (entry: PrintedContentsEntry) => ROMAN.test(entry.printed) ? romanValue(entry.printed) : Number(entry.printed);
  const groups = [entries.map((_, index) => index).filter((index) => !ROMAN.test(entries[index].printed)),
    entries.map((_, index) => index).filter((index) => ROMAN.test(entries[index].printed))];

  const pageOf = new Map<number, number>();
  const labelIndex = new Map<string, number>();
  options.labels?.forEach((label, index) => { if (!labelIndex.has(label.toLowerCase())) labelIndex.set(label.toLowerCase(), index + 1); });
  let found = 0;
  for (const group of groups) {
    if (!group.length) continue;
    // The PDF's own page labels say where each printed number is, when it has them.
    const labelled = group.filter((index) => labelIndex.has(entries[index].printed));
    let offset: number | null = null;
    if (labelled.length === group.length) {
      for (const index of group) pageOf.set(index, labelIndex.get(entries[index].printed)!);
    } else {
      let best = { offset: 0, score: 0 };
      for (let tried = -10; tried <= Math.min(count, 150); tried += 1) {
        let score = 0;
        for (const index of group) if (on(index, value(entries[index]) + tried)) score += 1;
        if (score > best.score) best = { offset: tried, score };
      }
      if (best.score >= Math.max(2, Math.ceil(group.length * 0.15)) || (group.length <= 3 && best.score >= 1)) offset = best.offset;
      if (offset === null) continue;
      for (const index of group) pageOf.set(index, value(entries[index]) + offset);
    }
    // A heading may sit a page off its printed number (a chapter's title page, a scan's blank page).
    for (const index of group) {
      const guess = pageOf.get(index)!;
      const hit = [guess, guess + 1, guess - 1, guess + 2].find((page) => on(index, page));
      if (hit !== undefined) { pageOf.set(index, hit); found += 1; }
      else pageOf.set(index, Math.min(Math.max(guess, 1), count));
    }
  }
  if (found < Math.min(2, entries.length)) return null;

  const roots: PdfOutlineEntry[] = [];
  const stack: Array<{ level: number; entry: PdfOutlineEntry }> = [];
  entries.forEach((item, index) => {
    const made: PdfOutlineEntry = { id: `printed-${index}`, title: item.title, page: pageOf.get(index) ?? null, top: null, bold: false, italic: false, items: [] };
    while (stack.length && stack.at(-1)!.level >= item.level) stack.pop();
    (stack.at(-1)?.entry.items ?? roots).push(made);
    stack.push({ level: item.level, entry: made });
  });
  return roots;
}

/** What AI is asked when the contents can't be read line by line: to write them out plainly. */
export function printedContentsPrompt(pdfTitle: string, pages: Array<{ page: number; text: string }>) {
  let text = "";
  for (const { page, text: body } of pages) {
    const clean = body.replace(/[ \t]+/gu, " ").replace(/\n{3,}/gu, "\n\n").trim();
    if (!clean) continue;
    const next = `${text}${text ? "\n\n" : ""}[PDF page ${page}]\n${clean}`;
    if (next.length > 12_000) { text = next.slice(0, 12_000); break; }
    text = next;
  }
  return [`Below is the text of the first pages of the PDF "${pdfTitle}". Find its printed table of contents and write it out, entry by entry, in the book's own order and words.`,
    "Write one entry per line as `Title .... page`, with the page number exactly as printed (arabic, or roman numerals for front matter).",
    "Indent each section two spaces more than the chapter or part it belongs to. Keep the book's numbering (\"1.2\", \"Chapter 3\") in the title.",
    "Write nothing else: no heading, no commentary, no code fence. If there is no table of contents, write NONE.",
    "", text].join("\n");
}
