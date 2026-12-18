import {
  explainVaultQuery, inlineVaultTags, isPlainVaultQuery, matchVaultQuery, parseVaultQuery, vaultQueryTextRanges, vaultQueryTitleRanges,
  type VaultQuery,
} from "@margin-chat/workspace-contracts/vaultQuery";
import type { Conversation, ConversationGroup, ThreadCategoryId } from "../types";
import { getPrimaryDocumentSources } from "./documentSources";
import { sortByRecentlyViewed } from "./sidebarDocumentOrder";
import type { SearchEvidenceRef } from "./searchExploration";
import { getStandaloneNote } from "./standaloneNotes";
import { getConversationRootId } from "./tree";
import type { VaultFindVerdict, VaultFoundDocument, VaultIndexEntry, VaultRelatedPassage, VaultSearchEvent, VaultSearchPassage } from "./vaultTypes";

/** Narrows one search; "family" means the focused document's root and everything under it. */
export type VaultSearchScope = "all" | "family" | "documents" | "notes" | "recent" | "roadmaps";

export type VaultSearchTarget =
  | { kind: "loaded"; conversationId: string }
  | { kind: "cloud"; path: string };

export interface VaultSearchDocumentHit {
  key: string;
  title: string;
  kindLabel: string;
  /** The family's root title when the document is not itself a root. */
  familyTitle?: string;
  updatedAt?: string;
  target: VaultSearchTarget;
  /** "Found it" only: why this document was picked. */
  why?: string;
  /** Found by its title; never read by AI. */
  hiddenFromAI?: boolean;
}

export interface VaultSearchPassageHit {
  key: string;
  conversationId: string;
  title: string;
  kindLabel: string;
  familyTitle?: string;
  matchLabel: string;
  preview: string;
  passage: string;
  updatedAt: string;
  evidence: SearchEvidenceRef;
  /** Private notes: searchable here, never sent to a model. */
  localOnly: boolean;
  /** Set when the document is still in the cloud; opening downloads it first. */
  cloudPath?: string;
  /** "Found it" only: why this document was picked. */
  why?: string;
}

/** A "Found it" result: the document, opened at its best passage when there is one. */
export type VaultFoundHit = { kind: "document"; hit: VaultSearchDocumentHit } | { kind: "passage"; hit: VaultSearchPassageHit };

export interface VaultSearchFound {
  verdict: VaultFindVerdict;
  /** The search reads as a question, so an answer may serve better than a document. */
  question: boolean;
  hits: VaultFoundHit[];
}

/** The orders Obsidian's search offers; file name A to Z is its default. */
export type VaultSearchSort = "name-asc" | "name-desc" | "modified-new" | "modified-old" | "created-new" | "created-old";
export const VAULT_SEARCH_SORTS: Array<{ id: VaultSearchSort; label: string }> = [
  { id: "name-asc", label: "File name (A to Z)" },
  { id: "name-desc", label: "File name (Z to A)" },
  { id: "modified-new", label: "Modified time (new to old)" },
  { id: "modified-old", label: "Modified time (old to new)" },
  { id: "created-new", label: "Created time (new to old)" },
  { id: "created-old", label: "Created time (old to new)" },
];
export const DEFAULT_VAULT_SEARCH_SORT: VaultSearchSort = "name-asc";

export interface VaultSearchRequest {
  query: string;
  scope: VaultSearchScope;
  /** The focused document, used by the family scope. */
  currentConversationId?: string;
  /** How matching documents are ordered; file name A to Z when left out. */
  sort?: VaultSearchSort;
  /** Match capitals exactly, like Obsidian's Match case button. */
  matchCase?: boolean;
}

/**
 * One matching document, Obsidian style: the document once, with how many
 * places match and the first matching lines under it, each opening at its place.
 */
export interface VaultSearchFileHit extends VaultSearchDocumentHit {
  createdAt?: string;
  /** Places in the text that match; 0 when only the name, a tag or a property matched. */
  matchCount: number;
  /** Lines in the document that hold a match beyond those listed. */
  moreLines: number;
  /** The name or path holds a searched word. */
  titleMatched: boolean;
  /** The name alone answers the whole query, as in a title search. */
  nameMatches: boolean;
  /** The first matching lines, in document order. */
  lines: VaultSearchPassageHit[];
}

