import { describe, expect, test } from "bun:test";
import { nearestPageIndex, pageDotWindow, sideDocPeekDirection, sideDocPeekSeen } from "../client/src/lib/pageDots";

describe("phone page dots", () => {
  test("shows every dot when they fit", () => {
    expect(pageDotWindow(3, 1)).toEqual({ start: 0, shown: 3, before: 0, after: 0 });
    expect(pageDotWindow(5, 4)).toEqual({ start: 0, shown: 5, before: 0, after: 0 });
  });

  test("past five, counts the documents beyond the shown dots on each side", () => {
    expect(pageDotWindow(9, 0)).toEqual({ start: 0, shown: 5, before: 0, after: 4 });
    expect(pageDotWindow(9, 4)).toEqual({ start: 2, shown: 5, before: 2, after: 2 });
    expect(pageDotWindow(9, 8)).toEqual({ start: 4, shown: 5, before: 4, after: 0 });
    expect(pageDotWindow(9, 20).start).toBe(4);
  });

  test("picks the page nearest the middle of the view", () => {
    const pages = [{ left: 0, width: 390 }, { left: 418, width: 390 }, { left: 836, width: 390 }];
    expect(nearestPageIndex(pages, 0, 390)).toBe(0);
    expect(nearestPageIndex(pages, 230, 390)).toBe(1);
    expect(nearestPageIndex(pages, 836, 390)).toBe(2);
  });

  test("peeks toward the next document, else the previous one", () => {
    expect(sideDocPeekDirection(1, 0)).toBe(0);
    expect(sideDocPeekDirection(3, 0)).toBe(1);
    expect(sideDocPeekDirection(3, 2)).toBe(-1);
    expect(sideDocPeekSeen({ getItem: () => "1" })).toBe(true);
    expect(sideDocPeekSeen({ getItem: () => null })).toBe(false);
  });
});
