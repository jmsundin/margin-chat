import { describe, expect, test } from "bun:test";
import { EditorSelection, EditorState, type Transaction } from "@codemirror/state";
import type { DocumentBlock } from "@margin-chat/workspace-contracts";
import { typedInPlace, withTypedBlocks } from "../client/src/lib/typingBatch";
import { detectAutoChange, doubleSpacePeriod, PERIOD_EVENT } from "../client/src/lib/typingAids";
import { layoutBlocks, type LiveBlock } from "../client/src/lib/liveDocument";

function block(id: string, content: string): DocumentBlock {
  return { id, kind: "markdown", content, createdAt: "", updatedAt: "", authorship: "user" };
}

/** One edit to a document of saved lines, with the line layout before and after (lines keep their ids). */
function edit(contents: string[], change: { from: number; to?: number; insert: string }, userEvent: string, ids = contents.map((_, index) => `b${index}`)) {
  const { text, layout } = layoutBlocks(contents.map((content, index) => block(ids[index], content)));
  const state = EditorState.create({ doc: text, selection: EditorSelection.cursor(change.from) });
  const tr: Transaction = state.update({ changes: change, userEvent });
  const after: LiveBlock[] = layout.map((item) => ({ ...item, from: tr.changes.mapPos(item.from, -1), to: tr.changes.mapPos(item.to, 1) }));
  return typedInPlace({ transactions: [tr], startDoc: state.doc, doc: tr.newDoc, startLayout: layout, layout: after, busy: () => false });
}

describe("typing waits for a pause", () => {
  test("letters typed or deleted inside a line wait", () => {
    expect(edit(["Hello", "World"], { from: 5, insert: "!" }, "input.type")).toEqual(new Set(["b0"]));
    expect(edit(["Hello", "World"], { from: 4, to: 5, insert: "" }, "delete.backward")).toEqual(new Set(["b0"]));
    expect(edit(["Hello", "World"], { from: 8, insert: "x" }, "input.type")).toEqual(new Set(["b1"]));
  });

  test("anything else is sent at once", () => {
    expect(edit(["Hello"], { from: 5, insert: "pasted" }, "input.paste")).toBeNull();
    expect(edit(["Hello"], { from: 5, insert: "\n" }, "input.type")).toBeNull();
    expect(edit(["Hello"], { from: 5, insert: "\n\n" }, "input")).toBeNull();
    // An empty line's first letter, and a line's last letter going, show or hide its "Write here" hint.
    expect(edit(["Hello", ""], { from: 7, insert: "a" }, "input.type")).toBeNull();
    expect(edit(["a", "World"], { from: 0, to: 1, insert: "" }, "delete.backward")).toBeNull();
    // A line not saved yet becomes a saved one with its first letter.
    expect(edit(["Hello", "x"], { from: 8, insert: "y" }, "input.type", ["b0", "draft:doc:1"])).toBeNull();
  });

  test("a line the app is still writing into is sent at once", () => {
    const { text, layout } = layoutBlocks([block("b0", "Hello")]);
    const state = EditorState.create({ doc: text });
    const tr = state.update({ changes: { from: 5, insert: "!" }, userEvent: "input.type" });
    const after = layout.map((item) => ({ ...item, to: item.to + 1 }));
    expect(typedInPlace({ transactions: [tr], startDoc: state.doc, doc: tr.newDoc, startLayout: layout, layout: after, busy: () => true })).toBeNull();
  });

  test("only the typed lines change when the waiting typing is sent", () => {
    const saved = [block("a", "First"), block("b", "Second, changed in another tab"), block("c", "Third")];
    const next = withTypedBlocks(saved, new Map([["a", "First line typed"]]));
    expect(next.map((item) => item.content)).toEqual(["First line typed", "Second, changed in another tab", "Third"]);
    expect(next[1]).toBe(saved[1]);
    expect(next[2]).toBe(saved[2]);
    // A typed line deleted elsewhere meanwhile is not brought back.
    expect(withTypedBlocks([saved[1]], new Map([["a", "x"]]))).toEqual([saved[1]]);
  });
});

describe("iPhone double-space period", () => {
  test("two spaces after a word make a period", () => {
    expect(doubleSpacePeriod("Hello ", " ")).toEqual({ back: 1, insert: ". " });
    expect(doubleSpacePeriod("It was 1999 ", " ")).toEqual({ back: 1, insert: ". " });
    expect(doubleSpacePeriod("He said “yes” ", " ")).toEqual({ back: 1, insert: ". " });
    expect(doubleSpacePeriod("Ça va ", " ")).toEqual({ back: 1, insert: ". " });
  });

  test("not after punctuation, at a line start, after spaces, or for other text", () => {
    expect(doubleSpacePeriod("Hello. ", " ")).toBeNull();
    expect(doubleSpacePeriod("Hello, ", " ")).toBeNull();
    expect(doubleSpacePeriod(" ", " ")).toBeNull();
    expect(doubleSpacePeriod("", " ")).toBeNull();
    expect(doubleSpacePeriod("Hello  ", " ")).toBeNull();
    expect(doubleSpacePeriod("Hello", " ")).toBeNull();
    expect(doubleSpacePeriod("Hello ", "a")).toBeNull();
  });

  test("shows no undo chip, unlike a keyboard correction", () => {
    const state = EditorState.create({ doc: "Hello ", selection: EditorSelection.cursor(6) });
    expect(detectAutoChange(state.update({ changes: { from: 5, to: 6, insert: ". " }, userEvent: PERIOD_EVENT }))).toBeNull();
    expect(detectAutoChange(state.update({ changes: { from: 5, to: 6, insert: ". " }, userEvent: "input.type" }))).not.toBeNull();
  });
});