export interface VaultSearchResults {
  query: string;
  scope: VaultSearchScope;
  /** Every matching document with its matching lines, in the chosen order. Empty for an empty query. */
  files: VaultSearchFileHit[];
  /** How the query reads in plain words, when it uses more than plain words. */
  explain?: string;
  /** Title matches; empty query lists recent documents instead. */
  documents: VaultSearchDocumentHit[];
  /** Every listed matching line, file by file. */
  passages: VaultSearchPassageHit[];
  /** The cloud search index's best matches by keyword and meaning, best first. */
  related?: VaultSearchPassageHit[];
  /** The documents the search seems to be about, ranked whole by the server. */
  found?: VaultSearchFound;
  /** False while a provider is still sending passages for this request. */
  complete: boolean;
  /** Why some results may be missing, when the server could not finish. */
  notice?: string;
}

/** Where search results come from. Today it is the device plus the cloud title index;
 * a server index can replace it later by streaming passages through `emit`. */
export interface VaultSearchProvider {
  search(request: VaultSearchRequest, emit: (results: VaultSearchResults) => void): () => void;
}

export interface LocalVaultSearchInput {
  conversations: Record<string, Conversation>;
  cloudDocuments?: VaultIndexEntry[];
  groups?: Record<string, ConversationGroup>;
  categories?: Record<string, ThreadCategoryId>;
  /** For the "recent" scope; tests pass a fixed clock. */
  now?: number;
  /**
   * When each document was last opened on any device (lib/documentHistory). With it,
   * the empty box lists documents in the sidebar's Recently viewed order; without it,
   * by last edit.
   */
  viewedAt?: ReadonlyMap<string, number>;
}

const RECENT_LIMIT = 8;
const YEAR_MS = 365 * 24 * 60 * 60 * 1000;

const fold = (value: string) => value.normalize("NFKD").replace(/\p{M}/gu, "").toLocaleLowerCase();

/** Whether anything was typed to search for. */
export function vaultSearchTerms(query: string) {
  return fold(query).split(/\s+/u).filter(Boolean);
}

let lastQuery: { text: string; matchCase: boolean; parsed: VaultQuery } | null = null;
/** The query as Obsidian reads it; the last one is kept, since every row of a result list asks. */
export function readVaultQuery(text: string, matchCase = false): VaultQuery {
  if (lastQuery?.text !== text || lastQuery.matchCase !== matchCase) lastQuery = { text, matchCase, parsed: parseVaultQuery(text, { matchCase }) };
  return lastQuery.parsed;
}

/**
 * Side documents and margin notes are documents like any other: where they show (beside a page, in its
 * margin) is a view, not a kind. The parent's title beside the result says where one belongs.
 */
function kindLabel(conversation: Conversation) {
  if (conversation.document) return "Document";
  if (conversation.kind === "note") return "Note";
  // A page just made with ⌘O or + has no document body yet; it is a note, not a chat.
  if (!conversation.messages.length) return conversation.parentId ? "Document" : "Note";
  return conversation.parentId ? "Branch chat" : "Chat";
}

function isNote(conversation: Conversation) {
  return conversation.kind === "note" || !!conversation.document?.marginNote;
}

/** Roadmaps and what is in them: each roadmap, its lessons, and the documents under it (its stage indexes). */
const roadmapMemberCache = new WeakMap<Record<string, Conversation>, Set<string>>();
function roadmapMembers(conversations: Record<string, Conversation>) {
  let members = roadmapMemberCache.get(conversations);
  if (members) return members;
  members = new Set<string>();
  for (const conversation of Object.values(conversations)) {
    if (conversation.nodeType !== "roadmap") continue;
    members.add(conversation.id);
    for (const node of conversation.roadmap?.nodes ?? []) members.add(node.target.docId);
  }
  for (const conversation of Object.values(conversations)) {
    if (conversation.parentId && conversations[conversation.parentId]?.nodeType === "roadmap") members.add(conversation.id);
  }
  roadmapMemberCache.set(conversations, members);
  return members;
}

