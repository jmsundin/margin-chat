import { describe, expect, test } from "bun:test";
import { countSidebarFilters, filterDocuments, isCreatedByAi, NO_SIDEBAR_FILTERS } from "../client/src/lib/sidebarDocumentOrder";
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
    expect(filterDocuments(docs, NO_SIDEBAR_FILTERS, { timeOf, now })).toBe(docs);
    expect(countSidebarFilters(NO_SIDEBAR_FILTERS)).toBe(0);
  });

  test("picks in one row widen it", () => {
    expect(ids(filterDocuments(docs, { origins: [], kinds: ["pdf", "image"], times: [] }, { timeOf, now }))).toEqual(["pdf-today", "pdf-old", "image-week"]);
    expect(ids(filterDocuments(docs, { origins: [], kinds: ["note"], times: [] }, { timeOf, now }))).toEqual(["note-today"]);
  });

  test("rows combine with AND", () => {
    expect(ids(filterDocuments(docs, { origins: [], kinds: ["pdf"], times: ["today"] }, { timeOf, now }))).toEqual(["pdf-today"]);
    expect(ids(filterDocuments(docs, { origins: [], kinds: ["pdf", "html"], times: ["month", "older"] }, { timeOf, now }))).toEqual(["pdf-old", "html-month"]);
    expect(filterDocuments(docs, { origins: [], kinds: ["image"], times: ["today"] }, { timeOf, now })).toEqual([]);
    expect(countSidebarFilters({ origins: [], kinds: ["pdf", "html"], times: ["today"] })).toBe(3);
  });

  test("Recently opened and Created by AI widen each other and AND with the other rows", () => {
    const opened = new Set(["note-today", "pdf-old"]);
    const ai = new Set(["html-month"]);
    const facts = { timeOf, now, opened: (thread: { id: string }) => opened.has(thread.id), byAi: (thread: { id: string }) => ai.has(thread.id) };
    expect(ids(filterDocuments(docs, { origins: ["opened"], kinds: [], times: [] }, facts))).toEqual(["note-today", "pdf-old"]);
    expect(ids(filterDocuments(docs, { origins: ["ai"], kinds: [], times: [] }, facts))).toEqual(["html-month"]);
    expect(ids(filterDocuments(docs, { origins: ["opened", "ai"], kinds: [], times: [] }, facts))).toEqual(["note-today", "pdf-old", "html-month"]);
    expect(ids(filterDocuments(docs, { origins: ["opened"], kinds: ["pdf"], times: [] }, facts))).toEqual(["pdf-old"]);
    expect(countSidebarFilters({ origins: ["ai"], kinds: [], times: [] })).toBe(1);
  });
});

describe("created by AI", () => {
  const block = (content: string, authorship?: "ai" | "user" | "mixed") =>
    ({ id: content, kind: "markdown" as const, content, createdAt: "", updatedAt: "", ...(authorship ? { authorship } : {}) });
  const note = (id: string, blocks: ReturnType<typeof block>[]) =>
    ({ id, kind: "note" as const, messages: [], document: { schemaVersion: 1 as const, blocks, prompts: [], generations: [] } });

  test("mostly AI text, or made by a connected app", () => {
    expect(isCreatedByAi(note("a", [block("A long answer the model wrote here.", "ai"), block("my line", "user")]))).toBe(true);
    expect(isCreatedByAi(note("b", [block("short", "ai"), block("A long paragraph I wrote myself.", "user")]))).toBe(false);
    expect(isCreatedByAi(note("c", [block("Model text I then edited a bit.", "mixed")]))).toBe(true);
    expect(isCreatedByAi(note("mcp-123", [block("Anything", "user")]))).toBe(true);
    expect(isCreatedByAi(note("d", []))).toBe(false);
    expect(isCreatedByAi(undefined)).toBe(false);
  });
});
