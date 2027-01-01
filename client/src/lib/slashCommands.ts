import { readUsableFeatures } from "./features";
/** Commands in the `/` menu of the document editor: type `/`, then a few letters, then Enter or a click. */
export type SlashCommandId =
  | "ai" | "explain" | "summarize" | "continue" | "quiz" | "workitout" | "nextsteps"
  | "h1" | "h2" | "h3" | "bullet" | "numbered" | "todo" | "quote" | "code" | "table" | "divider"
  | "link" | "image" | "drawing" | "equation" | "diagram" | "date";

export type SlashCommandGroup = "AI" | "Format" | "Insert";

export interface SlashCommand {
  id: SlashCommandId;
  label: string;
  /** A short line under the label. */
  hint: string;
  group: SlashCommandGroup;
  /** Other words that find it, besides its label and id. */
  keywords: ReadonlyArray<string>;
  /** Shown only where the editor can ask AI. */
  needsAI?: boolean;
}

export const SLASH_COMMANDS: ReadonlyArray<SlashCommand> = [
  { id: "ai", label: "Ask AI", hint: "Ask anything, the answer is written here", group: "AI", keywords: ["ask", "prompt", "chat", "write"], needsAI: true },
  { id: "explain", label: "Explain this topic", hint: "Plain-words explanation of the page's topic", group: "AI", keywords: ["explain", "teach", "what"], needsAI: true },
  { id: "summarize", label: "Summarize", hint: "A few bullet points on this page", group: "AI", keywords: ["summary", "tldr", "bullets"], needsAI: true },
  { id: "nextsteps", label: "Next steps", hint: "Break this goal into the smallest next moves", group: "AI", keywords: ["next", "steps", "plan", "break down", "stuck", "start", "action", "smaller"], needsAI: true },
  { id: "continue", label: "Continue writing", hint: "AI carries on from here in your voice", group: "AI", keywords: ["continue", "more", "keep going", "next"], needsAI: true },
  { id: "quiz", label: "Quiz me", hint: "Five questions on this page, answers after", group: "AI", keywords: ["quiz", "test", "questions", "study"], needsAI: true },
  { id: "workitout", label: "Work it out", hint: "Weigh a choice or solve a problem, step by step", group: "AI", keywords: ["decide", "decision", "choice", "pros", "cons", "weigh", "problem", "solve", "options"], needsAI: true },
  { id: "h1", label: "Heading 1", hint: "Big section heading", group: "Format", keywords: ["heading", "title", "#"] },
  { id: "h2", label: "Heading 2", hint: "Medium heading", group: "Format", keywords: ["heading", "subtitle", "##"] },
  { id: "h3", label: "Heading 3", hint: "Small heading", group: "Format", keywords: ["heading", "###"] },
  { id: "bullet", label: "Bulleted list", hint: "A simple list", group: "Format", keywords: ["list", "bullets", "ul", "-"] },
  { id: "numbered", label: "Numbered list", hint: "1. 2. 3.", group: "Format", keywords: ["list", "ordered", "ol", "numbers"] },
  { id: "todo", label: "To-do list", hint: "Tick boxes", group: "Format", keywords: ["todo", "task", "checkbox", "check"] },
  { id: "quote", label: "Quote", hint: "Quoted passage", group: "Format", keywords: ["blockquote", "cite", ">"] },
  { id: "code", label: "Code block", hint: "Runnable for Python, JS, C, Rust…", group: "Format", keywords: ["code", "fence", "snippet", "```"] },
  { id: "table", label: "Table", hint: "Two columns to start", group: "Insert", keywords: ["table", "grid", "columns"] },
  { id: "divider", label: "Divider", hint: "A line across the page", group: "Insert", keywords: ["divider", "rule", "hr", "line", "---"] },
  { id: "link", label: "Link to a document", hint: "Same as typing [[", group: "Insert", keywords: ["link", "wiki", "page", "[["] },
  { id: "image", label: "Image or video", hint: "From a link or a file", group: "Insert", keywords: ["image", "picture", "photo", "video", "media"] },
  { id: "drawing", label: "Drawing", hint: "Sketch by hand", group: "Insert", keywords: ["draw", "sketch", "whiteboard"] },
  { id: "diagram", label: "Diagram", hint: "Flowchart you can edit", group: "Insert", keywords: ["mermaid", "flowchart", "chart", "graph"] },
  { id: "equation", label: "Equation", hint: "Math with LaTeX", group: "Insert", keywords: ["math", "latex", "formula"] },
  { id: "date", label: "Date and time", hint: "Today's date and time", group: "Insert", keywords: ["date", "time", "now", "today"] },
];

