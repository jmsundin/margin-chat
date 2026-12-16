import { describe, expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import { createEmptyState } from "../client/src/initialState";
import { buildWordIndex, markNotRelated, meaningTexts, relatedByWords, relatedExclusions, relatedFromCloud, wikipediaQueryFor } from "../client/src/lib/relatedDocuments";
import { readRelated } from "../client/src/lib/vaultApi";
import RelatedReading from "../client/src/components/RelatedReading";
import type { Conversation } from "../client/src/types";

const at = "2026-12-01T01:00:00.000Z";
function doc(id: string, title: string, text: string, extra: Partial<Conversation> = {}): Conversation {
  const root = createEmptyState().conversations[createEmptyState().rootId];
  return { ...root, id, title, parentId: null, childIds: [], messages: [], kind: "note", updatedAt: at,
    document: { schemaVersion: 1, prompts: [], generations: [], blocks: [{ id: `${id}-b`, kind: "markdown", content: text, createdAt: at, updatedAt: at }] }, ...extra } as Conversation;
}
const vault = (...docs: Conversation[]) => ({ conversations: Object.fromEntries(docs.map((d) => [d.id, d])) });

const store = new Map<string, string>();
(globalThis as { localStorage?: unknown }).localStorage = {
  getItem: (key: string) => store.get(key) ?? null, setItem: (key: string, value: string) => void store.set(key, value),
  removeItem: (key: string) => void store.delete(key),
};

const SLEEP = "Deep sleep replays the day's memories. Spindles during slow wave sleep move memories from the hippocampus to the cortex, and cerebrospinal fluid clears waste.";
const GLYMPH = "The glymphatic system clears waste from the brain with cerebrospinal fluid, mostly during slow wave sleep, which may protect memories.";
const OTHER = ["Groceries list for the weekend party with friends and family and neighbours", "Garden planting schedule for tomatoes peppers and basil in spring weather"];

describe("documents related to the open one", () => {
  const state = vault(doc("sleep", "Sleep and memory", SLEEP), doc("glymph", "Glymphatic system", GLYMPH), ...OTHER.map((text, at) => doc(`other-${at}`, `Other ${at}`, text)));

  test("on this device, by the words they share, never the document itself", () => {
    const found = relatedByWords(buildWordIndex(state), "sleep", new Set(["sleep"]));
    expect(found.map((entry) => entry.id)).toEqual(["glymph"]);
    expect(found[0].basis).toBe("words");
    expect(found[0].shared?.length).toBeGreaterThanOrEqual(3);
  });

  test("leaves out what is already connected and what was marked not related", () => {
    const linked = { ...state, conversations: { ...state.conversations, sleep: { ...state.conversations.sleep, linkedConversationIds: ["glymph"] } } };
    expect(relatedExclusions(linked.conversations.sleep, linked).has("glymph")).toBe(true);
    markNotRelated("glymph", "sleep");
    expect(relatedExclusions(state.conversations.sleep, state).has("glymph")).toBe(true);
    store.clear();
  });

  test("reads the server's answer, keeping only documents with the passages that matched", () => {
    const result = readRelated({ indexed: true, results: [
      { id: "glymph", title: "Glymphatic system", similarity: 0.81, sourceKind: "conversation", mine: { snippet: "fluid clears waste" }, theirs: { snippet: "clears waste from the brain" } },
      { id: "file-1", title: "paper.pdf", similarity: 0.7, sourceKind: "vault-file" },
      { title: "no id", similarity: 1 },
    ] });
    expect(result.results).toHaveLength(2);
    const shown = relatedFromCloud(result, state, new Set());
    expect(shown.map((entry) => entry.id)).toEqual(["glymph"]);
    expect(shown[0].theirs?.snippet).toBe("clears waste from the brain");
  });

  test("looks a document up on Wikipedia by its title, or its words when the title says little", () => {
    expect(wikipediaQueryFor(state.conversations.sleep)).toBe("Sleep and memory");
    const untitled = doc("u", "Untitled", GLYMPH + " " + GLYMPH);
    const index = buildWordIndex(vault(untitled, ...Object.values(state.conversations)));
    expect(wikipediaQueryFor(untitled, index).split(" ").length).toBeGreaterThan(1);
  });

  test("Keep reading lists them with why, and Wikipedia only once asked for", () => {
    const related = relatedFromCloud(readRelated({ indexed: true, results: [{ id: "glymph", title: "Glymphatic system", similarity: 0.8, theirs: { snippet: "clears waste" } }] }), state, new Set());
    const actions = { onShowWikipedia: () => undefined, onOpen: () => undefined, onOpenBeside: () => undefined, onLink: () => undefined, onNotRelated: () => undefined, onKeepArticle: () => undefined };
    const off = renderToStaticMarkup(<RelatedReading idea={related} topic={[]} wikipedia={null} wikipediaOn={false} {...actions} />);
    expect(off).toContain("Same idea in your vault");
    expect(off).toContain("“clears waste”");
    expect(off).toContain("Show Wikipedia too");
    expect(off).not.toContain("From Wikipedia");
    const on = renderToStaticMarkup(<RelatedReading idea={[]} topic={[]} wikipediaOn wikipedia={[{ id: "Q1", aliases: [], label: "Memory consolidation", description: "process",
      wikidataUrl: "https://www.wikidata.org/wiki/Q1", wikipediaUrl: "https://en.wikipedia.org/wiki/Memory_consolidation", retrievedAt: at }]} {...actions} />);
    expect(on).toContain("From Wikipedia");
    expect(on).toContain("Memory consolidation");
    expect(on).toContain("Keep in vault");
  });

  test("the same idea comes first, then what only shares the topic's words, smaller", () => {
    const idea = relatedFromCloud(readRelated({ indexed: true, results: [{ id: "glymph", title: "Glymphatic system", similarity: 0.7, theirs: { snippet: "clears waste" } }] }), state, new Set());
    const topic = relatedByWords(buildWordIndex(state), "sleep", new Set(["sleep"])).map((entry) => ({ ...entry, id: "other-0", title: "Other 0" }));
    const actions = { onShowWikipedia: () => undefined, onOpen: () => undefined, onOpenBeside: () => undefined, onLink: () => undefined, onNotRelated: () => undefined, onKeepArticle: () => undefined };
    const both = renderToStaticMarkup(<RelatedReading idea={idea} topic={topic} wikipedia={null} wikipediaOn={false} {...actions} />);
    expect(both.indexOf("Same idea in your vault")).toBeLessThan(both.indexOf("Also on this topic"));
    expect(both).toContain("related-reading-list is-secondary");
    // Without a match by meaning (no cloud vault), the word list stands alone.
    const alone = renderToStaticMarkup(<RelatedReading idea={[]} topic={topic} wikipedia={null} wikipediaOn={false} {...actions} />);
    expect(alone).toContain("Related in your vault");
    expect(alone).not.toContain("Same idea");
  });
});

describe("matching by words says something specific", () => {
  const NOTE = "The challenge for me is whether or not I should reverse engineer the goal I have in mind and how to get there versus just learning in general regarding software engineering and my computer science.";
  const PROFILE = "Jon works in software regarding banking. He studied medicine and some computer science, and reads science regularly regarding longevity.";
  const BINARY = "Reverse engineer a compiled binary to learn what it does. Ghidra helps reverse engineer programs; start from the goal of the program.";
  const filler = ["Weekend plans regarding the garden, in general a slow start", "Regarding the party, in general invite neighbours and friends early"].map((text, n) => doc(`f${n}`, `Filler ${n}`, text));
  const state = vault(doc("note", "Choosing between goals", NOTE), doc("jon", "Jon", PROFILE), doc("re", "notes on C", BINARY), ...filler);

  test("filler words like regarding and general are never the reason", () => {
    const found = relatedByWords(buildWordIndex(state), "note", new Set(["note"]), 5);
    for (const entry of found) for (const word of entry.shared ?? []) expect(["regarding", "general", "versus"]).not.toContain(word);
  });

  test("a shared phrase is shown as the phrase, ahead of single words", () => {
    const found = relatedByWords(buildWordIndex(state), "note", new Set(["note"]), 5);
    const re = found.find((entry) => entry.id === "re");
    expect(re?.shared?.[0]).toBe("reverse engineer");
    expect(re?.shared).not.toContain("reverse");
    expect(found.find((entry) => entry.id === "jon")?.shared).toContain("computer science");
  });

  test("sends the person's paragraphs, short lines joined, for matching by meaning", () => {
    const blocks = ["# Plan", "Short line.", NOTE, "", "Another thought about how far to go before picking a direction for the next year."]
      .map((content, n) => ({ id: `b${n}`, kind: "markdown", content, createdAt: at, updatedAt: at }));
    const note = { ...doc("m", "M", ""), document: { schemaVersion: 1, prompts: [], generations: [], blocks } } as unknown as Conversation;
    const texts = meaningTexts(note);
    expect(texts[0].startsWith("Plan Short line. The challenge")).toBe(true);
    expect(texts.every((text) => text.length >= 40)).toBe(true);
    expect(texts.join(" ")).toContain("Another thought");
  });
});
