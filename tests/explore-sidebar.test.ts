import { describe, expect, test } from "bun:test";
import { addExplored, emptyExploration, topicItem, type ExploredBatch, type MapExploration } from "../client/src/lib/mapExploration";
import { addRoot, explorerStorageKey } from "../client/src/lib/topicExplorer";
import { branchRowIds, exploreSidebarCount, exploreSidebarTrees, openTreeIds, readSavedWalkRoots, searchExploreSidebar, shownSidebarRows, sidebarAncestorIds, topicCount } from "../client/src/lib/exploreSidebar";
import type { PublicTopic } from "../client/src/lib/publicKnowledge";

const topic = (id: string, label: string): PublicTopic => ({ id, aliases: [], label, description: `${label} description`, wikidataUrl: `https://www.wikidata.org/wiki/${id}`,
  wikipediaUrl: `https://en.wikipedia.org/wiki/${label.replace(/ /g, "_")}`, retrievedAt: "2026-12-28T10:00:00.000Z" });
const batchAt = (id: string, createdAt: string): ExploredBatch => ({ id, title: id, createdAt });
const under = (state: MapExploration, parent: string, batch: ExploredBatch, exploredAt: string, ...topics: PublicTopic[]) =>
  addExplored(state, batch, topics.map((item) => topicItem(item, { parent: { kind: "item", id: parent }, batchId: batch.id, exploredAt }, { via: "Wikipedia" })));

/** Requirements analysis with three topics around it (one of them with a topic of its own), and a later topic explored alone. */
function explored() {
  const first = batchAt("explore-1", "2026-12-28T10:00:00.000Z"), second = batchAt("explore-2", "2026-12-28T11:00:00.000Z");
  let state = addRoot(emptyExploration(), topic("Q1", "Requirements analysis"), first);
  state = under(state, "topic:Q1", first, "2026-12-28T10:01:00.000Z", topic("Q2", "Non-functional requirement"), topic("Q3", "Business requirements"), topic("Q4", "Use case"));
  state = under(state, "topic:Q2", first, "2026-12-28T10:02:00.000Z", topic("Q5", "Quality attribute"));
  return addRoot(state, topic("Q6", "Protein folding"), second);
}

