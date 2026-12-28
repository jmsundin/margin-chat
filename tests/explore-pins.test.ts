import { describe, expect, test } from "bun:test";
import { pinsOf, placePinned, type Pins } from "../client/src/lib/explorePins";
import type { PreviewBox } from "../client/src/lib/mapExploration";

const card = { width: 190, height: 54 };
const box = (x: number, y: number): PreviewBox => ({ x, y, ...card });
const overlap = (a: PreviewBox, b: PreviewBox) => a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;
const noOverlaps = (boxes: Map<string, PreviewBox>) => {
  const list = [...boxes.values()];
  for (let i = 0; i < list.length; i += 1) for (let j = i + 1; j < list.length; j += 1) if (overlap(list[i], list[j])) return false;
  return true;
};
/** A tree given as child -> parent; `order` is each parent before its children, branches together. */
function tree(parents: Record<string, string | null>) {
  const children = new Map<string | null, string[]>();
  for (const [id, parent] of Object.entries(parents)) children.set(parent, [...children.get(parent) ?? [], id]);
  const order: string[] = [];
  const visit = (id: string) => { order.push(id); (children.get(id) ?? []).forEach(visit); };
  (children.get(null) ?? []).forEach(visit);
  return { order, parentOf: (id: string) => parents[id] ?? null };
}

describe("holding the explore map still while topics are added", () => {
  test("a pinned topic is exactly where it is pinned, whatever the tidy arrangement says", () => {
    const pins: Pins = { root: { x: 12.5, y: -40 }, a: { x: 400, y: 300 } };
    const boxes = placePinned({ ...tree({ root: null, a: "root" }), pins, fallback: new Map([["root", box(0, 0)], ["a", box(238, 0)]]), card });
    expect(boxes.get("root")).toEqual(box(12.5, -40));
    expect(boxes.get("a")).toEqual(box(400, 300));
    expect(pinsOf(boxes)).toEqual(pins);
  });

  test("new topics go beside the topic that led to them, going down, and never onto another card", () => {
    const pins: Pins = { root: { x: 0, y: 0 } };
    const boxes = placePinned({ ...tree({ root: null, a: "root", b: "root", c: "root" }), pins, fallback: new Map(), card });
    expect(boxes.get("a")).toEqual(box(238, 0));
    expect(boxes.get("b")).toEqual(box(238, 64));
    expect(boxes.get("c")).toEqual(box(238, 128));
    expect(noOverlaps(boxes)).toBe(true);
  });

  test("topics found later never move the ones placed before them", () => {
    const first = tree({ root: null, a: "root", b: "root" });
    let pins: Pins = { root: { x: 0, y: 0 } };
    const one = placePinned({ ...first, pins, fallback: new Map(), card });
    pins = pinsOf(one);
    // The next group: branches of a and of b, then more branches of root itself.
    const second = tree({ root: null, a: "root", a1: "a", a2: "a", b: "root", b1: "b", b2: "b", c: "root" });
    const two = placePinned({ ...second, pins, fallback: new Map(), card });
    for (const [id, placed] of one) expect(two.get(id)).toEqual(placed);
    expect(two.get("a1")).toEqual(box(476, 0));
    expect(two.get("a2")).toEqual(box(476, 64));
    // b sits one row down, and its branches take the first free rows of the same column.
    expect(two.get("b1")).toEqual(box(476, 128));
    expect(two.get("c")).toEqual(box(238, 128));
    expect(noOverlaps(two)).toBe(true);
    // And a third group leaves all of those alone too.
    const third = tree({ root: null, a: "root", a1: "a", a1x: "a1", a2: "a", b: "root", b1: "b", b2: "b", c: "root", c1: "c" });
    const three = placePinned({ ...third, pins: pinsOf(two), fallback: new Map(), card });
    for (const [id, placed] of two) expect(three.get(id)).toEqual(placed);
    expect(noOverlaps(three)).toBe(true);
  });

  test("branches of a topic on the left of its parent go further left", () => {
    const pins: Pins = { root: { x: 0, y: 0 }, left: { x: -238, y: 0 } };
    const boxes = placePinned({ ...tree({ root: null, left: "root", far: "left" }), pins, fallback: new Map(), card });
    expect(boxes.get("far")).toEqual(box(-476, 0));
  });

  test("fits a new topic into a gap between held cards only when it is big enough", () => {
    const pins: Pins = { root: { x: 0, y: 0 }, a: { x: 238, y: 0 }, b: { x: 238, y: 100 }, c: { x: 238, y: 300 } };
    const boxes = placePinned({ ...tree({ root: null, a: "root", b: "root", c: "root", d: "root", e: "root", f: "root" }), pins, fallback: new Map(), card });
    // Between a and b there are 46px, too little; between b and c there is room for two cards.
    expect(boxes.get("d")).toEqual(box(238, 164));
    expect(boxes.get("e")).toEqual(box(238, 228));
    expect(boxes.get("f")).toEqual(box(238, 364));
    expect(noOverlaps(boxes)).toBe(true);
  });

  test("a new starting topic goes below everything that is held", () => {
    const pins: Pins = { root: { x: 0, y: 0 }, a: { x: 238, y: 500 } };
    const boxes = placePinned({ ...tree({ root: null, a: "root", other: null }), pins, fallback: new Map([["other", box(-95, 134)]]), card });
    expect(boxes.get("other")).toEqual(box(-95, 500 + 54 + 80));
    // With nothing held yet it takes the tidy spot.
    expect(placePinned({ ...tree({ other: null }), pins: {}, fallback: new Map([["other", box(-95, 134)]]), card }).get("other")).toEqual(box(-95, 134));
  });

  test("on the grid, new topics fill the free cells in rows and nothing held moves", () => {
    const grid = { width: 214, height: 76 };
    const pins: Pins = { root: { x: 0, y: 0 }, a: { x: 214, y: 0 }, b: { x: 0, y: 76 } };
    const ids = Object.fromEntries(Array.from({ length: 9 }, (_, index) => [`n${index}`, "root"]));
    const boxes = placePinned({ ...tree({ root: null, a: "root", b: "root", ...ids }), pins, fallback: new Map(), card, grid });
    expect(boxes.get("root")).toEqual(box(0, 0));
    expect(boxes.get("a")).toEqual(box(214, 0));
    expect(boxes.get("b")).toEqual(box(0, 76));
    // 12 topics make a grid 6 wide: the first row is filled up, then the second after the held card.
    expect(boxes.get("n0")).toEqual(box(428, 0));
    expect(boxes.get("n3")).toEqual(box(1070, 0));
    expect(boxes.get("n4")).toEqual(box(214, 76));
    expect(noOverlaps(boxes)).toBe(true);
    expect(new Set([...boxes.values()].map((placed) => `${placed.x},${placed.y}`)).size).toBe(12);
  });

  test("places a whole walk of 300 topics without any card on another", () => {
    const parents: Record<string, string | null> = { root: null };
    let level = ["root"], count = 0;
    for (let depth = 0; depth < 4 && count < 300; depth += 1) {
      const next: string[] = [];
      for (const parent of level) for (let index = 0; index < 5 && count < 300; index += 1) { const id = `${parent}.${index}`; parents[id] = parent; next.push(id); count += 1; }
      level = next;
    }
    const boxes = placePinned({ ...tree(parents), pins: { root: { x: 0, y: 0 } }, fallback: new Map(), card });
    expect(boxes.size).toBe(301);
    expect(noOverlaps(boxes)).toBe(true);
  });
});
