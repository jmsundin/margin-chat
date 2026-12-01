import assert from "node:assert/strict";
import { Window } from "happy-dom";
import type { DocumentBlock } from "../../client/src/lib/editableDocument";

const browser = new Window({ url: "http://live-document.test" });
for (const name of ["window", "Window", "document", "navigator", "localStorage", "HTMLElement", "Element", "Node", "Text", "Document", "DocumentFragment", "MutationObserver", "ResizeObserver", "Event", "MouseEvent", "KeyboardEvent", "Range", "DOMRect", "DOMParser", "ShadowRoot", "getComputedStyle", "HTMLInputElement", "HTMLTextAreaElement"]) {
  const value = name === "window" ? browser : name === "Window" ? Window : (browser as any)[name];
  if (value !== undefined) Object.defineProperty(globalThis, name, { configurable: true, value: name === "getComputedStyle" ? value.bind(browser) : value });
}
// Layout measurement has no screen here; these checks cover the editor's transactions and saved blocks.
browser.requestAnimationFrame = () => 1;
browser.cancelAnimationFrame = () => undefined;
Object.defineProperty(globalThis, "requestAnimationFrame", { configurable: true, value: browser.requestAnimationFrame });
Object.defineProperty(globalThis, "cancelAnimationFrame", { configurable: true, value: browser.cancelAnimationFrame });
(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
const { act, createElement, useState } = await import("react");
const { createRoot } = await import("react-dom/client");
const { EditorView } = await import("@codemirror/view");
const { EditorSelection } = await import("@codemirror/state");
const { default: LiveDocumentEditor } = await import("../../client/src/components/LiveDocumentEditor");
const { markStreamingEdit, mergeStreamingEdit } = await import("../../client/src/lib/streamingEdits");

// AI text streaming into the page: the person can edit what has arrived while the rest keeps appending.
const now = "2026-12-01T00:00:00.000Z";
const block = (id: string, content: string, extra: Partial<DocumentBlock> = {}): DocumentBlock => ({ id, kind: "markdown", content, createdAt: now, updatedAt: now, authorship: "user", ...extra });
let stored: DocumentBlock[] = [
  block("intro", "My notes."),
  block("answer", "First paragraph.\n\nSecond", { authorship: "ai", generationId: "gen" }),
];
const edits: DocumentBlock[][] = [];
let setBlocks!: (blocks: DocumentBlock[]) => void;
function Host() {
  const [blocks, update] = useState(stored);
  setBlocks = (next) => { stored = next; update(next); };
  return createElement(LiveDocumentEditor, {
    conversationId: "doc", blocks, readOnlyBlockIds: ["answer"], streamingBlockIds: ["answer"],
    // What DocumentPanel does: an edit to the streaming block is marked with the text the editor showed.
    onChangeBlocks(next: DocumentBlock[]) {
      const marked = next.map((item) => {
        const before = stored.find((old) => old.id === item.id);
        if (item.id === "answer" && before && before.content !== item.content) markStreamingEdit(item, before.content);
        return item;
      });
      edits.push(marked);
    },
  });
}
/** What WorkspaceApp does with a saved edit: the stream's latest text plus the person's change. */
function save(next: DocumentBlock[]) {
  setBlocks(next.map((item) => {
    const before = stored.find((old) => old.id === item.id);
    if (item.id !== "answer" || !before) return item;
    const content = mergeStreamingEdit(item, before);
    return content === before.content ? before : { ...item, content };
  }));
}
const append = (delta: string) => setBlocks(stored.map((item) => item.id === "answer" ? { ...item, content: item.content + delta } : item));

const container = document.createElement("div");
document.body.appendChild(container);
const root = createRoot(container);
await act(async () => { root.render(createElement(Host)); });
await act(async () => { await new Promise((resolve) => setTimeout(resolve, 10)); });
const view = EditorView.findFromDOM(container.querySelector(".cm-content") as HTMLElement)!;
const text = () => view.state.doc.toString();
assert.ok(container.querySelector(".is-streaming"), "text still arriving is marked");

// The caret sits in the first paragraph; new words arriving at the end leave it where it is.
const caretAt = text().indexOf("paragraph");
await act(async () => { view.dispatch({ selection: EditorSelection.cursor(caretAt) }); });
await act(async () => { append(" paragraph"); });
assert.equal(view.state.selection.main.head, caretAt, "streaming doesn't move the caret");
assert.ok(text().includes("Second paragraph"));

// Typing into the arrived text is allowed, and the block stays one block while it streams.
await act(async () => { view.dispatch({ changes: { from: caretAt, insert: "short " }, selection: EditorSelection.cursor(caretAt + 6), userEvent: "input.type" }); });
const edited = edits.at(-1);
assert.ok(edited, "an edit to streaming text is saved");
assert.deepEqual(edited.map((item) => item.id), ["intro", "answer"], "the streaming answer isn't split into lines while it is written");
assert.equal(edited[1].content, "First short paragraph.\n\nSecond paragraph");
// More words reach the saved document before the edit does (the page hasn't drawn them yet): both survive.
stored = stored.map((item) => item.id === "answer" ? { ...item, content: item.content + " with more" } : item);
await act(async () => { save(edited); });
assert.equal(stored.find((item) => item.id === "answer")!.content, "First short paragraph.\n\nSecond paragraph with more", "the edit and the words written meanwhile are both kept");
await act(async () => { append(" words."); });
assert.ok(text().includes("First short paragraph.\n\nSecond paragraph with more words."), "the stream keeps appending after the edit");
assert.equal(view.state.selection.main.head, caretAt + 6, "the caret stays after the typed word");

// Joining the answer onto the line above (Backspace at its start) is held off while it streams.
const start = text().indexOf("First");
await act(async () => { view.dispatch({ changes: { from: start - 2, to: start }, userEvent: "delete" }); });
assert.ok(text().includes("My notes.\n\nFirst"), "the answer isn't joined to its neighbour mid-stream");

// An older copy of the block that the editor didn't edit never rolls the stream back.
assert.equal(mergeStreamingEdit({ content: "First" }, { content: "First and more" }), "First and more");

await act(async () => { root.unmount(); });
console.log("streaming edits ok");
process.exit(0);