function inScope(conversation: Conversation, request: VaultSearchRequest, familyRootId: string | null, conversations: Record<string, Conversation>, now: number) {
  switch (request.scope) {
    case "roadmaps": return roadmapMembers(conversations).has(conversation.id);
    case "family": return !!familyRootId && getConversationRootId(conversations, conversation.id) === familyRootId;
    case "documents": return !isNote(conversation);
    case "notes": return isNote(conversation);
    case "recent": return now - Date.parse(conversation.updatedAt) <= YEAR_MS;
    default: return true;
  }
}

function cloudInScope(entry: VaultIndexEntry, scope: VaultSearchScope, now: number) {
  switch (scope) {
    // Cloud entries carry no family or roadmap until downloaded, so these scopes stay on this device.
    case "family": case "roadmaps": return false;
    case "documents": return entry.kind !== "note";
    case "notes": return entry.kind === "note";
    case "recent": return now - Date.parse(entry.updated ?? entry.created ?? "") <= YEAR_MS;
    default: return true;
  }
}

function familyTitle(conversations: Record<string, Conversation>, conversation: Conversation) {
  const rootId = getConversationRootId(conversations, conversation.id);
  return rootId && rootId !== conversation.id ? conversations[rootId]?.title : undefined;
}

const newestFirst = (left?: string, right?: string) => (right ?? "").localeCompare(left ?? "");

/** One search over the documents on this device and the titles of those still in the cloud. */
export function searchLocalVault(request: VaultSearchRequest, input: LocalVaultSearchInput): VaultSearchResults {
  const { conversations, cloudDocuments = [], groups, categories } = input;
  const now = input.now ?? Date.now();
  const terms = vaultSearchTerms(request.query);
  const familyRootId = request.currentConversationId ? getConversationRootId(conversations, request.currentConversationId) : null;
  const scoped = Object.values(conversations).filter((conversation) => inScope(conversation, request, familyRootId, conversations, now));
  const loadedHit = (conversation: Conversation): VaultSearchDocumentHit => ({
    key: `loaded:${conversation.id}`, title: conversation.title, kindLabel: kindLabel(conversation),
    familyTitle: familyTitle(conversations, conversation), updatedAt: conversation.updatedAt,
    target: { kind: "loaded", conversationId: conversation.id },
  });

  if (!terms.length) {
    const { viewedAt } = input;
    const unnoted = scoped.filter((conversation) => !conversation.document?.marginNote);
    const sorted = viewedAt
      ? sortByRecentlyViewed(unnoted.map((conversation) => ({ id: conversation.id, createdAt: conversation.createdAt, updatedAt: conversation.updatedAt })), viewedAt)
        .map((item) => conversations[item.id])
      : unnoted.sort((left, right) => newestFirst(left.updatedAt, right.updatedAt));
    const documents = sorted.slice(0, RECENT_LIMIT).map(loadedHit);
    return { query: request.query, scope: request.scope, files: [], documents, passages: [], complete: true };
  }

  const query = readVaultQuery(request.query, request.matchCase);
  const files: VaultSearchFileHit[] = [];
  for (const conversation of scoped) {
    const record = searchRecord(conversation, conversations);
    const path = familyPath(conversations, conversation);
    if (!matchVaultQuery(query, { title: conversation.title, path, content: record.text, tags: record.tags, properties: record.properties })) continue;
    files.push({ ...loadedHit(conversation), createdAt: conversation.createdAt, ...matchingLines(query, conversation, record),
      titleMatched: vaultQueryTitleRanges(query, conversation.title).length > 0, nameMatches: matchVaultQuery(query, { title: conversation.title, path, content: "" }) });
  }
  for (const entry of cloudDocuments) {
    if (!cloudInScope(entry, request.scope, now)) continue;
    const path = entry.path.replace(/\.md$/iu, "");
    if (!matchVaultQuery(query, { title: entry.title, path, content: "" })) continue;
    files.push({
      key: `cloud:${entry.path}`, title: entry.title, kindLabel: entry.kind === "note" ? "Note" : "Document",
      updatedAt: entry.updated ?? entry.created, createdAt: entry.created, target: { kind: "cloud", path: entry.path },
      matchCount: 0, moreLines: 0, titleMatched: true, nameMatches: true, lines: [],
    });
  }
  return resultsFrom(request, query, sortFiles(files, request.sort));
}

