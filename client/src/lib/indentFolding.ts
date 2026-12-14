import { Prec, type EditorState, type Extension, type Line, type Range } from "@codemirror/state";
import { Decoration, EditorView, ViewPlugin, WidgetType, keymap, type DecorationSet, type ViewUpdate } from "@codemirror/view";
import { codeFolding, foldEffect, foldedRanges, unfoldEffect } from "@codemirror/language";

/**
 * Folding indented paragraphs, as in an outliner: a line followed by more deeply indented lines gets an
 * arrow in front of it that folds those lines away under it (and unfolds them again), at any depth.
 */

const TAB_WIDTH = 4;

/** How far a line is indented, counting a tab as four spaces; null for a blank line. */
export function indentOf(text: string): number | null {
  let width = 0;
  for (const char of text) {
    if (char === " ") width += 1;
    else if (char === "\t") width += TAB_WIDTH;
    else return width;
  }
  return null;
}

/** The lines indented under this one (blank lines between them included), as the range a fold hides. */
export function indentFoldRange(state: EditorState, line: Line): { from: number; to: number } | null {
  const own = indentOf(line.text);
  if (own === null) return null;
  let end: Line | null = null;
  for (let number = line.number + 1; number <= state.doc.lines; number += 1) {
    const next = state.doc.line(number);
    const indent = indentOf(next.text);
    if (indent === null) continue;
    if (indent <= own) break;
    end = next;
  }
  return end ? { from: line.to, to: end.to } : null;
}

function foldedAt(state: EditorState, range: { from: number; to: number }) {
  let found = false;
  foldedRanges(state).between(range.from, range.from, (from, to) => { if (from === range.from && to === range.to) found = true; });
  return found;
}

function toggleFold(view: EditorView, line: Line) {
  const range = indentFoldRange(view.state, line);
  if (!range) return false;
  view.dispatch({ effects: foldedAt(view.state, range) ? unfoldEffect.of(range) : foldEffect.of(range) });
  return true;
}

class FoldToggle extends WidgetType {
  constructor(readonly folded: boolean, readonly lineFrom: number) { super(); }
  eq(other: FoldToggle) { return other.folded === this.folded && other.lineFrom === this.lineFrom; }
  toDOM(view: EditorView) {
    const button = document.createElement("button");
    button.type = "button";
    button.className = `cm-indent-fold${this.folded ? " is-folded" : ""}`;
    button.setAttribute("aria-label", this.folded ? "Unfold the indented lines under this one" : "Fold the indented lines under this one");
    button.setAttribute("aria-expanded", String(!this.folded));
    button.title = this.folded ? "Unfold" : "Fold";
    button.innerHTML = '<svg aria-hidden="true" width="10" height="10" viewBox="0 0 10 10"><path d="M3 2l4 3-4 3" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"/></svg>';
    // Keep the caret where it is: the arrow is not text.
    button.addEventListener("mousedown", (event) => event.preventDefault());
    button.addEventListener("click", (event) => {
      event.preventDefault();
      toggleFold(view, view.state.doc.lineAt(this.lineFrom));
    });
    return button;
  }
  ignoreEvent() { return true; }
}

function toggles(view: EditorView): DecorationSet {
  const ranges: Range<Decoration>[] = [];
  for (const { from, to } of view.visibleRanges) {
    for (let pos = from; pos <= to;) {
      const line = view.state.doc.lineAt(pos);
      const range = indentFoldRange(view.state, line);
      // Just before the line's first letter, so the arrow sits beside its text at any depth.
      if (range) ranges.push(Decoration.widget({ widget: new FoldToggle(foldedAt(view.state, range), line.from), side: -1 })
        .range(line.from + (line.text.length - line.text.trimStart().length)));
      pos = line.to + 1;
    }
  }
  return Decoration.set(ranges, true);
}

const togglePlugin = ViewPlugin.fromClass(class {
  decorations: DecorationSet;
  constructor(view: EditorView) { this.decorations = toggles(view); }
  update(update: ViewUpdate) {
    if (update.docChanged || update.viewportChanged || foldedRanges(update.startState) !== foldedRanges(update.state)) this.decorations = toggles(update.view);
  }
}, { decorations: (plugin) => plugin.decorations });

/** Folds or unfolds the indented lines under the caret's line. */
export function toggleIndentFoldAtCaret(view: EditorView) {
  return toggleFold(view, view.state.doc.lineAt(view.state.selection.main.head));
}

export function indentFolding(): Extension {
  return [
    // Above the editor's own hidden blank lines, so the "…" of a fold shows where those would hide it.
    Prec.highest(codeFolding({
      placeholderDOM: (view, onclick) => {
        const button = document.createElement("button");
        button.type = "button";
        button.className = "cm-indent-fold-placeholder";
        button.textContent = "…";
        button.setAttribute("aria-label", "Unfold the folded lines");
        button.title = "Unfold";
        button.addEventListener("mousedown", (event) => event.preventDefault());
        button.addEventListener("click", onclick);
        return button;
      },
    })),
    togglePlugin,
    keymap.of([{ key: "Mod-Shift-.", run: toggleIndentFoldAtCaret }]),
  ];
}
