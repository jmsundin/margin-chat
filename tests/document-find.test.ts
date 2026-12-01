import { describe, expect, test } from "bun:test";
import { EditorState } from "@codemirror/state";
import { findCountLabel, findMatches, isFindShortcut, matchFrom, MAX_FIND_MATCHES } from "../client/src/lib/documentFind";
import { currentFindMatch, liveFindField, setFindQuery, stepFind } from "../client/src/lib/liveDocumentFind";

const key = (key: string, mods: Partial<Record<"metaKey" | "ctrlKey" | "altKey" | "shiftKey" | "isComposing", boolean>> = {}) =>
  ({ key, metaKey: false, ctrlKey: false, altKey: false, shiftKey: false, isComposing: false, ...mods });

describe("find in document", () => {
  test("matches ignore case, treat the query as plain text and keep true offsets", () => {
    expect(findMatches("Cat cat CAT", "cat")).toEqual([{ from: 0, to: 3 }, { from: 4, to: 7 }, { from: 8, to: 11 }]);
    expect(findMatches("a.b axb (c)", ".")).toEqual([{ from: 1, to: 2 }]);
    expect(findMatches("x (c) y", "(c)")).toEqual([{ from: 2, to: 5 }]);
    // Lower-casing "İ" makes two characters; the match after it must still point at the right place.
    const text = "İstanbul and istanbul";
    const last = findMatches(text, "istanbul").at(-1)!;
    expect(text.slice(last.from, last.to)).toBe("istanbul");
    expect(findMatches("anything", "")).toEqual([]);
  });

  test("the count stops at the cap and says so", () => {
    expect(findMatches("a".repeat(MAX_FIND_MATCHES + 50), "a")).toHaveLength(MAX_FIND_MATCHES);
    expect(findCountLabel(0, MAX_FIND_MATCHES, "a")).toBe(`1 of ${MAX_FIND_MATCHES}+`);
    expect(findCountLabel(2, 12, "a")).toBe("3 of 12");
    expect(findCountLabel(-1, 0, "a")).toBe("No results");
    expect(findCountLabel(-1, 0, "")).toBe("");
  });

  test("find starts at the caret and wraps to the top", () => {
    const matches = [{ from: 2, to: 3 }, { from: 10, to: 11 }];
    expect(matchFrom(matches, 0)).toBe(0);
    expect(matchFrom(matches, 5)).toBe(1);
    expect(matchFrom(matches, 20)).toBe(0);
    expect(matchFrom([], 0)).toBe(-1);
  });

  test("⌘F on a Mac, Ctrl+F elsewhere; Ctrl+F on a Mac stays the caret key", () => {
    expect(isFindShortcut(key("f", { metaKey: true }), true)).toBe(true);
    expect(isFindShortcut(key("F", { metaKey: true }), true)).toBe(true);
    expect(isFindShortcut(key("f", { ctrlKey: true }), true)).toBe(false);
    expect(isFindShortcut(key("f", { ctrlKey: true }), false)).toBe(true);
    expect(isFindShortcut(key("f", { metaKey: true }), false)).toBe(false);
    expect(isFindShortcut(key("f", { metaKey: true, shiftKey: true }), true)).toBe(false);
    expect(isFindShortcut(key("f", { metaKey: true, isComposing: true }), true)).toBe(false);
    expect(isFindShortcut(key("g", { metaKey: true }), true)).toBe(false);
  });

  test("the editor's matches step, wrap and follow edits", () => {
    let state = EditorState.create({ doc: "one two one two one", extensions: [liveFindField] });
    state = state.update({ effects: setFindQuery.of({ query: "one", from: 5 }) }).state;
    expect(state.field(liveFindField).matches).toHaveLength(3);
    expect(currentFindMatch(state)).toEqual({ from: 8, to: 11 });
    state = state.update({ effects: stepFind.of(1) }).state;
    expect(currentFindMatch(state)).toEqual({ from: 16, to: 19 });
    state = state.update({ effects: stepFind.of(1) }).state;
    expect(currentFindMatch(state)).toEqual({ from: 0, to: 3 });
    state = state.update({ effects: stepFind.of(-1) }).state;
    expect(currentFindMatch(state)).toEqual({ from: 16, to: 19 });
    // Typing before the current match keeps it current and adds the new one to the count.
    state = state.update({ changes: { from: 0, insert: "one " } }).state;
    expect(state.field(liveFindField).matches).toHaveLength(4);
    expect(currentFindMatch(state)).toEqual({ from: 20, to: 23 });
    state = state.update({ effects: setFindQuery.of(null) }).state;
    expect(state.field(liveFindField).matches).toEqual([]);
    expect(currentFindMatch(state)).toBeNull();
  });
});
