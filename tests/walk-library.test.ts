import { describe, expect, test } from "bun:test";
import { buildWalkLibrary, walkLines, walkPairs, walkSimilarity, WALK_COLORS, WALK_LIBRARY_ROOT_ID, type CommunityFinder } from "../client/src/lib/walkLibrary";
import { layRooms, libraryPath, packLibrary, pathToNote, type LibrarySection } from "../client/src/lib/exploreLibrary";
import { layoutSpace } from "../client/src/lib/space3d";
import type { ExploredItem, MapExploration } from "../client/src/lib/mapExploration";

const at = "2026-12-28T03:00:00.000Z";
const item = (id: string, parent: string | null): ExploredItem => ({ id, label: id, detail: `${id} in short`, via: "Wikipedia", parent: parent ? { kind: "item", id: parent } : null,
  source: { kind: "topic", topic: { id, aliases: [], label: id, description: "", wikidataUrl: "", wikipediaUrl: "", retrievedAt: at } }, exploredAt: at, onMap: true, batchId: "b" });
const exploration = (items: ExploredItem[]): MapExploration => ({ version: 1, items: Object.fromEntries(items.map((entry) => [entry.id, entry])), batches: {}, pages: {}, expansions: {} });

/**
 * A walk with a made-up shape: the start "R", three branches a, b, c under it, five sub-branches
 * under each ("a1" … "a5") and a few leaves under each of those ("a1x3"). The stand-in
 * finder groups by how much of that name the level of detail looks at, the way a real finder
 * returns broader groups at low resolution and finer ones at high resolution.
 */
function walk(perSub = 3) {
  const items = [item("R", null)];
  for (const branch of ["a", "b", "c"]) {
    items.push(item(branch, "R"));
    for (const sub of [1, 2, 3, 4, 5]) {
      items.push(item(`${branch}${sub}`, branch));
      for (let leaf = 1; leaf <= perSub; leaf += 1) items.push(item(`${branch}${sub}x${leaf}`, `${branch}${sub}`));
    }
  }
  return exploration(items);
}
const byName: CommunityFinder = (ids, _pairs, options) => {
  const length = (options?.resolution ?? 1) < 1 ? 1 : 2;
  const groups = new Map<string, string[]>();
  for (const id of ids) { const key = id === "R" ? "a" : id.slice(0, length); groups.set(key, [...groups.get(key) ?? [], id]); }
  return [...groups.values()].map((group) => group.sort()).sort((x, y) => y.length - x.length || (x[0] < y[0] ? -1 : 1));
};
const flat = (section: LibrarySection): LibrarySection[] => [section, ...section.sections.flatMap(flat)];

