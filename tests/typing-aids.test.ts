import { describe, expect, test } from "bun:test";
import { EditorSelection, EditorState } from "@codemirror/state";
import { autoChangeLabel, detectAutoChange, gentleBackspaceAfterCompletion, revertedText, phoneTypingAids, REVERT_EVENT, typingAidAttributes } from "../client/src/lib/typingAids";

function typed(doc: string, change: { from: number; to?: number; insert: string }, userEvent = "input.type", selection?: { anchor: number; head: number }) {
  const state = EditorState.create({ doc, selection: selection ? EditorSelection.single(selection.anchor, selection.head) : EditorSelection.cursor(doc.length) });
  return state.update({ changes: change, userEvent });
}

describe("phone typing aids", () => {
  test("are on for phones and tablets only, and off in code", () => {
    expect(phoneTypingAids("ios")).toBe(true);
    expect(phoneTypingAids("android")).toBe(true);
    expect(phoneTypingAids("mac")).toBe(false);
    expect(typingAidAttributes(false, false)).toEqual({});
    expect(typingAidAttributes(true, false)).toEqual({ autocorrect: "on", autocapitalize: "sentences", writingsuggestions: "true" });
    expect(typingAidAttributes(true, true).autocorrect).toBe("off");
  });

  test("spots the keyboard turning i into I", () => {
    const change = detectAutoChange(typed("so i", { from: 3, to: 4, insert: "I " }));
    expect(change).toEqual({ from: 3, to: 5, original: "i", replacement: "I " });
    expect(autoChangeLabel(change!)).toBe("“i”");
    expect(revertedText(change!)).toBe("i ");
    expect(revertedText({ original: " ", replacement: ". " })).toBe(" ");
    expect(revertedText({ original: "teh", replacement: "the" })).toBe("teh");
  });

  test("spots a corrected word and the double-space period both ways it can arrive", () => {
    expect(detectAutoChange(typed("I said teh", { from: 7, to: 10, insert: "the" }))?.original).toBe("teh");
    const replaced = detectAutoChange(typed("Done ", { from: 4, to: 5, insert: ". " }));
    expect(replaced).toEqual({ from: 4, to: 6, original: " ", replacement: ". " });
    expect(autoChangeLabel(replaced!)).toBe("No period");
    expect(detectAutoChange(typed("Done ", { from: 4, insert: "." }))).toEqual({ from: 4, to: 6, original: " ", replacement: ". " });
  });

  test("leaves ordinary typing, composing, pastes, selections and its own undo alone", () => {
    expect(detectAutoChange(typed("hel", { from: 3, insert: "l" }))).toBeNull();
    expect(detectAutoChange(typed("hel", { from: 0, to: 3, insert: "hell" }, "input.type.compose"))).toBeNull();
    expect(detectAutoChange(typed("hello", { from: 0, to: 5, insert: "hell" }))).toBeNull();
    expect(detectAutoChange(typed("so i", { from: 3, to: 4, insert: "I" }, "input.paste"))).toBeNull();
    expect(detectAutoChange(typed("so i", { from: 3, to: 4, insert: "I" }, REVERT_EVENT))).toBeNull();
    expect(detectAutoChange(typed("word here", { from: 0, to: 4, insert: "x" }, "input.type", { anchor: 0, head: 4 }))).toBeNull();
    // Far from the caret is not the keyboard's doing.
    expect(detectAutoChange(typed("i am here", { from: 0, to: 1, insert: "I" }))).toBeNull();
    expect(detectAutoChange(typed("so i", { from: 3, to: 4, insert: "I" }, "delete"))).toBeNull();
  });
});

describe("backspace after a keyboard-finished word", () => {
  function finished(doc: string, from: number, to: number, insert: string) {
    const state = EditorState.create({ doc, selection: EditorSelection.cursor(to), extensions: gentleBackspaceAfterCompletion() });
    return state.update({ changes: { from, to, insert }, selection: EditorSelection.cursor(from + insert.length), userEvent: "input.type" }).state;
  }

  test("takes one letter when the keyboard deletes the whole finished part", () => {
    const state = finished("the chal", 4, 8, "challenge ");
    expect(state.doc.toString()).toBe("the challenge ");
    // iOS smart delete: the finished word and its space go at once.
    const next = state.update({ changes: { from: 4, to: 14 }, userEvent: "input.type" }).state;
    expect(next.doc.toString()).toBe("the challenge");
    expect(next.selection.main.head).toBe(13);
    // Or it puts back what was typed: still one letter.
    const back = state.update({ changes: { from: 4, to: 14, insert: "chal" }, userEvent: "input.type" }).state;
    expect(back.doc.toString()).toBe("the challenge");
  });

  test("leaves ordinary deletes alone", () => {
    const state = finished("the chal", 4, 8, "challenge ");
    const one = state.update({ changes: { from: 13, to: 14 }, userEvent: "input.type" }).state;
    expect(one.doc.toString()).toBe("the challenge");
    // A second backspace after that is no longer right after a completion.
    const word = one.update({ changes: { from: 4, to: 13 }, userEvent: "input.type" }).state;
    expect(word.doc.toString()).toBe("the ");
    // Typing a letter at a time is not a completion.
    const plain = EditorState.create({ doc: "ab", selection: EditorSelection.cursor(2), extensions: gentleBackspaceAfterCompletion() });
    const typedOne = plain.update({ changes: { from: 2, insert: "c" }, selection: EditorSelection.cursor(3), userEvent: "input.type" }).state;
    expect(typedOne.update({ changes: { from: 0, to: 3 }, userEvent: "input.type" }).state.doc.toString()).toBe("");
    // Moving the caret away ends it.
    const moved = state.update({ selection: EditorSelection.cursor(2) }).state;
    expect(moved.update({ changes: { from: 0, to: 2 }, userEvent: "input.type" }).state.doc.toString()).toBe("e challenge ");
  });

  test("keeps emoji whole", () => {
    const state = finished("hi ", 3, 3, "👍🏽 ");
    expect(state.update({ changes: { from: 3, to: state.doc.length }, userEvent: "input.type" }).state.doc.toString()).toBe("hi 👍🏽");
  });
});
