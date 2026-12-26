import { describe, expect, test } from "bun:test";
import { arrowHeadPath, gutterLinePath, gutterStart, GUTTER_MIN_REACH, GUTTER_TEXT_GAP, LINE_UNDER_TEXT, passageLineEnd, passageLinePath } from "../client/src/lib/marginNoteLines";

/** Every x a path visits, control points included: a curve never leaves the range of its points. */
function xs(path: string): number[] {
  const numbers = (path.match(/-?\d+(?:\.\d+)?/g) ?? []).map(Number);
  return numbers.filter((_, index) => index % 2 === 0);
}

describe("where a note's line starts in the gutter", () => {
  test("just past the end of the page's text", () => {
    // The text ends 40px left of the margin.
    expect(gutterStart(560, 600)).toBe(-40 + GUTTER_TEXT_GAP);
  });
  test("text that reaches the margin still leaves the line a little room", () => {
    expect(gutterStart(598, 600)).toBe(-GUTTER_MIN_REACH);
    expect(gutterStart(610, 600)).toBe(-GUTTER_MIN_REACH);
  });
});

describe("a resting note's faint line", () => {
  test("runs from the gutter, level with the passage, to the note", () => {
    const path = gutterLinePath(-35, 120, { x: 5, y: 180 });
    expect(path.startsWith("M-35 120 ")).toBe(true);
    expect(path.endsWith(" 5 180")).toBe(true);
  });
  test("never goes left of the gutter, so it never crosses the text", () => {
    for (const passageY of [40, 120, 400]) {
      const all = xs(gutterLinePath(-35, passageY, { x: 5, y: 180 }));
      expect(Math.min(...all)).toBe(-35);
      expect(Math.max(...all)).toBe(5);
    }
  });
  test("a note about the whole page points straight at the page's edge", () => {
    expect(gutterLinePath(-35, null, { x: 5, y: 30 })).toBe("M-35 30 C-15 30 -15 30 5 30");
  });
});

describe("the open note's solid line", () => {
  const note = { x: 6, y: 209 };
  const passage = { end: -300, bottom: 130 };
  test("crosses the gutter, then runs under the passage's line to where the passage ends", () => {
    const path = passageLinePath(-35, passage, note);
    expect(path.startsWith("M6 209 ")).toBe(true);
    expect(path.endsWith(` L-300 ${130 + LINE_UNDER_TEXT}`)).toBe(true);
    expect(passageLineEnd(-35, passage, note)).toEqual({ x: -300, y: 130 + LINE_UNDER_TEXT });
  });
  test("left of the gutter it stays under the line of text, never at the height of its words", () => {
    const path = passageLinePath(-35, passage, note);
    const [curve, straight] = path.split(" L");
    // The curve keeps to the gutter; only the straight part goes under the text, at one height.
    expect(Math.min(...xs(curve))).toBe(-35);
    expect(straight).toBe(`-300 ${130 + LINE_UNDER_TEXT}`);
    expect(path).toContain(` -35 ${130 + LINE_UNDER_TEXT} L`);
  });
  test("a passage that ends at the text's edge needs no run under the text", () => {
    const path = passageLinePath(-35, { end: -30, bottom: 130 }, note);
    expect(path).not.toContain(" L");
    expect(passageLineEnd(-35, { end: -30, bottom: 130 }, note)).toEqual({ x: -35, y: 130 + LINE_UNDER_TEXT });
  });
  test("a note about the whole page points at the page's edge", () => {
    expect(passageLinePath(-35, null, note)).toBe("M-35 209 C-14.5 209 -14.5 209 6 209");
    expect(passageLineEnd(-35, null, note)).toEqual({ x: -35, y: 209 });
  });
  test("its arrowhead opens toward the note, with its tip on the line's end", () => {
    expect(arrowHeadPath({ x: -300, y: 132.5 })).toBe("M-296 129.5 L-300 132.5 L-296 135.5");
  });
});
