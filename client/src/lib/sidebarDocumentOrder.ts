import { getDocumentBlockAuthorship } from "@margin-chat/workspace-contracts";
import type { Conversation, ThreadSummary } from "../types";
import { writeSyncedSetting } from "./interfaceSettings";

/** How the sidebar lists documents, like the sort menu in Obsidian's file list. */
export type SidebarDocumentSort = "recent" | "alphabetical" | "semantic" | "category";

export const SIDEBAR_DOCUMENT_SORTS: ReadonlyArray<{ id: SidebarDocumentSort; label: string; hint: string }> = [
  { id: "recent", label: "Recently viewed", hint: "Last opened or added first" },
  { id: "alphabetical", label: "A to Z", hint: "By title" },
  { id: "semantic", label: "Similar to this document", hint: "Closest in meaning to the open document first" },
  { id: "category", label: "By category", hint: "Grouped by subject, as in Clusters" },
];

/** Kept on the account with the other interface settings, so every device sorts the same way. */
export const SIDEBAR_DOCUMENT_SORT_SETTING = "margin-chat:sidebar-document-sort";
/** Where each device kept its own choice before. */
const deviceSortKey = (userId: string) => `margin-chat:sidebar-document-sort:${userId}`;

const isSort = (value: unknown): value is SidebarDocumentSort => SIDEBAR_DOCUMENT_SORTS.some((sort) => sort.id === value);

export function loadSidebarDocumentSort(userId: string): SidebarDocumentSort {
  try {
    const stored = localStorage.getItem(SIDEBAR_DOCUMENT_SORT_SETTING);
    if (isSort(stored)) return stored;
    const before = localStorage.getItem(deviceSortKey(userId));
    if (isSort(before)) {
      // This device's choice seeds the account the first time it syncs.
      localStorage.setItem(SIDEBAR_DOCUMENT_SORT_SETTING, before);
      return before;
    }
  } catch { /* Storage can be unavailable; the default applies. */ }
  return "recent";
}

export function saveSidebarDocumentSort(sort: SidebarDocumentSort) {
  writeSyncedSetting(SIDEBAR_DOCUMENT_SORT_SETTING, sort);
}

function time(value: string | undefined) {
  const parsed = value ? Date.parse(value) : NaN;
  return Number.isNaN(parsed) ? 0 : parsed;
}

type Dated = Pick<ThreadSummary, "id" | "updatedAt"> & { createdAt?: string };

/**
 * Most recently opened on any device first (lib/documentHistory). A document added since (a new
 * file in the vault folder, say) counts from when it was made, so it starts
 * at the top even before it is opened.
 */
export function recentlyViewedAt(thread: Dated, openedAt: ReadonlyMap<string, number>) {
  return Math.max(openedAt.get(thread.id) ?? 0, time(thread.createdAt ?? thread.updatedAt));
}

export function sortByRecentlyViewed<T extends Dated>(threads: T[], openedAt: ReadonlyMap<string, number>): T[] {
  const recency = new Map(threads.map((thread) => [thread.id, recentlyViewedAt(thread, openedAt)]));
  return [...threads].sort((a, b) => recency.get(b.id)! - recency.get(a.id)! || time(b.updatedAt) - time(a.updatedAt)
    || (a.id < b.id ? -1 : 1));
}

const collator = new Intl.Collator(undefined, { numeric: true, sensitivity: "base" });

export function sortAlphabetically(threads: ThreadSummary[]) {
  const title = (thread: ThreadSummary) => thread.title.trim() || "Untitled document";
  return [...threads].sort((a, b) => collator.compare(title(a), title(b)) || (a.id < b.id ? -1 : 1));
}

function cosine(a: Float32Array, b: Float32Array) {
  if (a.length !== b.length) return -Infinity;
  let total = 0;
  for (let index = 0; index < a.length; index++) total += a[index] * b[index];
  return total;
}

