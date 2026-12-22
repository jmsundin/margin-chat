import { describe, expect, test } from "bun:test";
import { pageSwipeDirection, PAGE_SWIPE_PX } from "../client/src/components/PhoneNotePills";
import { dueSwipeTip } from "../client/src/components/PhoneSwipeTips";

describe("a swipe on the page brings in its margin notes", () => {
  test("waits until the finger has moved far enough", () => {
    expect(pageSwipeDirection(-(PAGE_SWIPE_PX - 1), 2)).toBe("undecided");
  });
  test("a mostly sideways move to the left asks for the notes", () => {
    expect(pageSwipeDirection(-60, 10)).toBe("left");
    expect(pageSwipeDirection(60, -10)).toBe("right");
  });
  test("scrolling down the page with a little sideways drift is not a swipe", () => {
    expect(pageSwipeDirection(-40, 60)).toBe("vertical");
    expect(pageSwipeDirection(-5, 80)).toBe("vertical");
  });
});

describe("the first-time swipe tips", () => {
  test("the title's tip comes first when there are side documents to swipe to", () => {
    expect(dueSwipeTip(true, false, false)).toBe("title");
    expect(dueSwipeTip(true, true, false)).toBe("page");
  });
  test("without side documents only the page's tip shows", () => {
    expect(dueSwipeTip(false, false, false)).toBe("page");
  });
  test("once both swipes are done, no tip", () => {
    expect(dueSwipeTip(true, true, true)).toBeNull();
    expect(dueSwipeTip(false, false, true)).toBeNull();
  });
});

describe("note pills sit level with their passages", () => {
  const { placePills } = require("../client/src/components/PhoneNotePills") as typeof import("../client/src/components/PhoneNotePills");
  test("only notes whose passage is on screen get a pill, in reading order", () => {
    expect(placePills([{ id: "b", top: 400 }, { id: "a", top: 120 }, { id: "off", top: 2000 }], 60, 700)).toEqual([{ id: "a", top: 120 }, { id: "b", top: 400 }]);
  });
  test("pills for neighbouring lines step down instead of covering each other", () => {
    const pills = placePills([{ id: "a", top: 100 }, { id: "b", top: 110 }], 60, 700);
    expect(pills[1].top - pills[0].top).toBeGreaterThanOrEqual(40);
  });
  test("notes about the whole document come first, at the top", () => {
    expect(placePills([{ id: "a", top: 61 }, { id: "doc", top: null }], 60, 700).map((pill) => pill.id)).toEqual(["doc", "a"]);
  });
});