describe("the sidebar's Explore tab", () => {
  test("lists every topic on the Explore map under its starting topic, newest starting topic first", () => {
    const trees = exploreSidebarTrees(explored());
    expect(trees.map((tree) => tree.label)).toEqual(["Protein folding", "Requirements analysis"]);
    expect(exploreSidebarCount(trees)).toBe(6);
    // Each branch comes before the next, so a topic sits right under the one it was found from.
    expect(trees[1].rows.map((row) => [row.label, row.depth])).toEqual([
      ["Requirements analysis", 0], ["Business requirements", 1], ["Non-functional requirement", 1], ["Quality attribute", 2], ["Use case", 1],
    ]);
    expect(trees[1].rows.every((row) => row.rootId === "topic:Q1")).toBe(true);
    expect(trees[1].rows[1].detail).toBe("Business requirements description");
    expect(trees[0].rows).toHaveLength(1);
  });

  test("an empty map lists nothing", () => {
    expect(exploreSidebarTrees(emptyExploration())).toEqual([]);
    expect(exploreSidebarCount([])).toBe(0);
  });

  test("a topic whose parent is gone becomes a starting topic, and a loop of parents ends", () => {
    const state = explored();
    const orphaned: MapExploration = { ...state, items: Object.fromEntries(Object.entries(state.items).filter(([id]) => id !== "topic:Q2")) };
    expect(exploreSidebarTrees(orphaned).map((tree) => tree.label).sort()).toEqual(["Protein folding", "Quality attribute", "Requirements analysis"]);
    const looped: MapExploration = { ...state, items: { ...state.items, "topic:Q1": { ...state.items["topic:Q1"], parent: { kind: "item", id: "topic:Q5" } } } };
    // Nothing in the loop is a starting topic, so only the topic outside it is listed, and the listing returns.
    expect(exploreSidebarTrees(looped).map((tree) => tree.label)).toEqual(["Protein folding"]);
  });

  test("finds topics by every word typed, whatever the case", () => {
    const trees = exploreSidebarTrees(explored());
    expect(searchExploreSidebar(trees, "REQUIRE").map((row) => row.label)).toEqual(["Requirements analysis", "Business requirements", "Non-functional requirement"]);
    expect(searchExploreSidebar(trees, "requirement non").map((row) => row.label)).toEqual(["Non-functional requirement"]);
    expect(searchExploreSidebar(trees, "  ")).toEqual([]);
    expect(searchExploreSidebar(trees, "zebra")).toEqual([]);
  });

  test("a short list starts unfolded; a long one unfolds only the chosen topic's tree, or the newest", () => {
    const trees = exploreSidebarTrees(explored());
    expect([...openTreeIds(trees, null)].sort()).toEqual(["topic:Q1", "topic:Q6"]);
    expect([...openTreeIds(trees, "topic:Q5", 3)]).toEqual(["topic:Q1"]);
    expect([...openTreeIds(trees, null, 3)]).toEqual(["topic:Q6"]);
    expect([...openTreeIds(trees, "topic:gone", 3)]).toEqual(["topic:Q6"]);
    expect([...openTreeIds([], null)]).toEqual([]);
  });

  test("reads which starting topics are saved walks from what Explore keeps on this device", () => {
    const key = `${explorerStorageKey("vault-1")}:walks`;
    const storage = (value: string | null) => ({ getItem: (name: string) => name === key ? value : null });
    expect(readSavedWalkRoots(storage(JSON.stringify({ "topic:Q1": { id: "walk-1", signature: "5:abc:0", ai: true }, "topic:Q9": { signature: "no id" }, "topic:Q8": null })), "vault-1"))
      .toEqual({ "topic:Q1": { id: "walk-1" } });
    expect(readSavedWalkRoots(storage(null), "vault-1")).toEqual({});
    expect(readSavedWalkRoots(storage("not json"), "vault-1")).toEqual({});
    expect(readSavedWalkRoots(storage("[1,2]"), "vault-1")).toEqual({});
    expect(readSavedWalkRoots(undefined, "vault-1")).toEqual({});
    // Another vault's walks are not this vault's.
    expect(readSavedWalkRoots(storage(JSON.stringify({ "topic:Q1": { id: "walk-1", signature: "s" } })), "vault-2")).toEqual({});
  });

  test("counts topics in words", () => {
    expect(topicCount(1)).toBe("1 topic");
    expect(topicCount(4)).toBe("4 topics");
  });
});

describe("folding branches in the Explore tab", () => {
  test("a folded topic hides only the topics under it, and says which topics can fold", () => {
    const rows = exploreSidebarTrees(explored())[1].rows;
    expect(branchRowIds(rows)).toEqual(["topic:Q1", "topic:Q2"]);
    expect(branchRowIds(rows.slice(1))).toEqual(["topic:Q2"]);
    const open = shownSidebarRows(rows.slice(1), {});
    expect(open.map((row) => [row.label, row.branches])).toEqual([
      ["Business requirements", false], ["Non-functional requirement", true], ["Quality attribute", false], ["Use case", false],
    ]);
    expect(shownSidebarRows(rows.slice(1), { "topic:Q2": true }).map((row) => row.label)).toEqual(["Business requirements", "Non-functional requirement", "Use case"]);
    // A topic with nothing under it has nothing to hide.
    expect(shownSidebarRows(rows.slice(1), { "topic:Q3": true })).toHaveLength(4);
  });

  test("names the topics above a chosen one, nearest first", () => {
    const rows = exploreSidebarTrees(explored())[1].rows;
    expect(sidebarAncestorIds(rows, "topic:Q5")).toEqual(["topic:Q2", "topic:Q1"]);
    expect(sidebarAncestorIds(rows, "topic:Q1")).toEqual([]);
    expect(sidebarAncestorIds(rows, "topic:nope")).toEqual([]);
  });
});