/**
 * The open document first, then the others by how close they are in meaning
 * (embeddings are unit length, so the dot product is the cosine). Documents
 * without an embedding yet follow in `fallback` order.
 */
export function sortBySimilarity(threads: ThreadSummary[], activeId: string,
  vectorOf: (id: string) => Float32Array | undefined, fallback: ThreadSummary[]) {
  const anchor = vectorOf(activeId);
  if (!anchor) return fallback;
  const position = new Map(fallback.map((thread, index) => [thread.id, index]));
  const score = new Map<string, number>();
  for (const thread of threads) {
    const vector = thread.id === activeId ? undefined : vectorOf(thread.id);
    if (vector) score.set(thread.id, cosine(anchor, vector));
  }
  const rank = (thread: ThreadSummary) => thread.id === activeId ? Infinity : score.get(thread.id) ?? -Infinity;
  return [...threads].sort((a, b) => rank(b) - rank(a) || (position.get(a.id) ?? 0) - (position.get(b.id) ?? 0));
}

export interface SidebarDocumentCategory {
  id: string;
  label: string;
  /** Documents in this category, in the order the sidebar lists them. */
  threads: ThreadSummary[];
}

/**
 * Sidebar sections from subject clusters: each cluster's documents in
 * `ordered` order, largest category first, unfiled documents last.
 */
export function groupIntoCategories(ordered: ThreadSummary[],
  clusters: ReadonlyArray<{ id: string; hubId: string | null; memberIds: string[] }>,
  labelOf: (clusterId: string) => string): SidebarDocumentCategory[] {
  const clusterOf = new Map<string, string>();
  for (const cluster of clusters) if (cluster.hubId !== null) for (const id of cluster.memberIds) clusterOf.set(id, cluster.id);
  const members = new Map<string, ThreadSummary[]>();
  const unfiled: ThreadSummary[] = [];
  for (const thread of ordered) {
    const clusterId = clusterOf.get(thread.id);
    if (!clusterId) { unfiled.push(thread); continue; }
    const list = members.get(clusterId);
    if (list) list.push(thread); else members.set(clusterId, [thread]);
  }
  const categories = [...members].map(([id, threads]) => ({ id, label: labelOf(id), threads }))
    .sort((a, b) => b.threads.length - a.threads.length || collator.compare(a.label, b.label));
  if (unfiled.length) categories.push({ id: "unfiled", label: "Unfiled", threads: unfiled });
  return categories;
}

export interface SidebarDateSection {
  id: "today" | "yesterday" | "week" | "month" | "older";
  label: string;
  threads: ThreadSummary[];
}

const DATE_SECTIONS: ReadonlyArray<Pick<SidebarDateSection, "id" | "label">> = [
  { id: "today", label: "Today" },
  { id: "yesterday", label: "Yesterday" },
  { id: "week", label: "This week" },
  { id: "month", label: "This month" },
  { id: "older", label: "Older" },
];

/** Start of each date section, newest first, counted in local calendar days. */
function dateSectionStarts(now: number) {
  const today = new Date(now);
  today.setHours(0, 0, 0, 0);
  const dayStart = (daysAgo: number) => {
    const day = new Date(today);
    day.setDate(day.getDate() - daysAgo);
    return day.getTime();
  };
  return [dayStart(0), dayStart(1), dayStart(6), dayStart(29), -Infinity];
}

/**
 * Splits a newest-first list under Today, Yesterday, This week, This month and
 * Older, counted in local calendar days. Keeps the list's order; empty
 * sections are left out.
 */
export function groupByDate(threads: ThreadSummary[], timeOf: (thread: ThreadSummary) => number, now = Date.now()): SidebarDateSection[] {
  const starts = dateSectionStarts(now);
  const sections = DATE_SECTIONS.map((section) => ({ ...section, threads: [] as ThreadSummary[] }));
  for (const thread of threads) {
    const at = timeOf(thread);
    sections[starts.findIndex((start) => at >= start)].threads.push(thread);
  }
  return sections.filter((section) => section.threads.length);
}

