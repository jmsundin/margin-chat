import type { Notebook } from "./notebook";
import type { CellRun } from "./cellOutput";

/**
 * A Jupyter notebook as the AI reads it: its cells in order as plain text, with
 * what each code cell printed, instead of the file's JSON (whose pictures and
 * metadata would crowd out the code). When the person selected code in a cell,
 * the selection is marked where it sits, and the cells above it come first and
 * are kept whole, since they ran first and define what the selection uses.
 */

/** A selection's place in a notebook: `notebook-cell:3` is the fourth cell, counting Markdown cells too. */
const CELL_SOURCE = /^notebook-cell:(\d+)$/u;

export function notebookCellSourceId(cell: number) {
  return `notebook-cell:${cell}`;
}

export function notebookCellFromSourceId(sourceId: string | null | undefined): number | null {
  const match = sourceId ? CELL_SOURCE.exec(sourceId) : null;
  return match ? Number(match[1]) : null;
}

export const SELECTION_START = "⟦selection⟧";
export const SELECTION_END = "⟦/selection⟧";

const MAX_OUTPUT = 2_000;
/** About what the AI is given of a file; the cells nearest the selection are kept when a notebook is longer. */
const MAX_TEXT = 200_000;

export interface NotebookSelection {
  cell: number;
  from: number;
  to: number;
  /** The selected code, to find it again when the cell changed since (the file is saved a moment after typing). */
  quote?: string;
}

function outputText(run: CellRun | null) {
  if (!run) return "";
  const parts = run.output.map((line) => {
    if ("text" in line) return line.text;
    if (line.kind === "table") return [line.columns.join(" | "), ...line.rows.slice(0, 20).map((row) => row.map(String).join(" | "))].join("\n");
    const plain = line.data["text/plain"];
    if (typeof plain === "string") return plain;
    const kind = Object.keys(line.data).find((type) => type.startsWith("image/")) ? "a picture" : "rich output";
    return `(${kind})`;
  }).filter((text) => text.trim());
  if (run.result?.error) parts.push(`Error: ${run.result.error}`);
  const text = parts.join("\n").trim();
  return text.length > MAX_OUTPUT ? `${text.slice(0, MAX_OUTPUT)}\n…` : text;
}

function cellText(notebook: Notebook, index: number, selection?: NotebookSelection | null) {
  const cell = notebook.cells[index];
  const language = cell.type === "code" ? notebook.languageName || "code" : cell.type;
  const selected = selection?.cell === index && selection.to > selection.from;
  let source = cell.source;
  if (selected) {
    let from = Math.max(0, Math.min(selection.from, source.length));
    let to = Math.max(from, Math.min(selection.to, source.length));
    if (selection.quote && source.slice(from, to) !== selection.quote) {
      const found = source.indexOf(selection.quote);
      if (found >= 0) { from = found; to = found + selection.quote.length; }
    }
    source = `${source.slice(0, from)}${SELECTION_START}${source.slice(from, to)}${SELECTION_END}${source.slice(to)}`;
  }
  const head = `[Cell ${index + 1} · ${language}${selected ? " · the user's selection is marked" : ""}]`;
  const output = cell.type === "code" ? outputText(cell.run) : "";
  return [head, source, output ? `[Output of cell ${index + 1}]\n${output}` : ""].filter(Boolean).join("\n");
}

/** The notebook as text for the AI, with the selection (if any) marked in its cell. */
export function notebookTextForAI(notebook: Notebook, selection?: NotebookSelection | null): string {
  const texts = notebook.cells.map((_cell, index) => cellText(notebook, index, selection));
  const at = selection && selection.cell >= 0 && selection.cell < texts.length ? selection.cell : null;
  if (at === null) {
    const all = texts.join("\n\n");
    return all.length > MAX_TEXT ? `${all.slice(0, MAX_TEXT)}\n…` : all;
  }
  // The selected cell, then the cells above it nearest first, then the cells below: as much as fits.
  const kept = new Set<number>([at]);
  let used = texts[at].length;
  for (let index = at - 1; index >= 0 && used + texts[index].length <= MAX_TEXT; index -= 1) { kept.add(index); used += texts[index].length; }
  for (let index = at + 1; index < texts.length && used + texts[index].length <= MAX_TEXT; index += 1) { kept.add(index); used += texts[index].length; }
  const above = texts.slice(0, at).filter((_text, index) => kept.has(index));
  const below = texts.slice(at + 1).filter((_text, index) => kept.has(at + 1 + index));
  const skippedAbove = at - above.length;
  return [
    `The user selected code in cell ${at + 1} of ${texts.length}; it is marked ${SELECTION_START}…${SELECTION_END}. The cells above it ran before it and define the names it uses.`,
    skippedAbove ? `(The first ${skippedAbove} cells are left out: too long to send.)` : "",
    ...above,
    texts[at],
    below.length ? "Cells after the selection:" : "",
    ...below,
  ].filter(Boolean).join("\n\n");
}
