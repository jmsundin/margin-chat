import type { RunResult } from "./runner";

/**
 * What a code cell shows under its code after a run, in the shape the cell
 * keeps it, and the conversions to and from Jupyter's notebook outputs
 * (nbformat 4), so a notebook's saved outputs show when it opens and a run's
 * outputs are written back into the file.
 */

export type OutputLine =
  | { kind: "stdout" | "stderr"; text: string }
  | { kind: "table"; columns: string[]; rows: unknown[][]; note: string }
  /** Rich output as a Jupyter mime bundle; `result` is the value of the cell's last line. */
  | { kind: "display"; data: Record<string, string>; result: boolean };

/** A cell's last run: what it showed, how it ended, and its place in the order cells ran (a notebook's [3]). */
export interface CellRun {
  output: OutputLine[];
  result: RunResult | null;
  count?: number | null;
}

/** Jupyter's output, as a notebook file holds it. */
export type NotebookOutput =
  | { output_type: "stream"; name: "stdout" | "stderr"; text: string | string[] }
  | { output_type: "display_data"; data: Record<string, string | string[] | unknown>; metadata?: Record<string, unknown> }
  | { output_type: "execute_result"; data: Record<string, string | string[] | unknown>; metadata?: Record<string, unknown>; execution_count?: number | null }
  | { output_type: "error"; ename: string; evalue: string; traceback: string[] };

/** A notebook keeps multi-line text as a list of lines, each with its line break. */
export const joinNotebookText = (value: unknown) => Array.isArray(value) ? value.map(String).join("") : typeof value === "string" ? value : "";

/** Splits text the way Jupyter writes it: one string per line, keeping each line break. */
export function splitNotebookText(text: string): string[] {
  if (!text) return [];
  const lines = text.split(/(?<=\n)/u);
  return lines;
}

