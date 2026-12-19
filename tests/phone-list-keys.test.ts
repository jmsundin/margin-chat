import { describe, expect, test } from "bun:test";
import { getMarkdownBackspaceEdit, getMarkdownEnterEdit, lineKindChanges, listIndentChanges, mapThroughChanges, type TextChange } from "../client/src/lib/markdownEditing";

function apply(value: string, changes: TextChange[] | null) {
  let out = value;
  for (const change of [...(changes ?? [])].reverse()) out = out.slice(0, change.from) + change.insert + out.slice(change.to);
  return out;
}
const kind = (value: string, from: number, to: number, type: Parameters<typeof lineKindChanges>[3]) => apply(value, lineKindChanges(value, from, to, type));
const indent = (value: string, at: number, direction: "in" | "out", to = at) => apply(value, listIndentChanges(value, at, to, direction));

describe("writing bar list keys act on the whole line", () => {
  test("turn a line into a list wherever the caret is, and back", () => {
    expect(kind("Buy milk", 4, 4, "bullet")).toBe("- Buy milk");
    expect(kind("- Buy milk", 4, 4, "bullet")).toBe("Buy milk");
    expect(kind("- Buy milk", 4, 4, "task")).toBe("- [ ] Buy milk");
    expect(kind("- [x] Buy milk", 4, 4, "number")).toBe("1. Buy milk");
    expect(kind("1. Buy milk", 4, 4, "task")).toBe("- [ ] Buy milk");
    expect(kind("", 0, 0, "bullet")).toBe("- ");
    expect(kind("  - nested", 4, 4, "number")).toBe("  1. nested");
  });

  test("numbers follow on from the item above and the items below follow", () => {
    expect(kind("1. one\ntwo", 9, 9, "number")).toBe("1. one\n2. two");
    expect(kind("1. one\n2. two\n3. three", 9, 9, "number")).toBe("1. one\ntwo\n1. three");
  });

  test("a selection turns every line with text into a list, skipping blank lines", () => {
    expect(kind("a\n\nb\nc", 0, 7, "number")).toBe("1. a\n\n2. b\n3. c");
    expect(kind("- a\n- b", 0, 7, "bullet")).toBe("a\nb");
    expect(kind("- a\nb", 0, 5, "bullet")).toBe("- a\n- b");
  });

  test("quote and heading keys", () => {
    expect(kind("Thought", 3, 3, "quote")).toBe("> Thought");
    expect(kind("> Thought", 3, 3, "quote")).toBe("Thought");
    expect(kind("Title", 2, 2, "heading")).toBe("# Title");
    expect(kind("## Title", 2, 2, "heading")).toBe("### Title");
    expect(kind("### Title", 2, 2, "heading")).toBe("Title");
    expect(kind("- item", 2, 2, "heading")).toBe("# item");
  });

  test("the caret keeps its place in the text", () => {
    const changes = lineKindChanges("Buy milk", 4, 4, "bullet");
    expect(mapThroughChanges(4, changes)).toBe(6);
  });
});

describe("indenting list items nests them under the item above", () => {
  test("numbered items go as deep as the text above starts", () => {
    expect(indent("1. one\n2. two", 10, "in")).toBe("1. one\n   1. two");
    expect(indent("- one\n- two", 8, "in")).toBe("- one\n  - two");
    expect(indent("1. one\n2. two\n3. three", 10, "in")).toBe("1. one\n   1. two\n2. three");
    expect(indent("1. one\n   1. two", 12, "out")).toBe("1. one\n2. two");
  });
  test("lines that aren't list items are left to the editor", () => {
    expect(listIndentChanges("plain", 2, 2, "in")).toBeNull();
  });
});

describe("Enter and Backspace in lists", () => {
  test("Enter on an empty nested item steps it out a level", () => {
    const value = "1. one\n   - ";
    expect(apply(value, [getMarkdownEnterEdit(value, value.length)!])).toBe("1. one\n2. ");
    expect(apply("- a\n- ", [getMarkdownEnterEdit("- a\n- ", 6)!])).toBe("- a\n");
  });
  test("Backspace at the start of an item's text", () => {
    expect(apply("- milk", [getMarkdownBackspaceEdit("- milk", 2)!])).toBe("milk");
    expect(apply("- a\n  - milk", [getMarkdownBackspaceEdit("- a\n  - milk", 8)!])).toBe("- a\n- milk");
    expect(getMarkdownBackspaceEdit("- milk", 4)).toBeNull();
  });
});
