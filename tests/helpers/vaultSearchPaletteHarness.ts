import assert from "node:assert/strict";
import { Window } from "happy-dom";
import type { Conversation } from "../../client/src/types";
import type { VaultIndexEntry } from "../../client/src/lib/vaultTypes";

const browser = new Window({ url: "http://vault-search.test" });
for (const name of ["window", "document", "navigator", "HTMLElement", "HTMLInputElement", "Element", "Node", "Text", "NodeFilter", "Document", "DocumentFragment", "MutationObserver", "Event", "MouseEvent", "PointerEvent", "KeyboardEvent", "FocusEvent", "getComputedStyle"]) {
  const value = name === "window" ? browser : (browser as any)[name];
  if (value !== undefined) Object.defineProperty(globalThis, name, { configurable: true, value: name === "getComputedStyle" ? value.bind(browser) : value });
}
(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
const { act, createElement, useState } = await import("react");
const { createRoot } = await import("react-dom/client");
const { default: VaultSearchPalette } = await import("../../client/src/components/VaultSearchPalette");
const { createLocalVaultSearchProvider, createVaultSearchProvider } = await import("../../client/src/lib/vaultSearch");

const at = "2026-10-06T10:00:00Z";
const chat = (id: string, title: string, content: string, updatedAt = at, extra: Partial<Conversation> = {}) => ({
  id, title, branchAnchor: null, childIds: [], parentId: null, serviceId: "backend-services", modelId: "auto", createdAt: updatedAt, updatedAt,
  messages: [{ id: `${id}-m`, role: "assistant", content, createdAt: updatedAt }], ...extra,
}) as Conversation;
const conversations: Record<string, Conversation> = {
  heat: chat("heat", "Urban heat draft", "Shade changes the picture at street level."),
  trees: chat("trees", "Trees vs. shade sails", "## Why sails fall short\n\n**Fabric** shade only blocks light.\n\n- canopy\n- sails", "2026-10-07T10:00:00Z", { parentId: "heat" }),
};
const cloudDocuments: VaultIndexEntry[] = [{ path: "school.md", id: "school", type: "conversation", kind: "chat", title: "Shade structures for the school yard", revision: "1", updated: "2025-03-12T10:00:00Z" }];
let provider = createLocalVaultSearchProvider(() => ({ conversations, cloudDocuments }));
const opened: string[] = [];
let explored = 0;
let queryChanges = 0;
const kept: string[] = [];
let setOpen!: (value: boolean) => void;
let extra: Record<string, unknown> = {};

function Host() {
  const [open, updateOpen] = useState(false), [query, setQuery] = useState("");
  setOpen = updateOpen;
  return createElement(VaultSearchPalette, {
    isOpen: open, onClose() { updateOpen(false); }, query, onQueryChange(value: string) { queryChanges++; setQuery(value); }, provider, conversations,
    currentConversationId: "heat", currentFamilyTitle: "Urban heat draft",
    onOpenDocument(hit, mode) { opened.push(`${mode}:${hit.target.kind === "cloud" ? hit.target.path : hit.target.conversationId}`); updateOpen(false); },
    onOpenPassage(hit, mode) { opened.push(`${mode}:passage:${hit.conversationId}`); updateOpen(false); },
    onExplore() { explored++; },
    onKeepOpen(query, scope) { kept.push(`${scope}:${query}`); updateOpen(false); },
    ...extra,
  });
}
const container = browser.document.createElement("div"); browser.document.body.append(container);
const root = createRoot(container as unknown as Element);
const dialog = () => browser.document.querySelector<HTMLElement>('[role="dialog"]');
const input = () => dialog()!.querySelector<HTMLInputElement>('input[type="search"]')!;
const rows = () => [...dialog()!.querySelectorAll<HTMLElement>(".vault-search-row")];
const selectedTitle = () => dialog()!.querySelector(".vault-search-row.is-selected .vault-search-row-title")?.textContent;
const type = async (value: string) => { await act(async () => { Object.getOwnPropertyDescriptor(browser.HTMLInputElement.prototype, "value")!.set!.call(input(), value); input().dispatchEvent(new browser.Event("input", { bubbles: true })); });
  // The palette waits for a short pause in typing before it searches.
  await act(async () => { await new Promise((resolve) => setTimeout(resolve, 200)); }); };
const key = async (value: string, init: Record<string, boolean> = {}) => { await act(async () => { input().dispatchEvent(new browser.KeyboardEvent("keydown", { key: value, bubbles: true, cancelable: true, ...init })); }); };
const checks: string[] = [];

await act(async () => { root.render(createElement(Host)); });
await act(async () => { setOpen(true); });
assert.equal(browser.document.activeElement, input());
assert.deepEqual(rows().map((row) => row.querySelector(".vault-search-row-title")?.textContent), ["Trees vs. shade sails", "Urban heat draft"]);
checks.push("opens focused on the box with recent documents");

await type("shade");
const titles = rows().map((row) => row.querySelector(".vault-search-row-title")?.textContent).filter(Boolean);
// A quick find by title comes first (a title starting with the words before one only holding them); then,
// Obsidian style, every document whose text matches, A to Z, with its match count and matching lines.
// A document found only by its title is not listed twice.
assert.deepEqual(titles, ["Shade structures for the school yardIn cloud", "Trees vs. shade sails", "Trees vs. shade sails1", "Urban heat draft1"]);
assert.deepEqual([...dialog()!.querySelectorAll(".vault-search-section")].map((section) => section.firstElementChild?.textContent), ["Titles", "2 documents"]);
assert.equal(dialog()!.querySelectorAll(".vault-search-row.is-line .vault-search-snippet").length, 2, "Each loaded document lists its matching line under it.");
assert.equal(selectedTitle(), "Shade structures for the school yardIn cloud", "The first result is selected.");
assert(dialog()!.querySelector(".vault-search-preview")?.textContent?.includes("still in your cloud vault"));
checks.push("title matches come first, then each document whose text matches, A to Z, with its matching lines");

await key("ArrowDown");
assert.equal(selectedTitle(), "Trees vs. shade sails");
const preview = dialog()!.querySelector<HTMLElement>(".vault-search-preview-document")!;
assert(preview, "A loaded document is previewed as rendered Markdown.");
assert.equal(preview.querySelector("h2")?.textContent, "Why sails fall short");
assert.equal(preview.querySelector("strong")?.textContent, "Fabric");
assert.deepEqual([...preview.querySelectorAll("li")].map((item) => item.textContent), ["canopy", "sails"]);
assert(!preview.textContent?.includes("**") && !preview.textContent?.includes("## "), "No raw Markdown syntax in the preview.");
assert.equal(preview.querySelectorAll(".cm-live-rendered-block").length, 3, "Each block renders like a Live Preview line.");
assert.equal(preview.querySelector("mark")?.textContent, "shade", "Search terms stay highlighted.");
checks.push("the preview shows the document in Live Preview, not raw Markdown");

await key("ArrowUp");
await key("Enter");
assert.deepEqual(opened, ["here:school.md"]);
assert.equal(dialog(), null);
checks.push("arrow keys move the selection and Enter opens here");

await act(async () => { setOpen(true); });
assert.equal(input().value, "shade", "The last search is kept for the next Cmd+K.");
await key("ArrowDown"); await key("ArrowDown"); await key("ArrowDown");
await key("Enter", { metaKey: true });
assert.equal(opened.at(-1), "beside:passage:trees", "The line under a document opens that document at the line.");
checks.push("Cmd+Enter opens a passage beside");

await act(async () => { setOpen(true); });
const familyChip = [...dialog()!.querySelectorAll<HTMLButtonElement>(".vault-search-scopes button")].find((button) => button.textContent === "In Urban heat draft")!;
await act(async () => { familyChip.click(); });
assert.equal(familyChip.getAttribute("aria-pressed"), "true");
assert(!rows().some((row) => row.textContent?.includes("school yard")), "Cloud documents have no family yet, so the family scope leaves them out.");
await type("zzzz");
assert(dialog()!.querySelector(".vault-search-empty")?.textContent?.includes("Try Anywhere"));
checks.push("scopes narrow results and an empty result says what to try");

await act(async () => { [...dialog()!.querySelectorAll<HTMLButtonElement>(".vault-search-explore")].find((button) => button.textContent === "Filters and connections")!.click(); });
assert.equal(explored, 1);
await key("Escape");
assert.equal(dialog(), null);
checks.push("filters and connections stay one click away, Escape closes");

// Typing stays inside the search box: the workspace hears the query only when search hands off or closes.
await act(async () => { setOpen(true); });
assert.equal(input().value, "zzzz", "The last search is still there when search opens again.");
const changesBefore = queryChanges;
for (const value of ["s", "sh", "sha", "shad"]) await type(value);
assert.equal(queryChanges, changesBefore, "Keystrokes do not redraw the workspace.");
await key("Escape");
assert.equal(queryChanges, changesBefore + 1);
await act(async () => { setOpen(true); });
assert.equal(input().value, "shad");
await key("Escape");
checks.push("typing redraws only the search box and the query is kept on close");

await act(async () => { setOpen(true); });
await type("shade");
await key("Enter", { shiftKey: true });
assert.equal(kept.at(-1), "family:shade", "The scope chosen earlier carries over.");
assert.equal(dialog(), null);
checks.push("Shift+Enter keeps the results open");

// The server streams passages from documents that are not on this device.
let finishCloud!: () => void;
provider = createVaultSearchProvider(() => ({ conversations, cloudDocuments }), async (_query, _options, onEvent) => {
  onEvent({ type: "documents", results: [] });
  await new Promise<void>((resolve) => { finishCloud = resolve; });
  onEvent({ type: "passages", source: "documents", results: [{ id: "porch", path: "porch.md", title: "Porch ideas", source: "document",
    snippet: "a deep shade over the steps", match: { start: 7, end: 12 }, position: { blockId: "b1", start: 7, end: 12 }, updated: "2026-10-08T10:00:00Z" }] });
  onEvent({ type: "done", revision: 3 });
});
await act(async () => { root.render(createElement(Host)); setOpen(true); });
await act(async () => { [...dialog()!.querySelectorAll<HTMLButtonElement>(".vault-search-scopes button")].find((button) => button.textContent === "Anywhere")!.click(); });
await type("steps");
assert(dialog()!.querySelector(".vault-search-empty")?.textContent?.includes("Searching your whole vault"), "No premature 'nothing matches' while the server is still searching.");
await act(async () => { await new Promise((resolve) => setTimeout(resolve, 200)); finishCloud(); await new Promise((resolve) => setTimeout(resolve, 0)); });
assert(selectedTitle()?.startsWith("Porch ideasIn cloud"), "The cloud passage is listed and marked as still in the cloud.");
assert(dialog()!.querySelector(".vault-search-preview")?.textContent?.includes("still in your cloud vault"));
await key("ArrowDown");
assert.equal(dialog()!.querySelector(".vault-search-row.is-selected.is-line .vault-search-snippet")?.textContent, "a deep shade over the steps", "Its matching line is listed under it.");
await key("Enter");
assert.equal(opened.at(-1), "here:passage:porch");
checks.push("passages the server finds in cloud documents stream in and open");

// The search index adds its best matches by meaning, ranked, ahead of the exact-word passages.
provider = createVaultSearchProvider(() => ({ conversations, cloudDocuments }), async (_query, _options, onEvent) => {
  onEvent({ type: "related", results: [{ id: "trees", sourceKind: "conversation", kind: "chat", title: "Trees vs. shade sails", heading: null,
    snippet: "Fabric shade only blocks light.", blockId: null, pageNumber: null, passageIndex: 1, updatedAt: "2026-10-07T10:00:00Z", matched: "meaning" }] });
  onEvent({ type: "done", revision: 3 });
});
await act(async () => { root.render(createElement(Host)); setOpen(true); });
await type("cooling streets");
await act(async () => { await new Promise((resolve) => setTimeout(resolve, 200)); });
const sections = [...dialog()!.querySelectorAll(".vault-search-section")].map((section) => section.firstElementChild?.textContent);
assert.deepEqual(sections, ["Best matches"]);
assert.equal(selectedTitle(), "Trees vs. shade sailsRelated by meaning");
await key("Enter");
assert.equal(opened.at(-1), "here:passage:trees");
checks.push("best matches by meaning are listed first and open");

// The vault changing under an open search hands it a new provider, which searches again. What is shown
// stays put until the new search is whole, instead of dropping back to this device's results first.
let finishAgain!: () => void;
const relatedOnly = (wait: boolean) => createVaultSearchProvider(() => ({ conversations, cloudDocuments }), async (_query, _options, onEvent) => {
  onEvent({ type: "related", results: [{ id: "trees", sourceKind: "conversation", kind: "chat", title: "Trees vs. shade sails", heading: null,
    snippet: "Fabric shade only blocks light.", blockId: null, pageNumber: null, passageIndex: 1, updatedAt: "2026-10-07T10:00:00Z", matched: "meaning" }] });
  if (wait) await new Promise<void>((resolve) => { finishAgain = resolve; });
  onEvent({ type: "done", revision: 4 });
});
const sectionNames = () => [...dialog()!.querySelectorAll(".vault-search-section")].map((section) => section.firstElementChild?.textContent);
provider = relatedOnly(false);
await act(async () => { root.render(createElement(Host)); setOpen(true); });
await act(async () => { await new Promise((resolve) => setTimeout(resolve, 200)); });
assert.deepEqual(sectionNames(), ["Best matches"]);
provider = relatedOnly(true);
await act(async () => { root.render(createElement(Host)); });
for (let tick = 0; tick < 4; tick++) {
  await act(async () => { await new Promise((resolve) => setTimeout(resolve, 40)); });
  assert.deepEqual(sectionNames(), ["Best matches"], "Results never flicker back to this device's alone while the same search runs again.");
}
await act(async () => { finishAgain(); await new Promise((resolve) => setTimeout(resolve, 0)); });
assert.deepEqual(sectionNames(), ["Best matches"]);
checks.push("searching again for the same words keeps the results steady");

// Ask AI is part of search: first with nothing typed, and it asks what was typed.
const asked: string[] = [];
extra = { askTitle: "Urban heat draft", onAskAboutDocument(question: string) { asked.push(question); } };
provider = createLocalVaultSearchProvider(() => ({ conversations, cloudDocuments }));
await act(async () => { root.render(createElement(Host)); setOpen(true); });
await type("");
assert.equal(selectedTitle(), "✦ Ask AI about “Urban heat draft”", "With nothing typed, Ask AI comes first.");
await type("why does shade help?");
assert(rows().some((row) => row.textContent?.includes("Ask AI about “Urban heat draft”")));
assert.equal(selectedTitle(), "✦ Ask AI about “Urban heat draft”", "A question puts Ask AI first.");
await key("Enter");
assert.deepEqual(asked, ["why does shade help?"]);
checks.push("Ask AI about the open document lives in search");

// Explore any topic (the Map's magnifier opens this search): AI first, then Wikipedia articles; picking one hands it on.
const realFetch = globalThis.fetch;
globalThis.fetch = (async () => new Response(JSON.stringify({ query: { pages: [{ index: 1, title: "Autophagy", description: "Process of cells digesting parts of themselves", pageprops: { wikibase_item: "Q288322" } }] } }),
  { status: 200, headers: { "content-type": "application/json" } })) as typeof fetch;
const picked: string[] = [];
extra = { onExploreTopic(topic: { id: string; label: string }, via: string) { picked.push(`${via}:${topic.id}:${topic.label}`); }, canExploreWithAI: true };
await act(async () => { root.render(createElement(Host)); setOpen(true); });
await type("autophagy");
await act(async () => { await new Promise((resolve) => setTimeout(resolve, 400)); });
assert(sectionNames().includes("Explore any topic"), "Search lists public topics under Explore any topic.");
const topicRows = rows().filter((row) => row.querySelector(".vault-search-topic-title"));
assert.deepEqual(topicRows.map((row) => row.querySelector(".vault-search-row-title")?.textContent), ["✦Explore “autophagy” with AI", "WAutophagy"]);
await act(async () => { topicRows[1].click(); });
assert.deepEqual(picked, ["wikipedia:Q288322:Autophagy"]);
await act(async () => { topicRows[0].isConnected ? topicRows[0].click() : rows().find((row) => row.textContent?.includes("with AI"))!.click(); });
assert.equal(picked[1], "ai:ai:autophagy:autophagy");
globalThis.fetch = realFetch;
checks.push("Explore any topic lists AI and Wikipedia topics and hands the picked one on");

await act(async () => { root.unmount(); });
console.log(JSON.stringify({ checks }));
