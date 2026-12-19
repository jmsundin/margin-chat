import { formatDocumentDateTime } from "./documentDateTime";
import { lineKindChanges, listIndentChanges, mapThroughChanges, type LineKind, type TextChange } from "./markdownEditing";

/**
 * Actions the phone keyboard bar sends to whichever editor holds the caret. Ask AI, the caret's
 * ⋯ menu and voice typing are offered only when the field lists them in EDITOR_ACTIONS_ATTRIBUTE.
 */
export type EditorCommand = "wiki-link" | "date-time" | "indent" | "outdent" | CaretMove | InsertCommand | LineCommand | EditorAction;
/** A line key on the writing bar: turns the caret's line (each line of a selection) into a list, quote or heading, or back. */
export type LineCommand = `line:${LineKind}`;
export function lineCommand(kind: LineKind): LineCommand { return `line:${kind}`; }
/** The kind of line a line command makes, or null for any other command. */
export function lineCommandKind(command: EditorCommand): LineKind | null {
  return command.startsWith("line:") ? command.slice("line:".length) as LineKind : null;
}
/** One step of the writing bar's cursor pad. */
export type CaretMove = "caret-left" | "caret-right" | "caret-up" | "caret-down";
/** A Markdown key on the writing bar: types its text (and wraps a selection in the paired marks). */
export type InsertCommand = `insert:${string}`;

export function insertCommand(text: string): InsertCommand { return `insert:${text}`; }
/** The text an insert command types, or null for any other command. */
export function insertedText(command: EditorCommand): string | null {
  return command.startsWith("insert:") ? command.slice("insert:".length) : null;
}
export function isCaretMove(command: EditorCommand): command is CaretMove {
  return command === "caret-left" || command === "caret-right" || command === "caret-up" || command === "caret-down";
}
/** Marks that wrap a selection rather than replace it, as **bold**, _italic_, `code`, ~~strike~~ and ==highlight==. */
export const WRAPPING_MARKS = new Set(["*", "**", "_", "`", "~~", "=="]);
export type EditorAction = "ask-ai" | "caret-menu" | "dictate";

/** Space-separated EditorActions a field answers, e.g. `data-editor-actions="ask-ai dictate"`. */
export const EDITOR_ACTIONS_ATTRIBUTE = "data-editor-actions";

export function editorActionsOf(field: HTMLElement | null): EditorAction[] {
  const value = field?.closest(`[${EDITOR_ACTIONS_ATTRIBUTE}]`)?.getAttribute(EDITOR_ACTIONS_ATTRIBUTE) ?? "";
  return value.split(/\s+/u).filter((action): action is EditorAction => action === "ask-ai" || action === "caret-menu" || action === "dictate");
}

const EDITOR_COMMAND_EVENT = "margin-editor-command";

/** Lets an editor answer the keyboard bar. Return true when the command was handled. */
export function listenForEditorCommands(element: HTMLElement, run: (command: EditorCommand) => boolean) {
  const listener = (event: Event) => {
    const command = (event as CustomEvent<EditorCommand>).detail;
    if (!event.defaultPrevented && run(command)) event.preventDefault();
  };
  element.addEventListener(EDITOR_COMMAND_EVENT, listener);
  return () => element.removeEventListener(EDITOR_COMMAND_EVENT, listener);
}

/** Sends a command to the focused field. Plain text fields fall back to inserting text themselves. */
export function runEditorCommand(field: HTMLElement, command: EditorCommand) {
  const event = new CustomEvent<EditorCommand>(EDITOR_COMMAND_EVENT, { detail: command, cancelable: true });
  if (!field.dispatchEvent(event)) return true;
  if (!(field instanceof HTMLTextAreaElement || field instanceof HTMLInputElement) || field.readOnly || field.disabled) return false;
  if (command === "ask-ai" || command === "caret-menu" || command === "dictate") return false;
  const text = insertedText(command);
  if (text != null) {
    const start = field.selectionStart ?? 0, end = field.selectionEnd ?? start;
    if (start !== end && WRAPPING_MARKS.has(text)) {
      const selected = field.value.slice(start, end);
      insertIntoField(field, text + selected + text);
      field.setSelectionRange(start + text.length, end + text.length);
      return true;
    }
    return insertIntoField(field, text);
  }
  if (isCaretMove(command)) {
    if (command === "caret-up" || command === "caret-down") return false;
    const at = Math.max(0, Math.min(field.value.length, (field.selectionStart ?? 0) + (command === "caret-left" ? -1 : 1)));
    field.setSelectionRange(at, at);
    return true;
  }
  const kind = lineCommandKind(command);
  if (kind) {
    if (!(field instanceof HTMLTextAreaElement)) return false;
    return replaceInField(field, lineKindChanges(field.value, field.selectionStart ?? 0, field.selectionEnd ?? 0, kind));
  }
  if (command === "wiki-link") return insertIntoField(field, "[[");
  if (command === "date-time") return insertIntoField(field, formatDocumentDateTime());
  if (!(field instanceof HTMLTextAreaElement)) return false;
  // Indent or outdent the caret's line by two spaces, like a code editor's Tab.
  const start = field.selectionStart ?? 0, end = field.selectionEnd ?? start;
  const lineStart = field.value.lastIndexOf("\n", start - 1) + 1;
  // List items nest under the item above.
  const list = listIndentChanges(field.value, start, end, command === "indent" ? "in" : "out");
  if (list) return replaceInField(field, list);
  if (command === "indent") {
    field.setSelectionRange(lineStart, lineStart);
    insertIntoField(field, "  ");
    field.setSelectionRange(start + 2, end + 2);
    return true;
  }
  const remove = field.value.startsWith("  ", lineStart) ? 2 : field.value[lineStart] === " " || field.value[lineStart] === "\t" ? 1 : 0;
  if (!remove) return true;
  field.setSelectionRange(lineStart, lineStart + remove);
  insertIntoField(field, "");
  field.setSelectionRange(Math.max(lineStart, start - remove), Math.max(lineStart, end - remove));
  return true;
}

/** execCommand keeps the field's undo history and fires the input event React listens for. */
function insertIntoField(field: HTMLTextAreaElement | HTMLInputElement, text: string) {
  if (text ? document.execCommand("insertText", false, text) : document.execCommand("delete")) return true;
  field.setRangeText(text, field.selectionStart ?? 0, field.selectionEnd ?? 0, "end");
  field.dispatchEvent(new Event("input", { bubbles: true }));
  return true;
}

/** Makes the changes as one edit (one undo step), keeping the selection on the same text. */
function replaceInField(field: HTMLTextAreaElement, changes: TextChange[]) {
  if (!changes.length) return true;
  const start = field.selectionStart ?? 0, end = field.selectionEnd ?? start;
  const from = changes[0].from, to = changes[changes.length - 1].to;
  let text = "", at = from;
  for (const change of changes) { text += field.value.slice(at, change.from) + change.insert; at = change.to; }
  field.setSelectionRange(from, to);
  insertIntoField(field, text);
  field.setSelectionRange(mapThroughChanges(start, changes, true), mapThroughChanges(end, changes, true));
  return true;
}
