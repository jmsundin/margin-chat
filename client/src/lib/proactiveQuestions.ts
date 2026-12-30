import type { Conversation } from "../types";
import { getDocumentBlockAuthorship } from "@margin-chat/workspace-contracts";
import { getEditableDocument } from "./editableDocument";
import type { AIStance } from "./notebookPrefs";

/**
 * Thinks with you: when the user presses Enter after a line or paragraph of their own, the AI reads
 * it with the rest of the note and puts a short thought in the margin beside it (an answer when the
 * line asks something, a read on a choice, or what a claim leaves out). At most one per
 * paragraph, never on text the AI wrote, and never on a paragraph that already has a note.
 */

/** Shorter than this and a line is too thin to question ("Notes", "Todo"). */
const MIN_PASSAGE_CHARS = 12;

export interface ProactivePassage {
  /** The paragraph's place: document, block and where it starts. One question per key per session. */
  sectionKey: string;
  blockId: string;
  from: number;
  to: number;
  quote: string;
  sourceContent: string;
}

/** A passage that already has a margin note: its block and, when known, where in the block. */
export interface NotedPassage { blockId: string; from?: number; to?: number }

/** Where the caret was when the user pressed Enter: a block and an offset in its Markdown. */
export interface EnterCaret { blockId: string; offset: number }

