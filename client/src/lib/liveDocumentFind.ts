import { RangeSetBuilder, StateEffect, StateField, type EditorState } from "@codemirror/state";
import { Decoration, EditorView, type DecorationSet } from "@codemirror/view";
import { findMatches, matchFrom, type FindMatch } from "./documentFind";

/** Find in document for the Live Preview editor: the query, where it matches, and which match is current. */
export interface LiveFindState { query: string; matches: FindMatch[]; current: number }

const EMPTY: LiveFindState = { query: "", matches: [], current: -1 };

/** A new query, searched from `from` (the caret when find opened), or null to close find. */
export const setFindQuery = StateEffect.define<{ query: string; from: number } | null>();
/** Steps to the next (1) or previous (-1) match, wrapping around. */
export const stepFind = StateEffect.define<1 | -1>();

export const liveFindField = StateField.define<LiveFindState>({
  create: () => EMPTY,
  update(value, tr) {
    let next = value;
    for (const effect of tr.effects) {
      if (effect.is(setFindQuery)) {
        if (!effect.value?.query) { next = EMPTY; continue; }
        const matches = findMatches(tr.newDoc.toString(), effect.value.query);
        next = { query: effect.value.query, matches, current: matchFrom(matches, effect.value.from) };
      } else if (effect.is(stepFind) && next.matches.length) {
        next = { ...next, current: (next.current + effect.value + next.matches.length) % next.matches.length };
      }
    }
    // Typing while find is open keeps the matches true, and the current one where it was.
    if (tr.docChanged && next === value && value.query) {
      const was = value.matches[value.current];
      const matches = findMatches(tr.newDoc.toString(), value.query);
      next = { query: value.query, matches, current: matchFrom(matches, was ? tr.changes.mapPos(was.from, -1) : 0) };
    }
    return next;
  },
  provide: (field) => EditorView.decorations.from(field, (find): DecorationSet => {
    if (!find.matches.length) return Decoration.none;
    const builder = new RangeSetBuilder<Decoration>();
    find.matches.forEach((match, index) => builder.add(match.from, match.to, index === find.current ? currentMark : matchMark));
    return builder.finish();
  }),
});

const matchMark = Decoration.mark({ class: "cm-find-match" });
const currentMark = Decoration.mark({ class: "cm-find-match is-current", attributes: { "data-find-current": "true" } });

export function currentFindMatch(state: EditorState) {
  const find = state.field(liveFindField, false);
  return find ? find.matches[find.current] ?? null : null;
}