// eslint-disable-next-line no-control-regex
const ANSI = /\u001b\[[0-9;]*[A-Za-z]/gu;
export const stripAnsi = (text: string) => text.replace(ANSI, "");

/** Mime types a cell can show, best first. */
export const SHOWN_MIME_TYPES = ["image/png", "image/jpeg", "image/gif", "image/svg+xml", "text/html", "text/markdown", "text/latex", "text/plain"] as const;

/** A mime bundle with every value as one string (a notebook may store lines), keeping only kinds a cell can show. */
function readBundle(data: Record<string, unknown> | undefined): Record<string, string> {
  const bundle: Record<string, string> = {};
  for (const [mime, value] of Object.entries(data ?? {})) {
    if (mime === "application/json" || typeof value === "object" && !Array.isArray(value)) continue;
    const text = joinNotebookText(value);
    if (text) bundle[mime] = /^image\/(?:png|jpeg|gif)$/u.test(mime) ? text.replace(/\s+/gu, "") : text;
  }
  return bundle;
}

/** A notebook cell's saved outputs as the cell shows them. */
export function fromNotebookOutputs(outputs: unknown, executionCount: unknown): CellRun | null {
  if (!Array.isArray(outputs)) return null;
  const output: OutputLine[] = [];
  let error: string | undefined;
  for (const item of outputs as NotebookOutput[]) {
    if (!item || typeof item !== "object") continue;
    if (item.output_type === "stream") {
      const text = stripAnsi(joinNotebookText(item.text)).replace(/\n$/u, "");
      const kind = item.name === "stderr" ? "stderr" : "stdout";
      const last = output.at(-1);
      if (last && last.kind === kind && "text" in last) last.text += `\n${text}`;
      else output.push({ kind, text });
    } else if (item.output_type === "display_data" || item.output_type === "execute_result") {
      const data = readBundle(item.data as Record<string, unknown>);
      if (Object.keys(data).length) output.push({ kind: "display", data, result: item.output_type === "execute_result" });
    } else if (item.output_type === "error") {
      const traceback = Array.isArray(item.traceback) ? item.traceback.map((line) => stripAnsi(String(line))).join("\n") : "";
      error = traceback || `${item.ename}: ${item.evalue}`;
    }
  }
  if (!output.length && !error) return null;
  return {
    output,
    result: { ok: !error, error, ms: 0 },
    count: typeof executionCount === "number" ? executionCount : null,
  };
}

/** Pulls the error's name and message out of a Python traceback's last line. */
function errorParts(error: string) {
  const last = error.trim().split("\n").at(-1) ?? "";
  const found = /^([A-Za-z_][\w.]*(?:Error|Exception|Interrupt|Exit|Warning)?)(?::\s?(.*))?$/u.exec(last);
  return found ? { ename: found[1]!, evalue: found[2] ?? "" } : { ename: "Error", evalue: last };
}

/** A run's outputs as a notebook file keeps them. */
export function toNotebookOutputs(run: CellRun): NotebookOutput[] {
  const outputs: NotebookOutput[] = [];
  for (const line of run.output) {
    if (line.kind === "stdout" || line.kind === "stderr") outputs.push({ output_type: "stream", name: line.kind, text: splitNotebookText(`${line.text}\n`) });
    else if (line.kind === "display") {
      const data: Record<string, string | string[]> = {};
      for (const [mime, value] of Object.entries(line.data)) data[mime] = /^image\/(?:png|jpeg|gif)$/u.test(mime) ? value : splitNotebookText(value);
      outputs.push(line.result
        ? { output_type: "execute_result", data, metadata: {}, execution_count: run.count ?? null }
        : { output_type: "display_data", data, metadata: {} });
    } else if (line.kind === "table") {
      // A SQL table, kept as text so Jupyter can show it.
      const rows = [line.columns.join("\t"), ...line.rows.map((row) => row.map((value) => value === null ? "NULL" : String(value)).join("\t"))].join("\n");
      outputs.push({ output_type: "display_data", data: { "text/plain": splitNotebookText(rows) }, metadata: {} });
    }
  }
  if (run.result && !run.result.ok && (run.result.error || run.result.stopped)) {
    const error = run.result.error ?? "Stopped.";
    const { ename, evalue } = run.result.stopped && !run.result.error ? { ename: "KeyboardInterrupt", evalue: "" } : errorParts(error);
    outputs.push({ output_type: "error", ename, evalue, traceback: error.split("\n") });
  }
  return outputs;
}

/* Outputs of cells in Markdown documents, kept on this device so they show again when the page opens. */

const DB_NAME = "margin-chat-cell-outputs";
const STORE = "runs";
/** The most one cell's kept output may take; a bigger one (a huge plot or print loop) shows but isn't kept. */
const MAX_KEPT_BYTES = 2_000_000;

let database: Promise<IDBDatabase | null> | null = null;
function openDatabase(): Promise<IDBDatabase | null> {
  if (database) return database;
  database = typeof indexedDB === "undefined" ? Promise.resolve(null) : new Promise((resolve) => {
    let opened: IDBOpenDBRequest;
    try { opened = indexedDB.open(DB_NAME, 1); } catch { resolve(null); return; }
    opened.onupgradeneeded = () => { if (!opened.result.objectStoreNames.contains(STORE)) opened.result.createObjectStore(STORE); };
    opened.onsuccess = () => resolve(opened.result);
    opened.onerror = () => resolve(null);
    opened.onblocked = () => resolve(null);
  });
  return database;
}

/** Outputs are kept by the cell's code, not its place, so moving a cell keeps its output and changed code drops it. */
async function outputKey(documentId: string, language: string, code: string) {
  const bytes = new TextEncoder().encode(`${language}\u0000${code.replace(/\s+$/u, "")}`);
  const digest = typeof crypto !== "undefined" && crypto.subtle ? new Uint8Array(await crypto.subtle.digest("SHA-256", bytes)) : bytes.slice(0, 64);
  return `${documentId}\u0000${Array.from(digest, (byte) => byte.toString(16).padStart(2, "0")).join("")}`;
}

export async function loadKeptCellRun(documentId: string, language: string, code: string): Promise<CellRun | null> {
  const db = await openDatabase();
  if (!db) return null;
  const key = await outputKey(documentId, language, code);
  return new Promise((resolve) => {
    try {
      const req = db.transaction(STORE, "readonly").objectStore(STORE).get(key);
      req.onsuccess = () => {
        const value = req.result as { run?: CellRun } | undefined;
        resolve(value?.run && Array.isArray(value.run.output) ? value.run : null);
      };
      req.onerror = () => resolve(null);
    } catch { resolve(null); }
  });
}

export async function keepCellRun(documentId: string, language: string, code: string, run: CellRun | null) {
  const db = await openDatabase();
  if (!db) return;
  const key = await outputKey(documentId, language, code);
  const store = () => db.transaction(STORE, "readwrite").objectStore(STORE);
  try {
    if (!run || !run.output.length && !run.result?.error) { store().delete(key); return; }
    if (JSON.stringify(run).length > MAX_KEPT_BYTES) return;
    store().put({ run, savedAt: Date.now() }, key);
  } catch { /* Without storage, the output shows until the page closes. */ }
}
