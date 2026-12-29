// Explore's bar, a topic's choices and the document menu's View mode, clicked through in a DOM (thread "Redesign the map's bars for the phone").
import assert from "node:assert/strict";
import { Window } from "happy-dom";

const browser = new Window({ url: "http://map-bars.test" });
for (const name of ["window", "document", "navigator", "HTMLElement", "HTMLInputElement", "Element", "Node", "Event", "MouseEvent", "PointerEvent", "KeyboardEvent"]) {
  Object.defineProperty(globalThis, name, { configurable: true, value: name === "window" ? browser : (browser as any)[name] });
}
(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
const { act, createElement } = await import("react");
const { createRoot } = await import("react-dom/client");
const { emptyExploration } = await import("../../client/src/lib/mapExploration");
const { addRoot, explorerStorageKey } = await import("../../client/src/lib/topicExplorer");
const { default: TopicExplorer } = await import("../../client/src/components/TopicExplorer");
const { default: DocumentMenu } = await import("../../client/src/components/DocumentMenu");
const { createMainConversation } = await import("../../client/src/initialState");

const topic = { id: "Q1", aliases: [], label: "Systems design", description: "Designing systems", wikidataUrl: "https://www.wikidata.org/wiki/Q1",
  wikipediaUrl: "https://en.wikipedia.org/wiki/Systems_design", retrievedAt: "2026-12-28T10:00:00.000Z" };
browser.localStorage.setItem(explorerStorageKey("bars"), JSON.stringify(addRoot(emptyExploration(), topic, { id: "explore-1", title: "Systems design", createdAt: "2026-12-28T10:00:00.000Z" })));

const container = browser.document.createElement("div");
browser.document.body.append(container);
const root = createRoot(container as unknown as Element);
const checks: string[] = [];
let closed = 0;
const picked: string[] = [];
const one = (selector: string): any => container.querySelector(selector);
const all = (selector: string): any[] => [...container.querySelectorAll(selector)];
const words = (selector: string) => all(selector).map((node) => node.textContent.trim());
function button(label: string, within: any = browser.document): any {
  const result = [...within.querySelectorAll("button")].find((node: any) => node.textContent.trim() === label);
  assert(result, `Missing button: ${label}`);
  return result;
}
async function click(node: any) { assert(node, "Nothing to click"); await act(async () => node.click()); }
async function key(node: any, value: string) {
  await act(async () => node.dispatchEvent(new browser.KeyboardEvent("keydown", { key: value, bubbles: true, cancelable: true })));
}

try {
  await act(async () => root.render(createElement(TopicExplorer, {
    workspaceKey: "bars", savedTopics: {}, mapTitles: [], documents: [{ id: "d1", title: "A note" }], onKeep: () => ({}), onOpenDocument: () => {},
    onClose: () => { closed += 1; }, renderDocument: () => null, leading: createElement("span", { "data-tabs": "map" }, "tabs"),
  })));
  assert.equal(all(".topic-explorer-node").length, 1);

  // Search: one button that opens the field wide, with the keyboard's focus in it; Cancel puts it away.
  const search = () => one(".topic-explorer-search.can-expand");
  assert.equal(search().classList.contains("is-expanded"), false);
  await click(one(".topic-explorer-search-open"));
  assert.equal(search().classList.contains("is-expanded"), true);
  assert.equal(browser.document.activeElement, one(".topic-explorer-search.can-expand input"));
  assert(one(".topic-explorer-results"), "Suggestions show as soon as the search opens");
  await click(one(".topic-explorer-search-cancel"));
  assert.equal(search().classList.contains("is-expanded"), false);
  assert.equal(one(".topic-explorer-results"), null);
  await click(one(".topic-explorer-search-open"));
  await key(one(".topic-explorer-search.can-expand input"), "Escape");
  assert.equal(search().classList.contains("is-expanded"), false);
  assert.equal(closed, 0);
  checks.push("search opens wide with focus in the field, and Cancel or Escape closes it");

  // A topic's choices each carry a name, for the phone's list.
  await click(one(".topic-explorer-node"));
  const names = words(".topic-explorer-menu.is-bar .topic-explorer-menu-word");
  assert.deepEqual(names, ["Add linked topicsFrom this article on Wikipedia", "Sub-topics from AINeeds a membership with AI turned on", "Walk from hereFollows Wikipedia links for a few steps",
    "Save to my mapAdds a note to your vault", "Read on Wikipedia", "Remove from this map"]);
  await key(one(".topic-explorer-menu.is-bar"), "Escape");
  assert.equal(one(".topic-explorer-menu.is-bar"), null);
  checks.push("a topic's choices are named");

  // Escape with nothing open stays in Explore: it is a tab now.
  await key(one(".topic-explorer-canvas"), "Escape");
  assert.equal(closed, 0);
  checks.push("Escape does not leave Explore when it is a tab");

  // More opens and closes; Clear this map empties the map and Undo puts it back.
  const tools = () => one(".topic-explorer-tools");
  await click(one(".topic-explorer-more"));
  assert.equal(tools().classList.contains("is-open"), true);
  assert.equal(one(".topic-explorer-more").getAttribute("aria-expanded"), "true");
  await click(button("Clear this map", container));
  assert.equal(all(".topic-explorer-node").length, 0);
  // An empty map has nothing for the bar to do: no Layout, no Clear, so no More either.
  assert.equal(tools(), null);
  assert.equal(one(".topic-explorer-clear"), null);
  assert.match(one(".topic-explorer-status").textContent, /Map cleared\. Saved notes and saved walks stay\./u);
  await click(button("Undo", one(".topic-explorer-status")));
  assert.deepEqual(words(".topic-explorer-node strong"), ["Systems design"]);
  assert.equal(one(".topic-explorer-status"), null);
  checks.push("Clear this map empties the map and Undo brings the topic back");

  // The cleared map is what the device keeps, and the restored one after Undo.
  await new Promise((resolve) => setTimeout(resolve, 600));
  assert.equal(Object.keys(JSON.parse(browser.localStorage.getItem(explorerStorageKey("bars"))!).items).length, 1);
  checks.push("the restored map is saved on the device again");

  // The document menu lists the modes while the header's own button is put away.
  await act(async () => root.unmount());
  const menuRoot = createRoot(container as unknown as Element);
  await act(async () => menuRoot.render(createElement(DocumentMenu, {
    conversation: { ...createMainConversation({ id: "main" }), title: "Research notes" },
    viewModes: { current: "write", offered: ["write", "read", "language"], onPick: (mode: string) => { picked.push(mode); } },
  })));
  await click(one(".document-menu-trigger"));
  const radios = [...browser.document.querySelectorAll('[role="menu"] [role="menuitemradio"]')] as any[];
  assert.deepEqual(radios.map((node) => `${node.textContent.replace("✓", "").trim()}:${node.getAttribute("aria-checked")}`), ["Write:true", "Read:false", "Language:false"]);
  assert.match(browser.document.querySelector('[role="menu"]')!.textContent, /View mode/u);
  await click(radios[1]);
  assert.deepEqual(picked, ["read"]);
  assert.equal(browser.document.querySelector('[role="menu"]'), null);
  checks.push("the document menu lists the view modes and picks one");

  console.log(JSON.stringify({ checks }));
  process.exit(0);
} catch (error) {
  console.error(error);
  process.exit(1);
}
