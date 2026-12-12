/** One-click prompts under the Ask AI box, so common asks need no typing. */
export type AskAIQuickActionId = "explain" | "summarize" | "continue" | "outline" | "brainstorm" | "quiz" | "rewrite" | "related";

export interface AskAIQuickAction {
  id: AskAIQuickActionId;
  label: string;
  /** Sent to the model as the prompt. Absent for actions that don't ask the AI (Find related searches the vault). */
  prompt?: string;
}

/** Fewer words than this outside the title counts as an empty document: it gets Outline and Brainstorm, not Summarize and Continue. */
export const EMPTY_DOCUMENT_MAX_WORDS = 12;

export interface AskAIQuickActionContext {
  /** The document's title, which names the topic of an empty document. */
  title?: string;
  /** The text of the document's blocks. */
  contents: ReadonlyArray<string>;
  /** The passage the person selected before opening Ask AI, if any. */
  quote?: string;
}

function words(text: string) {
  return text.split(/\s+/).filter(Boolean).length;
}

function topic(title: string | undefined) {
  const clean = title?.replace(/\s+/g, " ").trim();
  return clean && !/^untitled/i.test(clean) ? `"${clean}"` : "this topic";
}

/** About four chips that fit what the person is looking at: a selection, an empty document, or one with text. */
export function askAIQuickActions({ title, contents, quote }: AskAIQuickActionContext): AskAIQuickAction[] {
  if (quote?.trim()) return [
    { id: "explain", label: "Explain", prompt: "Explain the selected text in plain words, with any background needed to understand it." },
    { id: "summarize", label: "Summarize", prompt: "Summarize the selected text in a few short bullet points." },
    { id: "rewrite", label: "Rewrite", prompt: "Rewrite the selected text for clarity and flow, preserving its meaning and tone. Return only the rewritten passage." },
    { id: "related", label: "Find related notes" },
  ];
  const subject = topic(title);
  const explain: AskAIQuickAction = { id: "explain", label: "Explain this topic",
    prompt: `Explain ${subject} in plain words: start with the core idea, then the key details, then a concrete example.` };
  const totalWords = contents.reduce((sum, content) => sum + words(content), 0) - words(title ?? "");
  if (totalWords < EMPTY_DOCUMENT_MAX_WORDS) return [
    explain,
    { id: "outline", label: "Outline", prompt: `Write an outline for a document about ${subject}: headings with one line under each on what it covers.` },
    { id: "brainstorm", label: "Brainstorm ideas", prompt: `Brainstorm ideas, questions and angles worth exploring about ${subject}, as a short bulleted list.` },
    { id: "related", label: "Find related notes" },
  ];
  return [
    explain,
    { id: "summarize", label: "Summarize", prompt: "Summarize this document in a few short bullet points." },
    { id: "continue", label: "Continue writing", prompt: "Continue writing this document from where it ends, in the same voice and style. Don't repeat what is already there." },
    { id: "quiz", label: "Quiz me", prompt: "Write 5 short quiz questions that test understanding of this document. List the questions first, then an Answers section." },
  ];
}

/** One quick ask by id, whatever the page holds: the `/` menu offers them on any page. */
export function askAIQuickAction(id: Exclude<AskAIQuickActionId, "related" | "rewrite">, context: AskAIQuickActionContext): AskAIQuickAction {
  const all = [...askAIQuickActions({ ...context, quote: undefined, contents: [] }), ...askAIQuickActions({ ...context, quote: undefined, contents: ["x ".repeat(EMPTY_DOCUMENT_MAX_WORDS + 50)] })];
  return all.find((action) => action.id === id)!;
}

/** What Find related searches for: the selected passage, else the title. */
export function relatedNotesQuery({ title, quote }: Pick<AskAIQuickActionContext, "title" | "quote">) {
  return (quote?.trim() ? quote : title ?? "").replace(/\s+/g, " ").trim().slice(0, 200);
}
