import { expect, test } from "bun:test";
import { cacheVaultCloudSearch, createLocalVaultSearchProvider, createVaultSearchProvider, relatedPassageHit, searchLocalVault, type LocalVaultSearchInput, type VaultCloudSearch, type VaultSearchResults } from "../client/src/lib/vaultSearch";
import type { VaultIndexEntry, VaultSearchEvent } from "../client/src/lib/vaultTypes";
import type { Conversation } from "../client/src/types";

const now = Date.parse("2026-10-08T12:00:00Z");
function chat(id: string, title: string, content: string, updatedAt: string, extra: Partial<Conversation> = {}): Conversation {
  return {
    id, title, branchAnchor: null, childIds: [], parentId: null, serviceId: "backend-services", modelId: "auto", createdAt: updatedAt, updatedAt,
    messages: [{ id: `${id}-m`, role: "assistant", content, createdAt: updatedAt }], ...extra,
  } as Conversation;
}
const conversations: Record<string, Conversation> = {
  heat: chat("heat", "Urban heat draft", "Shade changes the picture at street level.", "2026-10-06T10:00:00Z", { childIds: ["trees"] }),
  trees: chat("trees", "Trees vs. shade sails", "Trees cool the air; fabric shade only blocks light.", "2026-10-07T10:00:00Z", { parentId: "heat" }),
  garden: chat("garden", "Garden log", "", "2023-06-02T10:00:00Z", { kind: "note", messages: [], notes: [{ id: "garden-body", kind: "standalone", sourceMessageId: null, startOffset: null, endOffset: null, quote: null, content: "Ferns did well in the shade under the maple.", createdAt: "2023-06-02T10:00:00Z", updatedAt: "2023-06-02T10:00:00Z" }] } as Partial<Conversation>),
  budget: chat("budget", "City budget", "Street trees compete with potholes.", "2024-11-20T10:00:00Z"),
};
const cloudDocuments: VaultIndexEntry[] = [
  { path: "school.md", id: "school", type: "conversation", kind: "chat", title: "Shade structures for the school yard", revision: "1", updated: "2025-03-12T10:00:00Z" },
  { path: "plants.md", id: "plants", type: "conversation", kind: "note", title: "Shade-tolerant plants", revision: "1", updated: "2026-09-01T10:00:00Z" },
];
const input: LocalVaultSearchInput = { conversations, cloudDocuments, now };

test("one search finds titles on this device and in the cloud, by file name A to Z, plus passages", () => {
  const results = searchLocalVault({ query: "shade", scope: "all", currentConversationId: "heat" }, input);
  expect(results.documents.map((hit) => hit.title)).toEqual(["Shade structures for the school yard", "Shade-tolerant plants", "Trees vs. shade sails"]);
  expect(results.documents[1].target).toEqual({ kind: "cloud", path: "plants.md" });
  expect(results.documents[2]).toMatchObject({ kindLabel: "Branch chat", familyTitle: "Urban heat draft", target: { kind: "loaded", conversationId: "trees" } });
  // Passages exclude title-only matches, which the documents list already shows.
  expect(results.passages.map((hit) => hit.conversationId).sort()).toEqual(["garden", "heat", "trees"]);
  expect(results.passages.every((hit) => hit.evidence.sourceKind !== "conversation")).toBe(true);
  expect(results.complete).toBe(true);
});

test("scopes narrow both titles and passages", () => {
  const family = searchLocalVault({ query: "shade", scope: "family", currentConversationId: "trees" }, input);
  expect(family.documents.map((hit) => hit.title)).toEqual(["Trees vs. shade sails"]);
  expect(family.passages.map((hit) => hit.conversationId).sort()).toEqual(["heat", "trees"]);
  const notes = searchLocalVault({ query: "shade", scope: "notes" }, input);
  expect(notes.documents.map((hit) => hit.title)).toEqual(["Shade-tolerant plants"]);
  expect(notes.passages.map((hit) => hit.conversationId)).toEqual(["garden"]);
  const recent = searchLocalVault({ query: "shade", scope: "recent" }, input);
  expect(recent.documents.map((hit) => hit.title)).toEqual(["Shade-tolerant plants", "Trees vs. shade sails"]);
  expect(recent.passages.some((hit) => hit.conversationId === "garden")).toBe(false);
});

