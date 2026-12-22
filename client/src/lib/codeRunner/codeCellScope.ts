import { createContext } from "react";
import type { CodeCellSibling } from "./languages";
import type { CellRun } from "./cellOutput";
import type { RunEvent, RunResult } from "./runner";

/**
 * What a rendered piece of Markdown needs to know to show its code blocks as
 * runnable cells: the cells of the whole document (SQL cells build on the ones
 * above them; CSS styles the HTML above it), where this piece's cells start
 * among them, and how to save an edit. Without a scope, cells run but can't
 * be edited, as in chat answers.
 */
export interface CodeCellScope {
  cells: ReadonlyArray<CodeCellSibling>;
  /**
   * The document these cells are in. With it, a live HTML cell that runs scripts (a small game in a note) keeps
   * what it saves and can ask for the note's questions, as a played HTML page does.
   */
  documentId?: string;
  /** Index in `cells` of the first code block in this piece of Markdown. */
  offset: number;
  /** Saves the `index`-th code block of this piece; false when it changed elsewhere and was left alone. */
  save?: (index: number, previous: string, next: string) => boolean;
  /**
   * Where each cell's last run is kept, as a notebook file keeps its outputs. Without it, a cell in a
   * document keeps its last output on this device.
   */
  runs?: {
    load: (index: number) => CellRun | null;
    save: (index: number, run: CellRun | null) => void;
    /** The next number in the order cells ran, as a notebook's [3]. */
    nextCount?: () => number;
  };
  /**
   * Runs the cells somewhere other than the browser, such as Jupyter on this computer in the desktop app.
   * Its `count` is the kernel's own [n].
   */
  /**
   * Code selected in the `index`-th cell of this piece (offsets in its code), or null when the selection is gone,
   * so the app's selection menu and Ask AI can take it, with the code above it as context.
   */
  select?: (index: number, selection: CodeCellSelection | null) => void;
  runner?: (code: string, options: { onEvent: (event: RunEvent) => void; signal?: AbortSignal }) => Promise<RunResult & { count?: number | null }>;
}

export interface CodeCellSelection {
  from: number;
  to: number;
  quote: string;
  /** Where the selection is on screen, for the menu over it. */
  rect: { left: number; top: number; width: number; height: number };
}

export const CodeCellScopeContext = createContext<CodeCellScope | null>(null);

/** Code mode's Run all: every cell of the document whose id is `detail.documentId` runs, in page order. */
export const RUN_ALL_CELLS_EVENT = "margin-chat:run-code-cells";

export interface RunAllCellsDetail {
  documentId: string;
  /** Each cell of that document adds itself here, so they can be run in page order, not the order they appeared in. */
  cells: Array<{ node: Element; run: () => void }>;
}

/** Runs every cell of a document, top to bottom. Each language runs one cell at a time, in the order asked. */
export function runAllCells(documentId: string) {
  const detail: RunAllCellsDetail = { documentId, cells: [] };
  window.dispatchEvent(new CustomEvent<RunAllCellsDetail>(RUN_ALL_CELLS_EVENT, { detail }));
  detail.cells
    .sort((a, b) => a.node === b.node ? 0 : a.node.compareDocumentPosition(b.node) & Node.DOCUMENT_POSITION_FOLLOWING ? -1 : 1)
    .forEach((cell) => cell.run());
}