const LINE_MARKS = /^(?:#{1,6}[ \t]+|[-*+][ \t]+(?:\[[ xX]\][ \t]+)?|\d+[.)][ \t]+|>[ \t]*)/;
/** A line that is a passage of its own: a list item or a heading. */
const OWN_LINE = /^[ \t]*(?:[-*+][ \t]+|\d+[.)][ \t]+|#{1,6}[ \t]+)/;

/**
 * The unit around `offset` in a block: one list item when the caret is on a list line, otherwise
 * the paragraph (lines between blank lines, stopping at list items and headings) it sits in.
 */
function unitAround(content: string, offset: number) {
  const lineStart = (at: number) => content.lastIndexOf("\n", at - 1) + 1;
  const lineEnd = (at: number) => { const next = content.indexOf("\n", at); return next < 0 ? content.length : next; };
  let from = lineStart(Math.min(offset, content.length));
  // Enter on an empty line (a list's next marker, or a blank line) finishes the line above it.
  while (from > 0 && !content.slice(from, lineEnd(from)).replace(LINE_MARKS, "").trim()) from = lineStart(from - 1);
  let to = lineEnd(from);
  if (!OWN_LINE.test(content.slice(from, to))) {
    while (from > 0) {
      const previous = lineStart(from - 1), text = content.slice(previous, from - 1);
      if (!text.trim() || OWN_LINE.test(text)) break;
      from = previous;
    }
    while (to < content.length) {
      const text = content.slice(to + 1, lineEnd(to + 1));
      if (!text.trim() || OWN_LINE.test(text)) break;
      to = lineEnd(to + 1);
    }
  }
  return { from, to };
}

/**
 * The paragraph the user just finished, if it is theirs, long enough, and hasn't been asked about.
 * With `caret` (where Enter was pressed) it is the line or list item there, so Enter on bullet 2
 * questions bullet 2 alone; without it, the last line or paragraph of the block edited most recently.
 * `noted` are passages that already carry a margin note.
 */
export function pickProactivePassage(conversation: Conversation, asked: ReadonlySet<string>, noted: readonly NotedPassage[] = [], caret?: EnterCaret): ProactivePassage | null {
  const blocks = getEditableDocument(conversation).blocks;
  const userWritten = (index: number) => getDocumentBlockAuthorship(blocks[index], conversation.messages) === "user";
  let latest = -1;
  let offset: number | undefined;
  if (caret) {
    latest = blocks.findIndex((block) => block.id === caret.blockId);
    if (latest >= 0) offset = caret.offset;
    // Enter on an empty line below a paragraph (as after pasting text that ended in a blank line)
    // finishes the paragraph above it, as Enter on an empty line inside one block already does.
    if (latest >= 0 && !blocks[latest].content.trim()) {
      while (latest > 0 && !blocks[latest].content.trim()) latest -= 1;
      if (!blocks[latest].content.trim()) return null;
      offset = blocks[latest].content.trimEnd().length;
    }
    if (latest >= 0 && !userWritten(latest)) return null;
  }
  if (latest < 0) blocks.forEach((block, index) => {
    if (!userWritten(index) || !block.content.trim()) return;
    if (latest < 0 || block.updatedAt > blocks[latest].updatedAt) latest = index;
  });
  if (latest < 0) return null;
  const blockId = blocks[latest].id;
  const content = blocks[latest].content;
  const unit = unitAround(content, offset ?? content.trimEnd().length);
  const start = unit.from, end = start + content.slice(start, unit.to).trimEnd().length;
  let from = start;
  // Without its heading, list or quote marks. The whole paragraph, however long: all of it goes to the AI.
  while (from < end && /\s/.test(content[from])) from += 1;
  const marks = LINE_MARKS.exec(content.slice(from));
  if (marks) from += marks[0].length;
  if (end - from < MIN_PASSAGE_CHARS) return null;
  // A note anywhere on this passage (or on the whole block, when its place isn't known) means it was already asked about.
  if (noted.some((note) => note.blockId === blockId && (note.from === undefined || note.to === undefined || (note.from < end && note.to > from)))) return null;
  const sectionKey = `${conversation.id}:${blockId}:${start}`;
  if (asked.has(sectionKey)) return null;
  return { sectionKey, blockId, from, to: end, quote: content.slice(from, end), sourceContent: content };
}

/**
 * What Thinks with you asks for on Enter. It used to ask only for a question that tests the passage,
 * so a question the user typed back ("ok, what are the skills?") was met with another question. Now
 * the AI first reads what kind of line it is and helps with that: a question gets its answer.
 * The words are the user's prompt too, so they read well in the note's prompt history.
 */
export const THINK_WITH_ME_PROMPT = [
  "Think with me about this passage, toward what I'm trying to work out on this page. Decide which one of these helps most, and do only that:",
  "- If I asked a question, even one aimed at you (\"ok, what are…?\", \"so I need to…?\"), answer it directly with specifics. Never reply to a question with a question.",
  "- If I'm weighing a choice, say what the choice turns on, give your honest read of each side, and suggest how to decide or a way to get both.",
  "- If I stated a claim or a plan, add what I'm missing: a consideration, an example, a consequence or a counterpoint.",
  "- Only if you can't help without knowing something I left out, ask one short question.",
  "Keep it short: about 80 words at most, or up to 5 short bullets, with no preamble. You may end with one short question that moves me forward, but only after giving me something first.",
  "`earlierInThisThread` in the JSON is what we have already said. Don't repeat it, don't challenge a point I have already answered, don't open with \"Why assume\", and stay on the question I started with instead of drifting.",
].join("\n");

const STANCE_LINES: Record<AIStance, string> = {
  supportive: " Lean supportive: build on what I'm trying to do and help me make it work.",
  neutral: " Lean neutral: stay even-handed and give each side its fair weight.",
  antagonistic: " Lean challenging: raise the strongest honest objection once, plainly and without hostility, then help me deal with it. Disagree with the idea, not with every word I use.",
};

/** A prompt (Thinks with you, or Question this) leaning the way the user chose. */
export function stanceQuestionPrompt(base: string, stance: AIStance): string {
  return base + STANCE_LINES[stance];
}

/** One earlier step of a thread of notes on notes: the words a note was put on, and what the note says. */
export interface ThinkingStep { about: string; note: string }
/** The page a thread of notes hangs from, and the notes from the first one down to the one being written in. */
export interface ThinkingThread { page: { title: string; text: string }; earlierInThisThread: ThinkingStep[]; wholeThread: string }

const MAX_THREAD_PAGE_CHARS = 12000;
const MAX_THREAD_STEP_CHARS = 1500;
const MAX_WHOLE_THREAD_CHARS = 16000;
const clip = (text: string, max: number) => text.length > max ? `${text.slice(0, max)}…` : text;

/**
 * What came before a line written in a margin note: the page the notes are on and each note above it.
 * A note's own text is all the AI would otherwise see, so it lost the question the user started with
 * and kept pressing on the last few words. Null for a page (the page is already the whole context).
 */
export function thinkingThread(conversations: Record<string, Conversation>, conversation: Conversation): ThinkingThread | null {
  if (!conversation.document?.marginNote) return null;
  const steps: ThinkingStep[] = [];
  const seen = new Set<string>();
  let current: Conversation | undefined = conversation;
  while (current?.document?.marginNote && !seen.has(current.id)) {
    seen.add(current.id);
    // The note being written in is the request's own document; the steps are the notes above it, and what each was about.
    steps.unshift({ about: clip(current.branchAnchor?.quote?.trim() ?? "", MAX_THREAD_STEP_CHARS),
      note: current === conversation ? "(the note in `document`)" : clip(getEditableDocument(current).blocks.map((block) => block.content).join("\n\n").trim(), MAX_THREAD_STEP_CHARS) });
    current = current.parentId ? conversations[current.parentId] : undefined;
  }
  if (!current) return null;
  const page = current;
  const text = getEditableDocument(page).blocks.map((block) => block.content).join("\n\n").trim();
  // Around the passage the thread started from, when the page is too long to send whole.
  const start = steps[0]?.about ? text.indexOf(steps[0].about) : -1;
  const from = text.length <= MAX_THREAD_PAGE_CHARS || start < 0 ? 0 : Math.max(0, Math.min(start - MAX_THREAD_PAGE_CHARS / 2, text.length - MAX_THREAD_PAGE_CHARS));
  // The first note of this thread on the page: every note under it, every branch, goes in the outline.
  let top: Conversation = conversation;
  while (top.parentId && top.parentId !== page.id && conversations[top.parentId]) top = conversations[top.parentId];
  return { page: { title: page.title, text: (from > 0 ? "…" : "") + clip(text.slice(from), MAX_THREAD_PAGE_CHARS) }, earlierInThisThread: steps,
    wholeThread: wholeThreadOutline(conversations, top, conversation.id) };
}

/** The notes a note has on its own lines, in the order of those lines (then oldest first). */
function notesOnNote(conversations: Record<string, Conversation>, note: Conversation) {
  const order = new Map(getEditableDocument(note).blocks.map((block, index) => [block.id, index]));
  return Object.values(conversations).filter((child) => child.parentId === note.id && child.document?.marginNote)
    .sort((a, b) => (order.get(a.branchAnchor?.sourceBlockId ?? "") ?? Infinity) - (order.get(b.branchAnchor?.sourceBlockId ?? "") ?? Infinity)
      || a.createdAt.localeCompare(b.createdAt));
}

/**
 * The whole thread as the user sees it in the margin: each note indented under the note it answers, all
 * branches and the notes below the one being written in too, so the AI reads the section as one piece.
 * Lines by the AI start with "AI:", the user's own lines with "Me:".
 */
export function wholeThreadOutline(conversations: Record<string, Conversation>, top: Conversation, currentId: string) {
  const lines: string[] = [];
  const seen = new Set<string>();
  const walk = (note: Conversation, depth: number) => {
    if (seen.has(note.id)) return;
    seen.add(note.id);
    const pad = "  ".repeat(depth);
    const about = note.branchAnchor?.quote?.trim().replace(/\s+/g, " ");
    lines.push(`${pad}- Note${about ? ` beside "${clip(about, 160)}"` : ""}${note.id === currentId ? " (the note in `document`, being written in now)" : ""}:`);
    let used = 0;
    for (const block of getEditableDocument(note).blocks) {
      const content = block.content.trim();
      if (!content) continue;
      const who = getDocumentBlockAuthorship(block, note.messages) === "ai" ? "AI" : "Me";
      const body = clip(content, Math.max(0, MAX_THREAD_STEP_CHARS - used));
      used += body.length;
      lines.push(...body.split(/\r?\n/).map((line, index) => `${pad}    ${index ? "  " : `${who}: `}${line}`));
      if (used >= MAX_THREAD_STEP_CHARS) break;
    }
    for (const child of notesOnNote(conversations, note)) walk(child, depth + 1);
  };
  walk(top, 0);
  const outline = lines.join("\n");
  return outline.length > MAX_WHOLE_THREAD_CHARS ? `${outline.slice(0, MAX_WHOLE_THREAD_CHARS)}\n…` : outline;
}