test("an empty query lists recent documents and the provider answers through emit", () => {
  const seen: string[][] = [];
  const cancel = createLocalVaultSearchProvider(() => input).search({ query: "  ", scope: "all" }, (results) => seen.push(results.documents.map((hit) => hit.title)));
  cancel();
  expect(seen).toEqual([["Trees vs. shade sails", "Urban heat draft", "City budget", "Garden log"]]);
});

test("matching ignores accents and case and needs every word", () => {
  const accented = { ...input, conversations: { cafe: chat("cafe", "Café notes", "Nothing here", "2026-01-01T00:00:00Z") } };
  expect(searchLocalVault({ query: "CAFE", scope: "all" }, accented).documents).toHaveLength(1);
  expect(searchLocalVault({ query: "shade yard", scope: "all" }, input).documents.map((hit) => hit.title)).toEqual(["Shade structures for the school yard"]);
});

const serverEvents: VaultSearchEvent[] = [
  { type: "documents", results: [
    { path: "trees.md", id: "trees", type: "conversation", kind: "chat", title: "Trees vs. shade sails", revision: "1", updated: "2026-10-07T10:00:00Z" },
    cloudDocuments[0],
    { path: "porch.md", id: "porch", type: "conversation", kind: "chat", title: "Porch shade ideas", revision: "1", updated: "2022-05-01T10:00:00Z" },
  ] },
  { type: "passages", source: "documents", results: [
    { id: "porch", path: "porch.md", title: "Porch shade ideas", source: "document", snippet: "…a deep shade over the steps", match: { start: 8, end: 13 }, position: { blockId: "b2", start: 40, end: 45 }, updated: "2022-05-01T10:00:00Z" },
    // Already on this device: the local search answers for it.
    { id: "heat", title: "Urban heat draft", source: "document", snippet: "Shade changes", match: { start: 0, end: 5 }, position: { blockId: "b1", start: 0, end: 5 }, updated: "2026-10-06T10:00:00Z" },
  ] },
  { type: "passages", source: "notes", results: [], error: "Passages could not be searched. Titles are still listed." },
  { type: "done", revision: 7 },
];
const settle = () => new Promise((resolve) => setTimeout(resolve, 200));

test("the server adds what the rest of the vault holds, after this device answers", async () => {
  const calls: string[] = [];
  const searchCloud: VaultCloudSearch = async (query, options, onEvent) => { calls.push(`${query}:${options.limit}`); for (const event of serverEvents) onEvent(event); };
  const emitted: VaultSearchResults[] = [];
  createVaultSearchProvider(() => input, searchCloud).search({ query: "shade", scope: "all" }, (results) => emitted.push(results));
  expect(emitted).toHaveLength(1);
  expect(emitted[0].complete).toBe(false);
  await settle();
  expect(calls).toEqual(["shade:50"]);
  const last = emitted.at(-1)!;
  expect(last.complete).toBe(true);
  expect(last.notice).toContain("Passages could not be searched");
  // Titles: no duplicates of loaded documents or cloud titles already listed.
  expect(last.documents.map((hit) => hit.title)).toEqual(["Porch shade ideas", "Shade structures for the school yard", "Shade-tolerant plants", "Trees vs. shade sails"]);
  // Porch is listed once, its matching line under it.
  expect(last.files.filter((file) => file.title === "Porch shade ideas")).toHaveLength(1);
  expect(last.files.find((file) => file.title === "Porch shade ideas")).toMatchObject({ titleMatched: true, matchCount: 1, lines: [{ preview: "…a deep shade over the steps" }] });
  const porch = last.passages.find((hit) => hit.conversationId === "porch")!;
  expect(porch).toMatchObject({ cloudPath: "porch.md", matchLabel: "Document text", preview: "…a deep shade over the steps",
    evidence: { conversationId: "porch", sourceKind: "document", sourceBlockId: "b2", quote: "shade", startOffset: 40, endOffset: 45 } });
  expect(last.passages.filter((hit) => hit.conversationId === "heat")).toHaveLength(1);
});

