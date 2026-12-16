import assert from "node:assert/strict";
import { Window } from "happy-dom";
import { createMarginDocument } from "@margin-chat/workspace-contracts";
import type { Conversation } from "../../client/src/types";

const browser = new Window({ url: "http://family-tree-map.test" });
for (const name of ["window", "document", "navigator", "localStorage", "HTMLElement", "Element", "Node", "Text", "Event", "MouseEvent", "PointerEvent", "KeyboardEvent", "getComputedStyle"]) {
  const value = name === "window" ? browser : (browser as any)[name];
  if (value !== undefined) Object.defineProperty(globalThis, name, { configurable: true, value: name === "getComputedStyle" ? value.bind(browser) : value });
}
(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
const { createMainConversation, createSideConversation } = await import("../../client/src/initialState");
const { act, createElement } = await import("react");
const { createRoot } = await import("react-dom/client");
const { default: FamilyTreeMap } = await import("../../client/src/components/FamilyTreeMap");

const date = "2026-10-01T12:00:00.000Z";
const titled = (conversation: Conversation, title: string): Conversation => ({ ...conversation, title });
const main = titled(createMainConversation({ id: "main", createdAt: date }), "The C book");
const pointers = titled(createSideConversation({ id: "pointers", sourceConversation: main, createdAt: date }), "Pointers, explained");
const arrays = titled(createSideConversation({ id: "arrays", sourceConversation: pointers, createdAt: date }), "Arrays vs pointers");
const decay = titled(createSideConversation({ id: "decay", sourceConversation: arrays, createdAt: date }), "Decay rules");
const note = { ...createMarginDocument(main, { id: "getchar", content: "Why getchar?", createdAt: date, updatedAt: date }, "getchar"), title: "Why getchar?" } as Conversation;
const other = titled(createMainConversation({ id: "other", createdAt: date }), "Rust book");
main.childIds = [pointers.id, note.id];
pointers.childIds = [arrays.id];
arrays.childIds = [decay.id];
const conversations = Object.fromEntries([main, pointers, arrays, decay, note, other].map((item) => [item.id, item]));

const container = browser.document.createElement("div");
browser.document.body.appendChild(container);
const root = createRoot(container as unknown as Element);
const opened: string[] = [];
const checks: string[] = [];
const titles = () => [...container.querySelectorAll(".family-tree-title")].map((item: any) => item.textContent);
const item = (id: string): any => container.querySelector(`[data-tree-document-id="${id}"]`);
const rootTitle = () => container.querySelector(".family-tree-root-title")?.textContent ?? null;
async function click(target: any, init: MouseEventInit = {}) {
  assert(target, `Click target must exist after: ${checks.at(-1)}`);
  await act(async () => target.dispatchEvent(new browser.MouseEvent("click", { bubbles: true, ...init })));
}
try {
  await act(async () => root.render(createElement(FamilyTreeMap, { conversations, startId: "main", onOpen: (id: string) => opened.push(id) })));
  assert.equal(rootTitle(), "The C book", "The tree starts on the document the map is on.");
  assert.deepEqual(titles(), ["Pointers, explained", "Arrays vs pointers", "Why getchar?"], "Two levels start unfolded.");
  assert(item("getchar").classList.contains("is-note"), "Notes are marked as notes.");
  assert.equal(item("arrays").querySelector(".family-tree-count").textContent.trim(), "1 ▸", "A folded child shows how much is inside.");
  checks.push("the tree starts on the map's document with two levels unfolded");

  await click(item("arrays").querySelector(".family-tree-count"));
  assert.deepEqual(titles(), ["Pointers, explained", "Arrays vs pointers", "Decay rules", "Why getchar?"], "The count unfolds the next level.");
  await click(item("pointers").querySelector(":scope > .family-tree-row .family-tree-count"));
  assert.deepEqual(titles(), ["Pointers, explained", "Why getchar?"], "And folds it again.");
  checks.push("counts fold and unfold levels");

  await click(item("pointers").querySelector(".family-tree-title"));
  assert.deepEqual(opened, ["pointers"], "Tapping a title goes there.");
  await click(item("pointers").querySelector(".family-tree-title"), { altKey: true });
  assert.equal(rootTitle(), "Pointers, explained", "⌥-click puts it on top.");
  assert.deepEqual(opened, ["pointers"], "Focusing opens nothing.");
  assert.deepEqual([...container.querySelectorAll(".explore-library-crumbs button")].map((button: any) => button.textContent), ["All documents", "The C book"]);
  await click(item("arrays").querySelector(".family-tree-focus"));
  assert.equal(rootTitle(), "Arrays vs pointers");
  assert.deepEqual(titles(), ["Decay rules"]);
  await act(async () => item("decay").querySelector(".family-tree-row").dispatchEvent(new browser.MouseEvent("contextmenu", { bubbles: true, cancelable: true })));
  assert.equal(rootTitle(), "Decay rules", "Right-click puts it on top too.");
  assert(container.querySelector(".family-tree-empty"), "A document with nothing inside says so.");
  checks.push("Focus, ⌥-click and right-click put a document on top");

  await click([...container.querySelectorAll(".explore-library-crumbs button")].find((button: any) => button.textContent === "All documents"));
  assert.equal(rootTitle(), null, "All documents lists every main document.");
  assert.deepEqual(titles().sort(), ["Rust book", "The C book"]);
  assert.equal(item("main").querySelector(".family-tree-count").textContent.trim(), "2 ▸", "Main documents start folded.");
  checks.push("the path steps back up to every main document");
  console.log(JSON.stringify({ passed: true, checks }));
} finally {
  await act(async () => root.unmount());
  browser.close();
}
