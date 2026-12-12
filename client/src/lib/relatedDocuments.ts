/**
 * What is near a document but not connected to it yet (thread "Rethink search as a thinking and
 * discovery tool"), for Keep reading and the Related tab of search.
 *
 * With a cloud vault the server compares the document's passages with every other passage by
 * meaning (GET /api/vault/related) and says which two passages matched. Without one, or before the
 * document is indexed, the same list comes from word weights on this device, with the words the two
 * documents share as the reason. Neither costs an AI request.
 */
import { isCompactDocument, type AppState, type Conversation } from "@margin-chat/workspace-contracts";
import { alreadyConnected, terms } from "./relatedBeside";
import { ownPassages, plainText } from "./rediscover";

export interface RelatedSide { snippet: string; heading: string | null; blockId: string | null; pageNumber?: number | null }

export interface RelatedDocument {
  id: string;
  title: string;
  /** How close, from 0 to 1. Meaning scores and word scores are on different scales; compare within one list only. */
  similarity: number;
  /** "meaning": the server matched passages by embedding; "words": shared words on this device. */
  basis: "meaning" | "words";
  /** The passage of the open document that matched best, and the other document's. */
  mine?: RelatedSide;
  theirs?: RelatedSide;
  /** For "words": the words they share, most telling first. */
  shared?: string[];
  updatedAt?: string | null;
}

export interface CloudRelatedResult { results: Array<Omit<RelatedDocument, "basis"> & { sourceKind?: string; kind?: string }>; indexed: boolean; warning?: string }

/** Suggestions per list. */
export const RELATED_LIMIT = 3;
/** A word match must score at least this (cosine of word weights) and share this many words. */
const WORD_MIN_SCORE = 0.1;
const WORD_MIN_SHARED = 2;
const MIN_WORDS = 5;
const DISPLAY_SHARED = 3;
/** Pairs marked "Not related" on this device. */
const NOT_RELATED_KEY = "margin-chat:not-related";
const NOT_RELATED_MAX = 500;

interface WordVector { weights: Map<string, number>; norm: number; display: Map<string, string> }

/** The words of a document the person or anyone wrote, title included. */
function documentText(conversation: Conversation): string {
  const passages = ownPassages(conversation);
  const body = passages.length ? passages.map((passage) => plainText(passage.content)).join("\n")
    : (conversation.document?.blocks ?? []).map((block) => plainText(block.content)).join("\n");
  return `${conversation.title}\n${body}`;
}

