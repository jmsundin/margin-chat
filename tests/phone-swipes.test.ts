import { describe, expect, test } from "bun:test";
import { pageSwipeDirection, PAGE_SWIPE_PX } from "../client/src/components/PhoneNotesColumn";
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
