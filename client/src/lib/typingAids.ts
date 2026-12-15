import type { Transaction } from "@codemirror/state";
import { detectVisitorPlatform, type VisitorPlatform } from "./platform";

/**
 * CodeMirror turns the phone keyboard's typing aids off by default (autocorrect="off",
 * autocapitalize="off"), and on Android it even turns the double-space "." back into a space.
 * Writing prose on a phone or tablet should feel like Notes, so there we turn them back on,
 * except while the caret is in code, where "i" → "I" and smart quotes would break it.
 */
export function phoneTypingAids(platform: VisitorPlatform = detectVisitorPlatform()) {
  return platform === "ios" || platform === "android";
}

/** Our own double-space period (see doubleSpacePeriod); it is the iPhone's habit, not a correction to offer back. */
export const PERIOD_EVENT = "input.type.period";

/**
 * The iPhone's "." shortcut: a second space right after a word turns the first into ". ", so the next
 * word starts a sentence. iOS doesn't always do this itself in a web editor, so on iOS we do it.
 * `before` is the text of the line before the caret. Returns the change to make instead of the space.
 */
export function doubleSpacePeriod(before: string, text: string): { back: number; insert: string } | null {
  if (text !== " ") return null;
  // A word (or a number), maybe closed by a quote or bracket, then the one space typed just before.
  if (!/[\p{L}\p{N}][)\]"'”’»]?[ \u00a0]$/u.test(before)) return null;
  // Two spaces in a row before it means the writer is spacing on purpose.
  if (/[ \u00a0]{2}$/u.test(before)) return null;
  return { back: 1, insert: ". " };
}

export function typingAidAttributes(on: boolean, inCode: boolean): Record<string, string> {
  if (!on) return {};
  return inCode
    ? { autocorrect: "off", autocapitalize: "off", writingsuggestions: "false" }
    : { autocorrect: "on", autocapitalize: "sentences", writingsuggestions: "true" };
}

/** A word (or spaces) the keyboard replaced on its own, such as "i" → "I", "teh" → "the" or "  " → ". ". */
export interface AutoChange {
  /** Where the replacement now sits in the new document. */
  from: number;
  to: number;
  original: string;
  replacement: string;
}

const MAX_WORD = 40;
/** The undo chip's own edit, which is typing but never a correction to offer back. */
export const REVERT_EVENT = "input.revert";

/**
 * Spots a keyboard's own correction in a typed transaction: one change that rewrites text already
 * before the caret (not a selection the writer made) into something that isn't just that text with
 * letters added or taken off, which is how ordinary typing and an Android keyboard's composing word look.
 */
export function detectAutoChange(tr: Transaction): AutoChange | null {
  if (!tr.docChanged || !tr.isUserEvent("input") || tr.isUserEvent("input.paste") || tr.isUserEvent("input.drop") || tr.isUserEvent("input.complete") || tr.isUserEvent(REVERT_EVENT) || tr.isUserEvent(PERIOD_EVENT)) return null;
  const before = tr.startState.selection.main;
  let found: AutoChange | null = null;
  let count = 0;
  tr.changes.iterChanges((fromA, toA, fromB, toB, inserted) => {
    count += 1;
    if (count > 1) return;
    const original = tr.startState.sliceDoc(fromA, toA);
    const replacement = inserted.toString();
    // The double-space period can arrive as just a "." slipped in before the space already typed.
    if (!original && replacement === "." && fromA === before.head - 1 && tr.startState.sliceDoc(fromA, fromA + 1) === " ") {
      found = { from: fromB, to: toB + 1, original: " ", replacement: ". " };
      return;
    }
    if (!original || !replacement || original.length > MAX_WORD || replacement.length > MAX_WORD + 2) return;
    if (/\n/.test(original) || /\n/.test(replacement)) return;
    // The writer's own selection being typed over is ordinary typing.
    if (!before.empty && before.from === fromA && before.to === toA) return;
    // The keyboard only corrects what sits just behind the caret.
    if (toA > before.head || toA < before.head - 2) return;
    if (replacement.startsWith(original) || original.startsWith(replacement)) return;
    found = { from: fromB, to: toB, original, replacement };
  });
  return count === 1 ? found : null;
}

/** The words on the undo chip: what tapping it brings back. */
export function autoChangeLabel(change: Pick<AutoChange, "original" | "replacement">) {
  const original = change.original.trim();
  if (original) return `“${original}”`;
  if (change.replacement.includes(".")) return "No period";
  return "Undo change";
}

/** What the chip puts back: the typed word, keeping the space you typed that set the correction off ("I " → "i "). */
export function revertedText(change: Pick<AutoChange, "original" | "replacement">) {
  if (/\s$/.test(change.original)) return change.original;
  return change.original + (/\s+$/.exec(change.replacement)?.[0] ?? "");
}
