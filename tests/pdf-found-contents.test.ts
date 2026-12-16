import { describe, expect, test } from "bun:test";
import { decodePdfFoundContents, encodePdfFoundContents, pdfFoundContentsPath, pickPdfFoundContents } from "../client/src/lib/pdfFoundContents";

const entry = (title: string, page: number, items = [] as never[]) => ({ id: title, title, page, top: null, bold: false, italic: false, items });

describe("PDF found contents saved with the vault", () => {
  test("round-trips through the vault file", () => {
    const value = { size: 1234, savedAt: 50, entries: [entry("Chapter 1", 9, [entry("1.1 Getting Started", 9)] as never[])] };
    expect(decodePdfFoundContents(encodePdfFoundContents(value))).toEqual(value);
    expect(pdfFoundContentsPath("Books/C.pdf")).toBe(".margin-chat/pdf-contents/Books/C.pdf.json");
  });

  test("ignores malformed or empty copies", () => {
    expect(decodePdfFoundContents("nope")).toBeNull();
    expect(decodePdfFoundContents(JSON.stringify({ version: 1, size: 1, entries: [] }))).toBeNull();
    expect(decodePdfFoundContents(JSON.stringify({ version: 1, size: 1, entries: [{ page: 2 }] }))).toBeNull();
  });

  test("picks the copy for this file that was saved last", () => {
    const mine = { size: 10, savedAt: 5, entries: [entry("A", 1)] };
    const theirs = { size: 10, savedAt: 9, entries: [entry("B", 1)] };
    expect(pickPdfFoundContents(10, mine, theirs)).toBe(theirs);
    expect(pickPdfFoundContents(10, null, theirs)).toBe(theirs);
    expect(pickPdfFoundContents(10, mine, { ...theirs, savedAt: 5 })).toBe(mine);
    // A different PDF saved under the same name keeps neither.
    expect(pickPdfFoundContents(11, mine, theirs)).toBeNull();
  });
});