describe("a walk as a landscape", () => {
  test("lines between topics: parent lines count double, mentions once, and gone topics are skipped", () => {
    const state = exploration([item("R", null), item("a", "R"), item("b", "R"), item("orphan", "missing")]);
    expect(walkPairs(state, [["a", "b"], ["a", "gone"], ["b", "b"]])).toEqual([
      { a: "R", b: "a", weight: 2 }, { a: "R", b: "b", weight: 2 }, { a: "a", b: "b", weight: 1 },
    ]);
    expect(walkLines(state, [["a", "b"]])).toEqual([{ sourceId: "R", targetId: "a" }, { sourceId: "R", targetId: "b" }, { sourceId: "a", targetId: "b" }]);
  });

  test("a small map is one shelf, most linked topic first", () => {
    const state = exploration([item("R", null), item("a", "R"), item("b", "R"), item("a1", "a")]);
    const root = buildWalkLibrary(state, [], () => { throw new Error("A shelf-sized map is not split."); });
    expect(root).toMatchObject({ id: WALK_LIBRARY_ROOT_ID, label: "All topics", sections: [], noteIds: ["R", "a", "b", "a1"] });
    expect(root.allIds).toEqual(root.noteIds);
    expect(buildWalkLibrary(exploration([]), [], byName)).toMatchObject({ sections: [], noteIds: [], allIds: [] });
  });

  test("groups topics in levels, names each group after its most linked topic, and keeps every topic exactly once", () => {
    const state = walk();
    const root = buildWalkLibrary(state, [], byName);
    // Three broad groups, one per branch; the start sits in the first with the branch it was grouped with.
    expect(root.sections.map((section) => section.label)).toEqual(["a", "b", "c"]);
    expect(root.sections.map((section) => section.allIds.length)).toEqual([22, 21, 21]);
    expect(root.sections.map((section) => section.color)).toEqual([WALK_COLORS[0], WALK_COLORS[1], WALK_COLORS[2]]);
    expect(root.noteIds).toEqual([]);
    expect([...root.allIds].sort()).toEqual(Object.keys(state.items).sort());
    expect(new Set(root.allIds).size).toBe(root.allIds.length);
    // Inside a broad group: one finer group per sub-branch, in the parent's colour, each a shelf.
    const b = root.sections[1];
    expect(b.sections.map((section) => section.label)).toEqual(["b1", "b2", "b3", "b4", "b5", "More topics"]);
    expect(b.sections.slice(0, 5).every((section) => section.color === b.color && !section.sections.length && section.noteIds.length === 4)).toBe(true);
    expect(b.sections[0].noteIds[0]).toBe("b1");
    expect(b.sections[0].summary).toBe("With b1x1, b1x2 and b1x3");
    // The branch topic alone is too small for a section of its own, so it waits on a shelf beside them.
    expect(b.sections.at(-1)).toMatchObject({ label: "More topics", noteIds: ["b"], color: b.color });
    // Every section has its own id, so breadcrumbs and layouts can tell them apart.
    const sections = flat(root);
    expect(new Set(sections.map((section) => section.id)).size).toBe(sections.length);
    // A section holds sections or topics, never both, as the layouts expect.
    for (const section of sections) expect(section.sections.length && section.noteIds.length).toBeFalsy();
  });

  test("a group named like the group around it says so, and loose topics share one shelf", () => {
    const state = walk();
    // At the broad level everything is one group around "a"; finer levels split it.
    const nested: CommunityFinder = (ids, pairs, options) => (options?.resolution ?? 1) < 1 ? [[...ids].sort()] : byName(ids, pairs, options);
    const root = buildWalkLibrary(state, [], nested);
    // One group is no grouping, so the next level of detail is used at the top instead.
    expect(root.sections.length).toBeGreaterThan(2);
    const loose = buildWalkLibrary(walk(1), [], (ids) => {
      const list = [...ids].sort();
      return [list.slice(0, 8), list.slice(8, 16), ...list.slice(16).map((id) => [id])];
    });
    expect(loose.sections.at(-1)).toMatchObject({ label: "More topics", sections: [] });
    expect(loose.sections.at(-1)!.noteIds).toHaveLength(Object.keys(walk(1).items).length - 16);
    const around = buildWalkLibrary(state, [], (ids, _pairs, options) => {
      const list = [...ids];
      if ((options?.resolution ?? 1) < 1) return [list.filter((id) => id === "R" || id.startsWith("a")), list.filter((id) => id !== "R" && !id.startsWith("a"))];
      if (!list.includes("R")) return byName(ids, _pairs, options);
      // Inside the first group, the branch stays with the start and its sub-branches; the leaves group by sub-branch.
      const groups = new Map<string, string[]>();
      for (const id of list) { const key = id.includes("x") ? id.slice(0, 2) : "core"; groups.set(key, [...groups.get(key) ?? [], id]); }
      return [...groups.values()];
    });
    const first = around.sections.find((section) => section.allIds.includes("R"))!;
    expect(first.label).toBe("a");
    expect(first.sections.map((section) => section.label)).toContain("Around a");
  });

  test("mentions between articles move a topic up its group", () => {
    const state = walk();
    const groupOf = (links: Array<[string, string]>, id: string) => buildWalkLibrary(state, links, byName).sections[0].sections.find((section) => section.allIds.includes(id))!;
    expect(groupOf([], "a1x3").noteIds).toEqual(["a1", "a1x1", "a1x2", "a1x3"]);
    // The other leaves of a1 mention a1x3, so it comes right after the topic they all branch from.
    expect(groupOf([["a1x1", "a1x3"], ["a1x2", "a1x3"], ["b2x1", "a1x3"]], "a1x3").noteIds).toEqual(["a1", "a1x3", "a1x1", "a1x2"]);
  });

  test("the same layouts that draw the vault draw a walk", () => {
    const state = walk();
    const root = buildWalkLibrary(state, [["a1x1", "b1x1"]], byName);
    expect(libraryPath(root, [root.sections[1].id, root.sections[1].sections[0].id]).map((section) => section.label)).toEqual(["All topics", "b", "b1"]);
    expect(pathToNote(root, "c2x3")).toHaveLength(2);
    // Tiles: one room per broad group.
    expect(layRooms(root.sections.map((section) => section.allIds.length), 900, 600).rects).toHaveLength(3);
    // Clusters: every topic is one dot, inside its sections' circles.
    const circles = packLibrary(root);
    expect(circles.filter((circle) => circle.kind === "note")).toHaveLength(root.allIds.length);
    // 3D: every topic gets a place, nearer the topics it is linked to.
    const similarity = walkSimilarity(state, [["a1x1", "b1x1"]]);
    expect([similarity("a1", "a1x1"), similarity("a1x1", "b1x1"), similarity("a1x1", "a1x2"), similarity("a1x1", "c3x2"), similarity("a", "a")]).toEqual([0.9, 0.7, 0.5, 0.1, 1]);
    const space = layoutSpace(root, similarity);
    expect(space.notes).toHaveLength(root.allIds.length);
    expect(space.notes.every((note) => [note.x, note.y, note.z].every(Number.isFinite))).toBe(true);
  });
});