/** The flat lists older views read, and the plain-words reading, from the matching files. */
function resultsFrom(request: VaultSearchRequest, query: VaultQuery, files: VaultSearchFileHit[]): VaultSearchResults {
  const documents = files.filter((file) => file.nameMatches).map(({ createdAt: _c, matchCount: _m, moreLines: _l, titleMatched: _t, nameMatches: _n, lines: _lines, ...hit }) => hit);
  const explain = isPlainVaultQuery(query) ? undefined : explainVaultQuery(query);
  return { query: request.query, scope: request.scope, files, ...(explain ? { explain } : {}), documents, passages: files.flatMap((file) => file.lines), complete: true };
}

const byName = new Intl.Collator(undefined, { numeric: true, sensitivity: "base" });
const timeOf = (value?: string) => { const time = Date.parse(value ?? ""); return Number.isFinite(time) ? time : 0; };
export function sortFiles(files: VaultSearchFileHit[], sort: VaultSearchSort = DEFAULT_VAULT_SEARCH_SORT) {
  const name = (a: VaultSearchFileHit, b: VaultSearchFileHit) => byName.compare(a.title, b.title) || a.key.localeCompare(b.key);
  const compare: Record<VaultSearchSort, (a: VaultSearchFileHit, b: VaultSearchFileHit) => number> = {
    "name-asc": name,
    "name-desc": (a, b) => name(b, a),
    "modified-new": (a, b) => timeOf(b.updatedAt) - timeOf(a.updatedAt) || name(a, b),
    "modified-old": (a, b) => timeOf(a.updatedAt) - timeOf(b.updatedAt) || name(a, b),
    "created-new": (a, b) => timeOf(b.createdAt ?? b.updatedAt) - timeOf(a.createdAt ?? a.updatedAt) || name(a, b),
    "created-old": (a, b) => timeOf(a.createdAt ?? a.updatedAt) - timeOf(b.createdAt ?? b.updatedAt) || name(a, b),
  };
  return files.sort(compare[sort] ?? name);
}

/** Where a document sits: its family's titles, root first, like a folder path. */
function familyPath(conversations: Record<string, Conversation>, conversation: Conversation) {
  const titles = [conversation.title];
  const seen = new Set([conversation.id]);
  for (let parent = conversation.parentId ? conversations[conversation.parentId] : undefined; parent && !seen.has(parent.id); parent = parent.parentId ? conversations[parent.parentId] : undefined) {
    seen.add(parent.id);
    titles.unshift(parent.title);
  }
  return titles.join("/");
}

type SearchSegment = { content: string; offset: number; evidence: SearchEvidenceRef; matchLabel: string; updatedAt: string; localOnly: boolean };
type SearchRecord = { text: string; segments: SearchSegment[]; tags: string[]; properties: Record<string, unknown> };
// A document is read for search once until it changes; conversations are replaced, never edited, when they change.
const searchRecords = new WeakMap<Conversation, SearchRecord>();
function searchRecord(conversation: Conversation, conversations: Record<string, Conversation>): SearchRecord {
  const cached = searchRecords.get(conversation);
  if (cached) return cached;
  const segments: SearchSegment[] = [];
  let text = "";
  const add = (content: string, evidence: SearchEvidenceRef, matchLabel: string, updatedAt: string, localOnly = false) => {
    if (!content) return;
    if (text) text += "\n\n";
    segments.push({ content, offset: text.length, evidence, matchLabel, updatedAt, localOnly });
    text += content;
  };
  for (const source of getPrimaryDocumentSources(conversation)) {
    add(source.content, { conversationId: conversation.id, sourceKind: source.sourceKind, sourceBlockId: source.sourceBlockId, messageId: source.messageId, noteId: source.noteId },
      source.sourceKind === "document" ? "Document passage" : source.sourceKind === "standalone-note" ? "Note content" : source.role === "assistant" ? "Assistant message" : "Your message", source.updatedAt);
  }
  const primaryNote = getStandaloneNote(conversation);
  for (const note of conversation.notes ?? []) {
    if (note === primaryNote) continue;
    add(note.content, { conversationId: conversation.id, sourceKind: "annotation", noteId: note.id }, note.kind === "side-chat" ? "Private side note" : "Private margin note", note.updatedAt, true);
  }
  const tags = [...new Set([...(conversation.tags ?? []), ...inlineVaultTags(text)])];
  const properties: Record<string, unknown> = {};
  if (conversation.tags?.length) properties.tags = conversation.tags;
  if (conversation.nodeType) properties.type = conversation.nodeType;
  if (conversation.hiddenFromAI) properties["hide-from-ai"] = true;
  if (conversation.aiInstruction) properties["ai-instruction"] = conversation.aiInstruction;
  if (conversation.languageLearning) { properties["learning-language"] = conversation.languageLearning.target; properties["translate-into"] = conversation.languageLearning.base; }
  for (const relation of conversation.relations ?? []) {
    const target = relation.targetConversationId ? conversations[relation.targetConversationId]?.title ?? relation.target : relation.target;
    if (target) properties[relation.type] = [...(properties[relation.type] as string[] | undefined ?? []), target];
  }
  properties.created = conversation.createdAt;
  properties.updated = conversation.updatedAt;
  const record = { text, segments, tags, properties };
  searchRecords.set(conversation, record);
  return record;
}