/* ---------- Filters ---------- */

export type SidebarDocumentKind = "note" | "pdf" | "image" | "html" | "file";
export type SidebarDocumentTime = SidebarDateSection["id"];
/** Quick filters: documents you opened, or documents AI wrote (which you may not have opened yet). */
export type SidebarDocumentOrigin = "opened" | "ai";

/** What the Documents list is narrowed to. An empty list in a group means that group doesn't filter. */
export interface SidebarDocumentFilters {
  origins: SidebarDocumentOrigin[];
  kinds: SidebarDocumentKind[];
  times: SidebarDocumentTime[];
  /**
   * The sidebar's Mine | All switch: show only documents you wrote or added,
   * hiding ones AI wrote. On by default; it is not counted as a menu filter.
   */
  mine?: boolean;
}

export const NO_SIDEBAR_FILTERS: SidebarDocumentFilters = { origins: [], kinds: [], times: [], mine: false };
/** What a new account starts with: only your own documents. */
export const DEFAULT_SIDEBAR_FILTERS: SidebarDocumentFilters = { ...NO_SIDEBAR_FILTERS, mine: true };

export const SIDEBAR_FILTER_ORIGINS: ReadonlyArray<{ id: SidebarDocumentOrigin; label: string }> = [
  { id: "opened", label: "Recently opened" },
  { id: "ai", label: "Created by AI" },
];

export const SIDEBAR_FILTER_KINDS: ReadonlyArray<{ id: SidebarDocumentKind; label: string }> = [
  { id: "note", label: "Notes" },
  { id: "pdf", label: "PDFs" },
  { id: "image", label: "Images" },
  { id: "html", label: "HTML pages" },
  { id: "file", label: "Other files" },
];

/** The same spans as the list's date headings. */
export const SIDEBAR_FILTER_TIMES: ReadonlyArray<{ id: SidebarDocumentTime; label: string }> = DATE_SECTIONS;

export const SIDEBAR_DOCUMENT_FILTERS_SETTING = "margin-chat:sidebar-document-filters";

const ORIGIN_IDS = new Set<string>(SIDEBAR_FILTER_ORIGINS.map((origin) => origin.id));
const KIND_IDS = new Set<string>(SIDEBAR_FILTER_KINDS.map((kind) => kind.id));
const TIME_IDS = new Set<string>(DATE_SECTIONS.map((time) => time.id));

export function loadSidebarDocumentFilters(): SidebarDocumentFilters {
  try {
    const stored = JSON.parse(localStorage.getItem(SIDEBAR_DOCUMENT_FILTERS_SETTING) ?? "null");
    if (stored && typeof stored === "object") {
      const pick = <T extends string>(values: unknown, allowed: Set<string>) =>
        Array.isArray(values) ? values.filter((value): value is T => typeof value === "string" && allowed.has(value)) : [];
      const origins = pick<SidebarDocumentOrigin>(stored.origins, ORIGIN_IDS);
      // Settings saved before the switch existed start on Mine, unless they already ask for AI-made documents.
      const mine = typeof stored.mine === "boolean" ? stored.mine : !origins.includes("ai");
      return { origins, kinds: pick<SidebarDocumentKind>(stored.kinds, KIND_IDS), times: pick<SidebarDocumentTime>(stored.times, TIME_IDS), mine };
    }
  } catch { /* Unreadable or unavailable storage: the default. */ }
  return DEFAULT_SIDEBAR_FILTERS;
}

export function saveSidebarDocumentFilters(filters: SidebarDocumentFilters) {
  writeSyncedSetting(SIDEBAR_DOCUMENT_FILTERS_SETTING, JSON.stringify(filters));
}

