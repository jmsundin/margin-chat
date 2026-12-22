import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import CodeCell from "./CodeCell";
import CellRichOutput from "./CellRichOutput";
import { CodeCellScopeContext, runAllCells, type CodeCellScope } from "../lib/codeRunner/codeCellScope";
import { restartPython } from "../lib/codeRunner/runner";
import { desktopKernels, hasDesktopJupyter, restartDesktopKernel, runOnDesktopJupyter, type DesktopKernelSpec } from "../lib/codeRunner/desktopJupyter";
import { CODE_LANGUAGE_LABELS, type CodeCellSibling } from "../lib/codeRunner/languages";
import { newNotebookCell, NotebookFormatError, parseNotebook, serializeNotebook, withRun, type Notebook, type NotebookCell, type NotebookCellType } from "../lib/codeRunner/notebook";
import { renderMarkdownToHtml } from "../lib/markdown";
import { useVaultMedia } from "../lib/vaultMedia";
import { vaultFileTitle } from "../lib/vaultFileDocuments";
import { notebookCellSourceId } from "../lib/codeRunner/notebookContext";
import type { SelectionDraft } from "../types";
import "./NotebookView.css";

/**
 * A Jupyter notebook (.ipynb) from the vault, opened as cells: Markdown shown as
 * text (double-click to edit it), code cells that run here like a notebook's,
 * sharing their variables, and their outputs. Every change is written back into
 * the .ipynb file, so it still opens in Jupyter, VS Code or Colab.
 */

const SAVE_DELAY_MS = 800;

type SaveState = "saved" | "unsaved" | "saving" | "failed";

function useAppDark() {
  const read = () => document.documentElement.dataset.theme === "dark"
    || (!document.documentElement.dataset.theme && Boolean(window.matchMedia?.("(prefers-color-scheme: dark)").matches));
  const [dark, setDark] = useState(read);
  useEffect(() => {
    const observer = new MutationObserver(() => setDark(read()));
    observer.observe(document.documentElement, { attributeFilter: ["data-theme"], attributes: true });
    return () => observer.disconnect();
  }, []);
  return dark;
}

