import { describe, expect, test } from "bun:test";
import { parseNotebook } from "../client/src/lib/codeRunner/notebook";
import { notebookCellFromSourceId, notebookCellSourceId, notebookTextForAI, SELECTION_END, SELECTION_START } from "../client/src/lib/codeRunner/notebookContext";
import { nearestVaultFile } from "../client/src/lib/vaultFileContext";
import type { Conversation } from "../client/src/types";

const notebookFile = JSON.stringify({
  nbformat: 4, nbformat_minor: 5, metadata: { kernelspec: { name: "python3", language: "python" }, language_info: { name: "python" } },
  cells: [
    { cell_type: "markdown", id: "a", metadata: {}, source: ["# Prices\n", "Load the prices."] },
    { cell_type: "code", id: "b", metadata: {}, execution_count: 1, source: ["import pandas as pd\n", "df = pd.read_csv('prices.csv')"],
      outputs: [{ output_type: "display_data", data: { "image/png": "iVBORw0KGgo=" }, metadata: {} }] },
    { cell_type: "code", id: "c", metadata: {}, execution_count: 2, source: ["rolling = df['close'].rolling(7).mean()\n", "print(rolling.tail(1))"],
      outputs: [{ output_type: "stream", name: "stdout", text: ["99.5\n"] }] },
    { cell_type: "code", id: "d", metadata: {}, execution_count: null, source: ["rolling.plot()"], outputs: [] },
  ],
});

describe("code selected in a notebook", () => {
  test("is marked in its cell, after the cells above it, without the file's JSON or pictures", () => {
    const notebook = parseNotebook(notebookFile);
    const source = notebook.cells[2].source;
    const from = source.indexOf("df['close']");
    const text = notebookTextForAI(notebook, { cell: 2, from, to: from + "df['close'].rolling(7).mean()".length });
    expect(text).toContain(`rolling = ${SELECTION_START}df['close'].rolling(7).mean()${SELECTION_END}`);
    expect(text).toContain("cell 3 of 4");
    expect(text.indexOf("import pandas as pd")).toBeLessThan(text.indexOf(`rolling = ${SELECTION_START}`));
    expect(text.indexOf("Cells after the selection")).toBeGreaterThan(text.lastIndexOf(SELECTION_END));
    expect(text).toContain("99.5");
    expect(text).toContain("(a picture)");
    expect(text).not.toContain("iVBORw0KGgo");
    expect(text).not.toContain("nbformat");
  });

  test("finds the selected code again when the cell changed since", () => {
    const notebook = parseNotebook(notebookFile);
    const text = notebookTextForAI(notebook, { cell: 1, from: 100, to: 120, quote: "pd.read_csv" });
    expect(text).toContain(`df = ${SELECTION_START}pd.read_csv${SELECTION_END}('prices.csv')`);
  });

  test("the branch from a selected cell carries where the selection is", () => {
    expect(notebookCellFromSourceId(notebookCellSourceId(4))).toBe(4);
    expect(notebookCellFromSourceId("file:page:4")).toBeNull();
    const now = new Date().toISOString();
    const base = { childIds: [], createdAt: now, updatedAt: now, messages: [], notes: [], modelId: "m", serviceId: "s" };
    const file = { ...base, id: "nb", title: "prices.ipynb", parentId: null, vaultFile: { path: "prices.ipynb", kind: "file" } } as unknown as Conversation;
    const branch = { ...base, id: "branch", title: "Explain", parentId: "nb",
      branchAnchor: { id: "x", sourceConversationId: "nb", sourceMessageId: notebookCellSourceId(2), startOffset: 3, endOffset: 9, quote: "abcdef", prompt: "Explain", createdAt: now } } as unknown as Conversation;
    expect(nearestVaultFile({ nb: file, branch }, branch)).toEqual({ file: file.vaultFile!, notebookSelection: { cell: 2, from: 3, to: 9, quote: "abcdef" } });
  });
});

describe("code selected in a document", () => {
  test("the Ask panel gets the selected code and the document above it", async () => {
    const { noteCodeSelection, CODE_SELECTION_LINE } = await import("../client/src/lib/noteChat");
    const blocks = [
      { id: "1", content: "A helper first." },
      { id: "2", content: "```python\ndef key(item):\n    return item[1]\n```" },
      { id: "3", content: "```python\npairs = [(\"a\", 3)]\nprint(sorted(pairs, key=key))\n```" },
    ];
    const content = blocks[2].content;
    const from = content.indexOf("sorted"), to = content.indexOf("key=key") + "key=key".length;
    const selection = noteCodeSelection(blocks, { blockId: "3", from, to, quote: content.slice(from, to), language: "python" })!;
    expect(selection.selectedCode).toBe("sorted(pairs, key=key");
    expect(selection.textAboveSelection).toContain("def key(item)");
    expect(selection.textAboveSelection.endsWith("print(")).toBe(true);
    expect(selection.textBelowSelection.startsWith("))")).toBe(true);
    expect(noteCodeSelection(blocks, { blockId: "missing", from: 0, to: 1, quote: "x", language: "python" })).toBeNull();
    expect(CODE_SELECTION_LINE).toContain("textAboveSelection");
  });
});