/** Lines listed under a matching document. Obsidian lists them all; the rest are counted. */
const LINES_PER_FILE = 5;
const LINE_SNIPPET = 220;

/** The line around its first match, starting shortly before it so the match shows even in two narrow lines. */
function snippetAround(line: string, at: number) {
  let start = at > 60 ? at - 40 : 0;
  if (start > 0) { const space = line.indexOf(" ", start); if (space >= 0 && space < at) start = space + 1; }
  let end = Math.min(line.length, start + LINE_SNIPPET);
  if (end < line.length) { const space = line.lastIndexOf(" ", end); if (space > at) end = space; }
  return `${start > 0 ? "…" : ""}${line.slice(start, end).trim()}${end < line.length ? "…" : ""}`;
}

function matchingLines(query: VaultQuery, conversation: Conversation, record: SearchRecord) {
  const lines: VaultSearchPassageHit[] = [];
  let matchCount = 0;
  let lineCount = 0;
  const ranges = vaultQueryTextRanges(query, record.text);
  let index = 0;
  for (const segment of record.segments) {
    const segmentEnd = segment.offset + segment.content.length;
    let lastLineStart = -1;
    for (; index < ranges.length && ranges[index].start < segmentEnd; index++) {
      const range = ranges[index];
      if (range.start < segment.offset) continue;
      matchCount++;
      const at = range.start - segment.offset;
      const lineStart = segment.content.lastIndexOf("\n", at - 1) + 1;
      if (lineStart === lastLineStart) continue;
      lastLineStart = lineStart;
      lineCount++;
      if (lines.length >= LINES_PER_FILE) continue;
      const newline = segment.content.indexOf("\n", at);
      const lineEnd = newline < 0 ? segment.content.length : newline;
      const line = segment.content.slice(lineStart, lineEnd);
      const quote = segment.content.slice(segment.content.lastIndexOf("\n\n", at - 1) < 0 ? 0 : segment.content.lastIndexOf("\n\n", at - 1) + 2, lineEnd);
      lines.push({
        key: `line:${conversation.id}:${segment.evidence.sourceKind}:${segment.evidence.sourceBlockId ?? segment.evidence.messageId ?? segment.evidence.noteId ?? ""}:${lineStart}`,
        conversationId: conversation.id, title: conversation.title, kindLabel: kindLabel(conversation), matchLabel: segment.matchLabel,
        preview: snippetAround(line, at - lineStart), passage: quote.length > 4000 ? line : quote, updatedAt: segment.updatedAt,
        evidence: { ...segment.evidence, quote: line, startOffset: lineStart, endOffset: lineEnd }, localOnly: segment.localOnly,
      });
    }
  }
  return { lines, matchCount, moreLines: Math.max(0, lineCount - lines.length) };
}

/** The search available today. It answers at once; a server provider would emit more than once. */
export function createLocalVaultSearchProvider(getInput: () => LocalVaultSearchInput): VaultSearchProvider {
  return {
    search(request, emit) {
      emit(searchLocalVault(request, getInput()));
      return () => undefined;
    },
  };
}