test("the search index's best matches by meaning come back ranked, and open where they live", async () => {
  const related: VaultSearchEvent = { type: "related", results: [
    { id: "trees", sourceKind: "conversation", kind: "chat", title: "Trees vs. shade sails", heading: null, snippet: "Trees cool the air",
      blockId: null, pageNumber: null, passageIndex: 0, updatedAt: "2026-10-07T10:00:00Z", matched: "meaning", path: "trees.md" },
    { id: "plants", sourceKind: "conversation", kind: "note", title: "Shade-tolerant plants", heading: "Ferns", snippet: "Ferns like it dim",
      blockId: null, pageNumber: null, passageIndex: 1, updatedAt: "2026-09-01T10:00:00Z", matched: "both", path: "plants.md" },
    { id: "file-1", sourceKind: "attachment", kind: "file", title: "Canopy study.pdf", heading: "Page 3", snippet: "Canopy cover lowers street temperature",
      blockId: null, pageNumber: 3, passageIndex: 2, updatedAt: "2026-09-02T10:00:00Z", matched: "meaning", attachedTo: "heat" },
    // A file attached nowhere this device can open is left out.
    { id: "file-2", sourceKind: "attachment", kind: "file", title: "Orphan.pdf", heading: null, snippet: "Shade",
      blockId: null, pageNumber: null, passageIndex: 0, updatedAt: null, matched: "keyword" },
  ] };
  const searchCloud: VaultCloudSearch = async (_query, _options, onEvent) => { onEvent(related); onEvent({ type: "done", revision: 7 }); };
  const emitted: VaultSearchResults[] = [];
  createVaultSearchProvider(() => input, searchCloud).search({ query: "cool streets", scope: "all" }, (results) => emitted.push(results));
  await settle();
  const last = emitted.at(-1)!;
  expect(last.related!.map((hit) => [hit.conversationId, hit.matchLabel])).toEqual([
    ["trees", "Related by meaning"], ["plants", "Ferns · Same words and meaning"], ["heat", "Page 3 · Related by meaning"],
  ]);
  // Loaded documents open here; the rest download first.
  expect(last.related![0].cloudPath).toBeUndefined();
  expect(last.related![1]).toMatchObject({ cloudPath: "plants.md", evidence: { conversationId: "plants", sourceKind: "conversation" } });
  expect(last.related![2]).toMatchObject({ title: "Canopy study.pdf", kindLabel: "File", familyTitle: "In Urban heat draft" });

  const notes: VaultSearchResults[] = [];
  createVaultSearchProvider(() => input, searchCloud).search({ query: "cool streets", scope: "notes" }, (results) => notes.push(results));
  await settle();
  expect(notes.at(-1)!.related!.map((hit) => hit.conversationId)).toEqual(["plants"]);
});

test("Found it opens the document at its best passage, or by title, and drops what can't open", async () => {
  const found: VaultSearchEvent = { type: "found", verdict: "several", question: false, documents: [
    { id: "trees", title: "Trees vs. shade sails", why: "Same words and meaning in 2 sections", path: "trees.md",
      passage: { id: "trees", sourceKind: "conversation", kind: "chat", title: "Trees vs. shade sails", heading: null, snippet: "Trees cool the air",
        blockId: null, pageNumber: null, passageIndex: 0, updatedAt: null, matched: "both", path: "trees.md" } },
    { id: "plants", title: "Shade-tolerant plants", why: "Title has every word", path: "plants.md", hiddenFromAI: true },
    { id: "nowhere", title: "Unlisted", why: "Title has every word" },
  ] };
  const searchCloud: VaultCloudSearch = async (_query, _options, onEvent) => { onEvent(found); onEvent({ type: "done", revision: 7 }); };
  const emitted: VaultSearchResults[] = [];
  createVaultSearchProvider(() => input, searchCloud).search({ query: "shade", scope: "all" }, (results) => emitted.push(results));
  await settle();
  const last = emitted.at(-1)!;
  expect(last.found!.verdict).toBe("several");
  expect(last.found!.hits).toHaveLength(2);
  expect(last.found!.hits[0]).toMatchObject({ kind: "passage", hit: { key: "found:trees", conversationId: "trees", why: "Same words and meaning in 2 sections" } });
  expect((last.found!.hits[0].hit as { cloudPath?: string }).cloudPath).toBeUndefined();
  expect(last.found!.hits[1]).toMatchObject({ kind: "document", hit: { key: "found:plants", hiddenFromAI: true, target: { kind: "cloud", path: "plants.md" } } });

  // No card when the server is unsure.
  const unsure: VaultCloudSearch = async (_query, _options, onEvent) => { onEvent({ ...found, verdict: "unclear" }); onEvent({ type: "done", revision: 7 }); };
  const quiet: VaultSearchResults[] = [];
  createVaultSearchProvider(() => input, unsure).search({ query: "shade", scope: "all" }, (results) => quiet.push(results));
  await settle();
  expect(quiet.at(-1)!.found).toBeUndefined();
});

