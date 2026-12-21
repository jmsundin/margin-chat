import { fromNotebookOutputs, joinNotebookText, splitNotebookText, toNotebookOutputs, type CellRun } from "./cellOutput";
import { runnableLanguage, type CodeLanguage } from "./languages";

/**
 * Jupyter notebooks (.ipynb, nbformat 4): read into cells the app can show and
 * run, and written back with every part of the file it doesn't change kept as
 * it was (metadata, attachments, outputs of cells that didn't run), so the
 * file still opens the same in Jupyter, VS Code or Colab.
 */

export type NotebookCellType = "code" | "markdown" | "raw";

export interface NotebookCell {
  /** Stable while the notebook is open; the file's own id when it has one. */
  key: string;
  type: NotebookCellType;
  source: string;
  /** The cell as the file held it, so fields the app doesn't use are written back unchanged. */
  raw: Record<string, unknown>;
  /** A code cell's outputs, read from the file or from its last run here. */
  run: CellRun | null;
}

export interface Notebook {
  cells: NotebookCell[];
  /** Everything else in the file (metadata, nbformat), written back unchanged. */
  rest: Record<string, unknown>;
  /** The kernel's language, as the notebook names it ("python", "r", "julia"…). */
  languageName: string;
  /** The language its code cells run as here, or null when the app can't run it in the browser. */
  language: CodeLanguage | null;
  /** Whether the file's cells carry ids (nbformat 4.5 and later), so new cells need one too. */
  cellIds: boolean;
}

let keys = 0;
const newKey = () => `cell-${Date.now().toString(36)}-${(++keys).toString(36)}`;

/** A new cell id as Jupyter makes them: 8 to 64 letters, digits, - or _. */
function newCellId() {
  const bytes = new Uint8Array(6);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("");
}

export class NotebookFormatError extends Error {}

export function parseNotebook(text: string): Notebook {
  let json: unknown;
  try { json = JSON.parse(text); } catch { throw new NotebookFormatError("This notebook file isn't valid JSON, so it can't be opened as a notebook."); }
  if (!json || typeof json !== "object" || !Array.isArray((json as { cells?: unknown }).cells)) {
    throw new NotebookFormatError("This file has no notebook cells. Only Jupyter notebooks in format 4 (Jupyter 4 and later) open as notebooks.");
  }
  const { cells: rawCells, ...rest } = json as { cells: unknown[] } & Record<string, unknown>;
  const metadata = (rest.metadata ?? {}) as { kernelspec?: { language?: string; name?: string }; language_info?: { name?: string } };
  const languageName = String(metadata.kernelspec?.language ?? metadata.language_info?.name ?? metadata.kernelspec?.name ?? "python").toLowerCase();
  const language = runnableLanguage(languageName);
  const cells: NotebookCell[] = [];
  let cellIds = Number(rest.nbformat) > 4 || Number(rest.nbformat) === 4 && Number(rest.nbformat_minor) >= 5;
  for (const item of rawCells) {
    if (!item || typeof item !== "object") continue;
    const raw = item as Record<string, unknown>;
    const type: NotebookCellType = raw.cell_type === "code" || raw.cell_type === "markdown" ? raw.cell_type : "raw";
    if (typeof raw.id === "string") cellIds = true;
    cells.push({
      key: typeof raw.id === "string" && raw.id ? raw.id : newKey(),
      type,
      source: joinNotebookText(raw.source),
      raw,
      run: type === "code" ? fromNotebookOutputs(raw.outputs, raw.execution_count) : null,
    });
  }
  return { cells, rest, languageName, language: language && language !== "html" && language !== "css" ? language : null, cellIds };
}

export function newNotebookCell(type: NotebookCellType, notebook: Pick<Notebook, "cellIds">, source = ""): NotebookCell {
  const id = notebook.cellIds ? newCellId() : null;
  const raw: Record<string, unknown> = { cell_type: type, ...(id ? { id } : {}), metadata: {}, source: [] };
  if (type === "code") { raw.execution_count = null; raw.outputs = []; }
  return { key: id ?? newKey(), type, source, raw, run: null };
}

/** The notebook as Jupyter writes it: one space of indent, keys in its order, a line break at the end. */
export function serializeNotebook(notebook: Notebook): string {
  const cells = notebook.cells.map((cell) => {
    const out: Record<string, unknown> = { ...cell.raw, cell_type: cell.type, source: splitNotebookText(cell.source) };
    if (!("metadata" in out)) out.metadata = {};
    if (cell.type === "code") {
      // A cell that ran here gets its new outputs; one that didn't keeps the file's.
      if (cell.run !== undefined && cell.raw.__ranHere) {
        out.outputs = cell.run ? toNotebookOutputs(cell.run) : [];
        out.execution_count = cell.run?.count ?? null;
      }
      out.outputs ??= [];
      if (!("execution_count" in out)) out.execution_count = null;
      delete out.__ranHere;
    } else {
      delete out.outputs;
      delete out.execution_count;
    }
    return orderKeys(out, ["attachments", "cell_type", "execution_count", "id", "metadata", "outputs", "source"]);
  });
  return `${JSON.stringify({ cells, ...notebook.rest }, null, 1)}\n`;
}

/** Jupyter sorts a cell's keys; keeping that order means a save changes only the lines that really changed. */
function orderKeys(value: Record<string, unknown>, order: string[]) {
  const sorted: Record<string, unknown> = {};
  for (const key of [...Object.keys(value)].sort((a, b) => (order.indexOf(a) + 1 || 99) - (order.indexOf(b) + 1 || 99) || a.localeCompare(b))) sorted[key] = value[key];
  return sorted;
}

/** Marks a code cell's outputs as coming from a run here, so the next save writes them. */
export function withRun(cell: NotebookCell, run: CellRun | null): NotebookCell {
  return { ...cell, run, raw: { ...cell.raw, __ranHere: true } };
}
