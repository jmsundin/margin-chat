import { describe, expect, test } from "bun:test";
import { clampFullScreenMargin, FULL_SCREEN_MARGIN_MIN, FULL_SCREEN_PAGE_MIN } from "../client/src/lib/fullScreenMargin";

describe("full screen margin width", () => {
  test("keeps a width that fits", () => {
    expect(clampFullScreenMargin(420, 1400)).toBe(420);
  });
  test("never narrower than the minimum", () => {
    expect(clampFullScreenMargin(40, 1400)).toBe(FULL_SCREEN_MARGIN_MIN);
  });
  test("leaves the page its minimum width", () => {
    expect(clampFullScreenMargin(5000, 1400)).toBe(1400 - FULL_SCREEN_PAGE_MIN);
  });
  test("a tiny window still gets the minimum margin", () => {
    expect(clampFullScreenMargin(300, 400)).toBe(FULL_SCREEN_MARGIN_MIN);
  });
});
