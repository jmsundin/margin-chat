import { describe, expect, test } from "bun:test";
import { canvasDotPlaces, canvasPlaceLinks, layoutCanvasDots, mergedDotRadius, mergeScreenDots, placeCurve, placeTightness } from "../client/src/lib/canvasDotField";
import type { CanvasGroupBox, CanvasThemeBox } from "../client/src/lib/canvasGroupBoxes";

const ids = (prefix: string, n: number) => Array.from({ length: n }, (_, index) => `${prefix}${index}`);

function box(id: string, x: number, y: number, notes: string[], extra: Partial<CanvasGroupBox> = {}): CanvasGroupBox {
  return { id, label: id, color: `#${id.length}${id.length}0000`, kind: "group", x, y, width: 400, height: 300, conversationIds: notes, ...extra };
}

describe("Canvas dot field", () => {
  test("every note gets one dot inside its own box, and the same place every time", () => {
    const a = box("a", 0, 0, ids("a", 30), { themeId: "t" });
    const b = box("b", 600, 0, ids("b", 5), {
      blocks: [{ id: "blk", kind: "alike", x: 650, y: 80, width: 120, height: 80, conversationIds: ["b0", "b1", "b2"] }],
    });
    const dots = layoutCanvasDots([a, b]);
    expect(dots.map((dot) => dot.id).sort()).toEqual([...ids("a", 30), ...ids("b", 5)].sort());
    for (const dot of dots) {
      const owner = dot.boxId === "a" ? a : b;
      expect(dot.x).toBeGreaterThanOrEqual(owner.x);
      expect(dot.x).toBeLessThanOrEqual(owner.x + owner.width);
      expect(dot.y).toBeGreaterThanOrEqual(owner.y);
      expect(dot.y).toBeLessThanOrEqual(owner.y + owner.height);
    }
    // Block members gather around the block's middle.
    for (const dot of dots.filter((dot) => ["b0", "b1", "b2"].includes(dot.id))) {
      expect(Math.hypot(dot.x - 710, dot.y - 120)).toBeLessThan(70);
    }
    expect(dots.find((dot) => dot.id === "a3")?.themeId).toBe("t");
    expect(layoutCanvasDots([a, b])).toEqual(dots);
  });

  test("places are themes when zoomed to themes, topics when zoomed to topics", () => {
    const a = box("a", 0, 0, ids("a", 10), { themeId: "t" });
    const b = box("b", 500, 0, ids("b", 4), { themeId: "t" });
    const c = box("c", 0, 600, ids("c", 3));
    const theme: CanvasThemeBox = { id: "t", label: "T", color: "#123456", x: 0, y: 0, width: 900, height: 300, boxIds: ["a", "b"], conversationIds: [...ids("a", 10), ...ids("b", 4)] };
    const dots = layoutCanvasDots([a, b, c]);
    const themes = canvasDotPlaces(dots, [a, b, c], [theme], "themes");
    expect(themes.map((place) => [place.id, place.count])).toEqual([["t", 14], ["c", 3]]);
    expect(themes[0].color).toBe("#123456");
    const topics = canvasDotPlaces(dots, [a, b, c], [theme], "topics");
    expect(topics.map((place) => place.id)).toEqual(["a", "b", "c"]);
    expect(topics.every((place) => place.radius >= 24)).toBe(true);
  });

  test("tightness ranks groups from loosest to tightest", () => {
    const sim = (x: string, y: string) => (x[0] === y[0] ? (x[0] === "a" ? 0.8 : 0.3) : 0.1);
    const out = placeTightness([{ id: "A", memberIds: ["a1", "a2", "a3"] }, { id: "B", memberIds: ["b1", "b2"] }, { id: "C", memberIds: ["c1"] }], sim);
    expect(out.get("A")).toBe(1);
    expect(out.get("B")).toBe(0);
    expect(out.get("C")).toBe(0.5);
    expect(placeTightness([{ id: "A", memberIds: ["a1", "a2"] }], undefined).size).toBe(0);
  });

  test("topic links count note links across topics and keep the few strongest", () => {
    const boxes = [box("a", 0, 0, ["a1", "a2"]), box("b", 0, 0, ["b1"]), box("c", 0, 0, ["c1"])];
    const links = canvasPlaceLinks(boxes, [
      { sourceId: "a1", targetId: "b1" }, { sourceId: "b1", targetId: "a2" }, { sourceId: "a1", targetId: "c1" },
      { sourceId: "a1", targetId: "a2" }, { sourceId: "x", targetId: "a1" },
    ]);
    expect(links).toEqual([{ sourceId: "a", targetId: "b", count: 2 }, { sourceId: "a", targetId: "c", count: 1 }]);

    const many = Array.from({ length: 8 }, (_, index) => box(`p${index}`, 0, 0, [`n${index}`]));
    const all = many.flatMap((_, i) => many.slice(i + 1).map((__, j) => ({ sourceId: `n${i}`, targetId: `n${i + j + 1}` })));
    const kept = canvasPlaceLinks(many, all);
    // A link is kept only while one of its two topics still has room for another.
    const used = new Map<string, number>();
    for (const link of kept) {
      const a = used.get(link.sourceId) ?? 0, b = used.get(link.targetId) ?? 0;
      expect(Math.min(a, b)).toBeLessThan(2);
      used.set(link.sourceId, a + 1); used.set(link.targetId, b + 1);
    }
    expect(kept.length).toBeLessThan(all.length);
  });

  test("far out, near dots of one place merge but different places never do", () => {
    const merged = mergeScreenDots([
      { x: 1, y: 1, placeId: "a", color: "red" }, { x: 3, y: 3, placeId: "a", color: "red" },
      { x: 2, y: 2, placeId: "b", color: "blue" }, { x: 40, y: 40, placeId: "a", color: "red" },
    ], 10);
    expect(merged).toHaveLength(3);
    expect(merged.find((dot) => dot.count === 2)).toMatchObject({ x: 2, y: 2, color: "red" });
    expect(mergedDotRadius(1)).toBeLessThan(mergedDotRadius(20));
    expect(mergedDotRadius(10000)).toBe(9);
  });

  test("curves run between the edges of two places and bow to one side", () => {
    const curve = placeCurve({ x: 0, y: 0, radius: 20 }, { x: 200, y: 0, radius: 20 });
    expect(curve.x1).toBeGreaterThan(0);
    expect(curve.x2).toBeLessThan(200);
    expect(curve.cy).not.toBe(0);
  });
});
