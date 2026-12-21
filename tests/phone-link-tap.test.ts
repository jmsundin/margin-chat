import { describe, expect, test } from "bun:test";
import { EditorSelection, EditorState } from "@codemirror/state";
import { textLinkIsBeingEdited } from "../client/src/lib/livePreviewMarkdown";

const text = "First line\nSee [Example](https://example.com) and [[Shared note]].\nLast line";
const linkAt = text.indexOf("Example");
const caretOn = (position: number) => EditorState.create({ doc: text, selection: EditorSelection.cursor(position) });

describe("one tap opens a link on a phone, unless its line is being written", () => {
  test("a link on another line than the caret opens", () => {
    expect(textLinkIsBeingEdited(caretOn(3), true, linkAt, "live")).toBe(false);
    expect(textLinkIsBeingEdited(caretOn(text.length), true, linkAt, "live")).toBe(false);
  });

  test("with the keyboard down (editor not focused) every link opens, whatever line the caret was left on", () => {
    expect(textLinkIsBeingEdited(caretOn(linkAt + 2), false, linkAt, "live")).toBe(false);
  });

  test("on the line being written the Markdown shows, so a tap places the caret instead", () => {
    expect(textLinkIsBeingEdited(caretOn(linkAt + 2), true, linkAt, "live")).toBe(true);
    expect(textLinkIsBeingEdited(caretOn(text.indexOf("Last") - 1), true, linkAt, "live")).toBe(true);
  });

  test("a selection reaching the link's line counts as writing it", () => {
    const state = EditorState.create({ doc: text, selection: EditorSelection.range(2, linkAt - 2) });
    expect(textLinkIsBeingEdited(state, true, linkAt, "live")).toBe(true);
  });

  test("Reading mode always opens; Source mode is all Markdown, so it never does", () => {
    expect(textLinkIsBeingEdited(caretOn(linkAt), true, linkAt, "reading")).toBe(false);
    expect(textLinkIsBeingEdited(caretOn(0), true, linkAt, "source")).toBe(true);
  });
});