function countWords(text: string) {
  const counts = new Map<string, number>();
  const display = new Map<string, string>();
  for (const word of terms(text)) counts.set(word, (counts.get(word) ?? 0) + 1);
  for (const raw of text.toLowerCase().match(/[\p{L}\p{N}][\p{L}\p{N}'-]*/gu) ?? []) {
    const [stem] = terms(raw);
    if (stem && !display.has(stem)) display.set(stem, raw);
  }
  return { counts, display };
}

export interface WordIndex { vectors: Map<string, WordVector>; idf: Map<string, number>; size: number; titles: Map<string, string> }

/** Word weights for every document in the workspace (not margin notes or compact cards). */
export function buildWordIndex(state: Pick<AppState, "conversations">): WordIndex {
  const counted = new Map<string, ReturnType<typeof countWords>>();
  const titles = new Map<string, string>();
  const df = new Map<string, number>();
  for (const conversation of Object.values(state.conversations)) {
    if (conversation.noteChat || isCompactDocument(conversation)) continue;
    const words = countWords(documentText(conversation));
    counted.set(conversation.id, words);
    titles.set(conversation.id, conversation.title.trim() || "Untitled");
    for (const term of words.counts.keys()) df.set(term, (df.get(term) ?? 0) + 1);
  }
  const size = Math.max(1, counted.size);
  const idf = new Map<string, number>();
  for (const [term, count] of df) idf.set(term, Math.log(1 + size / count));
  const vectors = new Map<string, WordVector>();
  for (const [id, { counts, display }] of counted) {
    if (counts.size < MIN_WORDS) continue;
    const weights = new Map<string, number>();
    let sum = 0;
    for (const [term, count] of counts) {
      const weight = (1 + Math.log(count)) * (idf.get(term) ?? 0);
      weights.set(term, weight);
      sum += weight * weight;
    }
    vectors.set(id, { weights, norm: Math.sqrt(sum) || 1, display });
  }
  return { vectors, idf, size, titles };
}

/** Documents that share the most telling words with `documentId`, best first. */
export function relatedByWords(index: WordIndex, documentId: string, exclude: ReadonlySet<string>, limit = RELATED_LIMIT): RelatedDocument[] {
  const mine = index.vectors.get(documentId);
  if (!mine) return [];
  const found: RelatedDocument[] = [];
  for (const [id, other] of index.vectors) {
    if (id === documentId || exclude.has(id)) continue;
    let dot = 0;
    const shared: [string, number][] = [];
    for (const [term, weight] of mine.weights) {
      const theirs = other.weights.get(term);
      if (!theirs) continue;
      dot += weight * theirs;
      shared.push([term, weight * theirs]);
    }
    if (shared.length < WORD_MIN_SHARED) continue;
    const similarity = dot / (mine.norm * other.norm);
    if (similarity < WORD_MIN_SCORE) continue;
    found.push({ id, title: index.titles.get(id) ?? "Untitled", similarity, basis: "words",
      shared: shared.sort((a, b) => b[1] - a[1]).slice(0, DISPLAY_SHARED).map(([term]) => mine.display.get(term) ?? term) });
  }
  return found.sort((a, b) => b.similarity - a.similarity || a.title.localeCompare(b.title)).slice(0, limit);
}

/** The server's answer as suggestions, without documents already connected or marked not related. */
export function relatedFromCloud(result: CloudRelatedResult, state: Pick<AppState, "conversations">, exclude: ReadonlySet<string>, limit = RELATED_LIMIT): RelatedDocument[] {
  return result.results
    .filter((entry) => !exclude.has(entry.id) && (entry.sourceKind ?? "conversation") === "conversation")
    .slice(0, limit)
    .map((entry) => ({
      id: entry.id, title: state.conversations[entry.id]?.title.trim() || entry.title || "Untitled", similarity: entry.similarity, basis: "meaning" as const,
      mine: entry.mine, theirs: entry.theirs, updatedAt: entry.updatedAt ?? null,
    }));
}

/** Documents this one is already connected to, plus pairs marked "Not related". */
export function relatedExclusions(conversation: Conversation, state: Pick<AppState, "conversations">): Set<string> {
  const ids = alreadyConnected(conversation, state);
  for (const pair of readNotRelated()) {
    const [a, b] = pair.split("\n");
    if (a === conversation.id && b) ids.add(b);
    if (b === conversation.id && a) ids.add(a);
  }
  return ids;
}

/** One line saying why two documents were suggested together. */
export function relatedReason(entry: RelatedDocument): string {
  if (entry.basis === "words") return entry.shared?.length ? `Both mention ${entry.shared.join(", ")}` : "Uses many of the same words";
  return entry.theirs?.snippet ? `“${entry.theirs.snippet}”` : "Close in meaning";
}

function readNotRelated(): string[] {
  try {
    const value = JSON.parse(localStorage.getItem(NOT_RELATED_KEY) ?? "[]");
    return Array.isArray(value) ? value.filter((item): item is string => typeof item === "string") : [];
  } catch { return []; }
}

/** Remembers on this device that two documents should not be suggested together again. */
export function markNotRelated(a: string, b: string) {
  const pair = [a, b].sort().join("\n");
  const pairs = readNotRelated().filter((item) => item !== pair);
  pairs.push(pair);
  try { localStorage.setItem(NOT_RELATED_KEY, JSON.stringify(pairs.slice(-NOT_RELATED_MAX))); } catch { /* kept for this page only */ }
}

/**
 * Words to look a document up on Wikipedia by: its title, or when the title says little
 * ("Untitled", "Notes"), its most telling words.
 */
export function wikipediaQueryFor(conversation: Conversation, index?: WordIndex): string {
  const title = conversation.title.replace(/[#*_`[\]]/g, " ").replace(/\s+/g, " ").trim();
  const vague = !title || /^(untitled|notes?|new (note|document|page)|draft|ideas?|todo|journal|\d[\d\s/.-]*)$/i.test(title);
  if (!vague) return title.slice(0, 120);
  const mine = index?.vectors.get(conversation.id);
  if (!mine) return "";
  return [...mine.weights].sort((a, b) => b[1] - a[1]).slice(0, 4).map(([term]) => mine.display.get(term) ?? term).join(" ");
}
