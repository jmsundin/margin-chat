import { describe, expect, test } from "bun:test";
import {
  MAX_GRAPH_CARDS,
  getConversationGraphOverscan,
  getConversationGraphViewportBounds,
  getGraphCardLimit,
} from "../client/src/lib/conversationGraph";

const phone = { width: 390, height: 700 };
const phoneWithSheet = { width: 390, height: 350 };
const phoneSideways = { width: 844, height: 390 };
const tablet = { width: 820, height: 1180 };
const laptop = { width: 1440, height: 800 };
const monitor = { width: 2560, height: 1300 };

describe("the map's card limit follows the screen", () => {
  test("a phone draws about a quarter of the cards a desktop window does", () => {
    expect(getGraphCardLimit(phone)).toBe(98);
    expect(getGraphCardLimit(phoneSideways)).toBe(118);
    expect(getGraphCardLimit(tablet)).toBe(346);
    expect(getGraphCardLimit(laptop)).toBe(MAX_GRAPH_CARDS);
  });

  test("stays between a floor that keeps a small map readable and the cap", () => {
    // Half the phone's screen is under the document sheet.
    expect(getGraphCardLimit(phoneWithSheet)).toBe(60);
    expect(getGraphCardLimit({ width: 200, height: 120 })).toBe(60);
    expect(getGraphCardLimit(monitor)).toBe(MAX_GRAPH_CARDS);
  });

  test("uses the cap until the map's area is measured", () => {
    expect(getGraphCardLimit({ width: 0, height: 0 })).toBe(MAX_GRAPH_CARDS);
    expect(getGraphCardLimit({ width: 1280, height: 0 })).toBe(MAX_GRAPH_CARDS);
  });

  test("never grows as the screen shrinks", () => {
    let previous = Infinity;
    for (let width = 2000; width >= 200; width -= 50) {
      const limit = getGraphCardLimit({ width, height: Math.round(width * 0.6) });
      expect(limit).toBeLessThanOrEqual(previous);
      previous = limit;
    }
  });
});

describe("the margin of cards kept around the view", () => {
  test("is unchanged on tablets and desktop windows", () => {
    expect(getConversationGraphOverscan(tablet)).toBe(760);
    expect(getConversationGraphOverscan(laptop)).toBe(760);
    expect(getConversationGraphOverscan({ width: 1024, height: 768 })).toBeCloseTo(1024 * 0.65);
  });

  test("is about half as deep on a phone, never less than half", () => {
    // Before: 455 px on each side, 7.7 times the screen's area in cards.
    expect(getConversationGraphOverscan(phone)).toBeCloseTo(455 * 390 / 720);
    expect(getConversationGraphOverscan(phoneWithSheet)).toBe(180);
    expect(getConversationGraphOverscan({ width: 200, height: 120 })).toBe(180);
  });

  test("sets how far the view's bounds reach, unless the caller gives its own", () => {
    const viewport = { scale: 1, x: 0, y: 0 };
    const margin = getConversationGraphOverscan(phone);
    expect(getConversationGraphViewportBounds({ viewport, viewportSize: phone }))
      .toEqual({ left: -margin, top: -margin, right: phone.width + margin, bottom: phone.height + margin });
    const exact = getConversationGraphViewportBounds({ viewport, viewportSize: phone, overscan: 0 });
    expect([exact.right, exact.bottom]).toEqual([phone.width, phone.height]);
    // Zoomed out, the same screen margin covers more of the map.
    const far = getConversationGraphViewportBounds({ viewport: { scale: 0.5, x: 0, y: 0 }, viewportSize: phone });
    expect(far.right).toBeCloseTo((phone.width + margin) / 0.5);
  });
});