/** `useMarkdownVault().searchCloud`: streams the server's titles, then passages. */
export type VaultCloudSearch = (query: string, options: { limit?: number; signal?: AbortSignal }, onEvent: (event: VaultSearchEvent) => void) => Promise<void>;

const CLOUD_LIMIT = 50;
const CLOUD_DELAY_MS = 60;
const SOURCE_LABELS: Record<VaultSearchPassage["source"], string> = { document: "Document text", message: "Message", note: "Private note" };

function cloudEvidence(passage: VaultSearchPassage): SearchEvidenceRef {
  const quote = passage.snippet.slice(passage.match.start, passage.match.end);
  const range = { quote, startOffset: passage.position.start, endOffset: passage.position.end };
  if (passage.source === "message") return { conversationId: passage.id, sourceKind: "message", messageId: passage.position.messageId, ...range };
  if (passage.source === "note") return { conversationId: passage.id, sourceKind: "annotation", noteId: passage.position.noteId, ...range };
  return { conversationId: passage.id, sourceKind: "document", sourceBlockId: passage.position.blockId, ...range };
}

const RELATED_KINDS: Record<VaultRelatedPassage["kind"], string> = { document: "Document", note: "Note", chat: "Chat", file: "File" };
const RELATED_MATCHES: Record<VaultRelatedPassage["matched"], string> = { both: "Same words and meaning", keyword: "Same words", meaning: "Related by meaning" };

/** A search index match as a passage to open; an uploaded file opens the chat or document it is attached to, a vault PDF its own document. */
export function relatedPassageHit(passage: VaultRelatedPassage, attachedTitle?: string): VaultSearchPassageHit | null {
  const conversationId = passage.sourceKind === "attachment" ? passage.attachedTo : passage.id;
  if (!conversationId) return null;
  const evidence: SearchEvidenceRef = passage.sourceKind === "conversation" && passage.kind === "document" && passage.blockId
    ? { conversationId, sourceKind: "document", sourceBlockId: passage.blockId }
    : { conversationId, sourceKind: "conversation" };
  return {
    key: `related:${passage.sourceKind}:${passage.id}:${passage.passageIndex}`,
    conversationId, title: passage.title, kindLabel: RELATED_KINDS[passage.kind] ?? "Document",
    ...(passage.sourceKind === "attachment" && attachedTitle ? { familyTitle: `In ${attachedTitle}` } : {}),
    matchLabel: [passage.heading, RELATED_MATCHES[passage.matched]].filter(Boolean).join(" · "),
    preview: passage.snippet, passage: passage.snippet, updatedAt: passage.updatedAt ?? "", evidence, localOnly: false,
    ...(passage.path ? { cloudPath: passage.path } : {}),
  };
}

/**
 * A "Found it" document as a result to open: at its best passage when the index
 * matched one, otherwise as the document itself. Only what can be opened from
 * this device or downloaded from the cloud is kept.
 */
export function foundHit(document: VaultFoundDocument, input: LocalVaultSearchInput, indexById: Map<string, VaultIndexEntry>,
  scope: VaultSearchScope, now: number, passageInScope: (passage: VaultRelatedPassage) => boolean): VaultFoundHit[] {
  const known = Object.hasOwn(input.conversations, document.id);
  const entry = indexById.get(document.id);
  const path = document.path ?? entry?.path;
  if (!known && !path) return [];
  if (document.passage && passageInScope(document.passage)) {
    const attachedTitle = document.passage.attachedTo ? input.conversations[document.passage.attachedTo]?.title ?? indexById.get(document.passage.attachedTo)?.title : undefined;
    const hit = relatedPassageHit(document.passage, attachedTitle);
    if (hit && hit.conversationId === document.id) {
      const { cloudPath: _cloudPath, ...loaded } = hit;
      return [{ kind: "passage", hit: { ...(known ? loaded : { ...hit, cloudPath: hit.cloudPath ?? path }), key: `found:${document.id}`, title: document.title, matchLabel: document.why, why: document.why } }];
    }
  }
  const conversation = input.conversations[document.id];
  if (conversation && !inScope(conversation, { query: "", scope }, null, input.conversations, now)) return [];
  if (!conversation && entry && !cloudInScope(entry, scope, now)) return [];
  return [{ kind: "document", hit: {
    key: `found:${document.id}`, title: conversation?.title ?? document.title,
    kindLabel: conversation ? kindLabel(conversation) : entry?.kind === "note" ? "Note" : "Document",
    ...(conversation ? { familyTitle: familyTitle(input.conversations, conversation) } : {}),
    updatedAt: conversation?.updatedAt ?? document.updatedAt ?? entry?.updated,
    target: known ? { kind: "loaded", conversationId: document.id } : { kind: "cloud", path: path! },
    why: document.why, ...(document.hiddenFromAI || conversation?.hiddenFromAI ? { hiddenFromAI: true } : {}),
  } }];
}

