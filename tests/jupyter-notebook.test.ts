import { describe, expect, test } from "bun:test";
import { newNotebookCell, NotebookFormatError, parseNotebook, serializeNotebook, withRun } from "../client/src/lib/codeRunner/notebook";
import { fromNotebookOutputs, toNotebookOutputs, type CellRun } from "../client/src/lib/codeRunner/cellOutput";

const PNG = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGNgYGBgAAAABQABpfZFQAAAAABJRU5ErkJggg==";

/** A notebook as Jupyter writes it: one space of indent, sorted cell keys, lines kept as lists. */
const SAVED = `${JSON.stringify({
  cells: [
    { cell_type: "markdown", id: "a1b2c3d4", metadata: {}, source: ["# Title\n", "\n", "Some *text*."] },
    {
      cell_type: "code", execution_count: 1, id: "e5f6a7b8", metadata: { tags: ["setup"] },
      outputs: [
        { name: "stdout", output_type: "stream", text: ["hello\n", "world\n"] },
        { data: { "image/png": `${PNG}\n`, "text/plain": ["<Figure size 640x480 with 1 Axes>"] }, metadata: {}, output_type: "display_data" },
        { data: { "text/plain": ["42"] }, execution_count: 1, metadata: {}, output_type: "execute_result" },
      ],
      source: ["print('hello')\n", "print('world')\n", "42"],
    },
    {
      cell_type: "code", execution_count: 2, id: "c9d0e1f2", metadata: {},
      outputs: [{ ename: "ZeroDivisionError", evalue: "division by zero", output_type: "error", traceback: ["\u001b[31mZeroDivisionError\u001b[0m: division by zero"] }],
      source: ["1/0"],
    },
    { cell_type: "raw", id: "f3a4b5c6", metadata: {}, source: ["raw text"] },
  ],
  metadata: { kernelspec: { display_name: "Python 3", language: "python", name: "python3" }, language_info: { name: "python", version: "3.12.0" } },
  nbformat: 4,
  nbformat_minor: 5,
}, null, 1)}\n`;

describe("Jupyter notebooks", () => {
  test("reads cells, their language and saved outputs", () => {
    const notebook = parseNotebook(SAVED);
    expect(notebook.language).toBe("python");
    expect(notebook.cellIds).toBe(true);
    expect(notebook.cells.map((cell) => cell.type)).toEqual(["markdown", "code", "code", "raw"]);
    expect(notebook.cells[0]!.source).toBe("# Title\n\nSome *text*.");
    const run = notebook.cells[1]!.run!;
    expect(run.count).toBe(1);
    expect(run.output[0]).toEqual({ kind: "stdout", text: "hello\nworld" });
    expect(run.output[1]).toMatchObject({ kind: "display", result: false, data: { "image/png": PNG } });
    expect(run.output[2]).toMatchObject({ kind: "display", result: true, data: { "text/plain": "42" } });
    // Terminal colours are dropped from tracebacks.
    expect(notebook.cells[2]!.run!.result).toMatchObject({ ok: false, error: "ZeroDivisionError: division by zero" });
  });

  test("an unchanged notebook is written back byte for byte", () => {
    expect(serializeNotebook(parseNotebook(SAVED))).toBe(SAVED);
  });

  test("an edit changes only that cell; metadata and other outputs stay", () => {
    const notebook = parseNotebook(SAVED);
    notebook.cells[0] = { ...notebook.cells[0]!, source: "# New title" };
    const written = JSON.parse(serializeNotebook(notebook));
    const before = JSON.parse(SAVED);
    expect(written.cells[0].source).toEqual(["# New title"]);
    expect(written.cells.slice(1)).toEqual(before.cells.slice(1));
    expect(written.metadata).toEqual(before.metadata);
  });

  test("a run here replaces that cell's outputs and count", () => {
    const notebook = parseNotebook(SAVED);
    const run: CellRun = {
      output: [{ kind: "stdout", text: "hi" }, { kind: "display", result: true, data: { "text/plain": "3", "text/html": "<b>3</b>" } }],
      result: { ok: true, ms: 12 }, count: 7,
    };
    notebook.cells[2] = withRun(notebook.cells[2]!, run);
    const cell = JSON.parse(serializeNotebook(notebook)).cells[2];
    expect(cell.execution_count).toBe(7);
    expect(cell.outputs).toEqual([
      { output_type: "stream", name: "stdout", text: ["hi\n"] },
      { output_type: "execute_result", data: { "text/plain": ["3"], "text/html": ["<b>3</b>"] }, metadata: {}, execution_count: 7 },
    ]);
    expect(Object.keys(cell)).not.toContain("__ranHere");
  });

  test("a failed run is saved as Jupyter's error output", () => {
    const outputs = toNotebookOutputs({ output: [], result: { ok: false, ms: 3, error: "Traceback (most recent call last):\n  File \"<cell>\", line 1, in <module>\nNameError: name 'x' is not defined" } });
    expect(outputs).toEqual([{ output_type: "error", ename: "NameError", evalue: "name 'x' is not defined", traceback: ["Traceback (most recent call last):", "  File \"<cell>\", line 1, in <module>", "NameError: name 'x' is not defined"] }]);
    expect(fromNotebookOutputs(outputs, null)?.result?.error).toContain("NameError");
  });

  test("new cells get ids only when the notebook's cells have them", () => {
    const withIds = newNotebookCell("code", { cellIds: true });
    expect(withIds.raw.id).toMatch(/^[0-9a-f]{12}$/u);
    expect(withIds.raw).toMatchObject({ cell_type: "code", outputs: [], execution_count: null });
    expect(newNotebookCell("markdown", { cellIds: false }).raw.id).toBeUndefined();
  });

  test("older notebooks without cell ids stay without them, and other languages are shown, not run", () => {
    const old = JSON.stringify({ cells: [{ cell_type: "code", metadata: {}, source: "x <- 1", outputs: [], execution_count: null }], metadata: { kernelspec: { language: "R", name: "ir" } }, nbformat: 4, nbformat_minor: 2 });
    const notebook = parseNotebook(old);
    expect(notebook.cellIds).toBe(false);
    expect(notebook.language).toBeNull();
    expect(notebook.languageName).toBe("r");
    expect(JSON.parse(serializeNotebook(notebook)).cells[0].id).toBeUndefined();
  });

  test("a file that isn't a notebook says so", () => {
    expect(() => parseNotebook("not json")).toThrow(NotebookFormatError);
    expect(() => parseNotebook("{\"hello\": 1}")).toThrow(NotebookFormatError);
  });
});