/** The most letters a `/` query can have before it reads as ordinary writing. */
const MAX_QUERY = 24;

/**
 * The `/` command being typed at the end of `beforeCaret` (one line's text up to the caret), if any.
 * The `/` must start the line or follow a space, so URLs, paths, dates and "and/or" never open the menu.
 */
export function findSlashQuery(beforeCaret: string): { start: number; query: string } | null {
  const match = /(^|[\s ])\/([\p{L}\p{N}-]*)$/u.exec(beforeCaret);
  if (!match || match[2].length > MAX_QUERY) return null;
  return { start: match.index + match[1].length, query: match[2] };
}

function rank(command: SlashCommand, query: string) {
  const words = [command.id, command.label, ...command.keywords].map((word) => word.toLowerCase());
  if (words.some((word) => word === query)) return 0;
  const label = command.label.toLowerCase();
  if (label.startsWith(query)) return 1;
  if (label.split(/\s+/).some((word) => word.startsWith(query))) return 2;
  if (words.some((word) => word.startsWith(query))) return 3;
  if (words.some((word) => word.includes(query))) return 4;
  return null;
}

/** Commands that match the letters after `/`, best first; all of them, in menu order, for a bare `/`. */
export function filterSlashCommands(query: string, { ai = true }: { ai?: boolean } = {}): SlashCommand[] {
  const usable = readUsableFeatures();
  const available = SLASH_COMMANDS.filter((command) => (ai || !command.needsAI) && (command.id !== "workitout" || usable.workItOut) && (command.id !== "nextsteps" || usable.nextSteps));
  const clean = query.trim().toLowerCase();
  if (!clean) return [...available];
  return available
    .map((command, order) => ({ command, order, score: rank(command, clean) }))
    .filter((item): item is { command: SlashCommand; order: number; score: number } => item.score !== null)
    .sort((a, b) => a.score - b.score || a.order - b.order)
    .map((item) => item.command);
}

/** The Markdown a line starts with for a heading, list or quote command. */
export const SLASH_LINE_PREFIX: Partial<Record<SlashCommandId, string>> = {
  h1: "# ", h2: "## ", h3: "### ", bullet: "- ", numbered: "1. ", todo: "- [ ] ", quote: "> ",
};

/** Swaps a line's heading, list or quote marker for `prefix`, keeping its indentation and text. */
export function withLinePrefix(line: string, prefix: string) {
  const match = /^([ \t]*)(?:#{1,6}[ \t]+|[-*+][ \t]+\[[ xX]\][ \t]+|[-*+][ \t]+|\d+[.)][ \t]+|>[ \t]?)?/.exec(line)!;
  const indent = prefix.startsWith("#") ? "" : match[1];
  return { text: indent + prefix + line.slice(match[0].length), removed: match[0].length, added: indent.length + prefix.length };
}

/** Text a block-inserting command puts on its own line, and where the caret goes in it. */
export function slashSnippet(id: SlashCommandId): { text: string; caret: number } | null {
  switch (id) {
    case "code": return { text: "```\n\n```", caret: 4 };
    // The caret, never a selection: a selection would bring up the selection toolbar.
    case "table": return { text: "| Column 1 | Column 2 |\n| --- | --- |\n|  |  |", caret: 10 };
    case "divider": return { text: "---", caret: 3 };
    case "diagram": {
      const text = "```mermaid\nflowchart TD\n  A[Start] --> B[Next]\n```";
      return { text, caret: text.length };
    }
    default: return null;
  }
}
