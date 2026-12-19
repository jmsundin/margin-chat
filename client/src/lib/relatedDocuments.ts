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
import { alreadyConnected, termOf } from "./relatedBeside";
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

export interface RelatedCloudOptions {
  limit?: number;
  signal?: AbortSignal;
  /** The document's title and paragraphs as they read now; without them the server uses what it indexed. */
  title?: string;
  texts?: string[];
}

export interface CloudRelatedResult { results: Array<Omit<RelatedDocument, "basis"> & { sourceKind?: string; kind?: string }>; indexed: boolean; warning?: string }

/** Suggestions per list. */
export const RELATED_LIMIT = 3;
/** A word match must score at least this (cosine of word weights) and share this many words. */
const WORD_MIN_SCORE = 0.1;
const WORD_MIN_SHARED = 2;
const MIN_WORDS = 5;
const DISPLAY_SHARED = 3;
/** A shared two-word phrase ("reverse engineer") says more than either word alone. */
const PHRASE_WEIGHT = 1.5;
/**
 * Words that carry a sentence but not a subject, so two notes sharing them say nothing
 * ("Both mention regarding, general"). Kept here, not in relatedBeside's list, so nothing else
 * changes how it matches.
 */
const VAGUE = new Set(("regarding concerning versus general generally specific specifically actually basically "
  + "certain certainly different differently important especially example examples instead kind kinds part parts "
  + "point points question questions reason reasons idea ideas able sure true whole simply probably usually "
  + "already enough every everything nothing anything someone something problem problems challenge challenges "
  + "approach approaches way ways mind start started help helps helpful useful").split(" "));
