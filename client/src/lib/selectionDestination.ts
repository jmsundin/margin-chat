import type { DocumentBlock } from "@margin-chat/workspace-contracts";

export type SelectionResponseDestination = "inline" | "side";

/**
 * Words outside the selected passage up to which the document still counts as
 * nearly empty, about two short paragraphs. Above it the answer opens in a
 * side document so it doesn't push existing writing apart.
 */
export const SIDE_DOCUMENT_MIN_OTHER_WORDS = 80;

function countWords(text: string): number {
  return text.match(/[\p{L}\p{N}]+(?:['’][\p{L}\p{N}]+)*/gu)?.length ?? 0;
}

/**
 * The destination preselected when AI is asked about a passage: in this
 * document when the passage is the last thing in it or there is little else,
 * otherwise a side document.
 */
export function defaultSelectionDestination(
  blocks: ReadonlyArray<Pick<DocumentBlock, "id" | "content">>,
  selection: { sourceBlockId?: string; joinBlockIds?: string[]; quote: string },
): SelectionResponseDestination {
  if (!selection.sourceBlockId) return "side";
  const selectedIds = [selection.sourceBlockId, ...(selection.joinBlockIds ?? [])];
  const lastSelectedIndex = Math.max(...selectedIds.map((id) => blocks.findIndex((block) => block.id === id)));
  if (lastSelectedIndex < 0) return "side";
  let lastFilledIndex = blocks.length - 1;
  while (lastFilledIndex >= 0 && !blocks[lastFilledIndex].content.trim()) lastFilledIndex -= 1;
  if (lastSelectedIndex >= lastFilledIndex) return "inline";
  const totalWords = blocks.reduce((sum, block) => sum + countWords(block.content), 0);
  return totalWords - countWords(selection.quote) <= SIDE_DOCUMENT_MIN_OTHER_WORDS ? "inline" : "side";
}

/** Text with every run of whitespace made one space, for comparing passages however their lines were joined. */
function squash(text: string): string {
  return text.replace(/\s+/g, " ").trim();
}

/**
 * Whether the selection holds all of the document's text, as Select All
 * leaves it. Ask AI then opens on its own with "Replace selection" checked,
 * since the likely ask is to rewrite the whole thing.
 */
export function isWholeDocumentSelection(
  blocks: ReadonlyArray<Pick<DocumentBlock, "id" | "content">>,
  selection: { sourceBlockId?: string; joinBlockIds?: string[]; quote: string },
): boolean {
  if (!selection.sourceBlockId) return false;
  const filled = blocks.filter((block) => block.content.trim());
  if (!filled.length) return false;
  const selectedIds = new Set([selection.sourceBlockId, ...(selection.joinBlockIds ?? [])]);
  if (!filled.every((block) => selectedIds.has(block.id))) return false;
  const quote = squash(selection.quote);
  const text = squash(filled.map((block) => block.content).join("\n\n"));
  const at = quote ? text.indexOf(quote) : -1;
  // A drag from the margin starts after a heading's hidden "# " and can stop before closing marks such as "]]" or "**".
  return at >= 0 && OPENING_MARKS.test(text.slice(0, at)) && CLOSING_MARKS.test(text.slice(at + quote.length));
}

const OPENING_MARKS = /^(?:#{1,6} ?|[-*+>] ?|\d+[.)] ?)?[*_~=[`]*$/;
const CLOSING_MARKS = /^[*_~=\]`)]*$/;
