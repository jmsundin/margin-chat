import { describe, expect, test } from "bun:test";
import { countSidebarFilters, filterDocuments, NO_SIDEBAR_FILTERS } from "../client/src/lib/sidebarDocumentOrder";
import type { ThreadSummary } from "../client/src/types";

const now = new Date(2026, 11, 14, 21, 0).getTime();
const at = (daysAgo: number) => now - daysAgo * 86_400_000;

function doc(id: string, fileKind: ThreadSummary["fileKind"], daysAgo: number) {
  return { id, fileKind, at: at(daysAgo) };
}

const docs = [
  doc("note-today", undefined, 0),
  doc("pdf-today", "pdf", 0),
  doc("pdf-old", "pdf", 90),
  doc("image-week", "image", 3),
  doc("html-month", "html", 20),
];
const timeOf = (thread: { at: number }) => thread.at;
const ids = (list: { id: string }[]) => list.map((thread) => thread.id);

describe("sidebar document filters", () => {
  test("no filters keeps everything", () => {
    expect(filterDocuments(docs, NO_SIDEBAR_FILTERS, timeOf, now)).toBe(docs);
    expect(countSidebarFilters(NO_SIDEBAR_FILTERS)).toBe(0);
  });

  test("picks in one row widen it", () => {
    expect(ids(filterDocuments(docs, { kinds: ["pdf", "image"], times: [] }, timeOf, now))).toEqual(["pdf-today", "pdf-old", "image-week"]);
    expect(ids(filterDocuments(docs, { kinds: ["note"], times: [] }, timeOf, now))).toEqual(["note-today"]);
  });

  test("rows combine with AND", () => {
    expect(ids(filterDocuments(docs, { kinds: ["pdf"], times: ["today"] }, timeOf, now))).toEqual(["pdf-today"]);
    expect(ids(filterDocuments(docs, { kinds: ["pdf", "html"], times: ["month", "older"] }, timeOf, now))).toEqual(["pdf-old", "html-month"]);
    expect(filterDocuments(docs, { kinds: ["image"], times: ["today"] }, timeOf, now)).toEqual([]);
    expect(countSidebarFilters({ kinds: ["pdf", "html"], times: ["today"] })).toBe(3);
  });
});