/**
 * Searches this device at once, then adds what the server finds in the rest of
 * the vault. Documents already on this device are answered locally, so unsynced
 * edits are found and nothing is listed twice. Without `searchCloud`, or for
 * the family scope (which only this device knows), it is the local search.
 */
export function createVaultSearchProvider(getInput: () => LocalVaultSearchInput, searchCloud?: VaultCloudSearch): VaultSearchProvider {
  return {
    search(request, emit) {
      const input = getInput();
      const local = searchLocalVault(request, input);
      if (!searchCloud || !vaultSearchTerms(request.query).length || request.scope === "family" || request.scope === "roadmaps") {
        emit(local);
        return () => undefined;
      }
      const now = input.now ?? Date.now();
      const indexById = new Map((input.cloudDocuments ?? []).map((entry) => [entry.id, entry]));
      const known = (id: string) => Object.hasOwn(input.conversations, id);
      const passageInScope = (passage: VaultSearchPassage) => {
        const entry = indexById.get(passage.id);
        if (request.scope === "notes") return entry?.kind === "note";
        if (request.scope === "documents") return entry?.kind !== "note";
        if (request.scope === "recent") return now - Date.parse(passage.updated ?? entry?.updated ?? "") <= YEAR_MS;
        return true;
      };
      const query = readVaultQuery(request.query, request.matchCase);
      // Documents still in the cloud, by path; this device answers for the rest.
      const files = [...local.files];
      const cloudFiles = new Map(files.flatMap((file) => file.target.kind === "cloud" ? [[file.target.path, file] as const] : []));
      const seenPassages = new Set<string>();
      let related: VaultSearchPassageHit[] = [];
      let found: VaultSearchFound | undefined;
      let notice: string | undefined;
      let finished = false;
      const cloudFile = (entry: { path: string; title: string; kind: "note" | "chat" | "document"; updated?: string; created?: string }) => {
        let file = cloudFiles.get(entry.path);
        if (!file) {
          file = { key: `cloud:${entry.path}`, title: entry.title, kindLabel: entry.kind === "note" ? "Note" : "Document",
            updatedAt: entry.updated ?? entry.created, createdAt: entry.created, target: { kind: "cloud", path: entry.path },
            matchCount: 0, moreLines: 0, titleMatched: false, nameMatches: false, lines: [] };
          cloudFiles.set(entry.path, file);
          files.push(file);
        }
        return file;
      };
      const send = (complete: boolean) => {
        const results = resultsFrom(request, query, sortFiles([...files], request.sort));
        emit({ ...results, ...(related.length ? { related } : {}), ...(found ? { found } : {}), complete, ...(notice ? { notice } : {}) });
      };
      const relatedInScope = (passage: VaultRelatedPassage) => {
        if (request.scope === "notes") return passage.kind === "note";
        if (request.scope === "documents") return passage.kind !== "note";
        if (request.scope === "recent") return now - Date.parse(passage.updatedAt ?? "") <= YEAR_MS;
        return true;
      };
      send(false);

      const controller = new AbortController();
      const timer = setTimeout(() => {
        void searchCloud(request.query, { limit: CLOUD_LIMIT, signal: controller.signal }, (event) => {
          if (controller.signal.aborted || finished) return;
          if (event.type === "documents") {
            for (const entry of event.results) {
              if (known(entry.id) || !cloudInScope(entry, request.scope, now)) continue;
              // The server lists titles holding the words; the full query decides.
              const path = entry.path.replace(/\.md$/iu, "");
              if (!matchVaultQuery(query, { title: entry.title, path, content: "" })) continue;
              const file = cloudFile(entry);
              file.titleMatched = file.nameMatches = true;
            }
            send(false);
          } else if (event.type === "passages") {
            if (event.error) notice = event.error;
            for (const passage of event.results) {
              const key = `cloud-passage:${passage.id}:${passage.source}:${passage.position.blockId ?? passage.position.messageId ?? passage.position.noteId ?? ""}:${passage.position.start}`;
              if (known(passage.id) || seenPassages.has(key) || !passageInScope(passage)) continue;
              seenPassages.add(key);
              const entry = indexById.get(passage.id);
              const path = passage.path ?? entry?.path;
              if (!path) continue;
              const file = cloudFile({ path, title: passage.title, kind: entry?.kind ?? "document", updated: passage.updated ?? entry?.updated, created: entry?.created });
              file.matchCount++;
              if (file.lines.length >= LINES_PER_FILE) { file.moreLines++; continue; }
              file.lines.push({
                key, conversationId: passage.id, title: passage.title, kindLabel: file.kindLabel,
                matchLabel: SOURCE_LABELS[passage.source], preview: passage.snippet, passage: passage.snippet,
                updatedAt: passage.updated ?? "", evidence: cloudEvidence(passage), localOnly: passage.source === "note",
                cloudPath: path,
              });
            }
            send(false);
          } else if (event.type === "related") {
            if (event.warning) notice ??= event.warning;
            related = event.results.filter(relatedInScope).flatMap((passage) => {
              const attachedTitle = passage.attachedTo ? input.conversations[passage.attachedTo]?.title ?? indexById.get(passage.attachedTo)?.title : undefined;
              const hit = relatedPassageHit(passage, attachedTitle);
              if (!hit) return [];
              if (known(hit.conversationId)) {
                const { cloudPath: _cloudPath, ...loaded } = hit;
                return [loaded];
              }
              // Otherwise only what can be downloaded from the cloud can open.
              return hit.cloudPath ? [hit] : [];
            });
            send(false);
          } else if (event.type === "found") {
            const hits = event.documents.flatMap((document) => foundHit(document, input, indexById, request.scope, now, relatedInScope));
            found = hits.length && event.verdict !== "none" && event.verdict !== "unclear"
              ? { verdict: event.verdict, question: event.question, hits } : undefined;
            send(false);
          } else if (event.type === "done") {
            finished = true;
            send(true);
          } else {
            finished = true;
            notice = "The cloud search stopped early. Results from this device are complete.";
            send(true);
          }
        }).then(() => {
          // A stream that ends without "done" was cut off.
          if (controller.signal.aborted || finished) return;
          finished = true;
          notice ??= "The cloud search stopped early. Results from this device are complete.";
          send(true);
        }, () => {
          if (controller.signal.aborted || finished) return;
          finished = true;
          // Older servers cannot search; this device's results stand on their own.
          send(true);
        });
      }, CLOUD_DELAY_MS);
      return () => { clearTimeout(timer); controller.abort(); };
    },
  };
}

/**
 * Remembers recent finished searches, so local edits that refresh the results
 * (which happen on every keystroke while results stay open) reuse the server's
 * answer instead of asking again.
 */
export function cacheVaultCloudSearch(search: VaultCloudSearch, { maxAgeMs = 60_000, size = 20, now = Date.now } = {}): VaultCloudSearch {
  const finished = new Map<string, { at: number; events: VaultSearchEvent[] }>();
  return async (query, options, onEvent) => {
    const key = JSON.stringify([query.trim(), options.limit]);
    const cached = finished.get(key);
    if (cached && now() - cached.at <= maxAgeMs) {
      for (const event of cached.events) onEvent(event);
      return;
    }
    finished.delete(key);
    const events: VaultSearchEvent[] = [];
    await search(query, options, (event) => { events.push(event); onEvent(event); });
    const complete = events.at(-1)?.type === "done" && !events.some((event) => event.type === "passages" && event.error);
    if (complete && !options.signal?.aborted) {
      finished.set(key, { at: now(), events });
      if (finished.size > size) finished.delete(finished.keys().next().value!);
    }
  };
}