export default function NotebookView({ path, blob, conversationId, onSelection, onClearSelection }: { path: string; blob: Blob; conversationId: string;
  /** Code selected in a cell, for the app's selection menu: Explain and Ask AI read the cells above it too. */
  onSelection?: (selection: SelectionDraft) => void;
  onClearSelection?: () => void;
}) {
  const media = useVaultMedia();
  const dark = useAppDark();
  const name = vaultFileTitle(path);
  const [notebook, setNotebookState] = useState<Notebook | null>(null);
  const [error, setError] = useState<string | null>(null);
  /** Bumped when the file is read again, so every cell starts from what the file now holds. */
  const [generation, setGeneration] = useState(0);
  const [saveState, setSaveState] = useState<SaveState>("saved");
  const [saveError, setSaveError] = useState<string | null>(null);
  /** The file changed somewhere else while this notebook had changes not yet saved: what it holds now. */
  const [conflict, setConflict] = useState<string | null>(null);
  const [deleted, setDeleted] = useState<{ cell: NotebookCell; at: number } | null>(null);
  const notebookRef = useRef<Notebook | null>(null);
  /** The file's text as last read or written here, so a change made elsewhere can be told from this notebook's own save. */
  const written = useRef<string | null>(null);
  const dirty = useRef(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const saving = useRef<Promise<void> | null>(null);
  const counter = useRef(0);
  const mediaRef = useRef(media);
  mediaRef.current = media;
  const conflictRef = useRef<string | null>(null);
  conflictRef.current = conflict;

  const setNotebook = (next: Notebook) => { notebookRef.current = next; setNotebookState(next); };

  // In the desktop app, cells can run on Jupyter on this computer: the person's own Python and packages, or R and Julia.
  const [kernels, setKernels] = useState<DesktopKernelSpec[]>([]);
  const [kernelNote, setKernelNote] = useState<string | null>(null);
  const [picked, setPicked] = useState<string | null>(() => { try { return localStorage.getItem(kernelKey(path)); } catch { return null; } });
  useEffect(() => {
    if (!hasDesktopJupyter()) return;
    let cancelled = false;
    void desktopKernels().then((found) => { if (!cancelled) { setKernels(found.kernels); setKernelNote(found.reason ?? null); } });
    return () => { cancelled = true; };
  }, []);

  // The file as this device holds it; a copy changed elsewhere replaces it unless this notebook has unsaved changes.
  useEffect(() => {
    let cancelled = false;
    void blob.text().then((text) => {
      if (cancelled || text === written.current) return;
      if (dirty.current && written.current !== null) { setConflict(text); return; }
      try {
        const parsed = parseNotebook(text);
        written.current = text;
        setNotebook(parsed);
        setError(null);
        setGeneration((value) => value + 1);
      } catch (problem) {
        setError(problem instanceof NotebookFormatError ? problem.message : "This notebook couldn't be opened.");
      }
    });
    return () => { cancelled = true; };
  }, [blob]);

  const save = useCallback(async (): Promise<void> => {
    if (timer.current) { clearTimeout(timer.current); timer.current = null; }
    if (saving.current) { await saving.current; if (!dirty.current) return; }
    const current = notebookRef.current;
    const vault = mediaRef.current;
    if (!current || !vault?.writeText || conflictRef.current !== null || !dirty.current) return;
    const text = serializeNotebook(current);
    const run = (async () => {
      setSaveState("saving");
      try {
        // Never write over a change made somewhere else (another device, Jupyter on this computer, an AI app).
        const there = await vault.read(path).then((file) => file?.blob.text() ?? null).catch(() => null);
        if (there !== null && there !== written.current && there !== text) { setConflict(there); setSaveState("unsaved"); return; }
        await vault.writeText!(path, text, "application/json");
        written.current = text;
        if (notebookRef.current === current) dirty.current = false;
        setSaveState(dirty.current ? "unsaved" : "saved");
        setSaveError(null);
      } catch (problem) {
        setSaveState("failed");
        setSaveError(problem instanceof Error ? problem.message : "The notebook couldn't be saved.");
      }
    })();
    saving.current = run;
    await run;
    saving.current = null;
  }, [path]);

  // Saves on the way out too, so the last change is never dropped.
  useEffect(() => {
    const onHide = () => { if (dirty.current) void save(); };
    window.addEventListener("pagehide", onHide);
    return () => { window.removeEventListener("pagehide", onHide); onHide(); };
  }, [save]);

  function change(update: (cells: NotebookCell[]) => NotebookCell[]) {
    const current = notebookRef.current;
    if (!current) return;
    setNotebook({ ...current, cells: update(current.cells) });
    dirty.current = true;
    setSaveState("unsaved");
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => { void save(); }, SAVE_DELAY_MS);
  }
  const updateCell = (key: string, update: (cell: NotebookCell) => NotebookCell) => change((cells) => cells.map((cell) => cell.key === key ? update(cell) : cell));

  function addCell(type: NotebookCellType, at: number) {
    const current = notebookRef.current;
    if (!current) return;
    const cell = newNotebookCell(type, current);
    change((cells) => [...cells.slice(0, at), cell, ...cells.slice(at)]);
    if (type !== "code") setEditing(cell.key);
  }
  function moveCell(key: string, by: -1 | 1) {
    change((cells) => {
      const at = cells.findIndex((cell) => cell.key === key);
      const to = at + by;
      if (at < 0 || to < 0 || to >= cells.length) return cells;
      const next = [...cells];
      [next[at], next[to]] = [next[to]!, next[at]!];
      return next;
    });
  }
  function deleteCell(key: string) {
    const at = notebookRef.current?.cells.findIndex((cell) => cell.key === key) ?? -1;
    const cell = at >= 0 ? notebookRef.current!.cells[at]! : null;
    if (!cell) return;
    setDeleted({ cell, at });
    change((cells) => cells.filter((item) => item.key !== key));
  }
  function undoDelete() {
    if (!deleted) return;
    const { cell, at } = deleted;
    setDeleted(null);
    change((cells) => [...cells.slice(0, at), cell, ...cells.slice(at)]);
  }

  const [editing, setEditing] = useState<string | null>(null);

  function useTheirs() {
    if (conflict === null) return;
    try {
      const parsed = parseNotebook(conflict);
      written.current = conflict;
      dirty.current = false;
      setConflict(null);
      setNotebook(parsed);
      setGeneration((value) => value + 1);
      setSaveState("saved");
    } catch (problem) {
      setError(problem instanceof Error ? problem.message : "That version couldn't be opened.");
    }
  }
  function keepMine() {
    if (conflict === null) return;
    written.current = conflict;
    setConflict(null);
    conflictRef.current = null;
    dirty.current = true;
    void save();
  }

  const language = notebook?.language ?? null;
  const kernel = notebook ? chooseKernel(notebook, kernels, picked) : null;
  function pickKernel(value: string) {
    setPicked(value);
    counter.current = 0;
    try { localStorage.setItem(kernelKey(path), value); } catch { /* Picked for this visit only. */ }
  }
  const siblings = useMemo<CodeCellSibling[]>(() => (notebook?.cells ?? []).filter((cell) => cell.type === "code")
    .map((cell) => ({ language: language ?? "python", source: cell.source })), [notebook, language]);

  function saveCopy() {
    const current = notebookRef.current;
    if (!current) return;
    const url = URL.createObjectURL(new Blob([serializeNotebook(current)], { type: "application/json" }));
    const link = document.createElement("a");
    link.href = url;
    link.download = name;
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 10_000);
  }

  if (error && !notebook) return <div className="vault-file-status" role="alert">{error}</div>;
  if (!notebook) return <div className="vault-file-status" role="status">Opening {name}…</div>;

  const onComputer = kernel && kernel !== BROWSER ? kernels.find((spec) => spec.name === kernel) ?? null : null;
  const runsHere = !onComputer && language === "python";
  const runnable = Boolean(onComputer) || runsHere;
  const cellLabel = language ? CODE_LANGUAGE_LABELS[language] : notebook.languageName.replace(/^./u, (letter) => letter.toUpperCase());
  const runner = onComputer
    ? (code: string, options: { onEvent: Parameters<typeof runOnDesktopJupyter>[3]["onEvent"]; signal?: AbortSignal }) => runOnDesktopJupyter(conversationId, onComputer.name, code, options)
    : undefined;
  const kernelOptions = [
    ...(language === "python" ? [{ value: BROWSER, label: "Python · in this browser" }] : []),
    ...kernels.map((spec) => ({ value: spec.name, label: `${spec.displayName} · on this computer` })),
  ];
  let codeIndex = -1;
  const insertRow = (at: number, always = false) => <div className={`notebook-insert${always ? " is-always" : ""}`}>
    <button type="button" onClick={() => addCell("code", at)} title="Add a code cell here">+ Code</button>
    <button type="button" onClick={() => addCell("markdown", at)} title="Add a text (Markdown) cell here">+ Text</button>
  </div>;

  return <div className={`notebook-view${dark ? " is-dark" : ""}`} data-block-editor-conversation-id={conversationId}>
    <div className="notebook-bar" role="toolbar" aria-label="Notebook">
      {kernelOptions.length > 1
        ? <select className="notebook-kernel-pick" aria-label="Where the cells run" value={kernel ?? ""} onChange={(event) => pickKernel(event.target.value)}
          title="Where the cells run: Python in this browser, or Jupyter on this computer with your own Python and packages">
          {kernelOptions.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
        </select>
        : <span className="notebook-kernel" title={runsHere ? "Python runs in this browser (Pyodide): no install, works offline once loaded." : undefined}>
          {kernelOptions[0]?.label ?? `${cellLabel} · can't run here`}
        </span>}
      {runnable && <button type="button" className="is-primary" onClick={() => runAllCells(conversationId)} title="Run every code cell, top to bottom">▶ Run all</button>}
      {runnable && <button type="button" onClick={() => { counter.current = 0; void (onComputer ? restartDesktopKernel(conversationId) : restartPython(conversationId)); }}
        title="Restart: forget every variable the cells made, as a kernel restart does">Restart</button>}
      <span className="notebook-bar-spacer" />
      <span className={`notebook-save is-${saveState}`} role="status">
        {saveState === "saving" ? "Saving…" : saveState === "unsaved" ? "Not saved yet" : saveState === "failed" ? "Couldn't save" : "Saved"}
      </span>
      <button type="button" className="notebook-copy" onClick={saveCopy} title="Download this notebook as an .ipynb file">Save a copy</button>
    </div>
    {!runnable && <p className="notebook-note">This notebook is written in {cellLabel}. The browser runs only Python, so its code and saved outputs are shown, and you can still edit it.{" "}
      {hasDesktopJupyter() ? kernelNote ?? `Install a ${cellLabel} kernel for Jupyter on this computer to run it here.` : `In the Margin Chat desktop app it can run on Jupyter on your computer.`}</p>}
    {saveError && <p className="notebook-note is-error" role="alert">{saveError} Your changes are still here; they'll be saved with the next change.</p>}
    {conflict !== null && <div className="notebook-conflict" role="alert">
      This notebook changed somewhere else while you had changes here that weren't saved.
      <button type="button" onClick={useTheirs}>Open the other version</button>
      <button type="button" onClick={keepMine}>Keep mine</button>
    </div>}
    {deleted && <div className="notebook-undo" role="status">
      Cell deleted. <button type="button" onClick={undoDelete}>Undo</button>
      <button type="button" className="is-quiet" aria-label="Dismiss" onClick={() => setDeleted(null)}>×</button>
    </div>}
    {notebook.cells.length === 0 && <p className="notebook-note">This notebook is empty.</p>}
    {notebook.cells.map((cell, at) => {
      const tools = <div className="notebook-cell-tools">
        <button type="button" aria-label="Move cell up" title="Move up" disabled={at === 0} onClick={() => moveCell(cell.key, -1)}>↑</button>
        <button type="button" aria-label="Move cell down" title="Move down" disabled={at === notebook.cells.length - 1} onClick={() => moveCell(cell.key, 1)}>↓</button>
        <button type="button" aria-label="Delete cell" title="Delete cell" onClick={() => deleteCell(cell.key)}>×</button>
      </div>;
      let body: React.ReactNode;
      if (cell.type === "code" && runnable) {
        codeIndex += 1;
        const scope: CodeCellScope = {
          cells: siblings,
          offset: codeIndex,
          documentId: conversationId,
          runner,
          select: onSelection ? (_index, selection) => {
            if (!selection) { onClearSelection?.(); return; }
            onSelection({ conversationId, messageId: notebookCellSourceId(at), quote: selection.quote, startOffset: selection.from, endOffset: selection.to,
              prompt: "", rect: selection.rect, sourceKind: "message", code: { language: language ?? notebook.languageName ?? "code" } });
          } : undefined,
          save: (_index, previous, next) => {
            const now = notebookRef.current?.cells.find((item) => item.key === cell.key);
            if (!now || now.source.replace(/\n+$/u, "") !== previous.replace(/\n+$/u, "")) return false;
            updateCell(cell.key, (item) => ({ ...item, source: next }));
            return true;
          },
          runs: {
            load: () => notebookRef.current?.cells.find((item) => item.key === cell.key)?.run ?? null,
            save: (_index, run) => updateCell(cell.key, (item) => withRun(item, run)),
            nextCount: () => ++counter.current,
          },
        };
        body = <CodeCellScopeContext.Provider value={scope}>
          <CodeCell key={`${cell.key}:${generation}`} language={language ?? "python"} plain={!language} label={cellLabel} source={cell.source} index={0} dark={dark} />
        </CodeCellScopeContext.Provider>;
      } else if (cell.type === "code") {
        body = <div className="notebook-static-code">
          <pre>{cell.source}</pre>
          {cell.run && (cell.run.output.length > 0 || cell.run.result?.error) && <div className="notebook-static-output">
            {cell.run.output.map((line, index) => line.kind === "display" ? <CellRichOutput key={index} data={line.data} dark={dark} />
              : "text" in line ? <pre key={index} className={line.kind === "stderr" ? "is-stderr" : undefined}>{line.text}</pre> : null)}
            {cell.run.result?.error && <pre className="is-stderr">{cell.run.result.error}</pre>}
          </div>}
        </div>;
      } else {
        body = <TextCell cell={cell} editing={editing === cell.key} onEdit={(on) => setEditing(on ? cell.key : null)}
          onChange={(source) => updateCell(cell.key, (item) => ({ ...item, source }))} />;
      }
      return <section key={cell.key} className={`notebook-cell is-${cell.type}`}>
        {insertRow(at)}
        {tools}
        {body}
      </section>;
    })}
    {insertRow(notebook.cells.length, true)}
  </div>;
}

const BROWSER = "browser";
const kernelKey = (path: string) => `margin-chat:notebook-kernel:${path}`;

/**
 * Where a notebook's cells run: the person's pick when it is still there; else the Jupyter kernel the
 * notebook names, or one for its language, on this computer; else Python in the browser.
 */
function chooseKernel(notebook: Notebook, kernels: DesktopKernelSpec[], picked: string | null): string | null {
  if (picked === BROWSER && notebook.language === "python") return BROWSER;
  if (picked && kernels.some((spec) => spec.name === picked)) return picked;
  const named = String((notebook.rest.metadata as { kernelspec?: { name?: string } } | undefined)?.kernelspec?.name ?? "");
  const match = kernels.find((spec) => spec.name === named) ?? kernels.find((spec) => spec.language === notebook.languageName);
  if (match) return match.name;
  return notebook.language === "python" ? BROWSER : null;
}

/** A Markdown (or raw) cell: shown as text; double-click or Enter to edit; Escape or leaving it to finish. */
function TextCell({ cell, editing, onEdit, onChange }: { cell: NotebookCell; editing: boolean; onEdit: (on: boolean) => void; onChange: (source: string) => void }) {
  const area = useRef<HTMLTextAreaElement>(null);
  const html = useMemo(() => cell.type === "markdown" ? renderMarkdownToHtml(cell.source) : "", [cell.type, cell.source]);
  useEffect(() => {
    if (!editing || !area.current) return;
    area.current.focus();
    fit(area.current);
  }, [editing]);
  if (editing) return <textarea ref={area} className="notebook-text-editor" value={cell.source} spellCheck={cell.type === "markdown"}
    aria-label={cell.type === "markdown" ? "Text cell (Markdown)" : "Raw cell"}
    onChange={(event) => { onChange(event.target.value); fit(event.target); }}
    onBlur={() => onEdit(false)}
    onKeyDown={(event) => {
      event.stopPropagation();
      if (event.key === "Escape" || event.key === "Enter" && event.shiftKey) { event.preventDefault(); onEdit(false); }
    }} />;
  const empty = !cell.source.trim();
  return <div className={`notebook-text${empty ? " is-empty" : ""}`} tabIndex={0} role="button" aria-label="Edit text cell"
    onDoubleClick={() => onEdit(true)} onKeyDown={(event) => { if (event.key === "Enter") { event.preventDefault(); onEdit(true); } }}>
    {empty ? "Empty text cell. Double-click to write."
      : cell.type === "markdown" ? <div className="notebook-markdown" dangerouslySetInnerHTML={{ __html: html }} />
      : <pre>{cell.source}</pre>}
  </div>;
}

function fit(area: HTMLTextAreaElement) {
  area.style.height = "auto";
  area.style.height = `${area.scrollHeight + 2}px`;
}
