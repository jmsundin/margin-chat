/** The rendered side of editing a table in place: finding cells, and drawing saved passages on them. */
import { renderedTablePositions, renderedTableRange } from "./markdownTable";

export interface TablePassage { from: number; to: number; branchIds: string[]; noteIds: string[] }

/** The table cell a click or tap landed in, with its row (0 is the header) and column. */
export function tableCellAt(target: EventTarget | null) {
  const cell = target instanceof Element ? target.closest<HTMLTableCellElement>("td, th") : null;
  const table = cell?.closest("table");
  const row = cell?.parentElement;
  if (!cell || !table || !row) return null;
  const rows = [...table.querySelectorAll("tr")];
  const index = rows.indexOf(row as HTMLTableRowElement);
  return index < 0 ? null : { cell, table, row: index, column: [...row.children].indexOf(cell) };
}

export function tableCellElement(table: HTMLTableElement, row: number, column: number) {
  return (table.querySelectorAll("tr")[row]?.children[column] ?? null) as HTMLTableCellElement | null;
}

/** Where a caret shown in rendered text belongs in the cell's editing text: after the same characters. */
export function caretInCellText(text: string, renderedBefore: string, renderedAll: string) {
  if (renderedBefore.length >= renderedAll.length) return text.length;
  let cursor = 0;
  for (const character of renderedBefore) {
    if (/\s/.test(character)) continue;
    const found = text.indexOf(character, cursor);
    if (found >= 0) cursor = found + 1;
  }
  // A space just before the caret stays before it.
  if (/\s$/.test(renderedBefore) && /\s/.test(text[cursor] ?? "")) cursor += 1;
  return cursor;
}

const MARK = "live-table-anchor";

/**
 * Draws highlights, margin-note and side-document passages on a rendered
 * table, as the editor does on plain text. `passages` are offsets in the
 * table's Markdown. Nothing is redrawn while the table and passages are the same.
 */
export function markTablePassages(body: HTMLElement, markdown: string, passages: TablePassage[]) {
  const table = body.querySelector("table");
  if (!table) return;
  const signature = JSON.stringify([markdown, passages]);
  if (table.dataset.livePassages === signature) return;
  table.dataset.livePassages = signature;
  for (const mark of body.querySelectorAll(`.${MARK}`)) {
    const parent = mark.parentNode;
    mark.replaceWith(...mark.childNodes);
    parent?.normalize();
  }
  if (!passages.length) return;
  const positions = renderedTablePositions(markdown, body.textContent ?? "");
  const shown = passages.flatMap((passage) => {
    const range = renderedTableRange(positions, passage);
    return range ? [{ ...passage, ...range }] : [];
  });
  const boundaries = [...new Set(shown.flatMap((passage) => [passage.from, passage.to]))].sort((a, b) => a - b);
  const walker = document.createTreeWalker(body, 4 /* NodeFilter.SHOW_TEXT */);
  const nodes: Array<{ node: Text; from: number }> = [];
  let offset = 0;
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    nodes.push({ node: node as Text, from: offset });
    offset += node.textContent?.length ?? 0;
  }
  for (const { node, from } of nodes) {
    const text = node.textContent ?? "";
    // Only words inside a cell: the line breaks between cells and rows are not text to mark.
    if (!text.trim() || !node.parentElement?.closest("td, th")) continue;
    const cuts = [from, ...boundaries.filter((boundary) => boundary > from && boundary < from + text.length), from + text.length];
    const fragment = document.createDocumentFragment();
    let marked = false;
    for (let index = 0; index < cuts.length - 1; index += 1) {
      const start = cuts[index], end = cuts[index + 1];
      const value = text.slice(start - from, end - from);
      const active = shown.filter((passage) => passage.from <= start && passage.to >= end);
      if (!active.length) { fragment.append(value); continue; }
      const branches = [...new Set(active.flatMap((passage) => passage.branchIds))];
      const notes = [...new Set(active.flatMap((passage) => passage.noteIds))];
      const mark = document.createElement("span");
      mark.className = `message-anchor ${MARK}${notes.length ? " message-note-anchor" : ""}`;
      mark.dataset.annotationBranches = JSON.stringify(branches);
      mark.dataset.annotationNotes = JSON.stringify(notes);
      mark.tabIndex = 0;
      mark.setAttribute("role", branches.length ? "link" : "button");
      mark.setAttribute("aria-label", branches.length && notes.length ? "Preview linked chats and notes" : branches.length ? "Preview linked chat" : "Preview linked note");
      mark.textContent = value;
      fragment.append(mark);
      marked = true;
    }
    if (marked) node.replaceWith(fragment);
  }
}
