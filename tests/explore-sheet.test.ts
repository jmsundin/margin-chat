import { describe, expect, test } from "bun:test";
import { exploreSheetTarget } from "../client/src/lib/exploreSheet";
import type { ExploredItem } from "../client/src/lib/mapExploration";

const exploredAt = "2026-12-28T00:00:00.000Z";
function topic(id: string, label: string, wikipediaUrl?: string): ExploredItem {
  return { id: `topic:${id}`, label, detail: "", via: "Wikipedia", parent: null, exploredAt, onMap: true, batchId: "batch",
    source: { kind: "topic", topic: { id, aliases: [], label, description: "", wikidataUrl: `https://www.wikidata.org/wiki/${id}`, retrievedAt: exploredAt, ...(wikipediaUrl ? { wikipediaUrl } : {}) } } };
}

describe("a topic picked in Explore shows in the sheet under the map on a phone", () => {
  test("a topic that is not in the vault shows its Wikipedia article, by the article's own title", () => {
    expect(exploreSheetTarget(topic("Q1", "Non-functional requirement", "https://en.wikipedia.org/wiki/Non-functional_requirement"), {}))
      .toEqual({ kind: "article", title: "Non-functional requirement" });
    // The card's label can differ from the article's title; the article is what is read.
    expect(exploreSheetTarget(topic("Q2", "NFR", "https://en.wikipedia.org/wiki/Non-functional_requirement"), {}))
      .toEqual({ kind: "article", title: "Non-functional requirement" });
  });

  test("with no article address, the topic's name is looked up", () => {
    expect(exploreSheetTarget(topic("ai-1", "Requirements analysis"), {})).toEqual({ kind: "article", title: "Requirements analysis" });
  });

  test("a topic already kept as a note opens that note, and nothing new is made", () => {
    expect(exploreSheetTarget(topic("Q1", "Non-functional requirement", "https://en.wikipedia.org/wiki/Non-functional_requirement"), { Q1: "note-7" }))
      .toEqual({ kind: "document", id: "note-7" });
  });

  test("nothing picked, or something that is not a topic, leaves the sheet as it is", () => {
    expect(exploreSheetTarget(undefined, {})).toBeNull();
    const page = { ...topic("Q3", "A page"), source: { kind: "page", url: "https://example.com/", nodeId: "n1" } } as unknown as ExploredItem;
    expect(exploreSheetTarget(page, {})).toBeNull();
  });
});
