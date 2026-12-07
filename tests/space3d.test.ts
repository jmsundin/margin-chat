import { expect, test } from "bun:test";
import { arrangeSiblings, layoutSpace, NOTE_SPACING, sphereDirections } from "../client/src/lib/space3d";
import type { LibrarySection } from "../client/src/lib/exploreLibrary";

const leaf = (id: string, noteIds: string[]): LibrarySection => ({ id, label: id, color: "#888", sections: [], noteIds, allIds: noteIds });
const node = (id: string, sections: LibrarySection[]): LibrarySection => ({ id, label: id, color: "#888", sections, noteIds: [], allIds: sections.flatMap((s) => s.allIds) });
const ids = (prefix: string, count: number) => Array.from({ length: count }, (_, at) => `${prefix}${at}`);
/** Notes alike by first letter; a and b are cousins. */
const similarity = (x: string, y: string) => x[0] === y[0] ? 0.9 : [x[0], y[0]].sort().join("") === "ab" ? 0.6 : 0.1;

test("directions spread over the sphere", () => {
  for (const d of sphereDirections(20)) expect(Math.hypot(d.x, d.y, d.z)).toBeCloseTo(1, 5);
});

test("siblings never overlap and cousins sit nearer than strangers", () => {
  const members = [ids("a", 3), ids("c", 3), ids("b", 3), ids("d", 3)];
  const { offsets } = arrangeSiblings([20, 20, 20, 20], members, similarity);
  const distance = (i: number, j: number) => Math.hypot(offsets[i].x - offsets[j].x, offsets[i].y - offsets[j].y, offsets[i].z - offsets[j].z);
  for (let i = 0; i < 4; i++) for (let j = i + 1; j < 4; j++) expect(distance(i, j)).toBeGreaterThanOrEqual(40);
  expect(distance(0, 2)).toBeLessThan(distance(0, 1));
  expect(distance(0, 2)).toBeLessThan(distance(0, 3));
});

test("every note is placed once, around its hub, inside its section", () => {
  const root = node("library", [node("t1", [leaf("a", ids("a", 30)), leaf("b", ids("b", 5))]), leaf("c", ids("c", 8))]);
  const space = layoutSpace(root, similarity);
  expect(space.notes.map((note) => note.id).sort()).toEqual(root.allIds.slice().sort());
  const sections = new Map(space.sections.map((section) => [section.id, section]));
  expect(sections.get("a")!.path).toEqual(["t1", "a"]);
  expect(sections.get("c")!.path).toEqual(["c"]);
  for (const note of space.notes) {
    const section = sections.get(note.sectionId)!;
    expect(Math.hypot(note.x - section.x, note.y - section.y, note.z - section.z)).toBeLessThanOrEqual(section.radius);
    expect(note.topId).toBe(section.path[0]);
  }
  const hubs = space.notes.filter((note) => note.parentId === null);
  expect(hubs).toHaveLength(3);
  // Children sit one shell out from what they hang off.
  const byId = new Map(space.notes.map((note) => [note.id, note]));
  for (const note of space.notes) if (note.parentId) {
    const parent = byId.get(note.parentId)!;
    expect(Math.hypot(note.x - parent.x, note.y - parent.y, note.z - parent.z)).toBeLessThan(NOTE_SPACING * 2.01);
  }
  expect(layoutSpace(root, similarity)).toEqual(space);
});
