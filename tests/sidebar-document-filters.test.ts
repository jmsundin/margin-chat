import { describe, expect, test } from "bun:test";
import {
  countSidebarFilters, DEFAULT_SIDEBAR_FILTERS, filterDocuments, hasSidebarFilters, isCreatedByAi, loadSidebarDocumentFilters,
  NO_SIDEBAR_FILTERS, SIDEBAR_DOCUMENT_FILTERS_SETTING, setMineOnly,
} from "../client/src/lib/sidebarDocumentOrder";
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

describe("Mine | All switch", () => {
  const ai = new Set(["html-month", "note-today"]);
  const facts = { timeOf, now, byAi: (thread: { id: string }) => ai.has(thread.id) };

  test("Mine hides AI-made documents and isn't counted as a menu filter", () => {
    const mine = { ...NO_SIDEBAR_FILTERS, mine: true };
    expect(ids(filterDocuments(docs, mine, facts))).toEqual(["pdf-today", "pdf-old", "image-week"]);
    expect(countSidebarFilters(mine)).toBe(0);
    expect(hasSidebarFilters(mine)).toBe(true);
    expect(hasSidebarFilters(NO_SIDEBAR_FILTERS)).toBe(false);
  });

  test("the open document stays listed under Mine", () => {
    const keepMine = (thread: { id: string }) => thread.id === "note-today";
    expect(ids(filterDocuments(docs, { ...NO_SIDEBAR_FILTERS, mine: true }, { ...facts, keepMine })))
      .toEqual(["note-today", "pdf-today", "pdf-old", "image-week"]);
  });

  test("Mine ANDs with the menu's rows", () => {
    expect(ids(filterDocuments(docs, { origins: [], kinds: ["pdf"], times: ["today"], mine: true }, facts))).toEqual(["pdf-today"]);
  });

  test("Mine and Created by AI turn each other off", () => {
    expect(setMineOnly({ origins: ["ai", "opened"], kinds: [], times: [], mine: false }, true).origins).toEqual(["opened"]);
    expect(setMineOnly({ origins: ["ai"], kinds: [], times: [], mine: true }, false)).toEqual({ origins: ["ai"], kinds: [], times: [], mine: false });
  });

  test("on by default, including for settings saved before the switch", () => {
    const storage = new Map<string, string>();
    const previous = (globalThis as { localStorage?: unknown }).localStorage;
    (globalThis as { localStorage?: unknown }).localStorage = { getItem: (key: string) => storage.get(key) ?? null };
    try {
      expect(loadSidebarDocumentFilters()).toEqual(DEFAULT_SIDEBAR_FILTERS);
      storage.set(SIDEBAR_DOCUMENT_FILTERS_SETTING, JSON.stringify({ origins: [], kinds: ["pdf"], times: [] }));
      expect(loadSidebarDocumentFilters().mine).toBe(true);
      storage.set(SIDEBAR_DOCUMENT_FILTERS_SETTING, JSON.stringify({ origins: ["ai"], kinds: [], times: [] }));
      expect(loadSidebarDocumentFilters().mine).toBe(false);
      storage.set(SIDEBAR_DOCUMENT_FILTERS_SETTING, JSON.stringify({ origins: [], kinds: [], times: [], mine: false }));
      expect(loadSidebarDocumentFilters().mine).toBe(false);
    } finally {
      (globalThis as { localStorage?: unknown }).localStorage = previous;
    }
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
