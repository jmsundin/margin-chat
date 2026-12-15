import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";

// Clicking into a margin note (or a note inside one) must not move it: these rules keep its words where they are.
const css = readFileSync(new URL("../client/src/components/DocumentMargin.css", import.meta.url), "utf8");
const edges = readFileSync(new URL("../client/src/workspace-improvements.css", import.meta.url), "utf8");
const editor = readFileSync(new URL("../client/src/components/LiveDocumentEditor.tsx", import.meta.url), "utf8");

describe("clicking into a margin note", () => {
  test("becoming the active note adds no gap above any note (the click would land 8px too high)", () => {
    expect(css).toContain(".margin-document-frame > .chat-panel.document-panel.is-compact-document.is-active { margin-block: 0; }");
  });
  test("the hidden 'Write here' line is decided by its own editor, not a parent note's", () => {
    const rules = css.split("\n").filter((line) => line.includes("cm-lp-placeholder { display: none; }"));
    expect(rules.length).toBeGreaterThan(0);
    for (const rule of rules) expect(rule).toContain(".cm-editor:not(.cm-focused) > .cm-scroller > .cm-content > .cm-line");
  });
  test("the empty last line takes no room until the caret is on it, but stays in the editor", () => {
    expect(editor).toContain("is-resting-end");
    const rule = css.split("\n").find((line) => line.includes(".cm-line.is-resting-end"));
    expect(rule).toContain("height: 0");
    expect(rule).not.toContain("display: none");
  });
  test("the document's right resize edge moves out past notes that hang over it", () => {
    expect(edges).toContain("var(--margin-note-overhang, 0px)");
  });
});
