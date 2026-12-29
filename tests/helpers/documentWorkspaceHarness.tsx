import assert from "node:assert/strict";
import { mock } from "bun:test";
import { Window } from "happy-dom";
import type { AppState } from "../../client/src/types";
import { billingUser } from "./billingFixture";
import { documentEditor } from "./blockEditor";

const browser = new Window({ url: "http://document-workspace.test" });
// These checks cover the classic rich-text document editor.
browser.localStorage.setItem("margin-chat:test-classic-editor", "1");
// These cover the full toolbars; the quiet page (on by default) hides some of them until hovered.
browser.localStorage.setItem("margin-chat:quiet-page", "false");
// These cover the column of side document bubbles beside a page, which the wide "Full notes" margin keeps.
// With the default narrow margin, side documents rest as titles in the margin (see the breadcrumb checks).
browser.localStorage.setItem("margin-chat:notebook", JSON.stringify({ marginMode: "full" }));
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

const { createEmptyState, createMainConversation } = await import("../../client/src/initialState");
const { getStateStorageKey } = await import("../../client/src/lib/appState");
const { getEditableDocument } = await import("../../client/src/lib/editableDocument");
const { getDocumentWorkspace } = await import("../../client/src/lib/documentWorkspace");
const { buildConversationGraphScene } = await import("../../client/src/lib/conversationGraph");
const initial = createEmptyState();
const mainId = initial.rootId;
initial.conversations[mainId].title = "Main research";
initial.conversations[mainId].document = getEditableDocument(initial.conversations[mainId]);
initial.conversations[mainId].document!.blocks[0].content = "Original main document text.";
const unrelated = createMainConversation({ id: "unrelated" });
unrelated.title = "Unrelated project";
initial.conversations[unrelated.id] = unrelated;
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
function titleOf(id: string) { return latest.conversations[id].title || "Untitled document"; }
/** The pane or pinned pane showing a document. */
function documentPane(id: string): any { return element(`.conversation-canvas > [data-document-id="${id}"], [data-dock-document-id="${id}"]`); }
/** A document's own options menu trigger, in its pane header. */
function documentMenuTrigger(id: string): any {
  const trigger = [...documentPane(id).querySelectorAll('[aria-haspopup="menu"]')].find((node: any) => node.getAttribute("aria-label") === `Options for ${titleOf(id)}`);
  assert(trigger, `Missing document menu for ${id}`);
  return trigger;
}
/** Clicking into a pane focuses it. */
async function focusPane(id: string) {
  await act(async () => documentPane(id).dispatchEvent(new browser.PointerEvent("pointerdown", { bubbles: true, pointerType: "mouse" })));
  await settle();
}
async function openFromBreadcrumbs(id: string) {
  // A document alone at its level is a plain crumb: clicking it opens the document.
  const lone = container.querySelector(`.document-breadcrumb.is-alone [data-breadcrumb-document-id="${id}"]`);
  if (lone) { await click(lone); return; }
  await click((await breadcrumbRow(id)).querySelector(".document-breadcrumb-row-title"));
}
function focusedCrumbLabel() { return element('.document-breadcrumb-trigger[aria-current="page"] .document-breadcrumb-label').textContent; }
function breadcrumbMenu(): any { return browser.document.querySelector(".document-breadcrumb-menu"); }
/** Opens the breadcrumb level that lists `id` and returns its row, leaving the level open. */
async function breadcrumbRow(id: string): Promise<any> {
  for (const trigger of [...container.querySelectorAll(".document-breadcrumb-trigger")] as any[]) {
    await click(trigger);
    const found = breadcrumbMenu()?.querySelector(`[data-breadcrumb-document-id="${id}"]`);
    if (found) return found;
    if (breadcrumbMenu()) await click(trigger);
  }
  assert.fail(`No breadcrumb level lists ${id}: ${[...container.querySelectorAll(".document-breadcrumb")].map((c: any) => c.className + ":" + c.textContent).join(" | ")}`);
}
/** The tag a breadcrumb row shows for a document (Here, Open, Minimized or none), with the level closed again. */
async function breadcrumbTag(id: string) {
  // A document alone at its level is a plain crumb with no menu, so it carries no tag.
  if (container.querySelector(`.document-breadcrumb.is-alone [data-breadcrumb-document-id="${id}"]`)) return "alone";
  const tag = (await breadcrumbRow(id)).querySelector(".document-breadcrumb-tag")?.textContent ?? null;
  await click(browser.document.body);
  assert.equal(breadcrumbMenu(), null);
  return tag;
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
function editor(id: string): any { return documentEditor(element(`[data-document-id="${id}"], [data-dock-document-id="${id}"]`)); }
async function settle() {
  for (let iteration = 0; frames.size && iteration < 30; iteration++) {
    const callbacks = [...frames.values()]; frames.clear();
    await act(async () => { callbacks.forEach((callback) => callback(0)); });
  }
  assert.equal(frames.size, 0, "Workspace animation effects settle.");
}
async function click(target: any) { assert(target, `Click target must exist after: ${checks.at(-1)}`); await act(async () => target.click()); await settle(); }
async function rename(id: string, title: string) {
  await click(documentMenuTrigger(id));
  await click([...browser.document.querySelectorAll('[role="menuitem"]')].find((item) => item.textContent?.trim() === 'Rename document'));
  await act(async () => {
    const input = browser.document.querySelector('[aria-label="Document name"]')!;
    Object.getOwnPropertyDescriptor(browser.HTMLInputElement.prototype, "value")!.set!.call(input, title);
    input.dispatchEvent(new browser.Event("input", { bubbles: true }));
  });
  await act(async () => browser.document.querySelector('form[aria-label="Rename document"]')!.dispatchEvent(new browser.Event('submit', { bubbles: true, cancelable: true })));
  await settle();
}
async function createSide() {
  const existing = new Set(Object.keys(latest.conversations));
  await click(element('[aria-label="New side document"]'));
  const added = Object.keys(latest.conversations).filter((id) => !existing.has(id));
  assert.equal(added.length, 1);
  return added[0];
}
try {
  await act(async () => root.render(createElement(WorkspaceApp, props)));
  await settle();
  assert.deepEqual(panes(), [mainId]);
  assert.equal(focusedCrumbLabel(), "Main research");
  assert.equal(element('[aria-label="New side document"]').closest(".document-tabs")?.closest(".document-workspace-toolbar"), element(".document-workspace-toolbar"),
    "New side document sits in the toolbar's document tabs.");
  assert.equal(element(".space-switcher").nextElementSibling, element(".document-tabs-container"), "The space pill sits at the top left, before the document tabs.");
  assert.equal(container.querySelector('.thread-sidebar [aria-label="New side document"]'), null);
  const initialEditor = editor(mainId);
  const contentBeforeSidebarShortcuts = structuredClone(latest.conversations[mainId].document);
  for (const modifier of ["metaKey", "ctrlKey"] as const) {
    await act(async () => initialEditor.view.dom.focus());
    const shortcut = new browser.KeyboardEvent("keydown", { key: "o", [modifier]: true, bubbles: true, cancelable: true });
    await act(async () => initialEditor.view.dom.dispatchEvent(shortcut));
    await settle();
    assert(shortcut.defaultPrevented, "Global search suppresses the browser's Open File action.");
    const searchInput = browser.document.querySelector('.vault-search input[type="search"]');
    assert(searchInput, `${modifier}+O opens global search from the document editor.`);
    assert(browser.document.querySelector(".vault-search.is-switcher"), `${modifier}+O opens the title-only switcher, not Cmd+K's full search.`);
    assert.equal(browser.document.activeElement, searchInput, "Global search is ready to type into.");
    assert.deepEqual(latest.conversations[mainId].document, contentBeforeSidebarShortcuts, "Opening global search does not edit the document.");
    await act(async () => searchInput.dispatchEvent(new browser.KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true })));
    await settle();
    assert.equal(browser.document.querySelector('.vault-search'), null);
    assert.equal(browser.document.activeElement, initialEditor.view.dom, "Closing search returns focus to the editor.");
  }

  await act(async () => {
    initialEditor.commands.setTextSelection({ from: 1, to: initialEditor.state.doc.content.size - 1 });
    initialEditor.view.dom.focus();
  });
  async function pressB(options: KeyboardEventInit, target: any = initialEditor.view.dom) {
    // Shift makes the letter a capital on most keyboards.
    const event = new browser.KeyboardEvent("keydown", { key: options.shiftKey ? "B" : "b", bubbles: true, cancelable: true, ...options });
    await act(async () => target.dispatchEvent(event));
    await settle();
    return event;
  }
  function sidebarIsOpen() { return !element(".thread-sidebar").classList.contains("is-collapsed"); }
  assert(sidebarIsOpen());
  for (const modifier of ["metaKey", "ctrlKey"] as const) {
    for (const shouldBeOpen of [false, true]) {
      const event = await pressB({ [modifier]: true, shiftKey: true });
      assert(event.defaultPrevented, `${modifier}+Shift+B is reserved for the sidebar even with editor focus.`);
      assert.equal(sidebarIsOpen(), shouldBeOpen, `${modifier}+Shift+B toggles the chat sidebar in both directions.`);
      assert.deepEqual(latest.conversations[mainId].document, contentBeforeSidebarShortcuts, "Sidebar navigation does not change document content or formatting.");
      assert.equal(initialEditor.isActive("bold"), false, "The sidebar shortcut does not apply editor bold formatting.");
    }
    checks.push(`${modifier}+Shift+B opens and closes the chat sidebar from the document editor without changing the selected text`);
  }
  for (const options of [
    { metaKey: true }, { ctrlKey: true },
    { metaKey: true, shiftKey: true, altKey: true }, { ctrlKey: true, altKey: true },
    { metaKey: true, shiftKey: true, isComposing: true },
    { shiftKey: true }, {},
  ] as KeyboardEventInit[]) {
    const event = await pressB(options, container);
    assert(sidebarIsOpen(), "Plain Cmd/Ctrl+B, Alt variants, composition, and plain typing do not toggle the sidebar.");
    if (!options.shiftKey && !options.altKey && (options.metaKey || options.ctrlKey)) {
      assert(!event.defaultPrevented, "Outside an editor the app leaves plain Cmd/Ctrl+B alone.");
    }
  }
  const repeatedShortcut = await pressB({ metaKey: true, shiftKey: true, repeat: true });
  assert(repeatedShortcut.defaultPrevented, "Holding the shortcut does not leak repeated key presses to the editor.");
  assert(sidebarIsOpen(), "Holding the shortcut does not repeatedly toggle the sidebar.");
  assert.deepEqual(latest.conversations[mainId].document, contentBeforeSidebarShortcuts);
  assert.equal(initialEditor.isActive("bold"), false);
  // Plain Cmd+B (Ctrl+B off a Mac) now reaches the editor and is its bold. With only a caret it
  // switches bold on for what is typed next, so the document's text stays as it was.
  const boldModifier = /Mac|iPhone|iPad|iPod/.test(browser.navigator.platform) ? "metaKey" : "ctrlKey";
  const selectionBeforeBold = { from: initialEditor.state.selection.from, to: initialEditor.state.selection.to };
  await act(async () => {
    initialEditor.commands.setTextSelection(selectionBeforeBold.from);
    initialEditor.view.dom.focus();
  });
  for (const shouldBeBold of [true, false]) {
    const event = await pressB({ [boldModifier]: true });
    assert(event.defaultPrevented, "The editor takes Cmd/Ctrl+B for itself.");
    assert.equal(initialEditor.isActive("bold"), shouldBeBold, "Cmd/Ctrl+B turns the editor's bold on and off again.");
    assert(sidebarIsOpen(), "Bold leaves the sidebar as it is.");
  }
  assert.deepEqual(latest.conversations[mainId].document, contentBeforeSidebarShortcuts, "Turning bold on and off at the caret does not change the text.");
  await act(async () => { initialEditor.commands.setTextSelection(selectionBeforeBold); });
  checks.push("Cmd/Ctrl+B is the editor's bold; sidebar keyboard navigation ignores it, extra modifiers, composing text, repeated keys, and plain typing");
  const sideId = await createSide();
  assert.equal(latest.conversations[sideId].parentId, mainId);
  assert(latest.conversations[mainId].childIds.includes(sideId));
  assert.equal(latest.activeConversationId, sideId);
  assert.deepEqual(panes(), [mainId, sideId]);
  await rename(sideId, "Side research");
  assert(sidebar("Side research"));
  assert.equal(focusedCrumbLabel(), "Side research", "The breadcrumb bar shows the renamed focused document.");
  assert.equal(documentMenuTrigger(sideId).getAttribute("aria-label"), "Options for Side research");
  checks.push("New side document attaches a side document to the main document and exposes its renamed sidebar entry and breadcrumb");

  const headerMenu = pane(sideId).querySelector('.document-header [aria-haspopup="menu"]:not(.document-mode-trigger):not(.document-create-trigger)');
  assert(headerMenu, "Every document exposes its menu beside its title.");
  await click(headerMenu);
  const headerActions = [...browser.document.querySelectorAll('[role="menu"] [role^="menuitem"]')].map((item) => item.textContent?.trim());
  assert(headerActions.includes("Pin document") && headerActions.includes("Minimize document"));
  await click(browser.document.body);
  assert.equal(browser.document.querySelector('[role="menu"]'), null, "The header menu dismisses with an outside click.");
  await click(element('[aria-label="Document views"]'));
  const branchesAction = browser.document.querySelector<HTMLButtonElement>('[role="menuitemcheckbox"][aria-controls="branch-navigation-map"]');
  assert(branchesAction, "Branches is available within the views menu.");
  await click(branchesAction);
  assert(latest.railOpen);
  await click(element('[aria-label="Document views"]'));
  await click(browser.document.querySelector('[role="menuitemcheckbox"][aria-controls="branch-navigation-map"]'));
  assert.equal(latest.railOpen, false);
  checks.push("document headers share document actions and the compact views menu opens and closes branches");

  const nestedId = await createSide();
  await rename(nestedId, "Nested research");
  assert.equal(latest.conversations[nestedId].parentId, sideId);
  assert(latest.conversations[sideId].childIds.includes(nestedId));
  assert.deepEqual(panes(), [mainId, sideId, nestedId]);
  await act(async () => editor(nestedId).commands.insertContent("A durable nested observation."));
  await settle();
  const nestedContent = structuredClone(latest.conversations[nestedId].document);
  assert(nestedContent?.blocks.some((block) => block.content.includes("durable nested observation")));
  await act(async () => pane(mainId).dispatchEvent(new browser.PointerEvent("pointerdown", { bubbles: true })));
  const siblingId = await createSide();
  await rename(siblingId, "Sibling research");
  assert.equal(latest.conversations[siblingId].parentId, mainId, "Pointer focus in a visible pane changes the source for New Side Document.");
  assert.deepEqual(panes(), [mainId, siblingId], "A new side document tucks its open sibling branch into the source's bubbles.");
  assert(pane(mainId).querySelector(`.minimized-child-node[aria-current="true"][data-minimized-node-id="${siblingId}"]`), "The open side document stays lit in its source's bubbles.");
  assert(restoreButtons(mainId).some((button) => button.getAttribute("aria-label") === "Open side document: Side research"));
  checks.push("nested side creation and pointer focus attach new documents to the actual focused document");

  await click(sidebar("Unrelated project"));
  assert.deepEqual(panes(), ["unrelated"]);
  await click(sidebar("Nested research"));
  assert.equal(latest.activeConversationId, nestedId);
  assert.deepEqual(panes(), [mainId, sideId, nestedId]);
  assert.equal(centered.at(-1), nestedId, "Opening a side document centers its pane while its ancestors remain visible.");
  const toolbar = element(".document-workspace-toolbar");
  const viewsTrigger = element('.document-workspace-toolbar [aria-label="Document views"]');
  assert.equal(viewsTrigger.closest(".document-workspace-toolbar"), toolbar);
  assert.equal(element('[aria-label="New side document"]').closest(".document-workspace-toolbar"), toolbar, "Document actions and the hierarchy control share one toolbar.");
  assert.equal(element('[role="tablist"][aria-label="Document tabs"]').closest(".document-workspace-toolbar"), toolbar, "Document tabs share the toolbar.");
  assert.deepEqual([...container.querySelectorAll("[data-document-tab-id]")].map((tab: any) => tab.dataset.documentTabId), [mainId],
    "Only the main document has a tab; its side documents sit under it in the path.");
  assert.equal(element(`[data-document-tab-id="${mainId}"] [role="tab"]`).getAttribute("aria-selected"), "true", "A focused side document selects its main document's tab.");
  assert.equal(container.querySelector('[aria-label="Conversation hierarchy"]'), null, "The hierarchy no longer consumes a separate navigation row.");
  assert.equal(container.querySelector(".document-context-header"), null, "Side documents no longer repeat their parent context above the content.");
  await click(element('[aria-label="Document views"]'));
  await click(browser.document.querySelector('[role="menuitemcheckbox"][aria-controls="branch-navigation-map"]'));
  assert.equal(latest.railOpen, true);
  assert.equal(branch("Nested research").getAttribute("aria-current"), "page");
  assert.equal(branch("Nested research").closest(".branch-map-children").parentElement.querySelector(":scope > .branch-map-node strong").textContent, "Side research");
  assert.equal(branch("Side research").closest(".branch-map-children").parentElement.querySelector(":scope > .branch-map-node strong").textContent, "Main research");
  await click(branch("Side research"));
  assert.equal(latest.activeConversationId, sideId, "The shared toolbar's hierarchy supports parent traversal.");
  await click(branch("Main research"));
  assert.equal(latest.activeConversationId, mainId);
  await click(branch("Nested research"));
  assert.equal(latest.activeConversationId, nestedId);
  assert.equal(centered.at(-1), nestedId);
  await click(element('[aria-label="Hide branches"]'));
  assert.equal(latest.railOpen, false);
  assert.deepEqual(panes(), [mainId, sideId, nestedId]);
  checks.push("sidebar navigation scopes the family panes and the shared toolbar's branches control traverses ancestors and children without extra context rows");

  await menuAction(nestedId, "Minimize document");
  assert.equal(container.querySelector(`[data-document-id="${nestedId}"]`), null);
  assert.equal(container.querySelector(`.document-breadcrumb [data-breadcrumb-document-id="${nestedId}"]`), null,
    "The path ends at the page you're on: a minimized grandchild is not a step in it.");
  assert(container.querySelector('.document-breadcrumb.is-current .document-breadcrumb-count'), "The page's side documents wait in its title's menu, counted beside the title.");
  assert(getDocumentWorkspace(latest.conversations, nestedId).minimizedIds.includes(nestedId));
  assert.equal(latest.activeConversationId, sideId);
  assert.equal(latest.conversations[nestedId].parentId, sideId);
  assert.deepEqual(latest.conversations[nestedId].document, nestedContent);
  assert(sidebar("Nested research"));
  assert.deepEqual(restoreButtons(sideId).map((button) => button.getAttribute("aria-label")), ["Open side document: Nested research"]);
  assert.deepEqual(restoreButtons(mainId).map((button) => button.getAttribute("aria-label")), ["Open side document: Sibling research"],
    "A minimized grandchild belongs only to its direct parent's restore rail; the main document's bubbles hold its own tucked side document.");
  assert.equal(container.querySelectorAll('.document-side-restore[aria-label="Open side document: Nested research"]').length, 1);
  assert(pane(sideId).querySelector(".minimized-child-nodes .minimized-child-node"), "With no child open, the minimized child shows as a node beside its document.");
  assert.equal(pane(sideId).querySelector(".minimized-child-node strong").textContent, "Nested research");
  await click(restoreButton(sideId, "Nested research"));
  assert.deepEqual(panes(), [mainId, sideId, nestedId]);
  assert.deepEqual(latest.conversations[mainId].documentLayout?.order?.filter((id) => panes().includes(id)), panes());
  assert.equal(latest.activeConversationId, nestedId);
  assert.equal(centered.at(-1), nestedId);
  assert.deepEqual(latest.conversations[nestedId].document, nestedContent);
  assert(editor(nestedId).getMarkdown().includes("durable nested observation"));
  assert.equal(container.querySelector('.document-side-restore[aria-label="Open side document: Nested research"]'), null);
  assert.equal(pane(sideId).querySelector('nav[aria-label="Minimized side documents"]'), null, "The empty parent restore rail disappears after opening its child.");
  checks.push("minimized children have one accessible restore icon only in their direct parent and reopen with content and tab order intact");

  await menuAction(nestedId, "Minimize document");
  assert.equal(latest.activeConversationId, sideId);
  await click(element('.document-side-restore[aria-label="Open side document: Nested research"]'));
  await focusPane(nestedId);
  assert.deepEqual(panes(), [mainId, sideId, nestedId]);
  assert.equal(latest.activeConversationId, nestedId);
  assert(editor(nestedId).getMarkdown().includes("durable nested observation"));
  checks.push("minimize and breadcrumb restoration preserve sidebar presence, content, relationship, and visual position");

  await menuAction(sideId, "Minimize document");
  assert.deepEqual(restoreButtons(mainId).map((button) => button.getAttribute("aria-label")), [
    "Open side document: Sibling research", "Open side document: Side research",
  ], "Separate child icons follow saved tab order, independently of child creation or minimization order.");
  assert.equal(pane(mainId).querySelectorAll(".minimized-child-nodes li").length, 2, "Both minimized side documents stack as nodes beside the main document.");
  assert.equal(restoreButtons(nestedId).length, 0);
  await click(restoreButton(mainId, "Sibling research"));
  assert.equal(latest.activeConversationId, siblingId);
  assert.deepEqual(panes(), [mainId, siblingId, nestedId]);
  assert.deepEqual(restoreButtons(mainId).map((button) => button.getAttribute("aria-label")), ["Open side document: Side research"]);
  assert(pane(mainId).querySelector(".minimized-child-nodes.is-compact.is-few"), "While one side document is open, the rest stay beside the document as small bubbles.");
  assert.equal(pane(mainId).querySelector(`.minimized-child-node[aria-current="true"]`)?.getAttribute("aria-label"), "Side document open beside: Sibling research");
  assert(latest.conversations[mainId].documentLayout?.minimizedIds.includes(sideId), "Opening one icon leaves the other child minimized.");
  await click(restoreButton(mainId, "Side research"));
  assert.equal(latest.activeConversationId, sideId);
  assert.deepEqual(panes(), [mainId, sideId, nestedId], "Opening a side document tucks its open sibling into the bubbles.");
  assert.deepEqual(restoreButtons(mainId).map((button) => button.getAttribute("aria-label")), ["Open side document: Sibling research"]);
  assert(latest.conversations[mainId].documentLayout?.minimizedIds.includes(siblingId));
  checks.push("multiple minimized children have separate parent icons in saved tab order and each restores only its own document, one open at a time");

  await menuAction(sideId, "Minimize document");
  await menuAction(nestedId, "Minimize document");
  assert.deepEqual(restoreButtons(mainId).map((button) => button.getAttribute("aria-label")),
    ["Open side document: Sibling research", "Open side document: Side research", "Open side document: Nested research"]);
  const nestedNode = pane(mainId).querySelector('.minimized-child-node[aria-label="Open side document: Nested research"]');
  assert(nestedNode, "With every child minimized, a minimized child's own children branch off its node, as in Map view.");
  assert.equal(nestedNode.dataset.minimizedNodeParent, sideId, "A hidden parent's child stays on its parent's branch, never directly under its grandparent.");
  assert.equal(pane(mainId).querySelectorAll(".minimized-child-nodes > ol > li").length, 2);
  await click(restoreButton(mainId, "Sibling research"));
  assert.deepEqual(panes(), [mainId, siblingId]);
  await click(restoreButton(mainId, "Side research"));
  assert.equal(latest.activeConversationId, sideId);
  assert.deepEqual(panes(), [mainId, sideId]);
  assert(latest.conversations[mainId].documentLayout?.minimizedIds.includes(nestedId));
  await click(restoreButton(sideId, "Nested research"));
  assert.equal(latest.activeConversationId, nestedId);
  assert.deepEqual(panes(), [mainId, sideId, nestedId]);
  assert.deepEqual(latest.conversations[nestedId].document, nestedContent);
  assert.equal(container.querySelector('.document-side-restore[aria-label="Open side document: Nested research"], .document-side-restore[aria-label="Open side document: Side research"]'), null);
  checks.push("restoring a minimized parent reveals its own minimized child icon and allows traversal down the saved document chain");

  await menuAction(sideId, "Minimize document");
  await menuAction(nestedId, "Minimize document");
  await click(sidebar("Nested research"));
  assert.deepEqual(panes(), [mainId, sideId, nestedId]);
  assert.equal(latest.activeConversationId, nestedId);
  assert(!latest.conversations[mainId].documentLayout?.minimizedIds.includes(sideId));
  checks.push("opening a child from the sidebar restores minimized ancestors for graph traversal");

  const canvas = element('[aria-label="Documents side by side"]');
  Object.defineProperty(canvas, "scrollWidth", { configurable: true, value: 2400 });
  canvas.scrollLeft = 0;
  const wheel = new browser.WheelEvent("wheel", { deltaX: 240, deltaY: 0, bubbles: true, cancelable: true });
  await act(async () => pane(nestedId).querySelector(".document-body").dispatchEvent(wheel));
  assert.equal(canvas.scrollLeft, 240);
  assert.equal(wheel.defaultPrevented, true);
  checks.push("horizontal wheel gestures over document text scroll the shared multi-document canvas");

  const readingBody = pane(nestedId).querySelector(".document-body");
  readingBody.style.overflowY = "auto";
  Object.defineProperties(readingBody, {
    clientHeight: { configurable: true, value: 300 },
    scrollHeight: { configurable: true, value: 1400 },
  });
  async function readingWheel(target: any, deltaX: number, deltaY: number, options: { shiftKey?: boolean; ctrlKey?: boolean; deltaMode?: number } = {}) {
    const event = new browser.WheelEvent("wheel", { deltaX, deltaY, ...options, bubbles: true, cancelable: true });
    // Happy DOM's WheelEvent does not initialize keyboard modifiers.
    Object.defineProperties(event, {
      shiftKey: { value: options.shiftKey ?? false },
      ctrlKey: { value: options.ctrlKey ?? false },
    });
    await act(async () => target.dispatchEvent(event));
    await settle();
    return event;
  }
  readingBody.scrollTop = 100;
  const readingX = canvas.scrollLeft;
  const downRight = await readingWheel(readingBody, 32, 40);
  assert.equal(readingBody.scrollTop, 140);
  assert.equal(canvas.scrollLeft, readingX, "Incidental rightward trackpad motion during reading does not shift document panes.");
  assert(downRight.defaultPrevented, "The routed diagonal gesture suppresses the browser's sideways component.");
  const downLeft = await readingWheel(readingBody, -35, 60);
  assert.equal(readingBody.scrollTop, 200);
  assert.equal(canvas.scrollLeft, readingX, "Incidental leftward motion is also suppressed.");
  assert(downLeft.defaultPrevented);
  await readingWheel(readingBody, 18, -50);
  assert.equal(readingBody.scrollTop, 150, "Upward reading gestures retain their vertical direction.");
  assert.equal(canvas.scrollLeft, readingX);
  readingBody.scrollTop = 1100;
  await readingWheel(readingBody, 24, 80);
  assert.equal(readingBody.scrollTop, 1100);
  assert.equal(canvas.scrollLeft, readingX, "Reaching the bottom of a document does not turn a vertical gesture into sideways navigation.");
  readingBody.scrollTop = 0;
  await readingWheel(readingBody, -28, -65);
  assert.equal(readingBody.scrollTop, 0);
  assert.equal(canvas.scrollLeft, readingX, "The top boundary also discards diagonal drift.");
  readingBody.scrollTop = 500;
  await readingWheel(readingBody, 0.5, 3, { deltaMode: 1 });
  assert.equal(readingBody.scrollTop, 548, "Line deltas are normalized before vertical scrolling.");
  await readingWheel(readingBody, 0.05, 1, { deltaMode: 2 });
  assert.equal(readingBody.scrollTop, 848, "Page deltas use the document body's visible height.");
  assert.equal(canvas.scrollLeft, readingX);
  checks.push("diagonal trackpad reading scrolls documents vertically in both directions without sideways drift at either boundary");

  const readingPopover = browser.document.createElement("div");
  readingPopover.style.overflowY = "auto";
  const readingTextarea = browser.document.createElement("textarea");
  readingTextarea.style.overflowY = "auto";
  Object.defineProperties(readingPopover, {
    clientHeight: { configurable: true, value: 180 },
    scrollHeight: { configurable: true, value: 600 },
  });
  Object.defineProperties(readingTextarea, {
    clientHeight: { configurable: true, value: 100 },
    scrollHeight: { configurable: true, value: 500 },
  });
  readingPopover.append(readingTextarea);
  readingBody.append(readingPopover);
  readingBody.scrollTop = 100;
  readingPopover.scrollTop = 70;
  readingTextarea.scrollTop = 25;
  await readingWheel(readingTextarea, 31, 55);
  assert.equal(readingTextarea.scrollTop, 80, "A nested textarea consumes vertical movement before its popover and document body.");
  assert.equal(readingPopover.scrollTop, 70);
  assert.equal(readingBody.scrollTop, 100);
  assert.equal(canvas.scrollLeft, readingX);
  readingTextarea.scrollTop = 400;
  await readingWheel(readingTextarea, -22, 60);
  assert.equal(readingTextarea.scrollTop, 400);
  assert.equal(readingPopover.scrollTop, 130, "At the textarea boundary, the nearest scrollable popover receives the vertical movement.");
  assert.equal(readingBody.scrollTop, 100);
  readingPopover.scrollTop = 420;
  await readingWheel(readingTextarea, 25, 60);
  assert.equal(readingPopover.scrollTop, 420);
  assert.equal(readingBody.scrollTop, 160, "Vertical motion reaches the document body when both nested surfaces are at their boundaries.");
  readingTextarea.scrollTop = 0;
  readingPopover.scrollTop = 0;
  await readingWheel(readingTextarea, -25, -60);
  assert.equal(readingTextarea.scrollTop, 0);
  assert.equal(readingPopover.scrollTop, 0);
  assert.equal(readingBody.scrollTop, 100);
  assert.equal(canvas.scrollLeft, readingX);
  readingPopover.remove();
  checks.push("diagonal gestures scroll the nearest available textarea or popover before the document body while keeping panes stationary");

  const readingBlock = readingBody.querySelector("[data-document-block-id]");
  const codeSurface = browser.document.createElement("pre");
  const codeText = browser.document.createElement("code");
  codeText.textContent = "A long code line";
  codeSurface.append(codeText);
  codeSurface.style.overflowX = "auto";
  codeSurface.style.overflowY = "auto";
  Object.defineProperties(codeSurface, {
    clientWidth: { configurable: true, value: 200 }, scrollWidth: { configurable: true, value: 800 },
    clientHeight: { configurable: true, value: 100 }, scrollHeight: { configurable: true, value: 100 },
  });
  readingBlock.append(codeSurface);
  await act(async () => readingBlock.closest(".tiptap").focus());
  const blockCanvasX = canvas.scrollLeft;
  const blockBodyY = readingBody.scrollTop;
  assert((await readingWheel(codeText, 100, 10)).defaultPrevented);
  assert.equal(codeSurface.scrollLeft, 100);
  assert.equal(canvas.scrollLeft, blockCanvasX);
  assert.equal(readingBody.scrollTop, blockBodyY);
  await readingWheel(codeText, -60, 0);
  assert.equal(codeSurface.scrollLeft, 40);
  await readingWheel(codeText, 0, 2, { shiftKey: true, deltaMode: 1 });
  assert.equal(codeSurface.scrollLeft, 72, "Shift-wheel line deltas normalize exactly once.");
  await readingWheel(codeText, 0, 1, { shiftKey: true, deltaMode: 2 });
  assert.equal(codeSurface.scrollLeft, 272, "Page deltas use the block width.");
  for (const [position, delta] of [[0, -100], [600, 100]]) {
    codeSurface.scrollLeft = position;
    assert((await readingWheel(codeText, delta, 0)).defaultPrevented);
    assert.equal(codeSurface.scrollLeft, position);
    assert.equal(canvas.scrollLeft, blockCanvasX, "Code boundaries never scroll the workspace.");
  }
  Object.defineProperty(codeSurface, "scrollHeight", { configurable: true, value: 400 });
  await readingWheel(codeText, 10, 70);
  assert.equal(codeSurface.scrollTop, 70);
  codeSurface.scrollTop = 300;
  await readingWheel(codeText, 0, 70);
  assert.equal(codeSurface.scrollTop, 300);
  assert.equal(readingBody.scrollTop, blockBodyY, "A vertically scrollable block contains movement at its boundary.");
  assert.equal((await readingWheel(codeText, 100, 0, { ctrlKey: true })).defaultPrevented, false);
  codeSurface.remove();
  checks.push("focused overflowing blocks own horizontal, vertical, shifted and boundary gestures without moving the document workspace");

  const beforeHorizontalBodyScroll = readingBody.scrollTop;
  const explicitHorizontal = await readingWheel(readingBody, 100, 20);
  assert.equal(canvas.scrollLeft, readingX + 100, "A clearly horizontal trackpad swipe still traverses documents.");
  assert.equal(readingBody.scrollTop, beforeHorizontalBodyScroll);
  assert(explicitHorizontal.defaultPrevented);
  const explicitShift = await readingWheel(readingBody, 0, 80, { shiftKey: true });
  assert.equal(canvas.scrollLeft, readingX + 180, "Shift plus the wheel remains explicit horizontal navigation.");
  assert.equal(readingBody.scrollTop, beforeHorizontalBodyScroll);
  assert(explicitShift.defaultPrevented);
  const pureVertical = await readingWheel(readingBody, 0, 45);
  assert.equal(pureVertical.defaultPrevented, false, "Pure vertical wheel events keep their native browser scrolling behavior.");
  const zoomGesture = await readingWheel(readingBody, 100, 20, { ctrlKey: true });
  assert.equal(zoomGesture.defaultPrevented, false);
  assert.equal(canvas.scrollLeft, readingX + 180);
  checks.push("clear horizontal swipes and Shift-wheel retain document navigation while pure vertical scrolling and pinch zoom remain native");

  const scene = buildConversationGraphScene({ conversations: latest.conversations, mode: "overview", selectedConversationId: nestedId, groups: latest.groups });
  assert(scene.edges.some((edge) => edge.parentConversationId === mainId && edge.childConversationId === sideId));
  assert(scene.edges.some((edge) => edge.parentConversationId === sideId && edge.childConversationId === nestedId));
  checks.push("map scene retains main-to-side and nested child edges after document layout interactions");
  async function menuAction(id: string, label: string) {
    await click(documentMenuTrigger(id));
    const action = [...browser.document.querySelectorAll<HTMLButtonElement>('[role^="menuitem"]')].find((item) => (item.getAttribute("aria-label") ?? item.textContent?.trim().replace(/^✓\s*|\s*✓$/g, "")) === label);
    assert(action, `Missing menu action ${label}`);
    await click(action);
  }
  const dockPane = (id: string) => element(`[data-dock-document-id="${id}"]`);
  assert(!panes().includes(siblingId), "Only one side document per source is open; the sibling waits in the bubbles.");
  assert.equal(pane(nestedId).querySelector(".document-children-menu"), null, "Leaf documents omit an empty Children menu.");
  // A document's children are listed under "Inside this note" at the end of the focused document.
  async function childItems(root: Element) {
    await act(async () => root.dispatchEvent(new browser.PointerEvent("pointerdown", { bubbles: true, pointerType: "mouse" })));
    await settle();
    return [...root.querySelectorAll<HTMLButtonElement>(".document-keep-reading .document-inside-chip")];
  }
  async function childTitles(root: Element) {
    return (await childItems(root)).map((node) => node.textContent);
  }
  assert.deepEqual(await childTitles(pane(sideId)), ["Nested research"], "An unpinned child owns its direct children, not its siblings.");
  assert.equal(container.querySelector(".document-sibling-tabs"), null, "Siblings are reached through the breadcrumb bar and compass, not a row of tabs above the header.");
  assert.deepEqual(await childTitles(pane(mainId)), ["Side research", "Sibling research"]);
  const childTabs = await childItems(pane(mainId));
  await click(childTabs[1]);
  assert.equal(latest.activeConversationId, siblingId);
  assert.deepEqual(panes(), [mainId, siblingId], "The opened child takes its sibling's place beside the source; the pair is shown together.");
  assert(panes().includes(mainId), "Opening children keeps their parent open.");
  assert.equal(pane(siblingId).querySelector('.document-origin button'), null, "The parent is reached through the breadcrumb bar or compass rather than a link in the header.");
  await click(restoreButton(mainId, "Side research"));
  assert.equal(latest.activeConversationId, sideId);
  assert(!panes().includes(siblingId), "Opening a side document from the bubbles tucks the one it replaces.");
  await click([...pane(sideId).querySelectorAll(".document-keep-reading-card.is-sibling")].find((card) => card.textContent?.includes("Sibling research")));
  assert.equal(latest.activeConversationId, siblingId, "Keep reading switches to the neighbouring side document.");
  assert.equal(focusedCrumbLabel(), "Sibling research");
  // Side documents share their source's level, so the source is listed in the same breadcrumb level.
  await openFromBreadcrumbs(mainId);
  assert.equal(latest.activeConversationId, mainId);
  await menuAction(mainId, "Pin document");
  assert(dockPane(mainId).querySelector('.document-dock-pane-header .document-menu-trigger'));
  assert.equal(dockPane(mainId).querySelector('.document-body .document-menu-trigger'), null);
  assert.equal((await childTitles(dockPane(mainId))).length, 2, "Pinned parents keep listing their children.");
  await click((await childItems(dockPane(mainId)))[0]);
  assert(dockPane(mainId), "Child navigation leaves the parent pinned.");
  await click(sidebar("Unrelated project"));
  assert.deepEqual(await childTitles(dockPane(mainId)), ["Side research", "Sibling research"], "Pinned parents retain their own children while another family is open.");
  await click((await childItems(dockPane(mainId)))[1]);
  assert.equal(latest.activeConversationId, siblingId);
  assert(panes().includes(siblingId));
  await menuAction(mainId, "Unpin document");
  assert.equal((await childTitles(pane(mainId))).length, 2, "Unpinning retains child navigation.");
  await click(sidebar("Nested research"));
  await focusPane(nestedId);
  assert.equal(latest.activeConversationId, nestedId);
  checks.push("all document headers expose direct children in saved order, restore minimized children and navigate back to named parents");
  pane(nestedId).querySelector(".document-body").scrollTop = 175;
  await menuAction(nestedId, "Pin document");
  assert(dockPane(nestedId));
  assert.equal(dockPane(nestedId).querySelector(".document-body").scrollTop, 175, "Pinning preserves the reading position.");
  assert(!panes().includes(nestedId), "Pinned documents leave the horizontally scrolling canvas.");
  assert.equal(container.querySelectorAll(`[data-dock-document-id="${nestedId}"], .conversation-canvas > [data-document-id="${nestedId}"]`).length, 1);
  await act(async () => editor(nestedId).commands.insertContent(" Still editable when pinned."));
  await settle();
  assert(latest.conversations[nestedId].document!.blocks.some((block) => block.content.includes("Still editable")));
  const pinnedWheel = new browser.WheelEvent("wheel", { deltaX: 200, bubbles: true, cancelable: true });
  const beforePinnedScroll = canvas.scrollLeft;
  await act(async () => dockPane(nestedId).querySelector(".document-body").dispatchEvent(pinnedWheel));
  assert.equal(canvas.scrollLeft, beforePinnedScroll, "Horizontal gestures inside a fixed pane do not scroll the other documents.");
  checks.push("pinning relocates one editable document outside the shared horizontal scroll area");

  const editorBeforeMoving = editor(nestedId);
  await click(dockPane(nestedId).querySelector('[aria-label="Move pinned document: Nested research"]'));
  await click(element('[aria-label="Move pinned document to bottom"]'));
  assert.equal(latest.documentDock?.position, "bottom");
  assert.equal(editor(nestedId), editorBeforeMoving, "Repositioning preserves the existing editor instance.");
  assert.equal(element('[aria-label="Resize pinned document area"]').getAttribute("aria-orientation"), "horizontal");
  checks.push("one pinned document can move below the scrolling workspace and save its placement without remounting its editor");

  await click(sidebar("Unrelated project"));
  assert.deepEqual(panes(), ["unrelated"]);
  assert(dockPane(nestedId), "Workspace pins survive switching unrelated documents.");
  await act(async () => dockPane(nestedId).dispatchEvent(new browser.PointerEvent("pointerdown", { bubbles: true })));
  await settle();
  assert.equal(latest.activeConversationId, nestedId);
  assert.deepEqual(panes(), ["unrelated"], "Focusing a pinned document keeps the scrolling workspace unchanged.");
  await menuAction(nestedId, "Keep visible across documents");
  assert.equal(container.querySelector(`[data-dock-document-id="${nestedId}"]`), null);
  assert.equal(latest.activeConversationId, "unrelated", "Hiding a family-only pin returns focus to the browsing document.");
  await click(sidebar("Nested research"));
  assert(dockPane(nestedId), "Family pins reappear when opening that document family.");
  await menuAction(nestedId, "Keep visible across documents");
  await click(sidebar("Unrelated project"));
  assert(dockPane(nestedId), "The scope switch can restore workspace-wide behavior.");
  checks.push("per-document pin scope switches between workspace-wide and family-only without losing the pane");

  await menuAction("unrelated", "Pin document");
  assert.equal(container.querySelectorAll("[data-dock-document-id]").length, 2);
  const moveButton = dockPane("unrelated").querySelector('[aria-label="Move pinned document: Unrelated project"]');
  await click(moveButton);
  await click([...container.querySelectorAll("button")].find((item) => item.textContent === "Move left"));
  assert.equal(latest.documentDock?.tree?.type, "split");
  if (latest.documentDock?.tree?.type === "split") {
    assert.equal(latest.documentDock.tree.direction, "horizontal");
    assert.equal(latest.documentDock.tree.first.type, "pane");
    if (latest.documentDock.tree.first.type === "pane") assert.equal(latest.documentDock.tree.first.documentId, "unrelated");
  }
  const divider = element('[aria-label="Resize pinned pane widths"]');
  await act(async () => divider.dispatchEvent(new browser.KeyboardEvent("keydown", { key: "ArrowRight", bubbles: true, cancelable: true })));
  assert(latest.documentDock?.tree?.type === "split" && latest.documentDock.tree.ratio > .5);
  await act(async () => element('[aria-label="Resize pinned document area"]').dispatchEvent(new browser.KeyboardEvent("keydown", { key: "ArrowUp", bubbles: true, cancelable: true })));
  assert(latest.documentDock!.width > .4);
  checks.push("multiple fixed panes can move into horizontal splits with persistent inner and outer resizing");

  const savedLayout = structuredClone(latest.documentDock);
  const savedState = structuredClone(latest);
  await act(async () => root.render(null));
  browser.localStorage.setItem(getStateStorageKey(billingUser.id), JSON.stringify(savedState));
  await act(async () => root.render(createElement(WorkspaceApp, props)));
  await settle();
  assert.deepEqual(latest.documentDock, savedLayout);
  assert.equal(latest.documentDock?.position, "bottom");
  assert.equal(element('[aria-label="Resize pinned document area"]').getAttribute("aria-orientation"), "horizontal");
  assert.equal(container.querySelectorAll("[data-dock-document-id]").length, 2);
  assert(editor(nestedId).getMarkdown().includes("Still editable"));
  checks.push("reopening the workspace restores pinned pane structure, sizes and edited document content");

  await click(dockPane("unrelated").querySelector('[aria-label="Unpin document: Unrelated project"]'));
  assert.equal(container.querySelector('[data-dock-document-id="unrelated"]'), null);
  assert(panes().includes("unrelated"));
  assert(dockPane(nestedId));
  await click(dockPane(nestedId).querySelector('[aria-label="Unpin document: Nested research"]'));
  assert.equal(container.querySelector(".document-workspace-dock"), null);
  assert.equal(latest.documentDock?.tree, null);
  await click(sidebar("Nested research"));
  assert(editor(nestedId).getMarkdown().includes("Still editable"));
  checks.push("unpinning restores scrolling documents and collapses the dock without deleting content");

  type ResizeEdge = "left" | "right";
  const resizeDocumentIds = [mainId, sideId, nestedId];
  assert.deepEqual(panes(), [mainId, sideId, nestedId], "Resize coverage includes the first, a middle, and the last scrolling document.");
  function documentWidths(): Record<string, number> {
    // A source's column of side document bubbles sits inside its slot, beside the page.
    return Object.fromEntries(panes().map((id) => [id, Number.parseFloat(pane(id!).style.getPropertyValue("--chat-panel-width"))
      - (Number.parseFloat(pane(id!).style.getPropertyValue("--minimized-child-nodes-width")) || 0)]));
  }
  function resizeHandle(id: string, edge: ResizeEdge): any {
    const handle = pane(id).querySelector(`[data-resize-edge="${edge}"]`);
    assert(handle, `Missing ${edge} resize handle for ${id}`);
    assert.equal(handle.getAttribute("aria-label"), `Resize ${latest.conversations[id].title} document from ${edge}`);
    assert.equal(handle.getAttribute("role"), "separator");
    assert.equal(handle.getAttribute("aria-orientation"), "vertical");
    return handle;
  }
  function assertOnlyPaneWidth(before: Record<string, number>, id: string, expected: number) {
    const after = documentWidths();
    for (const [candidateId, width] of Object.entries(before)) {
      const desired = candidateId === id ? expected : width;
      assert(Math.abs(after[candidateId] - desired) < 0.01, `Resizing ${id} should give ${candidateId} width ${desired}, received ${after[candidateId]}`);
    }
    for (const edge of ["left", "right"] as const) {
      assert.equal(Number(resizeHandle(id, edge).getAttribute("aria-valuenow")), Math.round(expected), "Both edge controls report the resulting width.");
    }
  }
  const defaultDocumentWidths = documentWidths();
  assert(Object.values(defaultDocumentWidths).every((width) => width >= 500), "Additional documents keep readable default widths instead of compressing into three columns.");
  let resizePointerId = 100;
  async function dragResize(id: string, edge: ResizeEdge, physicalDelta: number) {
    const before = documentWidths();
    const handle = resizeHandle(id, edge);
    const pointerId = ++resizePointerId;
    const captured = new Set<number>();
    handle.setPointerCapture = (value: number) => captured.add(value);
    handle.hasPointerCapture = (value: number) => captured.has(value);
    handle.releasePointerCapture = (value: number) => captured.delete(value);
    const cursorBefore = browser.document.body.style.cursor;
    const userSelectBefore = browser.document.body.style.userSelect;
    await act(async () => handle.dispatchEvent(new browser.PointerEvent("pointerdown", {
      button: 0, isPrimary: true, pointerId, clientX: 500, bubbles: true, cancelable: true,
    })));
    assert(captured.has(pointerId), "The dragged edge captures its pointer.");
    await act(async () => browser.dispatchEvent(new browser.PointerEvent("pointermove", {
      isPrimary: true, pointerId, clientX: 500 + physicalDelta, bubbles: true, cancelable: true,
    })));
    assertOnlyPaneWidth(before, id, before[id] + physicalDelta * (edge === "left" ? -1 : 1));
    await act(async () => browser.dispatchEvent(new browser.PointerEvent("pointerup", {
      isPrimary: true, pointerId, clientX: 500 + physicalDelta, bubbles: true, cancelable: true,
    })));
    await settle();
    assert(!captured.has(pointerId), "Finishing the drag releases pointer capture.");
    assert.equal(browser.document.body.style.cursor, cursorBefore);
    assert.equal(browser.document.body.style.userSelect, userSelectBefore);
  }
  for (const id of resizeDocumentIds) {
    assert.equal(pane(id).querySelectorAll("[data-resize-edge]").length, 2);
    for (const edge of ["left", "right"] as const) {
      const outward = edge === "left" ? -1 : 1;
      await dragResize(id, edge, outward * 40);
      await dragResize(id, edge, outward * -16);
    }
  }
  checks.push("both edges independently grow and shrink first, middle, and last documents with pointer drags while neighboring widths stay fixed");

  async function resizeKey(id: string, edge: ResizeEdge, key: string) {
    const event = new browser.KeyboardEvent("keydown", { key, bubbles: true, cancelable: true });
    await act(async () => {
      const handle = resizeHandle(id, edge);
      handle.focus();
      handle.dispatchEvent(event);
    });
    await settle();
    assert(event.defaultPrevented, "Resize keys are handled by the focused edge control.");
  }
  for (const id of resizeDocumentIds) {
    for (const edge of ["left", "right"] as const) {
      const before = documentWidths();
      await resizeKey(id, edge, edge === "left" ? "ArrowLeft" : "ArrowRight");
      assertOnlyPaneWidth(before, id, before[id] + 24);
      const grown = documentWidths();
      await resizeKey(id, edge, edge === "left" ? "ArrowRight" : "ArrowLeft");
      assertOnlyPaneWidth(grown, id, before[id]);
    }
  }
  checks.push("keyboard arrows follow each edge's physical direction and resize only the focused document");

  const rememberedWidths = documentWidths();
  const rememberedState = structuredClone(latest);
  assert.equal(rememberedState.conversations[mainId].documentLayout?.widthsById?.[nestedId], rememberedWidths[nestedId]);
  await click(sidebar("Unrelated project"));
  await click(sidebar("Nested research"));
  assert.deepEqual(documentWidths(), rememberedWidths, "Changing document families retains individual widths.");
  await act(async () => root.render(null));
  browser.localStorage.setItem(getStateStorageKey(billingUser.id), JSON.stringify(rememberedState));
  await act(async () => root.render(createElement(WorkspaceApp, props)));
  await settle();
  assert.deepEqual(documentWidths(), rememberedWidths, "Reloading restores every document's own saved width.");
  checks.push("individually resized document widths persist across family switches and workspace reopening");

  const beforeCanceledResize = structuredClone(latest.conversations[mainId].documentLayout);
  const canceledHandle = resizeHandle(nestedId, "right");
  await act(async () => canceledHandle.dispatchEvent(new browser.PointerEvent("pointerdown", {
    button: 0, isPrimary: true, pointerId: 999, clientX: 500, bubbles: true, cancelable: true,
  })));
  await act(async () => browser.dispatchEvent(new browser.PointerEvent("pointermove", { pointerId: 999, clientX: 620, bubbles: true, cancelable: true })));
  assert.deepEqual(latest.conversations[mainId].documentLayout, beforeCanceledResize, "Drag previews are not saved as new widths.");
  await act(async () => browser.dispatchEvent(new browser.KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true })));
  await settle();
  assert.deepEqual(documentWidths(), rememberedWidths);
  assert.deepEqual(latest.conversations[mainId].documentLayout, beforeCanceledResize);
  checks.push("canceling a width drag restores the prior display and saved preference");

  for (const id of resizeDocumentIds) {
    for (const edge of ["left", "right"] as const) {
      const minimum = Number(resizeHandle(id, edge).getAttribute("aria-valuemin"));
      const maximum = Number(resizeHandle(id, edge).getAttribute("aria-valuemax"));
      assert.equal(minimum, 320);
      // The 1200 px canvas less its 48 px inset: the window, not a fixed reading width, limits a document. One with
      // side document bubbles beside its page also leaves them their column, so its frame never outgrows the pane.
      const lane = Number.parseFloat(pane(id).style.getPropertyValue("--minimized-child-nodes-width")) || 0;
      assert.equal(maximum, 1152 - lane, "The document maximum is not constrained by a neighbor's current width.");
      const beforeMinimum = documentWidths();
      await resizeKey(id, edge, "Home");
      assertOnlyPaneWidth(beforeMinimum, id, minimum);
      const atMinimum = documentWidths();
      await resizeKey(id, edge, edge === "left" ? "ArrowRight" : "ArrowLeft");
      assertOnlyPaneWidth(atMinimum, id, minimum);
      await resizeKey(id, edge, "End");
      assertOnlyPaneWidth(atMinimum, id, maximum);
      const atMaximum = documentWidths();
      await resizeKey(id, edge, edge === "left" ? "ArrowLeft" : "ArrowRight");
      assertOnlyPaneWidth(atMaximum, id, maximum);
      await act(async () => resizeHandle(id, edge).dispatchEvent(new browser.MouseEvent("dblclick", { bubbles: true, cancelable: true })));
      await settle();
      assertOnlyPaneWidth(atMaximum, id, defaultDocumentWidths[id]);
    }
  }
  checks.push("both edges honor independent Home and End limits and double-click resets only the target document");

  // A list is one block, so the whole list moves together.
  const formattedTransfer = "- **Formatted transfer** with a [source link](https://example.com/source).\n- Second item";
  await act(async () => editor(mainId).commands.setContent(formattedTransfer, { contentType: "markdown" }));
  await settle();
  const sourceBlock = structuredClone(latest.conversations[mainId].document!.blocks[0]);
  assert(sourceBlock.content.includes("**Formatted transfer**"));
  const relationships = (state: AppState) => Object.fromEntries(Object.entries(state.conversations).map(([id, conversation]) => [id, {
    parentId: conversation.parentId, childIds: conversation.childIds, documentLayout: conversation.documentLayout,
  }]));
  const relationshipsBeforeMove = structuredClone(relationships(latest));
  assert.equal(container.querySelector('[data-document-id="unrelated"], [data-dock-document-id="unrelated"]'), null, "The menu can target a document outside the visible family.");
  await click(pane(mainId).querySelector(`[data-document-block-id="${sourceBlock.id}"] .rich-document-grip`));
  const moveSelect = pane(mainId).querySelector('select[aria-label="Move block to document"]');
  assert(moveSelect, "Block actions offer document transfer.");
  const targetIds = [...moveSelect.options].map((option: any) => option.value).filter(Boolean);
  assert.deepEqual([...targetIds].sort(), Object.keys(latest.conversations).filter((id) => id !== mainId).sort(), "Every other document is a move destination, including hidden roots and nested children.");
  const beforeTransfer = observedStates.length;
  await act(async () => {
    moveSelect.value = "unrelated";
    moveSelect.dispatchEvent(new browser.Event("change", { bubbles: true }));
  });
  await settle();
  assert.equal(latest.activeConversationId, "unrelated");
  assert.deepEqual(panes(), ["unrelated"]);
  assert(!latest.conversations[mainId].document!.blocks.some((block) => block.id === sourceBlock.id));
  const transferredBlocks = latest.conversations.unrelated.document!.blocks.filter((block) => block.content === sourceBlock.content);
  assert.equal(transferredBlocks.length, 1, "The destination receives the complete block exactly once.");
  assert.notEqual(transferredBlocks[0].id, sourceBlock.id, "Transferred content receives a destination-local block identity.");
  assert(observedStates.length > beforeTransfer);
  for (const state of observedStates.slice(beforeTransfer)) {
    const copies = Object.values(state.conversations).flatMap((conversation) => conversation.document?.blocks ?? []).filter((block) => block.content === sourceBlock.content);
    assert.equal(copies.length, 1, "Every state presented to persistence contains exactly one copy across source and destination.");
  }
  assert.deepEqual(relationships(latest), relationshipsBeforeMove, "Moving content preserves document edges and saved tab positions.");
  const transferredBlock = pane("unrelated").querySelector(`[data-document-block-id="${transferredBlocks[0].id}"]`);
  assert.equal(browser.document.activeElement, transferredBlock.querySelector(".rich-document-grip"), "Keyboard focus follows the moved block into the destination document.");
  assert.equal(transferredBlock.querySelector("strong")?.textContent, "Formatted transfer");
  assert.equal(transferredBlock.querySelector("a")?.getAttribute("href"), "https://example.com/source");
  assert.deepEqual([...transferredBlock.querySelectorAll("li")].map((item: any) => item.textContent), ["Formatted transfer with a source link.", "Second item"]);
  checks.push("block action transfer opens hidden destinations with formatting intact and atomically removes the source copy without changing graph or tab order");

  await click(sidebar("Main research"));
  assert(latest.conversations[mainId].document!.blocks.every((block) => !block.content.trim()), "Moving the only written block leaves an empty source.");
  assert(editor(mainId).isEditable, "The emptied source still has an editable writing surface.");
  await act(async () => editor(mainId).commands.insertContent("Fresh main text after moving."));
  await settle();
  assert(latest.conversations[mainId].document!.blocks.some((block) => block.content === "Fresh main text after moving."));
  assert.equal(latest.conversations.unrelated.document!.blocks.filter((block) => block.content === sourceBlock.content).length, 1);
  checks.push("moving the final source block leaves a working blank editor and typing does not duplicate the transferred content");

  await act(async () => editor(sideId).commands.setContent("Existing side destination text.", { contentType: "markdown" }));
  await settle();
  const draggedBlock = structuredClone(latest.conversations[mainId].document!.blocks.find((block) => block.content === "Fresh main text after moving.")!);
  const destinationBlock = latest.conversations[sideId].document!.blocks.find((block) => block.content === "Existing side destination text.")!;
  const dragSource = pane(mainId).querySelector(`[data-document-block-id="${draggedBlock.id}"] .rich-document-grip`);
  const dragTarget = pane(sideId).querySelector(`[data-document-block-id="${destinationBlock.id}"]`);
  dragTarget.getBoundingClientRect = () => new browser.DOMRect(600, 100, 500, 160);
  const dragData = new Map<string, string>();
  const blockTransfer = {
    effectAllowed: "", dropEffect: "", files: [],
    get types() { return [...dragData.keys()]; },
    setData(type: string, value: string) { dragData.set(type, value); },
    getData(type: string) { return dragData.get(type) ?? ""; },
  };
  for (const [target, type] of [[dragSource, "dragstart"], [dragTarget, "dragover"], [dragTarget, "drop"]] as const) {
    const event = new browser.Event(type, { bubbles: true, cancelable: true });
    Object.defineProperties(event, { dataTransfer: { value: blockTransfer }, clientX: { value: 650 }, clientY: { value: 110 } });
    await act(async () => target.dispatchEvent(event));
  }
  await settle();
  assert.equal(latest.activeConversationId, sideId);
  const destinationContents = latest.conversations[sideId].document!.blocks.map((block) => block.content);
  assert.deepEqual(destinationContents.slice(0, 2), [draggedBlock.content, destinationBlock.content], "Dropping in the upper half inserts before the chosen destination block.");
  assert.equal(destinationContents.filter((content) => content === draggedBlock.content).length, 1);
  assert(!latest.conversations[mainId].document!.blocks.some((block) => block.content === draggedBlock.content));
  assert.deepEqual(relationships(latest), relationshipsBeforeMove);
  checks.push("native block dragging transfers across visible document panes at the chosen insertion point without changing their relationships");

  const transferredState = structuredClone(latest);
  await act(async () => root.render(null));
  browser.localStorage.setItem(getStateStorageKey(billingUser.id), JSON.stringify(transferredState));
  await act(async () => root.render(createElement(WorkspaceApp, props)));
  await settle();
  assert.deepEqual(latest.conversations[sideId].document, transferredState.conversations[sideId].document);
  assert.deepEqual(latest.conversations.unrelated.document, transferredState.conversations.unrelated.document);
  assert(latest.conversations[mainId].document!.blocks.every((block) => !block.content.trim()));
  assert(editor(mainId).isEditable);
  assert.deepEqual(relationships(latest), relationshipsBeforeMove);
  checks.push("reopening retains moved block formatting and destination order while the emptied source stays writable");
  // Exercise the real stream controller and document update path during a drag.
  await act(async () => editor(mainId).commands.insertContent("Resize while writing."));
  await settle();
  const streamBlockGrip = pane(mainId).querySelector(".rich-document-grip");
  if (streamBlockGrip.getAttribute("aria-expanded") !== "true") await click(streamBlockGrip);
  await click(pane(mainId).querySelector(".rich-document-ask"));
  await act(async () => {
    const prompt = pane(mainId).querySelector('[aria-label="AI prompt"]');
    Object.getOwnPropertyDescriptor(browser.HTMLTextAreaElement.prototype, "value")!.set!.call(prompt, "Continue this document");
    prompt.dispatchEvent(new browser.Event("input", { bubbles: true }));
  });
  await act(async () => pane(mainId).querySelector(".document-ai-composer").dispatchEvent(new browser.Event("submit", { bubbles: true, cancelable: true })));
  assert.equal(typeof streamDelta!, "function");
  async function emitText(delta: string) {
    await act(async () => { streamDelta(delta); await new Promise((resolve) => setTimeout(resolve, 45)); });
    await settle();
  }
  await emitText("Streaming response");
  for (const id of [mainId, nestedId]) {
    const before = documentWidths();
    const handle = resizeHandle(id, "right");
    const pointerId = ++resizePointerId;
    await act(async () => handle.dispatchEvent(new browser.PointerEvent("pointerdown", {
      button: 0, isPrimary: true, pointerId, clientX: 500, bubbles: true, cancelable: true,
    })));
    await act(async () => browser.dispatchEvent(new browser.PointerEvent("pointermove", { pointerId, clientX: 580, bubbles: true, cancelable: true })));
    assertOnlyPaneWidth(before, id, before[id] + 80);
    await emitText(" during resize");
    assertOnlyPaneWidth(before, id, before[id] + 80);
    await act(async () => browser.dispatchEvent(new browser.PointerEvent("pointerup", { pointerId, clientX: 580, bubbles: true, cancelable: true })));
    await emitText(" after resize");
    assertOnlyPaneWidth(before, id, before[id] + 80);
    assert.equal(latest.conversations[mainId].documentLayout?.widthsById?.[id], before[id] + 80);
  }
  const widthsDuringStream = documentWidths();
  const savedDuringStream = structuredClone(latest);
  const refreshedDuringStream = structuredClone(latest);
  delete refreshedDuringStream.conversations[mainId].documentLayout!.widthsById;
  await act(async () => publishVaultState(refreshedDuringStream));
  await emitText(" after content refresh");
  assert.deepEqual(documentWidths(), widthsDuringStream, "A content snapshot with older layout metadata cannot reset this session's explicit document sizes.");
  // A canceled second drag restores the retained choice, even while the
  // synchronized snapshot still carries the older default size.
  await act(async () => resizeHandle(mainId, "right").dispatchEvent(new browser.PointerEvent("pointerdown", {
    button: 0, isPrimary: true, pointerId: 1200, clientX: 500, bubbles: true, cancelable: true,
  })));
  await act(async () => browser.dispatchEvent(new browser.PointerEvent("pointermove", { pointerId: 1200, clientX: 550, bubbles: true, cancelable: true })));
  await act(async () => browser.dispatchEvent(new browser.KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true })));
  assert.deepEqual(documentWidths(), widthsDuringStream);
  await act(async () => publishVaultState({ ...latest, conversations: { ...latest.conversations, [mainId]: {
    ...latest.conversations[mainId], documentLayout: savedDuringStream.conversations[mainId].documentLayout,
  } } }));
  await act(async () => finishStream());
  await settle();
  assert.deepEqual(documentWidths(), widthsDuringStream);
  checks.push("root and side document widths survive deltas during a drag, after release, and after generation completes");

  await click(sidebar(latest.conversations[sideId].title));
  const savedSide = structuredClone(latest.conversations[sideId]);
  const controls = pane(sideId).querySelector('.document-header-toolbar');
  assert(controls.firstElementChild.classList.contains('document-minimize-button'));
  assert(controls.lastElementChild.classList.contains('document-close-button'));
  await click(controls.querySelector('.document-minimize-button'));
  assert(!panes().includes(sideId));
  assert.equal(await breadcrumbTag(sideId), 'Minimized');
  await click(restoreButton(mainId, savedSide.title));
  assert.equal(latest.activeConversationId, sideId);
  await click(pane(sideId).querySelector('.document-close-button'));
  assert(!panes().includes(sideId));
  assert.equal(await breadcrumbTag(sideId), null, "A closed document is neither open nor minimized.");
  assert(!getDocumentWorkspace(latest.conversations, mainId).minimizedIds.includes(sideId));
  assert.deepEqual(latest.conversations[sideId], savedSide);
  assert(sidebar(savedSide.title));
  await click((await childItems(pane(mainId))).find((button) => button.textContent === savedSide.title));
  assert(panes().includes(sideId));
  checks.push('header minimize keeps the document minimized, close hides it without deleting, and Children reopens the saved document');

  await menuAction(sideId, 'Close document');
  assert(!panes().includes(sideId));
  assert(getDocumentWorkspace(latest.conversations, mainId).closedIds.includes(sideId));
  await click(sidebar(savedSide.title));
  await menuAction(sideId, 'Pin document');
  await click(dockPane(sideId).querySelector('.document-close-button'));
  assert.equal(container.querySelector(`[data-dock-document-id="${sideId}"]`), null);
  assert(!panes().includes(sideId));
  assert(getDocumentWorkspace(latest.conversations, mainId).closedIds.includes(sideId));
  assert.deepEqual(latest.conversations[sideId], savedSide);
  await click(sidebar(savedSide.title));
  await menuAction(sideId, 'Pin document');
  await click(dockPane(sideId).querySelector('.document-minimize-button'));
  assert.equal(container.querySelector(`[data-dock-document-id="${sideId}"]`), null);
  assert(getDocumentWorkspace(latest.conversations, mainId).minimizedIds.includes(sideId));
  assert.equal(await breadcrumbTag(sideId), 'Minimized');
  await click(restoreButton(mainId, savedSide.title));
  assert(pane(sideId));
  checks.push('document menus close documents and pinned pane minimize and close actions preserve the saved document');

  const savedDocuments = Object.fromEntries(Object.values(latest.conversations).map((document) => [document.id, structuredClone({ document: document.document, parentId: document.parentId, childIds: document.childIds })]));
  await menuAction(sideId, 'Pin document');
  const openIds = [...panes(), ...[...container.querySelectorAll('[data-dock-document-id]')].map((node) => node.getAttribute('data-dock-document-id'))];
  assert(openIds.includes(sideId) && openIds.includes(mainId));
  await click(element('[aria-label="Document views"]'));
  await click([...browser.document.querySelectorAll('[role="menuitem"]')].find((node) => node.textContent?.trim() === 'Minimize all documents'));
  assert.deepEqual(panes(), []);
  assert.equal(container.querySelector('[data-dock-document-id]'), null);
  const afterMinimize = getDocumentWorkspace(latest.conversations, mainId);
  assert(openIds.every((id) => afterMinimize.minimizedIds.includes(id!)), "Minimize all keeps every open document, pins included, as minimized.");
  await click(element('[aria-label="Document views"]'));
  assert([...browser.document.querySelectorAll('[role="menuitem"]')].find((node) => node.textContent?.trim() === 'Minimize all documents')?.hasAttribute('disabled'));
  await click([...browser.document.querySelectorAll('[role="menuitem"]')].find((node) => node.textContent?.trim() === 'Close all documents'));
  const afterClose = getDocumentWorkspace(latest.conversations, mainId);
  assert.deepEqual(afterClose.minimizedIds, [], "Close all leaves nothing minimized.");
  assert(openIds.every((id) => afterClose.closedIds.includes(id!)));
  assert.deepEqual(panes(), []);
  await click(sidebar(savedSide.title));
  assert(pane(sideId));
  checks.push('views menu minimizes all panes including pins while keeping them minimized, then closes them and allows reopening');

  await click(sidebar('Unrelated project'));
  await menuAction('unrelated', 'Pin document');
  await click(sidebar(savedSide.title));
  await focusPane('unrelated');
  assert.equal(latest.activeConversationId, 'unrelated');
  assert(dockPane('unrelated'));
  await click(element('[aria-label="Document views"]'));
  await click([...browser.document.querySelectorAll('[role="menuitem"]')].find((node) => node.textContent?.trim() === 'Close all documents'));
  assert.equal(container.querySelector('[data-dock-document-id]'), null);
  assert.deepEqual(panes(), []);
  assert.equal(latest.rootId, mainId, 'Closing a focused foreign pin keeps the current workspace empty.');
  for (const [id, saved] of Object.entries(savedDocuments)) {
    const document = latest.conversations[id];
    assert.deepEqual({ document: document.document, parentId: document.parentId, childIds: document.childIds }, saved);
  }
  await click(element('[aria-label="Document views"]'));
  for (const name of ['Close all documents', 'Minimize all documents']) {
    assert([...browser.document.querySelectorAll('[role="menuitem"]')].find((node) => node.textContent?.trim() === name)?.hasAttribute('disabled'));
  }
  checks.push('close all includes foreign pinned documents without changing family or deleting content and relationships');
  console.log(JSON.stringify({ checks }));
} finally {
  await act(async () => root.unmount());
  await browser.happyDOM.close();
}