/** Flips the Mine | All switch. Mine and the "Created by AI" chip can't both be on, so each turns the other off. */
export function setMineOnly(filters: SidebarDocumentFilters, mine: boolean): SidebarDocumentFilters {
  return { ...filters, mine, origins: mine ? (filters.origins ?? []).filter((origin) => origin !== "ai") : filters.origins };
}

/** Whether the list is narrowed at all, by the menu's filters or by the Mine switch. */
export function hasSidebarFilters(filters: SidebarDocumentFilters) {
  return !!filters.mine || countSidebarFilters(filters) > 0;
}

/** Menu filters picked (the badge on the sort button). The Mine switch has its own control, so it isn't counted. */
export function countSidebarFilters(filters: SidebarDocumentFilters) {
  return (filters.origins?.length ?? 0) + filters.kinds.length + filters.times.length;
}

export const documentKindOf = (thread: Pick<ThreadSummary, "fileKind">): SidebarDocumentKind => thread.fileKind ?? "note";

const createdByAiCache = new WeakMap<object, boolean>();

/**
 * Whether AI wrote the document: a connected app (Claude, ChatGPT…) made it, or
 * most of its text came from a model (edited AI text still counts). PDFs, images
 * and chats are never "created by AI".
 */
export function isCreatedByAi(conversation: Pick<Conversation, "id" | "kind" | "document" | "messages" | "vaultFile"> | undefined) {
  if (!conversation) return false;
  // Conversations are replaced, not changed, on edit, so an unchanged one keeps its answer.
  const cached = createdByAiCache.get(conversation);
  if (cached !== undefined) return cached;
  const result = computeCreatedByAi(conversation);
  createdByAiCache.set(conversation, result);
  return result;
}

function computeCreatedByAi(conversation: Pick<Conversation, "id" | "kind" | "document" | "messages" | "vaultFile">) {
  if (conversation.vaultFile || conversation.kind === "chat") return false;
  if (conversation.id.startsWith("mcp-")) return true;
  let ai = 0;
  let total = 0;
  for (const block of conversation.document?.blocks ?? []) {
    const length = block.content.trim().length;
    if (!length) continue;
    total += length;
    if (getDocumentBlockAuthorship(block, conversation.messages) !== "user") ai += length;
  }
  return total > 0 && ai * 2 > total;
}

export interface SidebarFilterFacts<T> {
  /** When the document was last opened or added, for the time row. */
  timeOf: (thread: T) => number;
  /** You opened it, on any device. */
  opened?: (thread: T) => boolean;
  /** AI wrote it (isCreatedByAi). */
  byAi?: (thread: T) => boolean;
  /** Kept even when the Mine switch would hide it (the open document). */
  keepMine?: (thread: T) => boolean;
  now?: number;
}

/**
 * Keeps the documents that match every group that has picks (AND across groups),
 * leaving out AI-made ones when the Mine switch is on.
 * Inside a group picks widen it (PDFs + Images shows both; Recently opened +
 * Created by AI shows either).
 */
export function filterDocuments<T extends Pick<ThreadSummary, "fileKind">>(threads: T[], filters: SidebarDocumentFilters,
  { timeOf, opened = () => false, byAi = () => false, keepMine = () => false, now = Date.now() }: SidebarFilterFacts<T>): T[] {
  if (!hasSidebarFilters(filters)) return threads;
  const origins = new Set(filters.origins ?? []);
  const kinds = new Set(filters.kinds);
  const times = new Set(filters.times);
  const starts = dateSectionStarts(now);
  return threads.filter((thread) => {
    if (filters.mine && byAi(thread) && !keepMine(thread)) return false;
    if (origins.size && !(origins.has("opened") && opened(thread) || origins.has("ai") && byAi(thread))) return false;
    if (kinds.size && !kinds.has(documentKindOf(thread))) return false;
    if (times.size) {
      const at = timeOf(thread);
      if (!times.has(DATE_SECTIONS[starts.findIndex((start) => at >= start)].id)) return false;
    }
    return true;
  });
}
