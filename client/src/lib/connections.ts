/**
 * Connection questions (Settings → Features → Connection questions): two older notes of the
 * person's own that never point at each other, yet share an idea, come back together, and the AI
 * asks one question about how they connect. Resurfacing becomes thinking: the answer is written in
 * a margin note that links the two, so the map gains the connection too.
 * The pair is chosen on the device from word weights (relatedBeside.ts); the AI is only asked when
 * the person chooses to ask.
 */
import type { AppState, Conversation } from "@margin-chat/workspace-contracts";
import { alreadyConnected, describeWhen, terms, type RelatedIndex } from "./relatedBeside";
import { dayNumber, ownPassages, plainText, type RediscoverLog } from "./rediscover";

/** Alike enough to share an idea, far enough apart that the link isn't obvious (cosine of word weights). */
export const PAIR_MIN_SCORE = 0.05;
export const PAIR_MAX_SCORE = 0.32;
/** Meaningful words the two must share, so one rare word can't make a pair. */
export const PAIR_MIN_SHARED = 2;
/** How many notes are tried as the first of a pair; the rest of the vault is searched for the second. */
const PAIR_SEEDS = 40;
/** How much of the other note goes into the question, so the AI knows what it says. */
const OTHER_NOTE_CHARS = 1500;

export interface ConnectionNote { id: string; title: string; when: string | null }
export interface ConnectionPair { a: ConnectionNote; b: ConnectionNote; shared: string[]; score: number }

/** A small, stable variety: the same day gives the same order, another day may not. */
function jitter(id: string, today: number): number {
  let hash = today * 2654435761;
  for (let i = 0; i < id.length; i += 1) hash = Math.imul(hash ^ id.charCodeAt(i), 16777619);
  return ((hash >>> 0) % 1000) / 1000;
}

/**
 * Two older notes that might connect, or null. Neither links to the other, they sit in different
 * folders when both are in folders, and neither is one the person asked Rediscover to stop showing
 * or put off. `skip` (the open document, notes hidden from AI) is left out.
 */
export function findConnectionPair({ index, state, log, now, skip = new Set() }: {
  index: RelatedIndex;
  state: Pick<AppState, "conversations">;
  log?: RediscoverLog;
  now: number;
  skip?: ReadonlySet<string>;
}): ConnectionPair | null {
  const today = dayNumber(now);
  const usable = index.notes.filter((note) => {
    if (skip.has(note.id) || !state.conversations[note.id]) return false;
    const entry = log?.notes[note.id];
    return !entry || (entry.gap >= 0 && entry.due <= today);
  });
  if (usable.length < 2) return null;
  const seeds = [...usable].sort((x, y) => jitter(y.id, today) - jitter(x.id, today)).slice(0, PAIR_SEEDS);
  let best: (ConnectionPair & { rank: number }) | null = null;
  for (const a of seeds) {
    const connected = alreadyConnected(state.conversations[a.id], state);
    for (const b of usable) {
      if (b.id === a.id || connected.has(b.id) || (a.folder && b.folder && a.folder === b.folder)) continue;
      const [small, large] = a.weights.size <= b.weights.size ? [a.weights, b.weights] : [b.weights, a.weights];
      let dot = 0;
      const shared: [string, number][] = [];
      for (const [term, weight] of small) {
        const other = large.get(term);
        if (!other) continue;
        dot += weight * other;
        shared.push([term, weight * other]);
      }
      if (shared.length < PAIR_MIN_SHARED) continue;
      const score = dot / (a.norm * b.norm);
      if (score < PAIR_MIN_SCORE || score > PAIR_MAX_SCORE) continue;
      const rank = score * (0.8 + jitter(`${a.id}\n${b.id}`, today) * 0.4);
      if (best && rank <= best.rank) continue;
      best = {
        rank, score,
        a: { id: a.id, title: a.title, when: describeWhen(a.seenAt, now) },
        b: { id: b.id, title: b.title, when: describeWhen(b.seenAt, now) },
        shared: shared.sort((x, y) => y[1] - x[1]).slice(0, 4).map(([term]) => a.display.get(term) ?? b.display.get(term) ?? term),
      };
    }
  }
  if (!best) return null;
  const { rank: _rank, ...pair } = best;
  const first = state.conversations[pair.a.id];
  return { ...pair, shared: joinPhrases(pair.shared, first ? noteExcerpt(first, 20_000) : "").slice(0, 3) };
}

/** Shared words that stand together in the note ("heart", "rate") read as one phrase ("heart rate"). */
export function joinPhrases(words: readonly string[], text: string): string[] {
  const lower = ` ${text.toLowerCase().replace(/[^\p{L}\p{N}'-]+/gu, " ")} `;
  const out = [...words];
  for (let i = 0; i < out.length; i += 1) {
    for (let j = 0; j < out.length; j += 1) {
      if (i === j) continue;
      const phrase = `${out[i]} ${out[j]}`;
      if (!lower.includes(` ${phrase.toLowerCase()} `)) continue;
      out[i] = phrase;
      out.splice(j, 1);
      i = -1;
      break;
    }
  }
  return out;
}

/** What the other note says, in the person's own words, short enough for a question. */
export function noteExcerpt(conversation: Conversation, max = OTHER_NOTE_CHARS): string {
  const text = ownPassages(conversation).map((passage) => plainText(passage.content)).filter(Boolean).join("\n\n").trim();
  if (text.length <= max) return text;
  const cut = text.slice(0, max);
  return `${cut.slice(0, cut.lastIndexOf(" ") > max * 0.8 ? cut.lastIndexOf(" ") : max).trimEnd()}…`;
}

/** The question the AI is asked about a passage and an older note, which it names as a [[link]]. */
export function connectionPrompt(other: { title: string; excerpt: string }): string {
  const title = other.title.replace(/[[\]|#]/g, " ").replace(/\s+/g, " ").trim() || "Untitled";
  return [
    `Here is an older note of mine, [[${title}]]:`,
    "",
    other.excerpt || "(It has a title but little text.)",
    "",
    "Ask me one short question about how this passage and that note connect: what one explains about the other, where they disagree, or what follows from putting them together.",
    `Mention the note as [[${title}]]. One or two sentences, no answer, nothing else.`,
  ].join("\n");
}

/**
 * The block of `conversation` that has the most of `words` in it: where a question about the two
 * notes is pinned. The first block with text when none has them.
 */
export function bestBlockFor(blocks: readonly { id: string; content: string }[], words: readonly string[]): string | null {
  const wanted = new Set(words.flatMap((word) => terms(word)));
  let best: { id: string; hits: number } | null = null;
  for (const block of blocks) {
    if (!plainText(block.content).trim()) continue;
    const hits = terms(block.content).filter((term) => wanted.has(term)).length;
    if (!best || hits > best.hits) best = { id: block.id, hits };
  }
  return best?.id ?? null;
}
