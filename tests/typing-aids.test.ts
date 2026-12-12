import { describe, expect, test } from "bun:test";
import { EditorSelection, EditorState } from "@codemirror/state";
import { autoChangeLabel, detectAutoChange, revertedText, phoneTypingAids, REVERT_EVENT, typingAidAttributes } from "../client/src/lib/typingAids";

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
