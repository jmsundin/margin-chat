import { expect, test } from "bun:test";
import { EditorState } from "@codemirror/state";
import { indentFoldRange, indentOf } from "../client/src/lib/indentFolding";

test("indentOf counts spaces and tabs, and skips blank lines", () => {
  expect(indentOf("text")).toBe(0);
  expect(indentOf("  text")).toBe(2);
  expect(indentOf("\ttext")).toBe(4);
  expect(indentOf("   ")).toBeNull();
});

test("a line folds the more deeply indented lines under it, blank lines between them included", () => {
  const state = EditorState.create({ doc: "Open\n  one\n\n    deeper\n  two\nNext\n  after" });
  const range = indentFoldRange(state, state.doc.line(1));
  expect(range).toEqual({ from: state.doc.line(1).to, to: state.doc.line(5).to });
  expect(indentFoldRange(state, state.doc.line(2))).toEqual({ from: state.doc.line(2).to, to: state.doc.line(4).to });
  expect(indentFoldRange(state, state.doc.line(5))).toBeNull();
  expect(indentFoldRange(state, state.doc.line(6))).toEqual({ from: state.doc.line(6).to, to: state.doc.line(7).to });
});