test("a PDF from the vault opens its own document, naming the page", () => {
  const hit = relatedPassageHit({ id: "file-abc", sourceKind: "vault-file", kind: "file", title: "Canopy study.pdf", heading: "Page 3",
    snippet: "Canopy cover lowers street temperature", blockId: null, pageNumber: 3, passageIndex: 2, updatedAt: null, matched: "both" });
  expect(hit).toMatchObject({ conversationId: "file-abc", kindLabel: "File", matchLabel: "Page 3 · Same words and meaning",
    evidence: { conversationId: "file-abc", sourceKind: "conversation" } });
  expect(hit).not.toHaveProperty("familyTitle");
});

test("the family scope, an empty query and a failed server stay on this device", async () => {
  let calls = 0;
  const failing: VaultCloudSearch = async () => { calls++; throw new Error("This server cannot search the vault yet."); };
  const provider = createVaultSearchProvider(() => input, failing);
  const emitted: VaultSearchResults[] = [];
  provider.search({ query: "shade", scope: "family", currentConversationId: "trees" }, (results) => emitted.push(results));
  provider.search({ query: "", scope: "all" }, (results) => emitted.push(results));
  expect(emitted.map((results) => results.complete)).toEqual([true, true]);
  provider.search({ query: "shade", scope: "all" }, (results) => emitted.push(results));
  await settle();
  expect(calls).toBe(1);
  expect(emitted.at(-1)).toMatchObject({ complete: true, documents: searchLocalVault({ query: "shade", scope: "all" }, input).documents });
  expect(emitted.at(-1)!.notice).toBeUndefined();
});

test("typing cancels the previous server search before it starts", async () => {
  const calls: string[] = [];
  const provider = createVaultSearchProvider(() => input, async (query, _options, onEvent) => { calls.push(query); onEvent({ type: "done", revision: 1 }); });
  const cancel = provider.search({ query: "sha", scope: "all" }, () => undefined);
  cancel();
  provider.search({ query: "shade", scope: "all" }, () => undefined);
  await settle();
  expect(calls).toEqual(["shade"]);
});

test("a finished server search is reused while results refresh for local edits", async () => {
  let clock = 0;
  let calls = 0;
  const cached = cacheVaultCloudSearch(async (_query, _options, onEvent) => { calls++; for (const event of serverEvents.slice(0, 2)) onEvent(event); onEvent({ type: "done", revision: 7 }); }, { now: () => clock });
  const seen: string[] = [];
  await cached("shade", { limit: 50 }, (event) => seen.push(event.type));
  await cached("shade ", { limit: 50 }, (event) => seen.push(event.type));
  expect(calls).toBe(1);
  expect(seen).toEqual(["documents", "passages", "done", "documents", "passages", "done"]);
  clock = 61_000;
  await cached("shade", { limit: 50 }, () => undefined);
  expect(calls).toBe(2);
  // A search with a failed source is not kept.
  await cached("heat", { limit: 50 }, () => undefined);
  const failing = cacheVaultCloudSearch(async (_query, _options, onEvent) => { calls++; onEvent(serverEvents[2]); onEvent({ type: "done", revision: 7 }); });
  await failing("x", {}, () => undefined);
  await failing("x", {}, () => undefined);
  expect(calls).toBe(5);
});

