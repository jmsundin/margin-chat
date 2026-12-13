import { readerParagraphs } from "./languageReader";

/**
 * Read aloud: any document read to you from top to bottom, one sentence after another, with a
 * player floating at the bottom of the screen (play, pause, stop, back and forward by seconds,
 * speed). Not translation and not Language learning: the page is read in the language it is written in.
 * Sentences are what the voices read, so skipping by seconds moves by sentences whose length is estimated.
 */
export interface ReadAloudSentence { index: number; text: string; heading: boolean; blockId: string }

/** A page's front matter (`---` … `---` at the very top) is settings, not something to read. */
function withoutFrontMatter(content: string): string {
  const match = /^---\r?\n[\s\S]*?\r?\n---[ \t]*(?:\r?\n|$)/u.exec(content);
  return match ? content.slice(match[0].length) : content;
}

/** The sentences to read, in order: headings, paragraphs and list items; code, tables, pictures and embeds are left out. */
export function readAloudSentences(blocks: ReadonlyArray<{ id: string; content: string }>, language?: string): ReadAloudSentence[] {
  const cleaned = blocks.map((block, index) => index === 0 ? { ...block, content: withoutFrontMatter(block.content) } : block);
  let index = 0;
  return readerParagraphs(cleaned, language).flatMap((paragraph) => paragraph.sentences
    .filter((sentence) => /[\p{L}\p{N}]/u.test(sentence.text))
    .map((sentence) => ({ index: index++, text: sentence.text, heading: paragraph.heading > 0, blockId: paragraph.blockId })));
}

/** About how long a voice takes over a sentence at normal speed: ~15 characters a second, and a pause after headings. */
export function estimatedSeconds(sentence: { text: string; heading?: boolean }): number {
  return Math.max(0.8, sentence.text.length / 15) + (sentence.heading ? 0.5 : 0.2);
}

/** When each sentence starts, at normal speed, and how long the whole page takes. */
export function readAloudTimeline(sentences: ReadonlyArray<{ text: string; heading?: boolean }>): { starts: number[]; total: number } {
  const starts: number[] = [];
  let total = 0;
  for (const sentence of sentences) { starts.push(total); total += estimatedSeconds(sentence); }
  return { starts, total };
}

/** The sentence being read `seconds` into the page. */
export function sentenceAtSecond(starts: ReadonlyArray<number>, seconds: number): number {
  if (!starts.length) return 0;
  let low = 0, high = starts.length - 1;
  while (low < high) {
    const middle = Math.ceil((low + high) / 2);
    if (starts[middle] <= seconds) low = middle; else high = middle - 1;
  }
  return low;
}

/**
 * Where a skip lands: `delta` seconds (at normal speed, scaled by `rate`) from the current point,
 * which is `elapsed` seconds into sentence `at`. Back always reaches at least the start of an
 * earlier sentence when the current one has only just begun, as a podcast's back button would.
 */
export function skipTarget(starts: ReadonlyArray<number>, total: number, at: number, elapsed: number, delta: number, rate = 1): number {
  if (!starts.length) return 0;
  const now = (starts[at] ?? 0) + Math.max(0, elapsed) * rate;
  const target = Math.min(Math.max(0, now + delta * rate), Math.max(0, total - 0.01));
  const landed = sentenceAtSecond(starts, target);
  if (delta < 0 && landed === at && elapsed < 1.5 && at > 0) return at - 1;
  if (delta > 0 && landed === at && at < starts.length - 1) return at + 1;
  return landed;
}

export function formatClock(seconds: number): string {
  const whole = Math.max(0, Math.round(seconds));
  const hours = Math.floor(whole / 3600), minutes = Math.floor((whole % 3600) / 60), rest = whole % 60;
  return hours ? `${hours}:${String(minutes).padStart(2, "0")}:${String(rest).padStart(2, "0")}` : `${minutes}:${String(rest).padStart(2, "0")}`;
}

export const READ_ALOUD_SPEEDS = [0.75, 1, 1.25, 1.5, 1.75, 2] as const;

const PLACES_KEY = "margin-chat:read-aloud-places";
const SPEED_KEY = "margin-chat:read-aloud-speed";

/** The sentence a document was left at, so Read aloud picks up there next time. */
export function loadReadAloudPlace(documentId: string): number {
  try { const value = JSON.parse(localStorage.getItem(PLACES_KEY) ?? "{}")?.[documentId]; return Number.isInteger(value) && value > 0 ? value : 0; } catch { return 0; }
}

export function saveReadAloudPlace(documentId: string, sentence: number) {
  try {
    const places = JSON.parse(localStorage.getItem(PLACES_KEY) ?? "{}") as Record<string, number>;
    delete places[documentId];
    if (sentence > 0) places[documentId] = sentence;
    const entries = Object.entries(places).slice(-200);
    localStorage.setItem(PLACES_KEY, JSON.stringify(Object.fromEntries(entries)));
  } catch { /* Private windows forget the place. */ }
}

export function loadReadAloudSpeed(): number {
  try { const value = Number(localStorage.getItem(SPEED_KEY)); return (READ_ALOUD_SPEEDS as readonly number[]).includes(value) ? value : 1; } catch { return 1; }
}

export function saveReadAloudSpeed(speed: number) {
  try { localStorage.setItem(SPEED_KEY, String(speed)); } catch { /* Kept until reload. */ }
}

const escape = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/gu, "\\$&");

/**
 * Where a sentence is in the text on screen, word for word, ignoring the Markdown marks and spacing
 * between words. Looks from `from` on first, so a sentence that appears twice is found in reading order.
 * Long sentences are matched by their first and last words, so a link or footnote in the middle doesn't lose them.
 */
export function findSentenceIn(haystack: string, sentence: string, from = 0): { start: number; end: number } | null {
  const words = sentence.match(/[\p{L}\p{M}\p{N}]+/gu) ?? [];
  if (!words.length) return null;
  const gap = "[^\\p{L}\\p{M}\\p{N}]*";
  const pattern = words.length <= 14 ? words.map(escape).join(gap)
    : `${words.slice(0, 6).map(escape).join(gap)}[\\s\\S]{0,${sentence.length * 2}}?${words.slice(-4).map(escape).join(gap)}`;
  const regex = new RegExp(pattern, "giu");
  for (const start of from > 0 ? [from, 0] : [0]) {
    regex.lastIndex = start;
    const match = regex.exec(haystack);
    if (!match) continue;
    // The full stop, question mark or closing quote after the last word is part of the sentence too.
    const after = /^[^\s\p{L}\p{M}\p{N}]{0,3}/u.exec(haystack.slice(match.index + match[0].length))?.[0].length ?? 0;
    return { start: match.index, end: match.index + match[0].length + after };
  }
  return null;
}