/** Paragraphs sent to the server to compare by meaning, and how long one may get. */
const MEANING_TEXTS = 8;
const MEANING_TEXT_MIN = 40;
const MEANING_TEXT_MAX = 1_200;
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
  // Words in order, with null where a stop word or line break separates them, so phrases never
  // jump over a word ("learning in general" is not the phrase "learning general").
  let previous: { stem: string; raw: string } | null = null;
  for (const line of text.toLowerCase().split(/\n+/)) {
    previous = null;
    for (const raw of line.match(/[\p{L}\p{N}][\p{L}\p{N}'-]*/gu) ?? []) {
      const stem = termOf(raw);
      if (!stem || VAGUE.has(raw) || VAGUE.has(stem)) { previous = null; continue; }
      counts.set(stem, (counts.get(stem) ?? 0) + 1);
      if (!display.has(stem)) display.set(stem, raw);
      if (previous) {
        const phrase = `${previous.stem} ${stem}`;
        counts.set(phrase, (counts.get(phrase) ?? 0) + 1);
        if (!display.has(phrase)) display.set(phrase, `${previous.raw} ${raw}`);
      }
      previous = { stem, raw };
    }
  }
  return { counts, display };
}

/** A conversation is never changed in place, so its words are counted once and an index rebuilt later reuses them. */
const wordCounts = new WeakMap<Conversation, ReturnType<typeof countWords>>();

function wordsOf(conversation: Conversation) {
  let words = wordCounts.get(conversation);
  if (!words) {
    words = countWords(documentText(conversation));
    wordCounts.set(conversation, words);
  }
  return words;
}

/**
 * The same index as buildWordIndex, with the reading of every document spread over short slices: `pause` lets
 * the page draw and take taps in between. Resolves to null when `stopped` says nobody wants it any more.
 */
export async function buildWordIndexInSlices(state: Pick<AppState, "conversations">, pause: () => Promise<void>,
  stopped: () => boolean = () => false, sliceMs = 8): Promise<WordIndex | null> {
  let since = performance.now();
  for (const conversation of Object.values(state.conversations)) {
    if (conversation.noteChat || isCompactDocument(conversation) || wordCounts.has(conversation)) continue;
    wordsOf(conversation);
    if (performance.now() - since < sliceMs) continue;
    await pause();
    if (stopped()) return null;
    since = performance.now();
  }
  return buildWordIndex(state);
}

export interface WordIndex { vectors: Map<string, WordVector>; idf: Map<string, number>; size: number; titles: Map<string, string> }

/** Word weights for every document in the workspace (not margin notes or compact cards). */
export function buildWordIndex(state: Pick<AppState, "conversations">): WordIndex {
  const counted = new Map<string, ReturnType<typeof countWords>>();
  const titles = new Map<string, string>();
  const df = new Map<string, number>();
  for (const conversation of Object.values(state.conversations)) {
    if (conversation.noteChat || isCompactDocument(conversation)) continue;
    const words = wordsOf(conversation);
    counted.set(conversation.id, words);
    titles.set(conversation.id, conversation.title.trim() || "Untitled");
    for (const term of words.counts.keys()) df.set(term, (df.get(term) ?? 0) + 1);
  }
  const size = Math.max(1, counted.size);
  const idf = new Map<string, number>();
  for (const [term, count] of df) idf.set(term, Math.log(1 + size / count));
  const vectors = new Map<string, WordVector>();
  for (const [id, { counts, display }] of counted) {
    if ([...counts.keys()].filter((term) => !term.includes(" ")).length < MIN_WORDS) continue;
    const weights = new Map<string, number>();
    let sum = 0;
    for (const [term, count] of counts) {
      const weight = (1 + Math.log(count)) * (idf.get(term) ?? 0) * (term.includes(" ") ? PHRASE_WEIGHT : 1);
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
  // Scores first, for every document; the shared words are listed only for the few that are shown.
  const found: { id: string; title: string; similarity: number; other: WordVector }[] = [];
  for (const [id, other] of index.vectors) {
    if (id === documentId || exclude.has(id)) continue;
    let dot = 0;
    let sharedWords = 0;
    // Walking the shorter list finds the same shared terms with fewer look-ups.
    const [few, many] = mine.weights.size <= other.weights.size ? [mine.weights, other.weights] : [other.weights, mine.weights];
    for (const [term, weight] of few) {
      const theirs = many.get(term);
      if (!theirs) continue;
      dot += weight * theirs;
      // A shared phrase counts as its two words, which are shared too.
      if (!term.includes(" ")) sharedWords += 1;
    }
    if (sharedWords < WORD_MIN_SHARED) continue;
    const similarity = dot / (mine.norm * other.norm);
    if (similarity < WORD_MIN_SCORE) continue;
    found.push({ id, title: index.titles.get(id) ?? "Untitled", similarity, other });
  }
  return found.sort((a, b) => b.similarity - a.similarity || a.title.localeCompare(b.title)).slice(0, limit).map(({ other, ...entry }) => {
    const shared: [string, number][] = [];
    for (const [term, weight] of mine.weights) {
      const theirs = other.weights.get(term);
      if (theirs) shared.push([term, weight * theirs]);
    }
    return { ...entry, basis: "words" as const, shared: sharedForDisplay(shared).map((term) => mine.display.get(term) ?? term) };
  });
}

/** The most telling shared terms, phrases first, leaving out a word its phrase already shows. */
function sharedForDisplay(shared: [string, number][]): string[] {
  const ranked = shared.sort((a, b) => (Number(b[0].includes(" ")) - Number(a[0].includes(" "))) || b[1] - a[1]).map(([term]) => term);
  const picked: string[] = [];
  for (const term of ranked) {
    if (picked.length >= DISPLAY_SHARED) break;
    if (picked.some((phrase) => phrase.includes(" ") && phrase.split(" ").includes(term))) continue;
    if (term.includes(" ") && picked.some((phrase) => phrase.includes(" ") && phrase.split(" ").some((word) => term.split(" ").includes(word)))) continue;
    picked.push(term);
  }
  return picked;
}

/**
 * The document's paragraphs as they read now, for the server to compare by meaning: the person's
 * own writing first (it says what the note is about), short lines joined to their neighbours.
 */
export function meaningTexts(conversation: Conversation): string[] {
  const own = ownPassages(conversation).map((passage) => plainText(passage.content));
  const all = own.some((text) => text.trim()) ? own : (conversation.document?.blocks ?? []).map((block) => plainText(block.content));
  const texts: string[] = [];
  let current = "";
  for (const raw of all) {
    const text = raw.replace(/\s+/g, " ").trim();
    if (!text) continue;
    current = current ? `${current} ${text}` : text;
    if (current.length >= MEANING_TEXT_MIN * 3) { texts.push(current.slice(0, MEANING_TEXT_MAX)); current = ""; }
    if (texts.length >= MEANING_TEXTS) break;
  }
  if (current && texts.length < MEANING_TEXTS) {
    if (current.length >= MEANING_TEXT_MIN || !texts.length) texts.push(current.slice(0, MEANING_TEXT_MAX));
    else texts[texts.length - 1] = `${texts[texts.length - 1]} ${current}`.slice(0, MEANING_TEXT_MAX);
  }
  return texts.filter((text) => text.length >= MEANING_TEXT_MIN);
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