function doc(id: string, title: string, blocks: string[], extra: Partial<Conversation> = {}): Conversation {
  const at = extra.updatedAt ?? "2026-10-01T00:00:00Z";
  return {
    id, title, branchAnchor: null, childIds: [], parentId: null, serviceId: "backend-services", modelId: "auto", createdAt: at, updatedAt: at, messages: [],
    document: { version: 1, blocks: blocks.map((content, index) => ({ id: `${id}-b${index}`, content, createdAt: at, updatedAt: at })) },
    ...extra,
  } as unknown as Conversation;
}
const vault: Record<string, Conversation> = {
  meet: doc("meet", "Meeting notes", ["# Plan", "We met at work.\n- [ ] call Bob\n- [x] email Ann", "Star Wars marathon #film/scifi"], { tags: ["project"], nodeType: "claim", updatedAt: "2026-09-01T00:00:00Z", createdAt: "2026-01-01T00:00:00Z" } as Partial<Conversation>),
  trip: doc("trip", "Trip ideas", ["Meetup in Lisbon", "Work from a café"], { updatedAt: "2026-10-01T00:00:00Z", createdAt: "2025-01-01T00:00:00Z" } as Partial<Conversation>),
  child: doc("child", "Daily log", ["nothing about it"], { parentId: "trip" } as Partial<Conversation>),
};
const titles = (query: string, extra: Partial<Parameters<typeof searchLocalVault>[0]> = {}) =>
  searchLocalVault({ query, scope: "all", ...extra }, { conversations: vault, now }).files.map((file) => file.title);

test("Obsidian search: words match anywhere in a document, not only in one passage", () => {
  // "meeting" is only in the title and "bob" only in a task line: both found in the one document.
  expect(titles("meeting bob")).toEqual(["Meeting notes"]);
  expect(titles("meet")).toEqual(["Meeting notes", "Trip ideas"]);
  expect(titles("cafe")).toEqual(["Trip ideas"]);
});

test("Obsidian search: OR, -exclude, quotes, parentheses and regex", () => {
  expect(titles("lisbon OR bob")).toEqual(["Meeting notes", "Trip ideas"]);
  expect(titles("work -bob")).toEqual(["Trip ideas"]);
  expect(titles("\"star wars\"")).toEqual(["Meeting notes"]);
  expect(titles("\"wars star\"")).toEqual([]);
  expect(titles("work (lisbon OR zebra)")).toEqual(["Trip ideas"]);
  expect(titles("/c.ll/")).toEqual(["Meeting notes"]);
});

test("Obsidian search: file:, path:, content:, tag:, line:, block:, section: and tasks", () => {
  expect(titles("file:trip")).toEqual(["Trip ideas"]);
  expect(titles("path:trip")).toEqual(["Daily log", "Trip ideas"]);
  expect(titles("content:meeting")).toEqual([]);
  expect(titles("tag:#film")).toEqual(["Meeting notes"]);
  expect(titles("tag:project")).toEqual(["Meeting notes"]);
  expect(titles("tag:#fil")).toEqual([]);
  expect(titles("line:(met work)")).toEqual(["Meeting notes"]);
  expect(titles("line:(met bob)")).toEqual([]);
  expect(titles("block:(met bob)")).toEqual(["Meeting notes"]);
  expect(titles("section:(plan bob)")).toEqual(["Meeting notes"]);
  expect(titles("task-todo:bob")).toEqual(["Meeting notes"]);
  expect(titles("task-done:bob")).toEqual([]);
  expect(titles("[type:claim]")).toEqual(["Meeting notes"]);
  expect(titles("[type]")).toEqual(["Meeting notes"]);
});

test("Obsidian search: Match case and match-case:", () => {
  expect(titles("star", { matchCase: true })).toEqual([]);
  expect(titles("Star", { matchCase: true })).toEqual(["Meeting notes"]);
  expect(titles("match-case:wars")).toEqual([]);
});

test("each document is listed once with its matching lines and a count, in the chosen order", () => {
  const [meet] = searchLocalVault({ query: "bob OR ann", scope: "all" }, { conversations: vault, now }).files;
  expect(meet.matchCount).toBe(2);
  expect(meet.lines.map((line) => line.preview)).toEqual(["- [ ] call Bob", "- [x] email Ann"]);
  expect(meet.lines[0].evidence).toMatchObject({ sourceKind: "document", sourceBlockId: "meet-b1", quote: "- [ ] call Bob", startOffset: 16, endOffset: 30 });
  expect(titles("work", { sort: "name-desc" })).toEqual(["Trip ideas", "Meeting notes"]);
  expect(titles("work", { sort: "modified-new" })).toEqual(["Trip ideas", "Meeting notes"]);
  expect(titles("work", { sort: "created-new" })).toEqual(["Meeting notes", "Trip ideas"]);
  expect(searchLocalVault({ query: "work -bob", scope: "all" }, { conversations: vault, now }).explain).toBe("Documents with “work” and not “bob”.");
  expect(searchLocalVault({ query: "work bob", scope: "all" }, { conversations: vault, now }).explain).toBeUndefined();
});
