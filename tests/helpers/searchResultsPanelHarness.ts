import assert from "node:assert/strict";
import { Window } from "happy-dom";
import type { Conversation } from "../../client/src/types";
import type { VaultIndexEntry } from "../../client/src/lib/vaultTypes";

const browser = new Window({ url: "http://search-results.test" });
for (const name of ["window", "document", "navigator", "HTMLElement", "HTMLInputElement", "Element", "Node", "Text", "NodeFilter", "Document", "DocumentFragment", "MutationObserver", "Event", "MouseEvent", "PointerEvent", "KeyboardEvent", "FocusEvent", "getComputedStyle"]) {
  const value = name === "window" ? browser : (browser as any)[name];
  if (value !== undefined) Object.defineProperty(globalThis, name, { configurable: true, value: name === "getComputedStyle" ? value.bind(browser) : value });
}
(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
const { act, createElement } = await import("react");
const { createRoot } = await import("react-dom/client");
const { default: SearchResultsPanel } = await import("../../client/src/components/SearchResultsPanel");
const { createLocalVaultSearchProvider } = await import("../../client/src/lib/vaultSearch");

const chat = (id: string, title: string, content: string, updatedAt: string, extra: Partial<Conversation> = {}) => ({
  id, title, branchAnchor: null, childIds: [], parentId: null, serviceId: "backend-services", modelId: "auto", createdAt: updatedAt, updatedAt,
  messages: [{ id: `${id}-m`, role: "assistant", content, createdAt: updatedAt }], ...extra,
}) as Conversation;
const conversations: Record<string, Conversation> = {
  heat: chat("heat", "Urban heat draft", "Shade changes the picture at street level.", "2026-10-06T10:00:00Z"),
  trees: chat("trees", "Trees vs. shade sails", "Fabric shade only blocks light.", "2026-10-07T10:00:00Z", { parentId: "heat" }),
  budget: chat("budget", "City budget", "Planting for shade competes with potholes.", "2024-11-20T10:00:00Z"),
};
const cloudDocuments: VaultIndexEntry[] = [{ path: "school.md", id: "school", type: "conversation", kind: "chat", title: "Shade structures for the school yard", revision: "1", updated: "2025-03-12T10:00:00Z" }];
const provider = createLocalVaultSearchProvider(() => ({ conversations, cloudDocuments }));
const opened: string[] = [];
let closed = 0;

const container = browser.document.createElement("div"); browser.document.body.append(container);
const root = createRoot(container as unknown as Element);
const panel = () => container.querySelector<HTMLElement>(".search-results-panel")!;
const buttonByText = (text: string) => [...panel().querySelectorAll<HTMLButtonElement>("button")].find((button) => button.textContent?.trim() === text)!;
const checks: string[] = [];

await act(async () => { root.render(createElement(SearchResultsPanel, {
  initialQuery: "shade", initialScope: "all", provider, currentConversationId: "heat",
  onOpenDocument(hit, mode) { opened.push(`${mode}:${hit.target.kind === "cloud" ? hit.target.path : hit.target.conversationId}`); },
  onOpenPassage(hit, mode) { opened.push(`${mode}:passage:${hit.conversationId}`); },
  onClose() { closed++; },
})); });
assert.equal(panel().querySelector("input")!.value, "shade");
const files = () => [...panel().querySelectorAll(".search-results-row.is-file .vault-search-file-name")].map((element) => element.textContent);
// Like Obsidian's search pane: each matching document once, by file name A to Z, its matching lines under it.
assert.deepEqual(files(), ["City budget", "Shade structures for the school yard", "Trees vs. shade sails", "Urban heat draft"]);
assert.equal(panel().querySelectorAll(".search-results-row.is-line").length, 3);
assert(panel().querySelector('[role="status"]')!.textContent?.startsWith("4 documents, 3 matches"));
checks.push("each matching document is listed once with its lines");

await act(async () => { buttonByText("2024").click(); });
assert.deepEqual(files(), ["City budget"]);
assert.equal(buttonByText("2024").getAttribute("aria-pressed"), "true");
await act(async () => { buttonByText("2024").click(); });
assert.equal(files().length, 4);
checks.push("the year bar narrows by year and clears on a second click");

const rows = () => [...panel().querySelectorAll<HTMLButtonElement>(".search-results-row")];
const trees = () => rows().find((row) => row.classList.contains("is-file") && row.textContent?.startsWith("Trees"))!;
await act(async () => { trees().click(); });
assert.equal(opened.at(-1), "beside:trees");
assert(trees().classList.contains("is-open"), "The opened result stays marked.");
await act(async () => { trees().dispatchEvent(new browser.MouseEvent("click", { bubbles: true, metaKey: true })); });
assert.equal(opened.at(-1), "here:trees");
const treesLine = trees().parentElement!.nextElementSibling!.querySelector<HTMLButtonElement>("button")!;
await act(async () => { treesLine.click(); });
assert.equal(opened.at(-1), "beside:passage:trees");
assert(panel(), "Results stay open after opening one.");
checks.push("a click opens beside, Cmd-click opens here, a line opens at that line, and results stay");

const select = panel().querySelector<HTMLSelectElement>("select")!;
await act(async () => { select.value = "modified-new"; select.dispatchEvent(new browser.Event("change", { bubbles: true })); });
assert.deepEqual(files(), ["Trees vs. shade sails", "Urban heat draft", "Shade structures for the school yard", "City budget"]);
await act(async () => { buttonByText("Collapse").click(); });
assert.equal(panel().querySelectorAll(".search-results-row.is-line").length, 0);
await act(async () => { panel().querySelector<HTMLButtonElement>('[aria-label="Close search results"]')!.click(); });
assert.equal(closed, 1);
checks.push("results sort like Obsidian, collapse to documents, and the panel closes");

await act(async () => { root.unmount(); });
console.log(JSON.stringify({ checks }));
