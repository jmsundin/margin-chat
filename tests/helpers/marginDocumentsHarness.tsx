import assert from "node:assert/strict";
import { mock } from "bun:test";
import { Window } from "happy-dom";
import type { AppState } from "../../client/src/types";
import { billingUser } from "./billingFixture";
import { blockEditor, documentEditor } from "./blockEditor";

const browser = new Window({ url: "http://margin-documents.test" });
// These checks cover the classic rich-text document editor.
browser.localStorage.setItem("margin-chat:test-classic-editor", "1");
// These cover the full toolbars; the quiet page (on by default) hides some of them until hovered.
browser.localStorage.setItem("margin-chat:quiet-page", "false");
// The wide margin with every note open: this harness reads notes in place rather than as bubbles.
browser.localStorage.setItem("margin-chat:notebook", JSON.stringify({ marginMode: "full" }));
// The sidebar starts closed each time the app opens; this test reads document titles in it.
browser.sessionStorage.setItem("margin-chat:left-sidebar-open", "true");
browser.happyDOM.setWindowSize({ width: 1600, height: 1000 });
const workspaceStyles = browser.document.createElement("style");
workspaceStyles.textContent = await Bun.file(new URL("../../client/src/document-workspace.css", import.meta.url)).text();
browser.document.head.append(workspaceStyles);
for (const name of ["window", "document", "navigator", "localStorage", "sessionStorage", "HTMLElement", "HTMLDivElement", "HTMLInputElement", "HTMLTextAreaElement", "Element", "Node", "Text", "Document", "DocumentFragment", "MutationObserver", "ResizeObserver", "Event", "MouseEvent", "PointerEvent", "KeyboardEvent", "WheelEvent", "Range", "DOMRect", "DOMParser", "getComputedStyle", "ShadowRoot"]) {
  const value = name === "window" ? browser : (browser as any)[name];
  if (value !== undefined) Object.defineProperty(globalThis, name, { configurable: true, value: name === "getComputedStyle" ? value.bind(browser) : value });
}
Object.defineProperties(browser.HTMLElement.prototype, {
  clientWidth: { configurable: true, get() { return this.classList.contains("conversation-canvas") ? 1200 : 500; } },
  clientHeight: { configurable: true, get: () => 800 },
});
const centered: string[] = [];
browser.HTMLElement.prototype.scrollIntoView = function () {
  const id = this.closest("[data-document-id]")?.getAttribute("data-document-id");
  if (id) centered.push(id);
};
let frameId = 0;
const frames = new Map<number, FrameRequestCallback>();
browser.requestAnimationFrame = (callback) => { frames.set(++frameId, callback); return frameId; };
browser.cancelAnimationFrame = (id) => { frames.delete(id); };
Object.defineProperty(globalThis, "requestAnimationFrame", { configurable: true, value: browser.requestAnimationFrame });
Object.defineProperty(globalThis, "cancelAnimationFrame", { configurable: true, value: browser.cancelAnimationFrame });
(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;

const { createEmptyState, createMainConversation, createSideConversation } = await import("../../client/src/initialState");
const { getStateStorageKey } = await import("../../client/src/lib/appState");
const { getEditableDocument } = await import("../../client/src/lib/editableDocument");
const { buildConversationGraphScene } = await import("../../client/src/lib/conversationGraph");
const { getDocumentWorkspace } = await import("../../client/src/lib/documentWorkspace");
const initial = createEmptyState();
const mainId = initial.rootId;
initial.conversations[mainId].title = "Main research";
initial.conversations[mainId].document = getEditableDocument(initial.conversations[mainId]);
initial.conversations[mainId].document!.blocks[0].content = "Original main document text.";
initial.conversations[mainId].notes = [{ id: "main-margin-note", kind: "comment", content: "Keep this beside the main document.",
  sourceMessageId: null, sourceBlockId: initial.conversations[mainId].document!.blocks[0].id,
  quote: "Original", startOffset: 0, endOffset: 8, createdAt: initial.conversations[mainId].createdAt, updatedAt: initial.conversations[mainId].updatedAt }];
const unrelated = createMainConversation({ id: "unrelated" });
unrelated.title = "Unrelated project";
unrelated.notes = [{ ...initial.conversations[mainId].notes[0], id: "unrelated-margin-note", content: "A different document's note.", sourceBlockId: undefined }];
initial.conversations[unrelated.id] = unrelated;
const side = createSideConversation({ id: "full-side", sourceConversation: initial.conversations[mainId] });
side.title = "Full side document";
initial.conversations[side.id] = side;
initial.conversations[mainId].childIds.push(side.id);
browser.localStorage.setItem(getStateStorageKey(billingUser.id), JSON.stringify(initial));
let latest: AppState = initial;
let publishVaultState: (state: AppState) => void;
const observedStates: AppState[] = [];
mock.module("../../client/src/lib/useMarkdownVault", () => ({
  useMarkdownVault(args: { state: AppState; setState: (state: AppState) => void }) {
    publishVaultState = args.setState;
    latest = args.state;
    observedStates.push(args.state);
    return { ready: true, storageMode: "local", matchesCloud: false, message: null, conflicts: [], saving: false,
      localDirectoryStatus: { supported: false, directoryName: null, connected: false, permission: "prompt" },
      flushLocal: async () => {}, chooseDirectory: async () => {}, clearDirectory: async () => {}, syncNow: async () => {},
      download: async () => {}, importArchive: async () => {}, importChatHistory: async () => {}, undoChatHistory: async () => {}, resolveConflict: async () => {},
    };
  },
}));
mock.module("../../client/src/lib/useJevAssistance", () => ({
  useJevPreference: () => [false, () => {}],
  useJevAssistance: () => ({ status: "off", categories: {}, groupSuggestions: {}, related: [] }),
}));
const api = await import("../../client/src/lib/api");
let streamDelta: (delta: string) => void;
let finishStream: () => void;
mock.module("../../client/src/lib/api", () => ({ ...api,
  requestChatReply: ({ onDelta }: { onDelta: (delta: string) => void }) => {
    streamDelta = onDelta;
    return new Promise<void>((resolve) => { finishStream = resolve; });
  },
}));
const { act, createElement } = await import("react");
const { createRoot } = await import("react-dom/client");
const { default: WorkspaceApp } = await import("../../client/src/WorkspaceApp");
// The block editor and Map View are lazy chunks; load them first so views render without placeholders.
await Promise.all([import("../../client/src/components/RichDocumentEditor"), import("../../client/src/components/KnowledgeGraphWorkspace")]);
const container = browser.document.createElement("div");
browser.document.body.append(container);
const root = createRoot(container as unknown as Element);
const props = {
  billingDashboard: null, billingDashboardLoading: false, billingDashboardError: null, billingOpenRequest: 0,
  onRefreshBilling() {}, onAddMoney() {}, billingNotice: null, onDismissBillingNotice() {}, onAuthExpired() {}, onBillingRequired() {},
  billingErrorMessage: null, billingSubmitting: false, onLogout() {}, onManageBilling() {}, onStartSubscription() {}, onSetTheme() {},
  onUpdateProfile: async () => billingUser, onChangePassword: async () => {}, onUpdateApiKeys: async () => billingUser.apiKeys,
  theme: "light" as const, user: billingUser,
};
const checks: string[] = [];
function element(selector: string): any { const found = container.querySelector(selector); assert(found, `Missing ${selector}`); return found; }
function panes() { return [...container.querySelectorAll(".conversation-canvas > [data-document-id]")].map((item) => item.getAttribute("data-document-id")); }
function pane(id: string) { return element(`.conversation-canvas > [data-document-id="${id}"]`); }
function breadcrumbMenu(): any { return browser.document.querySelector(".document-breadcrumb-menu"); }
/** Opens the breadcrumb level that lists `id` and returns its row, leaving the level open. */
async function breadcrumbRow(id: string): Promise<any> {
  // A level left open by the last call already lists it.
  const listed = breadcrumbMenu()?.querySelector(`[data-breadcrumb-document-id="${id}"]`);
  if (listed) return listed;
  for (const trigger of [...container.querySelectorAll(".document-breadcrumb-trigger")] as any[]) {
    await click(trigger);
    const found = breadcrumbMenu()?.querySelector(`[data-breadcrumb-document-id="${id}"]`);
    if (found) return found;
    if (breadcrumbMenu()) await click(trigger);
  }
  assert.fail(`No breadcrumb level lists ${id}`);
}
/** Go to a document the way the breadcrumb bar offers it. */
async function openFromBreadcrumbs(id: string) {
  await click((await breadcrumbRow(id)).querySelector(".document-breadcrumb-row-title"));
}
/** Clicking into a pane focuses it. */
async function focusPane(id: string) {
  await act(async () => notePane(id).dispatchEvent(new browser.PointerEvent("pointerdown", { bubbles: true, pointerType: "mouse" })));
  await settle();
}
function sidebar(title: string) { return element(`.thread-item-main[title="${title}"]`); }
function branch(title: string): any {
  const button = [...container.querySelectorAll(".branch-map-node")].find((item) => item.querySelector("strong")?.textContent === title);
  assert(button, `Missing branch ${title}`);
  return button;
}
function restoreButtons(parentId: string): any[] {
  return [...pane(parentId).querySelectorAll('nav[aria-label="Minimized side documents"] .document-side-restore')];
}
function restoreButton(parentId: string, title: string): any {
  const button = restoreButtons(parentId).find((item) => item.getAttribute("aria-label") === `Open side document: ${title}`);
  assert(button, `Missing minimized side document ${title} in parent ${parentId}`);
  assert.equal(button.title, `Open side document: ${title}`);
  return button;
}
function documentElement(id: string): any { return element(`[data-document-id="${id}"], [data-dock-document-id="${id}"]`); }
function editor(id: string): any { return documentEditor(documentElement(id)); }
/** The document's first block, with positions relative to it. */
function firstBlock(id: string): any { return blockEditor(documentElement(id), documentElement(id).querySelector("[data-document-block-id]").dataset.documentBlockId); }
async function settle() {
  for (let iteration = 0; frames.size && iteration < 30; iteration++) {
    const callbacks = [...frames.values()]; frames.clear();
    await act(async () => { callbacks.forEach((callback) => callback(0)); });
  }
  assert.equal(frames.size, 0, "Workspace animation effects settle.");
}
async function click(target: any) { assert(target, "Click target must exist"); await act(async () => target.click()); await settle(); }
async function rename(id: string, title: string) {
  await act(async () => {
    const input = pane(id).querySelector('[aria-label="Document title"]');
    input.focus();
    Object.getOwnPropertyDescriptor(browser.HTMLTextAreaElement.prototype, "value")!.set!.call(input, title);
    input.dispatchEvent(new browser.Event("input", { bubbles: true }));
  });
  await act(async () => pane(id).querySelector('[aria-label="Document title"]').blur());
  await settle();
}
async function createSide() {
  const existing = new Set(Object.keys(latest.conversations));
  await click(element('[aria-label="New side document"]'));
  const added = Object.keys(latest.conversations).filter((id) => !existing.has(id));
  assert.equal(added.length, 1);
  return added[0];
}
function notePane(id: string): any { return element(`[data-document-id="${id}"]`); }
async function documentAction(id: string, label: string) {
  await click(notePane(id).querySelector('.document-header [aria-haspopup="menu"]:not(.document-mode-trigger):not(.document-create-trigger)'));
  // New margin note and New side document show a shortcut after their name.
  const find = () => [...browser.document.querySelectorAll('[role="menuitem"]')].find((item) => item.textContent?.trim() === label
    || item.querySelector(':scope > span')?.textContent?.trim() === label);
  // Less common actions are on the menu's More page.
  if (!find()) await click(browser.document.querySelector(".document-menu-more"));
  await click(find());
}
try {
  await act(async () => root.render(createElement(WorkspaceApp, props)));
  await settle();
  const noteId = 'main-margin-note';
  assert.deepEqual(panes(), [mainId, 'full-side']);
  assert.deepEqual(latest.conversations[mainId].notes, []);
  assert(latest.conversations[mainId].childIds.includes(noteId));
  // The note sits in the document's own margin, and the frame grows by the margin's width.
  assert.equal(pane(mainId).querySelector('.document-panel-content > .document-margin').getAttribute('data-margin-notes-for'), mainId);
  assert(pane(mainId).querySelector(`.document-margin [data-margin-note-id="${noteId}"] [data-document-id="${noteId}"]`));
  assert(notePane(noteId).querySelector('.document-panel.is-compact-document .rich-document-editor'));
  assert(sidebar('Keep this beside the main document.'));
  assert.equal(notePane(noteId).querySelector('[aria-label="Document title"]'), null);
  assert.equal(notePane(noteId).querySelector('.document-margin-source'), null);
  assert.equal(notePane(noteId).querySelector('.document-children-trigger'), null);
  assert.equal(pane('full-side').querySelector('.document-children-trigger'), null);
  assert.equal(notePane(noteId).querySelector('.document-presentation-toggle'), null, "Notes have no ↗ button.");
  assert.equal(notePane(noteId).querySelector('.document-margin-actions .note-open-beside-button')?.getAttribute('aria-label'), 'Turn into side document: ' + latest.conversations[noteId].title,
    "A note in the margin shows Turn into side document next to its menu.");
  assert(notePane(noteId).querySelector('.document-margin-actions .document-menu-trigger'));
  checks.push('legacy notes become child documents in the sidebar and parent margin');

  const noteEditor = firstBlock(noteId);
  await act(async () => {
    noteEditor.commands.setContent('<h2>Edited mini document</h2><ul><li>Full editor features</li></ul>');
  });
  await settle();
  const edited = structuredClone(latest.conversations[noteId].document!.blocks);
  assert(edited.some((block) => block.content.includes('Edited mini document')));
  assert(latest.conversations[noteId].branchAnchor?.sourceBlockId);
  assert.equal(container.querySelector('.document-margin-notes-toggle'), null, "No Notes button: the breadcrumb bar lists the notes.");
  await openFromBreadcrumbs(noteId);
  assert.equal(latest.activeConversationId, noteId);
  assert(notePane(noteId), "Going to the note reopens its margin column.");
  assert.deepEqual(latest.conversations[noteId].document!.blocks, edited);
  assert.equal(container.querySelector(`[data-document-tab-id="${noteId}"]`), null, "Margin notes are not tabs.");
  assert.equal(element(`[data-document-tab-id="${mainId}"] [role="tab"]`).getAttribute("aria-selected"), "true", "A margin note's document keeps its tab selected.");
  checks.push('full rich editing persists and breadcrumb navigation opens a note in its margin');

  const resize = notePane(noteId).querySelector('[data-note-resize-edge="right"]');
  await act(async () => {
    resize.dispatchEvent(new browser.KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }));
  });
  await settle();
  // Only wider: the note still grows with its lines (no height cap).
  assert.deepEqual(latest.conversations[noteId].document!.marginNote!.size, { width: 300, height: 1000 });
  assert.equal(notePane(noteId).style.width, '300px');
  assert.equal(notePane(noteId).style.maxHeight, 'none');
  await act(async () => {
    resize.dispatchEvent(new browser.KeyboardEvent('keydown', { key: 'ArrowUp', bubbles: true, shiftKey: true }));
  });
  await settle();
  // Made shorter, it keeps that height and scrolls inside.
  assert.deepEqual(latest.conversations[noteId].document!.marginNote!.size, { width: 300, height: 920 });
  assert.equal(notePane(noteId).style.maxHeight, '920px');
  assert(notePane(noteId).classList.contains('is-capped'));
  assert.deepEqual(latest.conversations[noteId].document!.blocks, edited);
  checks.push('compact notes resize both dimensions and save their size without changing their content');

  // Turn into side document: the note becomes its own page beside the one it's on; Move to margin brings it back.
  const noteAnchor = latest.conversations[noteId].branchAnchor;
  await click(notePane(noteId).querySelector('.note-open-beside-button'));
  assert.equal(latest.conversations[noteId].document!.marginNote, undefined, "The note is a side document now.");
  assert(panes().includes(noteId), "The side document opens as a pane beside its page.");
  assert.equal(latest.activeConversationId, noteId);
  assert.equal(pane(mainId).querySelector(`.document-margin [data-margin-note-id="${noteId}"]`), null, "It leaves the margin.");
  assert.equal(latest.conversations[noteId].branchAnchor?.sourceBlockId, noteAnchor?.sourceBlockId, "It keeps its passage.");
  assert.deepEqual(latest.conversations[noteId].document!.blocks, edited);
  // ⌘↵ no longer opens notes beside: wider means it is a side document.
  await documentAction(noteId, 'Move to margin');
  assert.equal(latest.conversations[noteId].document!.marginNote!.display, 'compact');
  assert(!panes().includes(noteId));
  assert(pane(mainId).querySelector(`.document-margin [data-margin-note-id="${noteId}"] [data-document-id="${noteId}"]`), "Move to margin puts it back beside its passage.");
  assert.equal(latest.conversations[noteId].branchAnchor?.sourceBlockId, noteAnchor?.sourceBlockId);
  assert.deepEqual(latest.conversations[noteId].document!.blocks, edited);
  checks.push('turning a note into a side document and moving it back to the margin keeps its id, content and passage');

  await focusPane(mainId);
  assert.equal(latest.activeConversationId, mainId);
  await act(async () => {
    firstBlock(mainId).view.dom.focus();
    firstBlock(mainId).commands.setTextSelection({ from: 10, to: 14 });
  });
  await settle();
  const beforePassageIds = new Set(Object.keys(latest.conversations));
  await click(element('[aria-label="Add a margin note"]'));
  const passageId = Object.keys(latest.conversations).find((id) => !beforePassageIds.has(id))!;
  assert(passageId);
  assert.equal(latest.conversations[passageId].parentId, mainId);
  assert.equal(latest.conversations[passageId].branchAnchor!.quote, 'main');
  assert.equal(latest.conversations[passageId].document!.marginNote!.display, 'compact');
  assert(notePane(passageId).querySelector('.rich-document-editor'));
  await act(async () => editor(passageId).commands.insertContent('Thought about this passage'));
  await settle();
  assert(latest.conversations[passageId].document!.blocks.some((block) => block.content.includes('Thought about this passage')));
  checks.push('a selected passage creates an editable mini document with a normal passage anchor');

  // Margin notes and side documents are different things, so the selection offers both.
  await act(async () => {
    firstBlock(mainId).view.dom.focus();
    firstBlock(mainId).commands.setTextSelection({ from: 15, to: 23 });
  });
  await settle();
  assert(container.querySelector('[aria-label="Add a margin note"]'));
  assert(container.querySelector('[aria-label="Create a side document from this passage"]'), "Side doc sits next to Note.");
  checks.push('a selected passage offers Note and Side doc side by side');

  // A note across two lines joins them into one block, since a passage points into one block.
  const firstLineId = latest.conversations[mainId].document!.blocks[0].id;
  await act(async () => {
    firstBlock(mainId).commands.focus("end");
    editor(mainId).commands.splitBlock();
    editor(mainId).commands.insertContent("Second main line.");
  });
  await settle();
  const mainLines = latest.conversations[mainId].document!.blocks.filter((block) => block.content.trim());
  assert.deepEqual(mainLines.map((block) => block.content), ["Original main document text.", "Second main line."]);
  const secondLine = blockEditor(documentElement(mainId), mainLines[1].id);
  await act(async () => {
    editor(mainId).view.dom.focus();
    editor(mainId).commands.setTextSelection({ from: firstBlock(mainId).position(10), to: secondLine.position(7) });
  });
  await settle();
  const beforeJoinedIds = new Set(Object.keys(latest.conversations));
  await click(element('[aria-label="Add a margin note"]'));
  const joinedNoteId = Object.keys(latest.conversations).find((id) => !beforeJoinedIds.has(id))!;
  assert(joinedNoteId);
  const joinedBlock = latest.conversations[mainId].document!.blocks.find((block) => block.id === firstLineId)!;
  assert.equal(joinedBlock.content, "Original main document text.\n\nSecond main line.", "The two lines join into the first, with the text unchanged.");
  assert(!latest.conversations[mainId].document!.blocks.some((block) => block.id === mainLines[1].id));
  const joinedAnchor = latest.conversations[joinedNoteId].branchAnchor!;
  assert.equal(joinedAnchor.sourceBlockId, firstLineId);
  assert.equal(joinedAnchor.quote, "main document text.\n\nSecond");
  assert.equal(joinedBlock.content.slice(joinedAnchor.startOffset!, joinedAnchor.endOffset!), joinedAnchor.quote);
  assert.equal(latest.conversations[passageId].branchAnchor!.quote, 'main', "The earlier note on the first line keeps its passage.");
  assert.equal(joinedBlock.content.slice(latest.conversations[passageId].branchAnchor!.startOffset!, latest.conversations[passageId].branchAnchor!.endOffset!), 'main');
  assert.equal(documentElement(mainId).querySelectorAll(`[data-document-block-id="${firstLineId}"] p`).length, 2, "The editor shows both lines in the joined block.");
  checks.push('a note across two lines joins them into one block and anchors the whole passage');

  const previousIds = new Set(Object.keys(latest.conversations));
  await documentAction(noteId, 'New margin note');
  const nestedId = Object.keys(latest.conversations).find((id) => !previousIds.has(id))!;
  assert(nestedId);
  assert.equal(latest.conversations[nestedId].parentId, noteId);
  assert.equal(latest.conversations[nestedId].branchAnchor, null);
  // A note on a note shows inside it, indented under the line it answers, open and foldable.
  assert(notePane(nestedId).closest(`[data-margin-notes-for="${latest.conversations[noteId].parentId}"]`));
  assert(notePane(nestedId).closest(`.note-child[data-note-child-id="${nestedId}"]`), "The note on the note shows indented inside it.");
  assert(!browser.document.querySelector(".note-stack-strip"), "Notes on notes no longer stack.");
  await act(async () => editor(nestedId).commands.insertContent('Nested document content'));
  await settle();
  assert(latest.conversations[nestedId].document!.blocks.some((block) => block.content.includes('Nested document content')));
  checks.push('mini documents can create and edit their own unanchored margin documents');

  await click(notePane(nestedId).querySelector('.rich-document-grip'));
  await click(notePane(nestedId).querySelector('.rich-document-ask'));
  assert(notePane(nestedId).querySelector('[aria-label="Attach documents"]'));
  assert(notePane(nestedId).querySelector('[aria-label="Choose AI model"]'));
  await act(async () => {
    const prompt = notePane(nestedId).querySelector('[aria-label="AI prompt"]');
    Object.getOwnPropertyDescriptor(browser.HTMLTextAreaElement.prototype, "value")!.set!.call(prompt, 'Continue this note');
    prompt.dispatchEvent(new browser.Event('input', { bubbles: true }));
  });
  await act(async () => notePane(nestedId).querySelector('.document-ai-composer').dispatchEvent(new browser.Event('submit', { bubbles: true, cancelable: true })));
  assert.equal(typeof streamDelta!, 'function');
  await act(async () => { streamDelta('AI response in the mini document.'); await new Promise((resolve) => setTimeout(resolve, 50)); });
  await act(async () => { finishStream(); await new Promise((resolve) => setTimeout(resolve, 50)); });
  await settle();
  assert(latest.conversations[nestedId].document!.blocks.some((block) => block.content.includes('AI response in the mini document.')));
  assert.equal(latest.conversations[nestedId].document!.marginNote!.display, 'compact');
  checks.push('mini documents expose attachment and model controls and receive ordinary inline AI generations');


  await focusPane(mainId);
  assert.equal(latest.activeConversationId, mainId);
  await documentAction(mainId, 'Pin document');
  // The note is still there, with the note on it stacked on top of it.
  assert(element(`[data-dock-document-id="${mainId}"]`).querySelector(`[data-document-id="${nestedId}"]`));
  await click(sidebar(latest.conversations[nestedId].title));
  assert.equal(latest.activeConversationId, nestedId);
  assert(notePane(nestedId));
  checks.push('pinned parents retain notes, and nested navigation restores the ancestor columns');

  const { buildSearchResults } = await import('../../client/src/lib/conversationSearch');
  const results = buildSearchResults(latest.conversations, 'Nested document content');
  assert(results.some((result: any) => result.conversationId === nestedId || result.id === nestedId));
  const scene = buildConversationGraphScene({ conversations: latest.conversations, mode: "overview", selectedConversationId: nestedId, groups: latest.groups });
  assert(JSON.stringify(scene).includes(nestedId));
  checks.push('margin documents participate in document search and the graph');
  const savedNote = structuredClone(latest.conversations[passageId]);
  await focusPane(passageId);
  assert.equal(latest.activeConversationId, passageId);
  await click(notePane(passageId).querySelector('.document-minimize-button'));
  assert.equal(container.querySelector(`[data-document-id="${passageId}"]`), null);
  assert(getDocumentWorkspace(latest.conversations, mainId).minimizedIds.includes(passageId));
  assert.equal((await breadcrumbRow(passageId)).querySelector('.document-breadcrumb-tag')?.textContent, 'Minimized');
  await click((await breadcrumbRow(passageId)).querySelector('.document-breadcrumb-row-title'));
  assert.equal(latest.activeConversationId, passageId);
  assert(notePane(passageId), "The breadcrumb bar restores a minimized note.");
  await click(notePane(passageId).querySelector('.document-close-button'));
  // A closed note stays listed under its parent in the breadcrumb bar, so it can be reopened from there.
  assert.equal(container.querySelector(`[data-document-id="${passageId}"]`), null);
  assert(getDocumentWorkspace(latest.conversations, mainId).closedIds.includes(passageId));
  assert.equal((await breadcrumbRow(passageId)).querySelector('.document-breadcrumb-tag'), null);
  await click(browser.document.body);
  assert.deepEqual(latest.conversations[passageId], savedNote);
  await click(sidebar(savedNote.title));
  assert(notePane(passageId));
  assert.deepEqual(latest.conversations[passageId], savedNote);
  checks.push('margin note header minimize and close preserve rich content and passage links for reopening');
  for (const action of ['Minimize all documents', 'Close all documents']) {
    await click(element('[aria-label="Document views"]'));
    await click([...browser.document.querySelectorAll('[role="menuitem"]')].find((node) => node.textContent?.trim() === action));
    assert.equal(container.querySelector('.margin-document'), null);
    assert.equal(container.querySelector('[data-dock-document-id]'), null);
    assert.deepEqual(latest.conversations[passageId], savedNote);
  }
  assert.deepEqual(panes(), [], "Bulk actions leave no document panes open.");
  await click(sidebar(savedNote.title));
  assert(notePane(passageId));
  assert.deepEqual(latest.conversations[passageId], savedNote);
  checks.push('bulk window actions include mini documents and pinned parents while preserving passage links');
  console.log(JSON.stringify({ checks }));
} finally {
  await act(async () => root.unmount());
  await browser.happyDOM.abort();
}
